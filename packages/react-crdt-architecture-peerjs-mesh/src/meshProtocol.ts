import type {EphemeralMessage, Path} from '@umkehr/core';
import {
    createCrdtUpdateValidator,
    hlc,
    type CrdtDocument,
    type CrdtUpdate,
    type LeafCrdtPluginAny,
    type VersionVector,
} from '@umkehr/crdt';
import type {IJsonSchemaCollection, IValidation} from 'typia';
import {
    validateArtifactManifest,
    validateSerializedArtifacts,
    type ArtifactManifestEntry,
    type SerializedArtifact,
} from '@umkehr/crdt-app';
import {
    createArtifactTransferId,
    encodedStringSize,
    MAX_PEER_ARTIFACT_BYTES,
    PEER_ARTIFACT_CHUNK_BYTES,
    PEER_ARTIFACT_INLINE_BYTES,
    MAX_PEER_EPHEMERAL_BYTES,
    PEER_PROTOCOL_VERSION,
    parsePeerArtifactsPayload,
    serializedPeerArtifactsPayload,
    splitStringByEncodedSize,
    validatePeerSnapshot,
} from '@umkehr/peerjs/crdt-protocol';

export type MeshProtocolConfig<TState> = {
    docId: string;
    tagKey: string;
    schema: IJsonSchemaCollection<'3.1', [TState]>;
    leafPlugins?: readonly LeafCrdtPluginAny[];
    validateState(input: unknown): IValidation<TState>;
};

export type MeshPeerInfo = {
    peerId: string;
    actor: string;
};

export type MeshArtifactManifestEntry = ArtifactManifestEntry;

export type RetainedUpdateCoverage = {
    from?: VersionVector;
    through: VersionVector;
};

export type MeshPeerMessage<TState> =
    | {
          kind: 'hello';
          version: 1;
          actor: string;
          docId: string;
      }
    | {
          kind: 'snapshot';
          version: 1;
          actor: string;
          docId: string;
          document: CrdtDocument<TState>;
          artifacts: MeshArtifactManifestEntry[];
          vector?: VersionVector;
      }
    | {
          kind: 'sync-state';
          version: 1;
          actor: string;
          docId: string;
          vector: VersionVector;
          retainedUpdates?: RetainedUpdateCoverage;
          artifacts: MeshArtifactManifestEntry[];
      }
    | {
          kind: 'snapshot-request';
          version: 1;
          actor: string;
          docId: string;
          requestId: string;
          have: VersionVector;
      }
    | {
          kind: 'members';
          version: 1;
          actor: string;
          docId: string;
          peers: MeshPeerInfo[];
      }
    | {
          kind: 'artifact-request';
          version: 1;
          actor: string;
          docId: string;
          requestId: string;
          artifactIds: string[];
      }
    | {
          kind: 'artifact-response';
          version: 1;
          actor: string;
          docId: string;
          requestId: string;
          artifacts: SerializedArtifact[];
      }
    | {
          kind: 'artifact-response-chunk';
          version: 1;
          actor: string;
          docId: string;
          requestId: string;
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
          kind: 'update-request';
          version: 1;
          actor: string;
          docId: string;
          requestId: string;
          have: VersionVector;
      }
    | {
          kind: 'update-response';
          version: 1;
          actor: string;
          docId: string;
          requestId: string;
          updates: CrdtUpdate[];
          vector: VersionVector;
          complete: boolean;
      }
    | {
          kind: 'ephemeral';
          version: 1;
          actor: string;
          docId: string;
          messages: EphemeralMessage<unknown>[];
      };

