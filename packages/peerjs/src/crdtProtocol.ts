import type {IJsonSchemaCollection, IValidation} from 'typia';
import {createCrdtUpdateValidator, type CrdtDocument, type CrdtMeta, type LeafCrdtPluginAny, type PendingUpdate} from '@umkehr/crdt';
import {validateSerializedArtifacts, type SerializedArtifact} from '@umkehr/crdt-app';

export const PEER_PROTOCOL_VERSION = 1;

export const MAX_PEER_EPHEMERAL_BYTES = 16_384;

export const MAX_PEER_ARTIFACT_BYTES = 32_000_000;

export const PEER_ARTIFACT_INLINE_BYTES = 128_000;

export const PEER_ARTIFACT_CHUNK_BYTES = 64_000;

export type PeerProtocolConfig<TState> = {
    docId: string;
    tagKey: string;
    schema: IJsonSchemaCollection<'3.1', [TState]>;
    leafPlugins?: readonly LeafCrdtPluginAny[];
    validateState(input: unknown): IValidation<TState>;
};

export function validatePeerArtifacts(input: unknown): SerializedArtifact[] | undefined | null {
    if (input === undefined) return undefined;
    if (encodedSize(input) > MAX_PEER_ARTIFACT_BYTES) return null;
    return validateSerializedArtifacts(input);
}

export function serializedPeerArtifactsPayload(artifacts: SerializedArtifact[]) {
    const payload = JSON.stringify(artifacts);
    if (encodedStringSize(payload) > MAX_PEER_ARTIFACT_BYTES) {
        throw new Error('PeerJS artifacts are too large to send.');
    }
    return payload;
}

export function parsePeerArtifactsPayload(payload: string): SerializedArtifact[] | null {
    if (encodedStringSize(payload) > MAX_PEER_ARTIFACT_BYTES) return null;
    try {
        return validateSerializedArtifacts(JSON.parse(payload));
    } catch {
        return null;
    }
}

export function validatePeerSnapshot<TState>(
    input: unknown,
    config: PeerProtocolConfig<TState>,
): CrdtDocument<TState> | null {
    if (!isRecord(input)) return null;
    if (!hasOnlyDocumentKeys(input)) return null;

    const state = config.validateState(input.state);
    if (!state.success) return null;
    if (!validateCrdtMeta(input.meta)) return null;
    if (
        !Array.isArray(input.pending) ||
        !input.pending.every((pending) => validatePendingUpdate(pending, config))
    ) {
        return null;
    }
    if (!validateSchemaContext(input.schema, config)) return null;

    return input as CrdtDocument<TState>;
}

export function validatePendingUpdate<TState>(
    input: unknown,
    config: PeerProtocolConfig<TState>,
): input is PendingUpdate {
    if (!isRecord(input)) return false;
    if (
        input.reason !== 'missing-parent' &&
        input.reason !== 'missing-tag-branch' &&
        input.reason !== 'future-incarnation'
    ) {
        return false;
    }
    if (typeof input.queuedAt !== 'string' || input.queuedAt.length === 0) return false;
    const updateValidator = createCrdtUpdateValidator<TState>(config.schema, {
        leafPlugins: config.leafPlugins,
    });
    return updateValidator.is(input.update);
}

export function validateCrdtMeta(input: unknown): input is CrdtMeta {
    if (!isRecord(input)) return false;
    switch (input.kind) {
        case 'primitive':
            return typeof input.ts === 'string' && isJsonPrimitive(input.value);
        case 'object':
            return typeof input.created === 'string' && validateMetaRecord(input.fields);
        case 'record':
            return typeof input.created === 'string' && validateMetaRecord(input.entries);
        case 'array':
            if (typeof input.created !== 'string' || !isRecord(input.items)) return false;
            return Object.values(input.items).every(validateArrayItemMeta);
        case 'tagged':
            return (
                typeof input.created === 'string' &&
                typeof input.tagKey === 'string' &&
                typeof input.tagValue === 'string' &&
                typeof input.tagTs === 'string' &&
                validateMetaRecord(input.fields)
            );
        case 'tombstone':
            return typeof input.deleted === 'string';
        default:
            return false;
    }
}

export function validateArrayItemMeta(input: unknown) {
    return (
        isRecord(input) &&
        isRecord(input.order) &&
        typeof input.order.value === 'string' &&
        typeof input.order.ts === 'string' &&
        validateCrdtMeta(input.value)
    );
}

export function validateMetaRecord(input: unknown) {
    return isRecord(input) && Object.values(input).every(validateCrdtMeta);
}

export function validateSchemaContext<TState>(input: unknown, config: PeerProtocolConfig<TState>) {
    if (!isRecord(input)) return false;
    if (input.tagKey !== config.tagKey) return false;
    return (
        stableStringify(input.root) === stableStringify(config.schema.schemas[0]) &&
        stableStringify(input.components) === stableStringify(config.schema.components)
    );
}

export function hasOnlyDocumentKeys(input: Record<string, unknown>) {
    const keys = Object.keys(input).sort();
    return keys.join('\0') === ['meta', 'pending', 'schema', 'state'].join('\0');
}

export function isJsonPrimitive(input: unknown) {
    return input === null || ['string', 'number', 'boolean'].includes(typeof input);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function encodedSize(input: unknown) {
    return encodedStringSize(JSON.stringify(input));
}

export function encodedStringSize(input: string) {
    return new TextEncoder().encode(input).byteLength;
}

export function splitStringByEncodedSize(input: string, maxBytes: number) {
    const chunks: string[] = [];
    let start = 0;
    while (start < input.length) {
        let end = Math.min(input.length, start + maxBytes);
        while (end > start && encodedStringSize(input.slice(start, end)) > maxBytes) end--;
        if (end <= start) throw new Error('Could not split PeerJS artifact chunk.');
        chunks.push(input.slice(start, end));
        start = end;
    }
    return chunks;
}

export function createArtifactTransferId(actor: string) {
    const random =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now().toString(36)}:${Math.random().toString(36).slice(2)}`;
    return `${actor}:${random}`;
}

export function stableStringify(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    if (!isRecord(value)) return JSON.stringify(value);
    return `{${Object.keys(value)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
        .join(',')}}`;
}
