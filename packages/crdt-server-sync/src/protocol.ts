import type {CrdtUpdate, HlcTimestamp} from '@umkehr/crdt';
import type {SerializedArtifact} from '@umkehr/crdt-app';
import type {
    ServerBranch,
    ServerBranchEvent,
    ServerDocumentImportUpload,
    ServerMigrationUpload,
    ServerPresenceUser,
} from './types.js';

export const SERVER_PROTOCOL_VERSION = 4 as const;

export type EphemeralMessage<Data> = {
    kind: string;
    id: string;
    actor: string;
    path?: Array<{type: 'key'; key: string | number} | {type: 'tag'; key: string; value: string}>;
    data: Data;
    clear?: boolean;
    expiresAt?: string;
};

type ClientBase = {version: 4; actor: string; userId: string; docId: string};

export type ClientServerMessage =
    | (ClientBase & {kind: 'hello'; appId: string; schemaVersion: number; schemaFingerprint: string; schemaFingerprintHash: string})
    | (ClientBase & {kind: 'branchSubscribe'; appId: string; branchId: string; lastSeenEventIndex: number})
    | (ClientBase & {kind: 'createBranch'; sourceBranchId: string; forkEventIndex: number; branchId?: string; name: string})
    | (ClientBase & {kind: 'renameBranch'; branchId: string; name: string})
    | (ClientBase & {kind: 'mergeBranch'; mergeId: string; targetBranchId: string; sourceBranchId: string; sourceThroughEventIndex: number})
    | (ClientBase & {kind: 'clientUpdate'; appId: string; branchId: string; schemaVersion: number; schemaFingerprint: string; schemaFingerprintHash: string; hlcTimestamp: HlcTimestamp; update: CrdtUpdate})
    | (ClientBase & {kind: 'presenceHello'; nickname: string; branchId: string; color: string})
    | (ClientBase & {kind: 'presenceSelection'; branchId: string; elementId: string | null})
    | (ClientBase & {kind: 'presenceEvent'; branchId: string; event: EphemeralMessage<unknown>})
    | (ClientBase & {kind: 'serverMigrationRequest'; appId?: string; targetSchemaVersion: number; targetSchemaFingerprint: string; targetSchemaFingerprintHash: string})
    | (ClientBase & {kind: 'serverMigrationUpload'} & ServerMigrationUpload)
    | (ClientBase & {kind: 'serverDocumentImport'} & ServerDocumentImportUpload);

export type ServerClientMessage =
    | {kind: 'unknownDocument'; version: 4; docId: string}
    | {kind: 'hello' | 'branchSnapshot'; version: 4; docId: string; branches: ServerBranch[]; artifacts?: SerializedArtifact[]}
    | {kind: 'branchUpdate'; version: 4; docId: string; branch: ServerBranch}
    | {kind: 'branchEvents'; version: 4; docId: string; branchId: string; events: ServerBranchEvent[]}
    | {kind: 'ack'; version: 4; docId: string; branchId?: string; hlcTimestamp?: HlcTimestamp; mergeId?: string; eventIndex?: number; branchIdCreated?: string}
    | {kind: 'error'; version: 4; message: string}
    | {kind: 'presenceSnapshot'; version: 4; docId: string; users: ServerPresenceUser[]}
    | {kind: 'presenceUpdate'; version: 4; docId: string; user: ServerPresenceUser}
    | {kind: 'presenceLeave'; version: 4; docId: string; actor: string; userId: string; sessionId: string; at: string}
    | {kind: 'presenceSelection'; version: 4; docId: string; actor: string; userId: string; sessionId: string; branchId: string; elementId: string | null; at: string}
    | {kind: 'presenceEvent'; version: 4; docId: string; branchId: string; event: EphemeralMessage<unknown>}
    | {kind: 'serverMigrationRequired'; version: 4; docId: string; sourceSchemaVersion: number; sourceSchemaFingerprintHash: string; targetSchemaVersion: number; targetSchemaFingerprintHash: string}
    | {kind: 'waitForMigration'; version: 4; docId: string; ownerActor: string; targetSchemaVersion: number; targetSchemaFingerprintHash: string}
    | {kind: 'clientMigrationRequired' | 'schemaMismatch' | 'serverMigrationComplete'; version: 4; docId: string; schemaVersion: number; schemaFingerprintHash: string}
    | {kind: 'migrationCancelled'; version: 4; docId: string; reason: string}
    | {kind: 'serverMigrationDump'; version: 4; docId: string; appId?: string; sourceSchemaVersion: number; sourceSchemaFingerprint: string; sourceSchemaFingerprintHash: string; targetSchemaVersion: number; targetSchemaFingerprint: string; targetSchemaFingerprintHash: string; branches: ServerBranch[]; events: ServerBranchEvent[]};

export function hasValidMessageEnvelope(input: unknown): input is {kind: string; version: 4} {
    return isRecord(input) && typeof input.kind === 'string' && input.version === SERVER_PROTOCOL_VERSION;
}

export function hasValidClientIdentity(input: {actor?: unknown; userId?: unknown; docId?: unknown}) {
    return typeof input.actor === 'string' && input.actor.trim().length > 0 &&
        typeof input.userId === 'string' && input.userId.length > 0 &&
        typeof input.docId === 'string' && input.docId.length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