export function parseMeshPeerMessage<TState>(
    input: unknown,
    config: MeshProtocolConfig<TState>,
): MeshPeerMessage<TState> | null {
    if (!isRecord(input)) return null;
    if (input.version !== PEER_PROTOCOL_VERSION) return null;
    if (input.docId !== config.docId) return null;
    if (typeof input.actor !== 'string' || input.actor.length === 0) return null;

    if (input.kind === 'hello') return input as MeshPeerMessage<TState>;

    if (input.kind === 'snapshot') {
        const document = validatePeerSnapshot(input.document, config);
        if (!document) return null;
        const artifacts = validateSnapshotManifest(input.artifacts);
        if (!artifacts) return null;
        const vector = input.vector === undefined ? undefined : validateVersionVector(input.vector);
        if (input.vector !== undefined && !vector) return null;
        return {...input, document, artifacts, vector} as MeshPeerMessage<TState>;
    }

    if (input.kind === 'sync-state') {
        const vector = validateVersionVector(input.vector);
        if (!vector) return null;
        const artifacts = validateSnapshotManifest(input.artifacts);
        if (!artifacts) return null;
        const retainedUpdates =
            input.retainedUpdates === undefined
                ? undefined
                : validateRetainedUpdateCoverage(input.retainedUpdates);
        if (input.retainedUpdates !== undefined && !retainedUpdates) return null;
        return {...input, vector, artifacts, retainedUpdates} as MeshPeerMessage<TState>;
    }

    if (input.kind === 'snapshot-request') {
        if (typeof input.requestId !== 'string' || input.requestId.length === 0) return null;
        const have = validateVersionVector(input.have);
        if (!have) return null;
        return {...input, have} as MeshPeerMessage<TState>;
    }

    if (input.kind === 'members') {
        const peers = validateMeshPeerInfos(input.peers);
        if (!peers) return null;
        return {...input, peers} as MeshPeerMessage<TState>;
    }

    if (input.kind === 'artifact-request') {
        const artifactIds = validateArtifactIds(input.artifactIds);
        if (!artifactIds) return null;
        if (typeof input.requestId !== 'string' || input.requestId.length === 0) return null;
        return {...input, artifactIds} as MeshPeerMessage<TState>;
    }

    if (input.kind === 'artifact-response') {
        if (typeof input.requestId !== 'string' || input.requestId.length === 0) return null;
        if (encodedSize(input.artifacts) > MAX_PEER_ARTIFACT_BYTES) return null;
        const artifacts = validateSerializedArtifacts(input.artifacts);
        if (!artifacts) return null;
        return {...input, artifacts} as MeshPeerMessage<TState>;
    }

    if (input.kind === 'artifact-response-chunk') {
        if (!validateArtifactResponseChunk(input)) return null;
        return input as MeshPeerMessage<TState>;
    }

    if (input.kind === 'updates') {
        if (typeof input.batchId !== 'string' || input.batchId.length === 0) return null;
        if (!Array.isArray(input.updates) || input.updates.length === 0) return null;
        const validator = createCrdtUpdateValidator<TState>(config.schema, {
            leafPlugins: config.leafPlugins,
        });
        const updates: CrdtUpdate[] = [];
        for (const update of input.updates) {
            const result = validator.validate(update);
            if (!result.success) return null;
            updates.push(result.data);
        }
        return {...input, updates} as MeshPeerMessage<TState>;
    }

    if (input.kind === 'update-request') {
        if (typeof input.requestId !== 'string' || input.requestId.length === 0) return null;
        const have = validateVersionVector(input.have);
        if (!have) return null;
        return {...input, have} as MeshPeerMessage<TState>;
    }

    if (input.kind === 'update-response') {
        if (typeof input.requestId !== 'string' || input.requestId.length === 0) return null;
        if (typeof input.complete !== 'boolean') return null;
        const vector = validateVersionVector(input.vector);
        if (!vector) return null;
        if (!Array.isArray(input.updates)) return null;
        const validator = createCrdtUpdateValidator<TState>(config.schema, {
            leafPlugins: config.leafPlugins,
        });
        const updates: CrdtUpdate[] = [];
        for (const update of input.updates) {
            const result = validator.validate(update);
            if (!result.success) return null;
            updates.push(result.data);
        }
        return {...input, vector, updates} as MeshPeerMessage<TState>;
    }

    if (input.kind === 'ephemeral') {
        if (!Array.isArray(input.messages) || input.messages.length === 0) return null;
        if (encodedSize(input.messages) > MAX_PEER_EPHEMERAL_BYTES) return null;
        const messages: EphemeralMessage<unknown>[] = [];
        for (const message of input.messages) {
            if (!validateEphemeralMessage(message, input.actor)) return null;
            messages.push(message);
        }
        return {...input, messages} as MeshPeerMessage<TState>;
    }

    return null;
}

