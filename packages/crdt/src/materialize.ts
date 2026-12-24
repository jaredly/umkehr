import {liveArrayItems} from './path.js';
import type {ArrayMeta, CrdtMeta, CrdtSchemaContext, ItemId, JsonValue} from './types.js';

/** Leaf values that are newer than the state being materialized from, by their metadata node. */
export type LeafValues = Map<CrdtMeta, JsonValue>;

/**
 * Metadata does not hold leaf values. They come from `leafValues`, or else from `previous`, the state
 * that belongs to `previousMeta`.
 */
export function materialize(
    meta: CrdtMeta,
    previous?: unknown,
    ctx?: CrdtSchemaContext,
    previousMeta: CrdtMeta | undefined = meta,
    leafValues?: LeafValues,
): JsonValue | undefined {
    switch (meta.kind) {
        case 'primitive':
            return meta.value;
        case 'tombstone':
            return undefined;
        case 'object':
        case 'tagged':
            return materializeChildren(
                meta.kind === 'tagged' ? {[meta.tagKey]: meta.tagValue} : {},
                meta.fields,
                previousMeta?.kind === meta.kind ? previousMeta.fields : {},
                previous,
                ctx,
                leafValues,
            );
        case 'record':
            return materializeChildren(
                {},
                meta.entries,
                previousMeta?.kind === 'record' ? previousMeta.entries : {},
                previous,
                ctx,
                leafValues,
            );
        case 'array': {
            const live = liveArrayItems(meta);
            const previousArray = previousMeta?.kind === 'array' ? previousMeta : undefined;
            const previousValue = previousArray && arrayItemLookup(meta, previousArray, previous, live);
            return live
                .map(([id, item], index) => {
                    const previousItem = previousArray?.items[id];
                    return materialize(
                        item.value,
                        previousValue?.(id, index),
                        ctx,
                        previousItem?.kind === 'live' ? previousItem.value : NO_META,
                        leafValues,
                    );
                })
                .filter((value) => value !== undefined);
        }
        case 'leaf': {
            const written = leafValues?.get(meta);
            if (written !== undefined) return written;
            const plugin = ctx?.leafPlugins[meta.plugin];
            if (plugin?.isValue(previous)) return previous as JsonValue;
            return plugin ? plugin.empty({schema: ctx.root}) : (previous as JsonValue | undefined);
        }
    }
}

// Passing `undefined` would select the default for `previousMeta`.
const NO_META: CrdtMeta = {kind: 'tombstone', deleted: ''};

function materializeChildren(
    value: Record<string, JsonValue | undefined>,
    children: Record<string, CrdtMeta>,
    previousChildren: Record<string, CrdtMeta>,
    previous: unknown,
    ctx: CrdtSchemaContext | undefined,
    leafValues: LeafValues | undefined,
) {
    const previousRecord =
        previous && typeof previous === 'object' ? (previous as Record<string, unknown>) : {};
    for (const [key, child] of Object.entries(children)) {
        const next = materialize(
            child,
            previousRecord[key],
            ctx,
            previousChildren[key] ?? NO_META,
            leafValues,
        );
        if (next !== undefined) value[key] = next;
    }
    return value;
}

/** Finds previous item values, without sorting the previous items if `live` has the same order. */
function arrayItemLookup(
    array: ArrayMeta,
    previousArray: ArrayMeta,
    previous: unknown,
    live: ReturnType<typeof liveArrayItems>,
): (id: ItemId, index: number) => unknown {
    if (!Array.isArray(previous)) return () => undefined;
    const sameOrder =
        array === previousArray ||
        (live.length === previous.length &&
            live.every(([id, item]) => {
                const previousItem = previousArray.items[id];
                return previousItem?.kind === 'live' && previousItem.order === item.order;
            }));
    if (sameOrder) return (_, index) => previous[index];
    const values = arrayItemValues(previousArray, previous);
    return (id) => values.get(id);
}

/** Pairs the live items of an array with their values in the state that belongs to `meta`. */
export function arrayItemValues(
    meta: ArrayMeta,
    value: unknown,
): Map<ItemId, JsonValue | undefined> {
    if (!Array.isArray(value)) return new Map();
    return new Map(liveArrayItems(meta).map(([id], index) => [id, value[index] as JsonValue]));
}
