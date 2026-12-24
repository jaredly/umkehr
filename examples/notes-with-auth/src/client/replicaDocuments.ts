import {hlc, latestCrdtUpdateTimestamp, type CrdtUpdate} from '@umkehr/crdt';
import {hydrateCrdtLocalHistoryForApp} from '@umkehr/crdt-app';
import {
    createIndexedDbReplicaStore,
    createReplicaController,
    createReplicaEntry,
    storageKey,
    type MetadataCodec,
    type PersistedReplicaEntry,
    type ReplicaController,
    type ServerUpdateEvent,
} from '@umkehr/crdt-server-sync';
import {
    authenticatedNotesApp,
    authenticatedNotesSchemaFingerprint,
    authenticatedNotesSchemaFingerprintHash,
} from '../app/authenticatedNotes';
import * as legacy from './legacyNotesPersistenceMigration';
import type {
    AccessLevel,
    LastAccount,
    LocalDocumentRecord,
    LocalDocumentScope,
    LocalRemoteState,
    LocalServerEvent,
} from './legacyNotesPersistenceMigration';

export type {AccessLevel, LastAccount, LocalDocumentRecord, LocalDocumentScope, LocalRemoteState, LocalServerEvent};

type NoteMetadata = {
    scope: LocalDocumentScope;
    accessLevel: AccessLevel;
    public: boolean;
    downloaded: boolean;
};

const metadataCodec: MetadataCodec<NoteMetadata> = {
    parse(input) {
        if (!isRecord(input) || !isRecord(input.scope) ||
            !['read', 'write', 'admin'].includes(String(input.accessLevel)) ||
            typeof input.public !== 'boolean' || typeof input.downloaded !== 'boolean') return null;
        const scope = input.scope.kind === 'anonymous' ? {kind: 'anonymous'} as const :
            input.scope.kind === 'account' && typeof input.scope.userId === 'string'
                ? {kind: 'account', userId: input.scope.userId} as const : null;
        return scope ? {
            scope,
            accessLevel: input.accessLevel as AccessLevel,
            public: input.public,
            downloaded: input.downloaded,
        } : null;
    },
    serialize: metadata => metadata,
};

export const replicaStore = createIndexedDbReplicaStore<string, NoteMetadata>({
    databaseName: 'umkehr-notes-with-auth-replicas',
    metadata: metadataCodec,
    hydrateEntry(entry) {
        return {
            ...entry,
            replica: {
                ...entry.replica,
                branches: Object.fromEntries(Object.entries(entry.replica.branches).map(([branchId, branch]) => [
                    branchId,
                    {...branch, history: hydrateCrdtLocalHistoryForApp(branch.history, authenticatedNotesApp)},
                ])),
            },
        };
    },
});

const controllers = new Map<string, ReplicaController<string, NoteMetadata>>();
const controllerPromises = new Map<string, Promise<ReplicaController<string, NoteMetadata>>>();
let migrationPromise: Promise<void> | null = null;

export async function requestPersistentStorage() {
    return legacy.requestPersistentStorage();
}