export function describeInvalidMeshPeerMessage<TState>(
    input: unknown,
    config: MeshProtocolConfig<TState>,
): string {
    if (!isRecord(input)) return `message is not an object (${typeof input})`;
    if (input.version !== PEER_PROTOCOL_VERSION) {
        return `protocol version mismatch: expected ${PEER_PROTOCOL_VERSION}, received ${String(input.version)}`;
    }
    if (input.docId !== config.docId) {
        return `docId mismatch: expected ${config.docId}, received ${String(input.docId)}`;
    }
    if (typeof input.actor !== 'string' || input.actor.length === 0) {
        return `actor is invalid: received ${String(input.actor)}`;
    }
    if (typeof input.kind !== 'string' || input.kind.length === 0) {
        return `kind is invalid: received ${String(input.kind)}`;
    }

    if (input.kind === 'snapshot') {
        const document = validatePeerSnapshot(input.document, config);
        if (!document) return 'snapshot document failed validation';
        if (!validateSnapshotManifest(input.artifacts)) return 'snapshot artifact manifest failed validation';
        if (input.vector !== undefined && !validateVersionVector(input.vector)) return 'snapshot vector failed validation';
        return 'snapshot message failed validation for an unknown reason';
    }

    if (input.kind === 'sync-state') {
        if (!validateVersionVector(input.vector)) return 'sync-state vector failed validation';
        if (!validateSnapshotManifest(input.artifacts)) return 'sync-state artifact manifest failed validation';
        if (input.retainedUpdates !== undefined && !validateRetainedUpdateCoverage(input.retainedUpdates)) {
            return 'sync-state retained update coverage failed validation';
        }
        return 'sync-state message failed validation for an unknown reason';
    }

    if (input.kind === 'snapshot-request') {
        if (typeof input.requestId !== 'string' || input.requestId.length === 0) return 'snapshot-request requestId is invalid';
        if (!validateVersionVector(input.have)) return 'snapshot-request have vector failed validation';
        return 'snapshot-request message failed validation for an unknown reason';
    }

    if (input.kind === 'members') {
        if (!validateMeshPeerInfos(input.peers)) return 'members peer list failed validation';
        return 'members message failed validation for an unknown reason';
    }

    if (input.kind === 'artifact-request') {
        if (typeof input.requestId !== 'string' || input.requestId.length === 0) return 'artifact-request requestId is invalid';
        if (!validateArtifactIds(input.artifactIds)) return 'artifact-request artifactIds failed validation';
        return 'artifact-request message failed validation for an unknown reason';
    }

    if (input.kind === 'artifact-response') {
        if (typeof input.requestId !== 'string' || input.requestId.length === 0) return 'artifact-response requestId is invalid';
        if (encodedSize(input.artifacts) > MAX_PEER_ARTIFACT_BYTES) return 'artifact-response exceeds artifact byte limit';
        if (!validateSerializedArtifacts(input.artifacts)) return 'artifact-response artifacts failed validation';
        return 'artifact-response message failed validation for an unknown reason';
    }

    if (input.kind === 'artifact-response-chunk') {
        if (typeof input.requestId !== 'string' || input.requestId.length === 0) return 'artifact-response-chunk requestId is invalid';
        if (!validateArtifactResponseChunk(input)) return 'artifact-response-chunk failed validation';
        return 'artifact-response-chunk message failed validation for an unknown reason';
    }

    if (input.kind === 'updates') {
        if (typeof input.batchId !== 'string' || input.batchId.length === 0) return 'updates batchId is invalid';
        if (!Array.isArray(input.updates) || input.updates.length === 0) return 'updates list is empty or invalid';
        const validator = createCrdtUpdateValidator<TState>(config.schema, {
            leafPlugins: config.leafPlugins,
        });
        const invalidIndex = input.updates.findIndex((update) => !validator.validate(update).success);
        if (invalidIndex >= 0) return `updates[${invalidIndex}] failed CRDT update validation`;
        return 'updates message failed validation for an unknown reason';
    }

    if (input.kind === 'update-request') {
        if (typeof input.requestId !== 'string' || input.requestId.length === 0) return 'update-request requestId is invalid';
        if (!validateVersionVector(input.have)) return 'update-request have vector failed validation';
        return 'update-request message failed validation for an unknown reason';
    }

    if (input.kind === 'update-response') {
        if (typeof input.requestId !== 'string' || input.requestId.length === 0) return 'update-response requestId is invalid';
        if (typeof input.complete !== 'boolean') return 'update-response complete flag is invalid';
        if (!validateVersionVector(input.vector)) return 'update-response vector failed validation';
        if (!Array.isArray(input.updates)) return 'update-response updates list is invalid';
        const validator = createCrdtUpdateValidator<TState>(config.schema, {
            leafPlugins: config.leafPlugins,
        });
        const invalidIndex = input.updates.findIndex((update) => !validator.validate(update).success);
        if (invalidIndex >= 0) return `update-response updates[${invalidIndex}] failed CRDT update validation`;
        return 'update-response message failed validation for an unknown reason';
    }

    if (input.kind === 'ephemeral') {
        if (!Array.isArray(input.messages) || input.messages.length === 0) return 'ephemeral messages list is empty or invalid';
        if (encodedSize(input.messages) > MAX_PEER_EPHEMERAL_BYTES) return 'ephemeral messages exceed byte limit';
        const invalidIndex = input.messages.findIndex((message) => !validateEphemeralMessage(message, input.actor as string));
        if (invalidIndex >= 0) return `ephemeral messages[${invalidIndex}] failed validation`;
        return 'ephemeral message failed validation for an unknown reason';
    }

    return `unknown message kind: ${input.kind}`;
}

