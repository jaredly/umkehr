import {compareTimestamps} from './clock.js';
import {applyCrdtUpdate} from './apply.js';
import {materialize} from './materialize.js';
import {cloneMeta, newerOrder, versionOf} from './metadata.js';
import {arrayItemSchema, propertySchema, recordValueSchema, resolveRef, taggedBranchSchema} from './schema.js';
import type {
    ArrayItemMeta,
    CrdtDocument,
    CrdtMeta,
    CrdtSchemaContext,
    JsonValue,
    PendingUpdate,
    Schema,
} from './types.js';

type MergedNode = {
    meta: CrdtMeta;
    value: JsonValue | undefined;
};

export class CrdtDocumentMergeError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'CrdtDocumentMergeError';
    }
}

export function mergeCrdtDocuments<T>(
    left: CrdtDocument<T>,
    right: CrdtDocument<T>,
): CrdtDocument<T> {
    assertCompatibleSchemas(left, right);
    const mergedNode = mergeMeta({
        ctx: left.schema,
        schema: left.schema.root,
        left: left.meta,
        right: right.meta,
        leftValue: left.state as JsonValue,
        rightValue: right.state as JsonValue,
    });
    const state = materialize(mergedNode.meta, mergedNode.value, left.schema) as T;
    const pending = mergePending(left.pending, right.pending);
    let merged: CrdtDocument<T> = {...left, meta: mergedNode.meta, state, pending: []};
    for (const entry of pending) merged = applyCrdtUpdate(merged, entry.update);
    return merged;
}

function assertCompatibleSchemas<T>(left: CrdtDocument<T>, right: CrdtDocument<T>) {
    if (left.schema.tagKey !== right.schema.tagKey) {
        throw new CrdtDocumentMergeError('Cannot merge CRDT documents with different tag keys.');
    }
    if (JSON.stringify(left.schema.root) !== JSON.stringify(right.schema.root)) {
        throw new CrdtDocumentMergeError('Cannot merge CRDT documents with different root schemas.');
    }
    if (JSON.stringify(left.schema.components) !== JSON.stringify(right.schema.components)) {
        throw new CrdtDocumentMergeError('Cannot merge CRDT documents with different schema components.');
    }
    if (
        JSON.stringify(left.schema.requiredLeafPlugins) !==
        JSON.stringify(right.schema.requiredLeafPlugins)
    ) {
        throw new CrdtDocumentMergeError('Cannot merge CRDT documents with different required leaf plugins.');
    }
}

