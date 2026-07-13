import type {IJsonSchemaCollection, IValidation} from 'typia';
import type {EphemeralMessage, Path} from '@umkehr/core';
import {
    createCrdtUpdateValidator,
    type CrdtDocument,
    type CrdtMeta,
    type CrdtUpdate,
    type LeafCrdtPluginAny,
    type PendingUpdate,
} from '@umkehr/crdt';
import type {PeerRole} from './types';
import {validateSerializedArtifacts, type SerializedArtifact} from '../artifacts';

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

export type PeerMessage<TState> =
    | {
          kind: 'hello';
          version: 1;
          actor: string;
          docId: string;
          role: PeerRole;
      }
    | {
          kind: 'snapshot';
          version: 1;
          actor: string;
          docId: string;
          document: CrdtDocument<TState>;
          artifacts?: SerializedArtifact[];
      }
    | {
          kind: 'artifact-chunk';
          version: 1;
          actor: string;
          docId: string;
          transferId: string;
          index: number;
          total: number;
          totalBytes: number;
          payload: string;
      }
    | {
          kind: 'updates';
          version: 1;
          actor: string;
          docId: string;
          batchId: string;
          updates: CrdtUpdate[];
      }
    | {
          kind: 'ephemeral';
          version: 1;
          actor: string;
          docId: string;
          messages: EphemeralMessage<unknown>[];
      };

export function parsePeerMessage<TState>(
    input: unknown,
    config: PeerProtocolConfig<TState>,
): PeerMessage<TState> | null {
    if (!isRecord(input)) return null;
    if (input.version !== PEER_PROTOCOL_VERSION) return null;
    if (input.docId !== config.docId) return null;
    if (typeof input.actor !== 'string' || input.actor.length === 0) return null;

    if (input.kind === 'hello') {
        if (input.role !== 'host' && input.role !== 'client') return null;
        return input as PeerMessage<TState>;
    }

    if (input.kind === 'snapshot') {
        const document = validatePeerSnapshot(input.document, config);
        if (!document) return null;
        const artifacts = validatePeerArtifacts(input.artifacts);
        if (!artifacts) return null;
        return {...input, document, artifacts} as PeerMessage<TState>;
    }

    if (input.kind === 'artifact-chunk') {
        if (!validateArtifactChunk(input)) return null;
        return input as PeerMessage<TState>;
    }

    if (input.kind === 'updates') {
        if (typeof input.batchId !== 'string' || input.batchId.length === 0) return null;
        if (!Array.isArray(input.updates) || input.updates.length === 0) return null;
        const updateValidator = createCrdtUpdateValidator<TState>(config.schema, {
            leafPlugins: config.leafPlugins,
        });
        const updates: CrdtUpdate[] = [];
        for (const update of input.updates) {
            const result = updateValidator.validate(update);
            if (!result.success) return null;
            updates.push(result.data);
        }
        return {...input, updates} as PeerMessage<TState>;
    }

    if (input.kind === 'ephemeral') {
        if (!Array.isArray(input.messages) || input.messages.length === 0) return null;
        if (encodedSize(input.messages) > MAX_PEER_EPHEMERAL_BYTES) return null;
        const messages: EphemeralMessage<unknown>[] = [];
        for (const message of input.messages) {
            if (!validateEphemeralMessage(message, input.actor)) return null;
            messages.push(message);
        }
        return {...input, messages} as PeerMessage<TState>;
    }

    return null;
}