export async function listLocalDocuments(scope?: LocalDocumentScope) {
    await ensureLegacyMigration();
    const entries = await replicaStore.list(scope ? partitionForScope(scope) : undefined);
    return entries.map(recordFromEntry).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export async function loadLocalDocument(docId: string) {
    await ensureLegacyMigration();
    const active = [...controllers.values()].find(controller => controller.getSnapshot().entry.key.docId === docId);
    if (active) return recordFromEntry(active.getSnapshot().entry);
    const entries = await replicaStore.list();
    const entry = entries.find(candidate => candidate.key.docId === docId);
    return entry ? recordFromEntry(entry) : null;
}

export async function createLocalDocument(title: string, scope: LocalDocumentScope = {kind: 'anonymous'}) {
    await ensureLegacyMigration();
    const actorId = crypto.randomUUID();
    const entry = createReplicaEntry<string, NoteMetadata>({
        app: authenticatedNotesApp,
        key: {partition: partitionForScope(scope), docId: `doc-${crypto.randomUUID()}`},
        title: title.trim(),
        actor: actorId,
        metadata: {scope, accessLevel: 'admin', public: false, downloaded: true},
        schemaFingerprint: authenticatedNotesSchemaFingerprint,
        schemaFingerprintHash: authenticatedNotesSchemaFingerprintHash,
    });
    await replicaStore.save(entry);
    return recordFromEntry(entry);
}

export async function createRemoteCache(input: {
    docId: string;
    title: string;
    userId: string;
    accessLevel: AccessLevel;
    public: boolean;
}) {
    await ensureLegacyMigration();
    const key = {partition: `account:${input.userId}`, docId: input.docId};
    const existing = await replicaStore.load(key);
    if (existing) return recordFromEntry(existing);
    const actorId = await legacy.accountActorId(input.userId);
    const entry = createReplicaEntry<string, NoteMetadata>({
        app: authenticatedNotesApp,
        key,
        title: input.title,
        actor: actorId,
        metadata: {
            scope: {kind: 'account', userId: input.userId},
            accessLevel: input.accessLevel,
            public: input.public,
            downloaded: false,
        },
        schemaFingerprint: authenticatedNotesSchemaFingerprint,
        schemaFingerprintHash: authenticatedNotesSchemaFingerprintHash,
        remote: {kind: 'error', capabilities: capabilitiesFor(input.accessLevel)},
    });
    await replicaStore.save(entry);
    return recordFromEntry(entry);
}

export async function saveLocalText(docId: string, text: string) {
    const record = await requiredDocument(docId);
    const controller = await controllerForDocument(record);
    const next = controller.setRootValue(text);
    await controller.whenDurable();
    return recordFromEntry(next);
}

export async function mergeServerEvents(docId: string, events: LocalServerEvent[]) {
    const record = await requiredDocument(docId);
    const controller = await controllerForDocument(record);
    const next = controller.receiveEvents('main', events.map(event => ({...event, recorded: true})));
    await controller.whenDurable();
    return recordFromEntry(next);
}

export async function acknowledgeUpdate(docId: string, timestamp: string, eventIndex: number) {
    const record = await requiredDocument(docId);
    const controller = await controllerForDocument(record);
    const next = controller.acknowledge('main', timestamp, eventIndex);
    await controller.whenDurable();
    return recordFromEntry(next);
}

export async function saveLocalDocument(record: LocalDocumentRecord, previous?: LocalDocumentRecord) {
    await ensureLegacyMigration();
    const entry = entryFromRecord(record);
    if (previous && storageKey(keyForRecord(previous)) !== storageKey(entry.key)) {
        const previousKey = keyForRecord(previous);
        const previousStorageKey = storageKey(previousKey);
        await controllers.get(previousStorageKey)?.whenDurable();
        await replicaStore.move(previousKey, entry);
        controllers.delete(previousStorageKey);
        controllerPromises.delete(previousStorageKey);
        return;
    }
    const controller = controllers.get(storageKey(entry.key));
    if (controller) {
        controller.update(() => entry);
        await controller.whenDurable();
    } else {
        await replicaStore.save(entry);
    }
}

export async function updateLocalDocument(docId: string, update: (record: LocalDocumentRecord) => LocalDocumentRecord) {
    const current = await requiredDocument(docId);
    const next = update(current);
    await saveLocalDocument(next, current);
    return next;
}

export async function deleteAccountDocuments(userId: string) {
    const partitionPrefix = `${encodeURIComponent(`account:${userId}`)}\u0000`;
    for (const [key, controller] of controllers) {
        if (controller.getSnapshot().entry.key.partition === `account:${userId}`) {
            controllers.delete(key);
            controllerPromises.delete(key);
        }
    }
    for (const key of controllerPromises.keys()) {
        if (key.startsWith(partitionPrefix)) controllerPromises.delete(key);
    }
    await replicaStore.deletePartition(`account:${userId}`);
    await legacy.deleteAccountDocuments(userId);
}

export const accountActorId = legacy.accountActorId;
export const saveLastAccount = legacy.saveLastAccount;
export const loadLastAccount = legacy.loadLastAccount;
export const clearLastAccount = legacy.clearLastAccount;

export function subscribeLocalDocuments(listener: () => void) {
    return replicaStore.subscribe(listener);
}

export function provisioningPayload(record: LocalDocumentRecord) {
    return legacy.provisioningPayload(record);
}

export function exportArchive(record: LocalDocumentRecord) {
    return legacy.exportArchive(record);
}

export async function importArchive(input: unknown, replace = false) {
    const record = await legacy.importArchive(input, replace);
    await saveLocalDocument(record);
    return record;
}

export async function controllerForDocument(record: LocalDocumentRecord) {
    await ensureLegacyMigration();
    const key = storageKey(keyForRecord(record));
    const existing = controllers.get(key);
    if (existing) return existing;
    let loading = controllerPromises.get(key);
    if (!loading) {
        loading = (async () => {
            const entry = await replicaStore.load(keyForRecord(record)) ?? entryFromRecord(record);
            const controller = createReplicaController({entry, store: replicaStore});
            controllers.set(key, controller);
            controllerPromises.delete(key);
            return controller;
        })();
        controllerPromises.set(key, loading);
    }
    return loading;
}

export function recordFromEntry(entry: PersistedReplicaEntry<string, NoteMetadata>): LocalDocumentRecord {
    const branch = entry.replica.branches.main;
    if (!branch) throw new Error('Authenticated note replica has no main branch.');
    const updateEvents = branch.events.filter((event): event is ServerUpdateEvent => event.kind === 'update');
    return {
        storageVersion: 1,
        docId: entry.replica.docId,
        title: entry.replica.title ?? entry.replica.docId,
        scope: entry.metadata.scope,
        remoteState: remoteStateFromEntry(entry),
        accessLevel: entry.metadata.accessLevel,
        public: entry.metadata.public,
        downloaded: entry.metadata.downloaded,
        actorId: entry.localIdentity.actor,
        clock: entry.localIdentity.clock,
        history: branch.history,
        serverEvents: updateEvents.filter(event => event.recorded).map(event => ({...event, branchId: 'main'} as LocalServerEvent)),
        pendingUpdates: updateEvents.filter(event => !event.recorded).map(event => event.update),
        lastSeenEventIndex: branch.lastSeenEventIndex,
        provisioningId: entry.remote.provisioningId,
        lastAuthorizedAt: entry.remote.lastAuthorizedAt,
        error: entry.remote.error,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
    };
}

function entryFromRecord(record: LocalDocumentRecord): PersistedReplicaEntry<string, NoteMetadata> {
    const known = new Set(record.serverEvents.map(event => event.hlcTimestamp));
    let nextIndex = Math.max(record.lastSeenEventIndex, ...record.serverEvents.map(event => event.eventIndex), 0) + 1;
    const pending = record.pendingUpdates.flatMap((update): ServerUpdateEvent[] => {
        const timestamp = latestCrdtUpdateTimestamp(update);
        if (!timestamp || known.has(timestamp)) return [];
        known.add(timestamp);
        return [{
            kind: 'update', docId: record.docId, branchId: 'main', eventIndex: nextIndex++,
            origin: hlc.unpack(timestamp).node, hlcTimestamp: timestamp, receivedAt: record.updatedAt,
            update, recorded: false,
        }];
    });
    return {
        storageVersion: 1,
        key: keyForRecord(record),
        replica: {
            docId: record.docId,
            appId: authenticatedNotesApp.id,
            title: record.title,
            storageVersion: 4,
            protocolVersion: 4,
            schemaVersion: authenticatedNotesApp.schemaVersion,
            schemaFingerprint: authenticatedNotesSchemaFingerprint,
            schemaFingerprintHash: authenticatedNotesSchemaFingerprintHash,
            activeBranchId: 'main',
            branches: {main: {
                branchId: 'main', history: record.history, lastSeenEventIndex: record.lastSeenEventIndex,
                undoCheckpointEventIndex: 0,
                events: [...record.serverEvents.map(event => ({...event, recorded: true})), ...pending],
                mirrored: record.downloaded,
            }},
            branchList: [{
                docId: record.docId, branchId: 'main', name: 'main',
                tipEventIndex: record.lastSeenEventIndex, createdAt: record.createdAt, updatedAt: record.updatedAt,
            }],
            artifacts: [],
            updatedAt: record.updatedAt,
        },
        localIdentity: {actor: record.actorId, clock: record.clock},
        remote: {
            kind: remoteKind(record.remoteState),
            capabilities: record.remoteState === 'revoked' || record.scope.kind === 'anonymous'
                ? {read: false, write: false, presence: false, admin: false}
                : capabilitiesFor(record.accessLevel),
            provisioningId: record.provisioningId,
            lastAuthorizedAt: record.lastAuthorizedAt,
            error: record.error,
        },
        metadata: {
            scope: record.scope,
            accessLevel: record.accessLevel,
            public: record.public,
            downloaded: record.downloaded,
        },
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
    };
}

function ensureLegacyMigration() {
    migrationPromise ??= (async () => {
        const records = await legacy.listLocalDocuments();
        for (const record of records) {
            const key = keyForRecord(record);
            if (!await replicaStore.load(key)) await replicaStore.save(entryFromRecord(record));
        }
    })();
    return migrationPromise;
}

function keyForRecord(record: LocalDocumentRecord) {
    return {partition: partitionForScope(record.scope), docId: record.docId};
}

function partitionForScope(scope: LocalDocumentScope) {
    return scope.kind === 'anonymous' ? 'anonymous' : `account:${scope.userId}`;
}

function capabilitiesFor(accessLevel: AccessLevel) {
    return {
        read: true,
        write: accessLevel !== 'read',
        presence: accessLevel !== 'read',
        admin: accessLevel === 'admin',
    };
}

function remoteKind(state: LocalRemoteState): PersistedReplicaEntry<string, NoteMetadata>['remote']['kind'] {
    if (state === 'local-only') return 'local-only';
    if (state === 'provisioning') return 'provisioning';
    if (state === 'revoked') return 'revoked';
    return state === 'synced' ? 'remote' : 'error';
}

function remoteStateFromEntry(entry: PersistedReplicaEntry<string, NoteMetadata>): LocalRemoteState {
    if (entry.remote.kind === 'remote') return 'synced';
    if (entry.remote.kind === 'error') return 'sync-error';
    return entry.remote.kind;
}

async function requiredDocument(docId: string) {
    const record = await loadLocalDocument(docId);
    if (!record) throw new Error('Local document is unavailable.');
    return record;
}

function isRecord(value: unknown): value is Record<string, any> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
