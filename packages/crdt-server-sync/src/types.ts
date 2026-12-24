import type {CrdtLocalHistory, CrdtUpdate, HlcTimestamp, hlc} from '@umkehr/crdt';
import type {SerializedArtifact} from '@umkehr/crdt-app';

export type ServerUser = {
    userId: string;
    nickname: string;
};

export type ServerPresenceSession = {
    actor: string;
    userId: string;
    sessionId: string;
    nickname: string;
    color: string;
    online: true;
    lastSeenAt: string;
    branchId?: string;
    selectionElementId?: string;
};

export type ServerPresenceUser = {
    userId: string;
    nickname: string;
    color: string;
    sessions: ServerPresenceSession[];
};

export type ServerBranch = {
    docId: string;
    branchId: string;
    name: string;
    sourceBranchId?: string;
    forkEventIndex?: number;
    tipEventIndex: number;
    createdAt: string;
    updatedAt: string;
    pending?: boolean;
};

export type ServerUpdateEvent = {
    kind: 'update';
    docId: string;
    branchId: string;
    eventIndex: number;
    origin: string;
    hlcTimestamp: HlcTimestamp;
    receivedAt: string;
    update: CrdtUpdate;
    recorded?: boolean;
};

export type ServerMergeEvent = {
    kind: 'merge';
    mergeId: string;
    docId: string;
    branchId: string;
    eventIndex: number;
    sourceBranchId: string;
    sourceThroughEventIndex: number;
    actor: string;
    createdAt: string;
    recorded?: boolean;
};

export type ServerBranchEvent = ServerUpdateEvent | ServerMergeEvent;

export type ServerDocumentSummary = {
    docId: string;
    appId: string;
    schemaVersion: number;
    schemaFingerprint: string;
    schemaFingerprintHash: string;
    title: string;
    sizeLabel: string;
    sizeRank: number;
    createdAt: string;
    lastAccessedAt: string;
    branchCount: number;
    eventCount: number;
    artifacts?: Array<{id: string; kind: string; version: number; fingerprintHash: string}>;
};

export type ServerMigrationDump = {
    docId: string;
    appId?: string;
    sourceSchemaVersion: number;
    sourceSchemaFingerprint: string;
    sourceSchemaFingerprintHash: string;
    targetSchemaVersion: number;
    targetSchemaFingerprint: string;
    targetSchemaFingerprintHash: string;
    branches: ServerBranch[];
    events: ServerBranchEvent[];
    artifacts?: SerializedArtifact[];
};

export type ServerMigrationUpload = {
    docId: string;
    appId?: string;
    sourceSchemaFingerprintHash: string;
    targetSchemaVersion: number;
    targetSchemaFingerprint: string;
    targetSchemaFingerprintHash: string;
    migrationIds: string[];
    migratedAt: string;
    branches: ServerBranch[];
    events: ServerBranchEvent[];
    artifacts?: SerializedArtifact[];
};

export type ServerDocumentImportUpload = {
    appId: string;
    docId: string;
    schemaVersion: number;
    schemaFingerprint: string;
    schemaFingerprintHash: string;
    importedAt: string;
    importedBy: string;
    replace?: boolean;
    branches: ServerBranch[];
    events: ServerBranchEvent[];
    artifacts?: SerializedArtifact[];
};

export type ProvisionDocumentUpload = ServerDocumentImportUpload & {
    provisioningId: string;
    title: string;
    actorSessionIds: string[];
};

export type PersistedServerBranch<TState> = {
    branchId: string;
    sourceBranchId?: string;
    forkEventIndex?: number;
    history: CrdtLocalHistory<TState>;
    lastSeenEventIndex: number;
    undoCheckpointEventIndex: number;
    events: ServerBranchEvent[];
    mirrored: boolean;
};

export type PersistedServerReplica<TState> = {
    docId: string;
    appId: string;
    title?: string;
    storageVersion: 4;
    protocolVersion: 4;
    schemaVersion: number;
    schemaFingerprint: string;
    schemaFingerprintHash: string;
    activeBranchId: string;
    branches: Record<string, PersistedServerBranch<TState>>;
    branchList: ServerBranch[];
    staleMergeReview?: unknown;
    artifacts?: SerializedArtifact[];
    updatedAt: string;
};

export type ServerCapabilities = {
    read: boolean;
    write: boolean;
    presence: boolean;
    admin: boolean;
};

export const noServerCapabilities: ServerCapabilities = {
    read: false,
    write: false,
    presence: false,
    admin: false,
};

export type LocalReplicaKey = {
    partition: string;
    docId: string;
};

export type PersistedReplicaEntry<TState, TMetadata> = {
    storageVersion: 1;
    key: LocalReplicaKey;
    replica: PersistedServerReplica<TState>;
    localIdentity: {
        actor: string;
        clock: hlc.HLC;
    };
    remote: {
        kind: 'local-only' | 'provisioning' | 'remote' | 'error' | 'revoked';
        capabilities: ServerCapabilities;
        provisioningId: string;
        lastAuthorizedAt?: string;
        error?: string;
    };
    metadata: TMetadata;
    createdAt: string;
    updatedAt: string;
};

export type MetadataCodec<TMetadata> = {
    parse(input: unknown): TMetadata | null;
    serialize(metadata: TMetadata): unknown;
};
