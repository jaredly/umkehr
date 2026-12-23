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
import type {PeerRole} from './types.js';
import {validateSerializedArtifacts, type SerializedArtifact} from '@umkehr/crdt-app';
import {
    createArtifactTransferId,
    encodedSize,
    encodedStringSize,
    isRecord,
    MAX_PEER_ARTIFACT_BYTES,
    MAX_PEER_EPHEMERAL_BYTES,
    parsePeerArtifactsPayload,
    PEER_ARTIFACT_CHUNK_BYTES,
    PEER_ARTIFACT_INLINE_BYTES,
    PEER_PROTOCOL_VERSION,
    serializedPeerArtifactsPayload,
    splitStringByEncodedSize,
    type PeerProtocolConfig,
    validatePeerArtifacts,
    validatePeerSnapshot,
} from '@umkehr/peerjs/crdt-protocol';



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




