import {
    latestCrdtUpdateTimestamp,
    type CrdtDocument,
    type CrdtUpdate,
    type VersionVector,
} from '@umkehr/crdt';
import type {ArtifactManifestEntry} from '@umkehr/crdt-app';

export const PERSISTED_CRDT_PROTOCOL_VERSION = 1;
export const MAX_PERSISTED_MESSAGE_BYTES = 1_048_576;
export const MAX_PERSISTED_UPDATE_BYTES = 262_144;
export const MAX_PERSISTED_EPHEMERAL_BYTES = 16_384;
export const MAX_PERSISTED_BATCH_UPDATES = 128;

export type PersistedCrdtErrorCode =
    | 'unauthorized'
    | 'invite-revoked'
    | 'game-deleted'
    | 'game-not-ready'
    | 'incompatible-schema'
    | 'invalid-message'
    | 'invalid-update'
    | 'message-too-large'
    | 'overloaded';

export type PersistedCrdtMessage<TState = unknown> =
    | PersistedHelloMessage
    | PersistedSnapshotMessage<TState>
    | PersistedSnapshotStartMessage
    | PersistedSnapshotChunkMessage
    | PersistedSnapshotEndMessage
    | PersistedUpdateBatchMessage
    | PersistedAckMessage
    | PersistedResyncMessage
    | PersistedArtifactManifestMessage
    | PersistedEphemeralMessage
    | PersistedErrorMessage;

export type PersistedHelloMessage = MessageBase<'hello'> & {
    gameId: string;
    actorId: string;
    schemaFingerprintHash: string;
    have: VersionVector;
};

export type PersistedSnapshotMessage<TState> = MessageBase<'snapshot'> & {
    generation: number;
    document: CrdtDocument<TState>;
    through: VersionVector;
};

export type PersistedSnapshotStartMessage = MessageBase<'snapshot-start'> & {
    generation: number;
    chunks: number;
    through: VersionVector;
};

export type PersistedSnapshotChunkMessage = MessageBase<'snapshot-chunk'> & {
    generation: number;
    index: number;
    data: string;
};

export type PersistedSnapshotEndMessage = MessageBase<'snapshot-end'> & {
    generation: number;
};

export type PersistedUpdateEnvelope = {
    id: string;
    update: CrdtUpdate;
};

export type PersistedUpdateBatchMessage = MessageBase<'updates'> & {
    updates: PersistedUpdateEnvelope[];
    through?: VersionVector;
};

export type PersistedAckMessage = MessageBase<'ack'> & {
    updateIds: string[];
    through: VersionVector;
};

export type PersistedResyncMessage = MessageBase<'resync'> & {
    have: VersionVector;
};

export type PersistedArtifactManifestMessage = MessageBase<'artifacts'> & {
    artifacts: ArtifactManifestEntry[];
};

export type PersistedEphemeralMessage = MessageBase<'ephemeral'> & {
    actorId: string;
    data: unknown;
};

export type PersistedErrorMessage = MessageBase<'error'> & {
    code: PersistedCrdtErrorCode;
    message: string;
};

type MessageBase<TType extends string> = {
    version: typeof PERSISTED_CRDT_PROTOCOL_VERSION;
    type: TType;
};

export type ParsedPersistedCrdtMessage =
    | {success: true; message: PersistedCrdtMessage}
    | {success: false; code: 'invalid-message' | 'message-too-large'; reason: string};

export function parsePersistedCrdtMessage(input: string | ArrayBuffer): ParsedPersistedCrdtMessage {
    const text = typeof input === 'string' ? input : new TextDecoder().decode(input);
    if (encodedStringSize(text) > MAX_PERSISTED_MESSAGE_BYTES) {
        return {
            success: false,
            code: 'message-too-large',
            reason: 'Message exceeds the byte limit.',
        };
    }
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        return {success: false, code: 'invalid-message', reason: 'Message is not valid JSON.'};
    }
    const reason = validateMessage(value);
    return reason
        ? {success: false, code: 'invalid-message', reason}
        : {success: true, message: value as PersistedCrdtMessage};
}

export function serializePersistedCrdtMessage(message: PersistedCrdtMessage): string {
    const reason = validateMessage(message);
    if (reason) throw new Error(reason);
    const serialized = JSON.stringify(message);
    if (encodedStringSize(serialized) > MAX_PERSISTED_MESSAGE_BYTES) {
        throw new Error('Message exceeds the byte limit.');
    }
    return serialized;
}

export function persistedUpdateId(update: CrdtUpdate): string {
    const serialized = stableStringify(update);
    return `${latestCrdtUpdateTimestamp(update) ?? 'untimestamped'}:${fnv1a(serialized)}`;
}

export function validateVersionVector(input: unknown): input is VersionVector {
    return (
        isRecord(input) &&
        Object.entries(input).every(
            ([actor, timestamp]) =>
                actor.length > 0 &&
                actor.length <= 256 &&
                typeof timestamp === 'string' &&
                timestamp.length > 0,
        )
    );
}