export function summarizeMeshPeerMessage(input: unknown): Record<string, unknown> {
    if (!isRecord(input)) return {type: typeof input};
    return {
        kind: input.kind,
        version: input.version,
        docId: input.docId,
        actor: input.actor,
        requestId: input.requestId,
        transferId: input.transferId,
        chunkIndex: input.index,
        chunkTotal: input.total,
        batchId: input.batchId,
        peerCount: Array.isArray(input.peers) ? input.peers.length : undefined,
        artifactCount: Array.isArray(input.artifacts) ? input.artifacts.length : undefined,
        updateCount: Array.isArray(input.updates) ? input.updates.length : undefined,
        ephemeralCount: Array.isArray(input.messages) ? input.messages.length : undefined,
    };
}

export function meshArtifactResponseMessages<TState>({
    actor,
    docId,
    requestId,
    artifacts,
}: {
    actor: string;
    docId: string;
    requestId: string;
    artifacts: SerializedArtifact[];
}): MeshPeerMessage<TState>[] {
    const payload = serializedPeerArtifactsPayload(artifacts);
    if (encodedStringSize(payload) <= PEER_ARTIFACT_INLINE_BYTES) {
        return [
            {
                kind: 'artifact-response',
                version: PEER_PROTOCOL_VERSION,
                actor,
                docId,
                requestId,
                artifacts,
            } as MeshPeerMessage<TState>,
        ];
    }

    const transferId = createArtifactTransferId(actor);
    const chunks = splitStringByEncodedSize(payload, PEER_ARTIFACT_CHUNK_BYTES);
    return chunks.map((chunk, index) => ({
        kind: 'artifact-response-chunk',
        version: PEER_PROTOCOL_VERSION,
        actor,
        docId,
        requestId,
        transferId,
        index,
        total: chunks.length,
        totalBytes: encodedStringSize(payload),
        payload: chunk,
    } as MeshPeerMessage<TState>));
}

export function parseMeshArtifactResponsePayload(payload: string): SerializedArtifact[] | null {
    return parsePeerArtifactsPayload(payload);
}

export function manifestEntryForSerializedArtifact(
    artifact: SerializedArtifact,
): MeshArtifactManifestEntry {
    return {
        id: artifact.id,
        kind: artifact.kind,
        version: artifact.version,
        fingerprintHash: artifact.fingerprintHash,
    };
}

export function artifactManifestForSerializedArtifacts(
    artifacts: readonly SerializedArtifact[],
): MeshArtifactManifestEntry[] {
    return artifacts.map(manifestEntryForSerializedArtifact);
}

