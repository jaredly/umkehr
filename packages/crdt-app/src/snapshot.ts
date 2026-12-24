import {
    createCrdtUpdateValidator,
    type CrdtDocument,
    type CrdtMeta,
    type PendingUpdate,
} from '@umkehr/crdt';
import {createInitialCrdtHistory, type CrdtAppDefinition} from './document.js';
import {stableStringify} from './schemaFingerprint.js';

export function validateSerializableCrdtDocument<TState>(
    input: unknown,
    app: CrdtAppDefinition<TState>,
): CrdtDocument<TState> | null {
    if (!isRecord(input) || Object.keys(input).sort().join('\0') !== 'meta\0pending\0schema\0state') {
        return null;
    }
    const state = app.validateState(input.state);
    if (!state.success || !validateMeta(input.meta)) return null;
    if (!Array.isArray(input.pending) || !input.pending.every(item => validatePending(item, app))) {
        return null;
    }
    if (!isRecord(input.schema) || input.schema.tagKey !== app.tagKey) return null;
    if (stableStringify(input.schema.root) !== stableStringify(app.schema.schemas[0])) return null;
    if (stableStringify(input.schema.components) !== stableStringify(app.schema.components)) return null;
    if (!isRecord(input.schema.leafPlugins) || Object.keys(input.schema.leafPlugins).length !== 0) {
        return null;
    }
    const requiredLeafPlugins = createInitialCrdtHistory(app).doc.schema.requiredLeafPlugins;
    if (stableStringify(input.schema.requiredLeafPlugins) !== stableStringify(requiredLeafPlugins)) {
        return null;
    }
    return {...input, state: state.data} as unknown as CrdtDocument<TState>;
}

function validatePending<TState>(input: unknown, app: CrdtAppDefinition<TState>): input is PendingUpdate {
    if (!isRecord(input)) return false;
    if (!['missing-parent', 'missing-tag-branch', 'future-incarnation'].includes(String(input.reason))) {
        return false;
    }
    if (typeof input.queuedAt !== 'string' || !input.queuedAt) return false;
    return createCrdtUpdateValidator(app.schema, {leafPlugins: app.leafPlugins}).is(input.update);
}

function validateMeta(input: unknown): input is CrdtMeta {
    if (!isRecord(input)) return false;
    switch (input.kind) {
        case 'primitive':
            return typeof input.ts === 'string' && isJsonPrimitive(input.value);
        case 'object':
            return typeof input.created === 'string' && validateMetaMap(input.fields);
        case 'record':
            return typeof input.created === 'string' && validateMetaMap(input.entries);
        case 'array':
            return typeof input.created === 'string' && isRecord(input.items) &&
                Object.values(input.items).every(validateArrayItem);
        case 'tagged':
            return typeof input.created === 'string' && typeof input.tagKey === 'string' &&
                typeof input.tagValue === 'string' && typeof input.tagTs === 'string' &&
                validateMetaMap(input.fields);
        case 'tombstone':
            return typeof input.deleted === 'string';
        case 'leaf':
            return typeof input.plugin === 'string' && typeof input.created === 'string' &&
                input.data !== undefined;
        default:
            return false;
    }
}

function validateArrayItem(input: unknown) {
    if (!isRecord(input)) return false;
    if (input.kind === 'deleted') return typeof input.deleted === 'string';
    return input.kind === 'live' && isRecord(input.order) &&
        typeof input.order.value === 'string' && typeof input.order.ts === 'string' &&
        validateMeta(input.value);
}

function validateMetaMap(input: unknown) {
    return isRecord(input) && Object.values(input).every(validateMeta);
}

function isJsonPrimitive(input: unknown) {
    return input === null || ['string', 'number', 'boolean'].includes(typeof input);
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}