function validatePeerArtifacts(input: unknown): SerializedArtifact[] | undefined | null {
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

export function peerArtifactChunks<TState>({
    actor,
    docId,
    artifacts,
}: {
    actor: string;
    docId: string;
    artifacts: SerializedArtifact[];
}): PeerMessage<TState>[] {
    const payload = serializedPeerArtifactsPayload(artifacts);
    if (encodedStringSize(payload) <= PEER_ARTIFACT_INLINE_BYTES) return [];
    const transferId = createArtifactTransferId(actor);
    const chunks = splitStringByEncodedSize(payload, PEER_ARTIFACT_CHUNK_BYTES);
    return chunks.map((chunk, index) => ({
        kind: 'artifact-chunk',
        version: PEER_PROTOCOL_VERSION,
        actor,
        docId,
        transferId,
        index,
        total: chunks.length,
        totalBytes: encodedStringSize(payload),
        payload: chunk,
    }));
}

export function artifactsFitPeerInline(artifacts: SerializedArtifact[]) {
    return encodedSize(artifacts) <= PEER_ARTIFACT_INLINE_BYTES;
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

function validatePendingUpdate<TState>(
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

function validateCrdtMeta(input: unknown): input is CrdtMeta {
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

function validateArrayItemMeta(input: unknown) {
    return (
        isRecord(input) &&
        isRecord(input.order) &&
        typeof input.order.value === 'string' &&
        typeof input.order.ts === 'string' &&
        validateCrdtMeta(input.value)
    );
}

function validateMetaRecord(input: unknown) {
    return isRecord(input) && Object.values(input).every(validateCrdtMeta);
}

function validateSchemaContext<TState>(input: unknown, config: PeerProtocolConfig<TState>) {
    if (!isRecord(input)) return false;
    if (input.tagKey !== config.tagKey) return false;
    return (
        stableStringify(input.root) === stableStringify(config.schema.schemas[0]) &&
        stableStringify(input.components) === stableStringify(config.schema.components)
    );
}

function hasOnlyDocumentKeys(input: Record<string, unknown>) {
    const keys = Object.keys(input).sort();
    return keys.join('\0') === ['meta', 'pending', 'schema', 'state'].join('\0');
}

function isJsonPrimitive(input: unknown) {
    return input === null || ['string', 'number', 'boolean'].includes(typeof input);
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateArtifactChunk(input: Record<string, unknown>) {
    if (typeof input.transferId !== 'string' || input.transferId.length === 0) return false;
    if (!isSafeInteger(input.index) || !isSafeInteger(input.total) || !isSafeInteger(input.totalBytes)) {
        return false;
    }
    if (input.total <= 0 || input.total > Math.ceil(MAX_PEER_ARTIFACT_BYTES / PEER_ARTIFACT_CHUNK_BYTES)) {
        return false;
    }
    if (input.index < 0 || input.index >= input.total) return false;
    if (input.totalBytes <= 0 || input.totalBytes > MAX_PEER_ARTIFACT_BYTES) return false;
    if (typeof input.payload !== 'string' || input.payload.length === 0) return false;
    if (encodedStringSize(input.payload) > PEER_ARTIFACT_CHUNK_BYTES) return false;
    return true;
}

function isSafeInteger(input: unknown): input is number {
    return Number.isSafeInteger(input);
}

function validateEphemeralMessage(
    input: unknown,
    actor: string,
): input is EphemeralMessage<unknown> {
    if (!isRecord(input)) return false;
    if (typeof input.kind !== 'string' || input.kind.length === 0) return false;
    if (typeof input.id !== 'string' || input.id.length === 0) return false;
    if (input.actor !== actor) return false;
    if ('path' in input && !validatePath(input.path)) return false;
    if (!('data' in input)) return false;
    if ('clear' in input && typeof input.clear !== 'boolean') return false;
    if ('expiresAt' in input && typeof input.expiresAt !== 'string') return false;
    return true;
}

function validatePath(input: unknown): input is Path {
    return (
        Array.isArray(input) &&
        input.every(
            (segment) =>
                isRecord(segment) &&
                ((segment.type === 'key' &&
                    (typeof segment.key === 'string' || typeof segment.key === 'number')) ||
                    (segment.type === 'tag' &&
                        typeof segment.key === 'string' &&
                        typeof segment.value === 'string')),
        )
    );
}

function encodedSize(input: unknown) {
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

function stableStringify(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    if (!isRecord(value)) return JSON.stringify(value);
    return `{${Object.keys(value)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
        .join(',')}}`;
}