function validateMessage(input: unknown): string | null {
    if (!isRecord(input)) return 'Message must be an object.';
    if (input.version !== PERSISTED_CRDT_PROTOCOL_VERSION) return 'Unsupported protocol version.';
    if (typeof input.type !== 'string') return 'Message type is missing.';
    switch (input.type) {
        case 'hello':
            return (
                validateIdentifier(input.gameId, 'gameId') ??
                validateIdentifier(input.actorId, 'actorId') ??
                validateIdentifier(input.schemaFingerprintHash, 'schemaFingerprintHash') ??
                (!validateVersionVector(input.have) ? 'Invalid version vector.' : null)
            );
        case 'snapshot':
            if (!Number.isSafeInteger(input.generation) || Number(input.generation) < 1)
                return 'Invalid snapshot generation.';
            if (!isRecord(input.document)) return 'Invalid snapshot document.';
            return !validateVersionVector(input.through) ? 'Invalid snapshot vector.' : null;
        case 'snapshot-start':
            if (!validGeneration(input.generation)) return 'Invalid snapshot generation.';
            if (
                !Number.isSafeInteger(input.chunks) ||
                Number(input.chunks) < 1 ||
                Number(input.chunks) > 10_000
            )
                return 'Invalid snapshot chunk count.';
            return !validateVersionVector(input.through) ? 'Invalid snapshot vector.' : null;
        case 'snapshot-chunk':
            if (!validGeneration(input.generation)) return 'Invalid snapshot generation.';
            if (
                !Number.isSafeInteger(input.index) ||
                Number(input.index) < 0 ||
                Number(input.index) >= 10_000
            )
                return 'Invalid snapshot chunk index.';
            return typeof input.data !== 'string' ? 'Invalid snapshot chunk data.' : null;
        case 'snapshot-end':
            return !validGeneration(input.generation) ? 'Invalid snapshot generation.' : null;
        case 'updates':
            if (!Array.isArray(input.updates) || input.updates.length > MAX_PERSISTED_BATCH_UPDATES)
                return 'Invalid update batch.';
            if (!input.updates.every(validateUpdateEnvelope)) return 'Invalid update envelope.';
            return input.through !== undefined && !validateVersionVector(input.through)
                ? 'Invalid update vector.'
                : null;
        case 'ack':
            if (!validateIds(input.updateIds)) return 'Invalid acknowledgement IDs.';
            return !validateVersionVector(input.through) ? 'Invalid acknowledgement vector.' : null;
        case 'resync':
            return !validateVersionVector(input.have) ? 'Invalid resync vector.' : null;
        case 'artifacts':
            return !Array.isArray(input.artifacts) ? 'Invalid artifact manifest.' : null;
        case 'ephemeral':
            if (validateIdentifier(input.actorId, 'actorId')) return 'Invalid ephemeral actor.';
            return encodedSize(input.data) > MAX_PERSISTED_EPHEMERAL_BYTES
                ? 'Ephemeral payload exceeds the byte limit.'
                : null;
        case 'error':
            if (!isErrorCode(input.code)) return 'Invalid error code.';
            return typeof input.message !== 'string' || input.message.length > 512
                ? 'Invalid error message.'
                : null;
        default:
            return 'Unknown message type.';
    }
}

function validGeneration(input: unknown) {
    return Number.isSafeInteger(input) && Number(input) >= 1;
}

function validateUpdateEnvelope(input: unknown): input is PersistedUpdateEnvelope {
    return (
        isRecord(input) &&
        validateIdentifier(input.id, 'update id') === null &&
        isRecord(input.update) &&
        encodedSize(input.update) <= MAX_PERSISTED_UPDATE_BYTES
    );
}

function validateIds(input: unknown): input is string[] {
    return (
        Array.isArray(input) &&
        input.length <= MAX_PERSISTED_BATCH_UPDATES &&
        input.every((id) => validateIdentifier(id, 'id') === null)
    );
}

function validateIdentifier(input: unknown, name: string): string | null {
    return typeof input === 'string' && input.length > 0 && input.length <= 512
        ? null
        : `Invalid ${name}.`;
}

function isErrorCode(input: unknown): input is PersistedCrdtErrorCode {
    return typeof input === 'string' && ERROR_CODES.has(input as PersistedCrdtErrorCode);
}

function encodedSize(input: unknown): number {
    return encodedStringSize(JSON.stringify(input));
}

function encodedStringSize(input: string): number {
    return new TextEncoder().encode(input).byteLength;
}

function stableStringify(input: unknown): string {
    if (Array.isArray(input)) return `[${input.map(stableStringify).join(',')}]`;
    if (!isRecord(input)) return JSON.stringify(input);
    return `{${Object.keys(input)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${stableStringify(input[key])}`)
        .join(',')}}`;
}

function fnv1a(input: string): string {
    let hash = 0x811c9dc5;
    for (let index = 0; index < input.length; index++) {
        hash ^= input.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}

const ERROR_CODES = new Set<PersistedCrdtErrorCode>([
    'unauthorized',
    'invite-revoked',
    'game-deleted',
    'game-not-ready',
    'incompatible-schema',
    'invalid-message',
    'invalid-update',
    'message-too-large',
    'overloaded',
]);