function mergeMeta({
    ctx,
    schema,
    left,
    right,
    leftValue,
    rightValue,
}: {
    ctx: CrdtSchemaContext;
    schema: Schema;
    left: CrdtMeta | undefined;
    right: CrdtMeta | undefined;
    leftValue: JsonValue | undefined;
    rightValue: JsonValue | undefined;
}): MergedNode {
    if (!left) return nodeFromMeta(ctx, right ? cloneMeta(right) : {kind: 'tombstone', deleted: ''}, rightValue);
    if (!right) return nodeFromMeta(ctx, cloneMeta(left), leftValue);
    if (left.kind === 'tombstone') return mergeTombstone(left, right, rightValue);
    if (right.kind === 'tombstone') return mergeTombstone(right, left, leftValue);
    if (left.kind !== right.kind) return mergeDifferentKinds(left, right, leftValue, rightValue);

    switch (left.kind) {
        case 'primitive': {
            const rightPrimitive = right as Extract<CrdtMeta, {kind: 'primitive'}>;
            const meta = newerOrTie(rightPrimitive.ts, left.ts) ? cloneMeta(rightPrimitive) : cloneMeta(left);
            return nodeFromMeta(ctx, meta);
        }
        case 'object': {
            const rightObject = right as Extract<CrdtMeta, {kind: 'object'}>;
            if (left.created !== rightObject.created) {
                return newerMeta(rightObject, left, rightValue, leftValue, ctx);
            }
            const merged = mergeKeyedChildren({
                ctx,
                schema: resolveRef(ctx, schema),
                leftChildren: left.fields,
                rightChildren: rightObject.fields,
                leftValue,
                rightValue,
                childSchema: (key) => propertySchema(ctx, resolveRef(ctx, schema), key),
            });
            return {
                meta: {...left, fields: merged.children},
                value: merged.value,
            };
        }
        case 'record': {
            const rightRecord = right as Extract<CrdtMeta, {kind: 'record'}>;
            if (left.created !== rightRecord.created) {
                return newerMeta(rightRecord, left, rightValue, leftValue, ctx);
            }
            const valueSchema = recordValueSchema(resolveRef(ctx, schema));
            const merged = mergeKeyedChildren({
                ctx,
                schema: valueSchema,
                leftChildren: left.entries,
                rightChildren: rightRecord.entries,
                leftValue,
                rightValue,
                childSchema: () => valueSchema,
            });
            return {
                meta: {...left, entries: merged.children},
                value: merged.value,
            };
        }
        case 'array': {
            const rightArray = right as Extract<CrdtMeta, {kind: 'array'}>;
            if (left.created !== rightArray.created) {
                return newerMeta(rightArray, left, rightValue, leftValue, ctx);
            }
            const merged = mergeArrayItems(ctx, arrayItemSchema(resolveRef(ctx, schema)), left, rightArray, leftValue, rightValue);
            return {
                meta: {...left, items: merged.items},
                value: merged.value,
            };
        }
        case 'tagged': {
            const rightTagged = right as Extract<CrdtMeta, {kind: 'tagged'}>;
            if (
                left.created !== rightTagged.created ||
                left.tagKey !== rightTagged.tagKey ||
                left.tagValue !== rightTagged.tagValue ||
                left.tagTs !== rightTagged.tagTs
            ) {
                return newerOrTie(rightTagged.tagTs, left.tagTs)
                    ? nodeFromMeta(ctx, cloneMeta(rightTagged), rightValue)
                    : nodeFromMeta(ctx, cloneMeta(left), leftValue);
            }
            const branch = taggedBranchSchema(ctx, resolveRef(ctx, schema), left.tagValue) ?? {};
            const merged = mergeKeyedChildren({
                ctx,
                schema: branch,
                leftChildren: left.fields,
                rightChildren: rightTagged.fields,
                leftValue,
                rightValue,
                childSchema: (key) => propertySchema(ctx, branch, key),
            });
            const value = isRecord(merged.value) ? {...merged.value, [left.tagKey]: left.tagValue} : {[left.tagKey]: left.tagValue};
            return {
                meta: {...left, fields: merged.children},
                value,
            };
        }
        case 'leaf': {
            const rightLeaf = right as Extract<CrdtMeta, {kind: 'leaf'}>;
            if (left.plugin !== rightLeaf.plugin) {
                throw new CrdtDocumentMergeError('Cannot merge leaf metadata with different plugins.');
            }
            const plugin = ctx.leafPlugins[left.plugin];
            if (!plugin) {
                throw new CrdtDocumentMergeError(`Cannot merge leaf metadata: missing plugin "${left.plugin}".`);
            }
            const leftLeafValue = plugin.isValue(leftValue) ? leftValue : plugin.empty({schema});
            const rightLeafValue = plugin.isValue(rightValue) ? rightValue : plugin.empty({schema});
            const merged = plugin.merge({
                left: {value: leftLeafValue, meta: left as never},
                right: {value: rightLeafValue, meta: rightLeaf as never},
                schema,
            });
            return {
                meta: {
                    ...left,
                    data: merged.meta,
                },
                value: merged.value,
            };
        }
    }
}

