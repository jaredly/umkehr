import {compareTimestamps} from './clock.js';
import * as hlc from './hlc.js';
import type {ArrayItemMeta, CrdtDocument, CrdtMeta, HlcTimestamp, JsonValue, LeafMeta} from './types.js';

export type VersionVector = Record<string, HlcTimestamp>;

export function documentVersionVector(document: CrdtDocument<unknown>): VersionVector {
    const vector: VersionVector = {};
    visitMeta(document.meta, document.state as JsonValue | undefined, document, (timestamp) => {
        advanceTimestamp(vector, timestamp);
    });
    for (const pending of document.pending) {
        timestampsForUpdateLike(pending.update).forEach((timestamp) => advanceTimestamp(vector, timestamp));
        advanceTimestamp(vector, pending.queuedAt);
    }
    return vector;
}

export function mergeVectors(left: VersionVector, right: VersionVector): VersionVector {
    const next = {...left};
    for (const timestamp of Object.values(right)) advanceTimestamp(next, timestamp);
    return next;
}

export function vectorDominates(left: VersionVector, right: VersionVector): boolean {
    return Object.entries(right).every(([actor, timestamp]) => {
        const current = left[actor];
        return current !== undefined && compareTimestamps(current, timestamp) >= 0;
    });
}

export function advanceTimestamp(vector: VersionVector, timestamp: HlcTimestamp) {
    const actor = actorForTimestamp(timestamp);
    if (!actor) return;
    const current = vector[actor];
    if (!current || compareTimestamps(timestamp, current) > 0) vector[actor] = timestamp;
}

export function actorForTimestamp(timestamp: HlcTimestamp): string | null {
    return hlc.tryUnpack(timestamp)?.node ?? null;
}

function visitMeta(
    meta: CrdtMeta,
    value: JsonValue | undefined,
    document: CrdtDocument<unknown>,
    visit: (timestamp: HlcTimestamp) => void,
) {
    switch (meta.kind) {
        case 'primitive':
            visit(meta.ts);
            return;
        case 'tombstone':
            visit(meta.deleted);
            return;
        case 'object':
            visit(meta.created);
            for (const [key, child] of Object.entries(meta.fields)) {
                visitMeta(child, isRecord(value) ? value[key] : undefined, document, visit);
            }
            return;
        case 'record':
            visit(meta.created);
            for (const [key, child] of Object.entries(meta.entries)) {
                visitMeta(child, isRecord(value) ? value[key] : undefined, document, visit);
            }
            return;
        case 'array':
            visit(meta.created);
            for (const [id, item] of Object.entries(meta.items)) {
                visitArrayItem(item, arrayItemValue(meta, value, id), document, visit);
            }
            return;
        case 'tagged':
            visit(meta.created);
            visit(meta.tagTs);
            for (const [key, child] of Object.entries(meta.fields)) {
                visitMeta(child, isRecord(value) ? value[key] : undefined, document, visit);
            }
            return;
        case 'leaf': {
            visit(meta.created);
            const plugin = document.schema.leafPlugins[meta.plugin];
            if (plugin?.versionTimestamps && plugin.isValue(value)) {
                for (const timestamp of plugin.versionTimestamps({value, meta: meta as LeafMeta})) {
                    visit(timestamp);
                }
            }
        }
    }
}

function visitArrayItem(
    item: ArrayItemMeta,
    value: JsonValue | undefined,
    document: CrdtDocument<unknown>,
    visit: (timestamp: HlcTimestamp) => void,
) {
    if (item.kind === 'deleted') {
        visit(item.deleted);
        if (item.order) visit(item.order.ts);
        return;
    }
    visit(item.order.ts);
    visitMeta(item.value, value, document, visit);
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

function timestampsForUpdateLike(update: {op: string; ts?: HlcTimestamp; orders?: Record<string, {ts: HlcTimestamp}>}) {
    if (update.op === 'setOrder') return Object.values(update.orders ?? {}).map((order) => order.ts);
    return update.ts ? [update.ts] : [];
}

function isRecord(value: unknown): value is Record<string, JsonValue | undefined> {
    return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}
