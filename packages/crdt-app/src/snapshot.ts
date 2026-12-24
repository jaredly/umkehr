import {
    createCrdtSchemaContext,
    createCrdtUpdateValidator,
    type CrdtDocument,
    type CrdtMeta,
    type PendingUpdate,
} from '@umkehr/crdt';
import type {CrdtDocumentConfig} from './document.js';
import {stableStringify} from './schemaFingerprint.js';

type TimestampCheck = (input: unknown) => boolean;

type MetaContext = {isTimestamp: TimestampCheck; leafPluginIds: ReadonlySet<string>};

/**
 * Checks a document produced by `cloneSerializableCrdtDocument`. The result still has no leaf
 * plugins; pass it to `hydrateCrdtDocumentForApp` before using it.
 */
export function validateSerializableCrdtDocument<TState>(
    input: unknown,
    app: CrdtDocumentConfig<TState>,
    {isTimestamp = isString}: {isTimestamp?: TimestampCheck} = {},
): CrdtDocument<TState> | null {
    if (!isRecord(input) || Object.keys(input).sort().join('\0') !== 'meta\0pending\0schema\0state') {
        return null;
    }
    const ctx: MetaContext = {
        isTimestamp,
        leafPluginIds: new Set(app.leafPlugins?.map((plugin) => plugin.id)),
    };
    const state = app.validateState(input.state);
    if (!state.success || !validateMeta(input.meta, ctx)) return null;
    if (!Array.isArray(input.pending) || !input.pending.every(item => validatePending(item, app, isTimestamp))) {
        return null;
    }
    if (!isRecord(input.schema) || input.schema.tagKey !== app.tagKey) return null;
    if (stableStringify(input.schema.root) !== stableStringify(app.schema.schemas[0])) return null;
    if (stableStringify(input.schema.components) !== stableStringify(app.schema.components)) return null;
    if (!isRecord(input.schema.leafPlugins) || Object.keys(input.schema.leafPlugins).length !== 0) {
        return null;
    }
    const requiredLeafPlugins = createCrdtSchemaContext(app.schema, app).requiredLeafPlugins;
    if (stableStringify(input.schema.requiredLeafPlugins) !== stableStringify(requiredLeafPlugins)) {
        return null;
    }
    return {...input, state: state.data} as unknown as CrdtDocument<TState>;
}

function validatePending<TState>(
    input: unknown,
    app: CrdtDocumentConfig<TState>,
    isTimestamp: TimestampCheck,
): input is PendingUpdate {
    if (!isRecord(input)) return false;
    if (!['missing-parent', 'missing-tag-branch', 'future-incarnation'].includes(String(input.reason))) {
        return false;
    }
    if (!input.queuedAt || !isTimestamp(input.queuedAt)) return false;
    return createCrdtUpdateValidator(app.schema, {
        tagKey: app.tagKey,
        leafPlugins: app.leafPlugins,
    }).is(input.update);
}

function validateMeta(input: unknown, ctx: MetaContext): input is CrdtMeta {
    if (!isRecord(input)) return false;
    const {isTimestamp} = ctx;
    switch (input.kind) {
        case 'primitive':
            return isTimestamp(input.ts) && isJsonPrimitive(input.value);
        case 'object':
            return isTimestamp(input.created) && validateMetaMap(input.fields, ctx);
        case 'record':
            return isTimestamp(input.created) && validateMetaMap(input.entries, ctx);
        case 'array':
            return isTimestamp(input.created) && isRecord(input.items) &&
                Object.values(input.items).every((item) => validateArrayItem(item, ctx));
        case 'tagged':
            return isTimestamp(input.created) && isString(input.tagKey) &&
                isString(input.tagValue) && isTimestamp(input.tagTs) &&
                validateMetaMap(input.fields, ctx);
        case 'tombstone':
            return isTimestamp(input.deleted);
        case 'leaf':
            return isString(input.plugin) && ctx.leafPluginIds.has(input.plugin) &&
                isTimestamp(input.created) && input.data !== undefined;
        default:
            return false;
    }
}

function validateArrayItem(input: unknown, ctx: MetaContext) {
    if (!isRecord(input)) return false;
    if (input.kind === 'deleted') {
        // Items deleted by older versions have no order.
        return ctx.isTimestamp(input.deleted) &&
            (input.order === undefined || validateOrder(input.order, ctx));
    }
    return input.kind === 'live' && validateOrder(input.order, ctx) && validateMeta(input.value, ctx);
}

function validateOrder(input: unknown, {isTimestamp}: MetaContext) {
    return isRecord(input) && isString(input.value) && isTimestamp(input.ts);
}

function validateMetaMap(input: unknown, ctx: MetaContext) {
    return isRecord(input) && Object.values(input).every((meta) => validateMeta(meta, ctx));
}

function isString(input: unknown): input is string {
    return typeof input === 'string';
}

function isJsonPrimitive(input: unknown) {
    return input === null || ['string', 'number', 'boolean'].includes(typeof input);
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}