function mergeKeyedChildren({
    ctx,
    leftChildren,
    rightChildren,
    leftValue,
    rightValue,
    childSchema,
}: {
    ctx: CrdtSchemaContext;
    schema: Schema;
    leftChildren: Record<string, CrdtMeta>;
    rightChildren: Record<string, CrdtMeta>;
    leftValue: JsonValue | undefined;
    rightValue: JsonValue | undefined;
    childSchema(key: string): Schema;
}): {children: Record<string, CrdtMeta>; value: Record<string, JsonValue | undefined>} {
    const children: Record<string, CrdtMeta> = {};
    const value: Record<string, JsonValue | undefined> = {};
    const keys = new Set([...Object.keys(leftChildren), ...Object.keys(rightChildren)]);
    const leftRecord = isRecord(leftValue) ? leftValue : {};
    const rightRecord = isRecord(rightValue) ? rightValue : {};
    for (const key of keys) {
        const merged = mergeMeta({
            ctx,
            schema: childSchema(key),
            left: leftChildren[key],
            right: rightChildren[key],
            leftValue: leftRecord[key],
            rightValue: rightRecord[key],
        });
        children[key] = merged.meta;
        if (merged.value !== undefined) value[key] = merged.value;
    }
    return {children, value};
}

function mergeArrayItems(
    ctx: CrdtSchemaContext,
    itemSchema: Schema,
    left: Extract<CrdtMeta, {kind: 'array'}>,
    right: Extract<CrdtMeta, {kind: 'array'}>,
    leftValue: JsonValue | undefined,
    rightValue: JsonValue | undefined,
): {items: Record<string, ArrayItemMeta>; value: JsonValue[]} {
    const items: Record<string, ArrayItemMeta> = {};
    const valuesById = new Map<string, JsonValue | undefined>();
    const ids = new Set([...Object.keys(left.items), ...Object.keys(right.items)]);
    for (const id of ids) {
        const leftItem = left.items[id];
        const rightItem = right.items[id];
        if (!leftItem) {
            items[id] = structuredClone(rightItem);
            valuesById.set(id, arrayItemValue(right, rightValue, id));
            continue;
        }
        if (!rightItem) {
            items[id] = structuredClone(leftItem);
            valuesById.set(id, arrayItemValue(left, leftValue, id));
            continue;
        }
        const merged = mergeArrayItem({
            ctx,
            schema: itemSchema,
            id,
            leftItem,
            rightItem,
            leftValue: arrayItemValue(left, leftValue, id),
            rightValue: arrayItemValue(right, rightValue, id),
        });
        items[id] = merged.item;
        valuesById.set(id, merged.value);
    }
    const value = Object.entries(items)
        .filter((entry): entry is [string, Extract<ArrayItemMeta, {kind: 'live'}>] => entry[1].kind === 'live')
        .sort(([aId, a], [bId, b]) => a.order.value.localeCompare(b.order.value) || aId.localeCompare(bId))
        .map(([id]) => valuesById.get(id))
        .filter((item): item is JsonValue => item !== undefined);
    return {items, value};
}

function mergeArrayItem({
    ctx,
    schema,
    leftItem,
    rightItem,
    leftValue,
    rightValue,
}: {
    ctx: CrdtSchemaContext;
    schema: Schema;
    id: string;
    leftItem: ArrayItemMeta;
    rightItem: ArrayItemMeta;
    leftValue: JsonValue | undefined;
    rightValue: JsonValue | undefined;
}): {item: ArrayItemMeta; value: JsonValue | undefined} {
    if (leftItem.kind === 'deleted' && rightItem.kind === 'deleted') {
        const newest = newerOrTie(rightItem.deleted, leftItem.deleted) ? rightItem : leftItem;
        return {item: deletedItem(newest.deleted, leftItem, rightItem), value: undefined};
    }
    if (leftItem.kind === 'deleted') {
        const item = deletedOrLive(leftItem, rightItem as Extract<ArrayItemMeta, {kind: 'live'}>);
        return {item, value: item.kind === 'live' ? rightValue : undefined};
    }
    if (rightItem.kind === 'deleted') {
        const item = deletedOrLive(rightItem, leftItem);
        return {item, value: item.kind === 'live' ? leftValue : undefined};
    }
    const merged = mergeMeta({
        ctx,
        schema,
        left: leftItem.value,
        right: rightItem.value,
        leftValue,
        rightValue,
    });
    return {
        item: {
            kind: 'live',
            order: structuredClone(newerOrder(leftItem.order, rightItem.order) ?? leftItem.order),
            value: merged.meta,
        },
        value: merged.value,
    };
}