export function missingArtifactIds(
    manifest: readonly MeshArtifactManifestEntry[],
    availableArtifacts: readonly SerializedArtifact[],
): string[] {
    const available = new Map(availableArtifacts.map((artifact) => [artifact.id, artifact]));
    return manifest
        .filter((entry) => {
            const artifact = available.get(entry.id);
            return !artifact || !artifactMatchesManifestEntry(entry, artifact);
        })
        .map((entry) => entry.id);
}

export function validateArtifactsForManifest(
    manifest: readonly MeshArtifactManifestEntry[],
    artifacts: readonly SerializedArtifact[],
): SerializedArtifact[] | null {
    const expected = new Map(manifest.map((entry) => [entry.id, entry]));
    const seen = new Set<string>();
    const result: SerializedArtifact[] = [];
    for (const artifact of artifacts) {
        const entry = expected.get(artifact.id);
        if (!entry || seen.has(artifact.id)) return null;
        if (!artifactMatchesManifestEntry(entry, artifact)) return null;
        seen.add(artifact.id);
        result.push(artifact);
    }
    if (seen.size !== manifest.length) return null;
    return result;
}

export function matchingArtifactsForManifest(
    manifest: readonly MeshArtifactManifestEntry[],
    artifacts: readonly SerializedArtifact[],
): SerializedArtifact[] | null {
    const byId = new Map(artifacts.map((artifact) => [artifact.id, artifact]));
    const result: SerializedArtifact[] = [];
    for (const entry of manifest) {
        const artifact = byId.get(entry.id);
        if (!artifact || !artifactMatchesManifestEntry(entry, artifact)) return null;
        result.push(artifact);
    }
    return result;
}

function validateSnapshotManifest(input: unknown): MeshArtifactManifestEntry[] | null {
    if (!Array.isArray(input)) return null;
    if (input.some((entry) => isRecord(entry) && 'data' in entry)) return null;
    return validateArtifactManifest(input);
}

function validateMeshPeerInfos(input: unknown): MeshPeerInfo[] | null {
    if (!Array.isArray(input)) return null;
    const peers: MeshPeerInfo[] = [];
    for (const item of input) {
        if (!isRecord(item)) return null;
        if (typeof item.peerId !== 'string' || item.peerId.length === 0) return null;
        if (typeof item.actor !== 'string' || item.actor.length === 0) return null;
        peers.push({peerId: item.peerId, actor: item.actor});
    }
    return peers;
}

function validateArtifactIds(input: unknown): string[] | null {
    if (!Array.isArray(input) || input.length === 0) return null;
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const item of input) {
        if (typeof item !== 'string' || item.length === 0 || seen.has(item)) return null;
        seen.add(item);
        ids.push(item);
    }
    return ids;
}

function validateArtifactResponseChunk(input: Record<string, unknown>) {
    if (typeof input.requestId !== 'string' || input.requestId.length === 0) return false;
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

function validateVersionVector(input: unknown): VersionVector | null {
    if (!isRecord(input)) return null;
    const vector: VersionVector = {};
    for (const [actor, timestamp] of Object.entries(input)) {
        if (typeof timestamp !== 'string') return null;
        if (actor.length === 0) return null;
        const unpacked = hlc.tryUnpack(timestamp);
        if (!unpacked || unpacked.node !== actor) return null;
        vector[actor] = timestamp;
    }
    return vector;
}

function validateRetainedUpdateCoverage(input: unknown): RetainedUpdateCoverage | null {
    if (!isRecord(input)) return null;
    const through = validateVersionVector(input.through);
    if (!through) return null;
    const from = input.from === undefined ? undefined : validateVersionVector(input.from);
    if (input.from !== undefined && !from) return null;
    return from ? {from, through} : {through};
}

function artifactMatchesManifestEntry(
    entry: MeshArtifactManifestEntry,
    artifact: SerializedArtifact,
) {
    return (
        artifact.id === entry.id &&
        artifact.kind === entry.kind &&
        artifact.version === entry.version &&
        artifact.fingerprintHash === entry.fingerprintHash
    );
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
    return new TextEncoder().encode(JSON.stringify(input)).byteLength;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