function deletedOrLive(
    deleted: Extract<ArrayItemMeta, {kind: 'deleted'}>,
    live: Extract<ArrayItemMeta, {kind: 'live'}>,
): ArrayItemMeta {
    const liveVersion = versionOf(live.value);
    return !liveVersion || newerOrTie(deleted.deleted, liveVersion)
        ? deletedItem(deleted.deleted, deleted, live)
        : structuredClone({...live, order: newerOrder(live.order, deleted.order) ?? live.order});
}

function deletedItem(deleted: string, left: ArrayItemMeta, right: ArrayItemMeta): ArrayItemMeta {
    const order = newerOrder(left.order, right.order);
    return {kind: 'deleted', deleted, ...(order ? {order: structuredClone(order)} : {})};
}

function mergeTombstone(
    tombstone: Extract<CrdtMeta, {kind: 'tombstone'}>,
    live: CrdtMeta,
    liveValue: JsonValue | undefined,
): MergedNode {
    if (live.kind === 'tombstone') {
        return nodeFromMeta(undefined, newerOrTie(tombstone.deleted, live.deleted) ? cloneMeta(tombstone) : cloneMeta(live));
    }
    const liveVersion = versionOf(live);
    return !liveVersion || newerOrTie(tombstone.deleted, liveVersion)
        ? nodeFromMeta(undefined, cloneMeta(tombstone))
        : nodeFromMeta(undefined, cloneMeta(live), liveValue);
}

function mergeDifferentKinds(
    left: CrdtMeta,
    right: CrdtMeta,
    leftValue: JsonValue | undefined,
    rightValue: JsonValue | undefined,
): MergedNode {
    return newerMeta(right, left, rightValue, leftValue);
}

function newerMeta(
    left: CrdtMeta,
    right: CrdtMeta,
    leftValue?: JsonValue,
    rightValue?: JsonValue,
    ctx?: CrdtSchemaContext,
): MergedNode {
    const leftVersion = versionOf(left);
    const rightVersion = versionOf(right);
    if (!leftVersion) return nodeFromMeta(ctx, cloneMeta(right), rightValue);
    if (!rightVersion) return nodeFromMeta(ctx, cloneMeta(left), leftValue);
    return newerOrTie(leftVersion, rightVersion)
        ? nodeFromMeta(ctx, cloneMeta(left), leftValue)
        : nodeFromMeta(ctx, cloneMeta(right), rightValue);
}

function newerOrTie(left: string, right: string) {
    const compared = compareTimestamps(left, right);
    return compared > 0 || compared === 0;
}

function mergePending(left: readonly PendingUpdate[], right: readonly PendingUpdate[]) {
    const byUpdate = new Map<string, PendingUpdate>();
    for (const entry of [...left, ...right]) {
        byUpdate.set(JSON.stringify(entry.update), structuredClone(entry));
    }
    return [...byUpdate.values()].sort((a, b) =>
        compareTimestamps(a.queuedAt, b.queuedAt) || JSON.stringify(a.update).localeCompare(JSON.stringify(b.update)),
    );
}

function arrayItemValue(
    meta: Extract<CrdtMeta, {kind: 'array'}>,
    value: JsonValue | undefined,
    id: string,
): JsonValue | undefined {
    if (!Array.isArray(value)) return undefined;
    const live = Object.entries(meta.items)
        .filter((entry): entry is [string, Extract<ArrayItemMeta, {kind: 'live'}>] => entry[1].kind === 'live')
        .sort(([aId, a], [bId, b]) => a.order.value.localeCompare(b.order.value) || aId.localeCompare(bId));
    const index = live.findIndex(([itemId]) => itemId === id);
    return index === -1 ? undefined : value[index] as JsonValue | undefined;
}

function nodeFromMeta(
    ctx: CrdtSchemaContext | undefined,
    meta: CrdtMeta,
    previous?: JsonValue | undefined,
): MergedNode {
    return {
        meta,
        value: ctx ? materialize(meta, previous, ctx) : previous,
    };
}

function isRecord(value: unknown): value is Record<string, JsonValue | undefined> {
    return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}
