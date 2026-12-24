import {
    applyRemoteHistoryUpdate,
    hlc,
    latestCrdtUpdateTimestamp,
    type CrdtLocalHistory,
    type CrdtUpdate,
} from '@umkehr/crdt';
import {
    cloneSerializableCrdtLocalHistory,
    createInitialCrdtHistory,
    hydrateCrdtLocalHistoryForApp,
    validateSerializableCrdtDocument,
} from '@umkehr/crdt-app';
import {
    authenticatedNotesApp,
    authenticatedNotesSchemaFingerprint,
    authenticatedNotesSchemaFingerprintHash,
} from '../app/authenticatedNotes';

const DB_NAME = 'umkehr-notes-with-auth';
const DB_VERSION = 1;
const DOCUMENTS_STORE = 'documents';
const SETTINGS_STORE = 'settings';
const LAST_ACCOUNT_KEY = 'last-account';
const CHANGE_EVENT = 'umkehr:local-documents-changed';

export type AccessLevel = 'read' | 'write' | 'admin';
export type LocalDocumentScope = {kind: 'anonymous'} | {kind: 'account'; userId: string};
export type LocalRemoteState = 'local-only' | 'provisioning' | 'synced' | 'sync-error' | 'revoked';

export type LocalServerEvent = {
    kind: 'update';
    docId: string;
    branchId: 'main';
    eventIndex: number;
    origin: string;
    hlcTimestamp: string;
    receivedAt: string;
    update: CrdtUpdate;
};

export type LocalDocumentRecord = {
    storageVersion: 1;
    docId: string;
    title: string;
    scope: LocalDocumentScope;
    remoteState: LocalRemoteState;
    accessLevel: AccessLevel;
    public: boolean;
    downloaded: boolean;
    actorId: string;
    clock: hlc.HLC;
    history: CrdtLocalHistory<string>;
    serverEvents: LocalServerEvent[];
    pendingUpdates: CrdtUpdate[];
    lastSeenEventIndex: number;
    provisioningId: string;
    lastAuthorizedAt?: string;
    error?: string;
    createdAt: string;
    updatedAt: string;
};

export type LastAccount = {userId: string; name: string; email: string};

export async function requestPersistentStorage() {
    try {
        return await navigator.storage?.persist?.() ?? false;
    } catch {
        return false;
    }
}

export async function listLocalDocuments(scope?: LocalDocumentScope) {
    const db = await openDatabase();
    const records = await request<unknown[]>(db.transaction(DOCUMENTS_STORE).objectStore(DOCUMENTS_STORE).getAll());
    return records
        .map(parseRecord)
        .filter((record): record is LocalDocumentRecord => record !== null)
        .filter(record => !scope || sameScope(record.scope, scope))
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export async function loadLocalDocument(docId: string) {
    const db = await openDatabase();
    return parseRecord(await request(db.transaction(DOCUMENTS_STORE).objectStore(DOCUMENTS_STORE).get(docId)));
}

export async function createLocalDocument(title: string, scope: LocalDocumentScope = {kind: 'anonymous'}) {
    const actorId = crypto.randomUUID();
    const now = new Date().toISOString();
    const record: LocalDocumentRecord = {
        storageVersion: 1,
        docId: `doc-${crypto.randomUUID()}`,
        title: title.trim(),
        scope,
        remoteState: 'local-only',
        accessLevel: 'admin',
        public: false,
        downloaded: true,
        actorId,
        clock: hlc.init(actorId, Date.now()),
        history: createInitialCrdtHistory(authenticatedNotesApp),
        serverEvents: [],
        pendingUpdates: [],
        lastSeenEventIndex: 0,
        provisioningId: crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
    };
    await saveLocalDocument(record);
    return record;
}

export async function createRemoteCache(input: {
    docId: string;
    title: string;
    userId: string;
    accessLevel: AccessLevel;
    public: boolean;
}) {
    const existing = await loadLocalDocument(input.docId);
    if (existing) return existing;
    const actorId = await accountActorId(input.userId);
    const now = new Date().toISOString();
    const record: LocalDocumentRecord = {
        storageVersion: 1,
        docId: input.docId,
        title: input.title,
        scope: {kind: 'account', userId: input.userId},
        remoteState: 'sync-error',
        accessLevel: input.accessLevel,
        public: input.public,
        downloaded: false,
        actorId,
        clock: hlc.init(actorId, Date.now()),
        history: createInitialCrdtHistory(authenticatedNotesApp),
        serverEvents: [],
        pendingUpdates: [],
        lastSeenEventIndex: 0,
        provisioningId: crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
    };
    await saveLocalDocument(record);
    return record;
}

export async function saveLocalText(docId: string, text: string) {
    const record = await requiredDocument(docId);
    const clock = hlc.inc(record.clock, Date.now());
    const timestamp = hlc.pack(clock);
    const update: CrdtUpdate = {op: 'set', path: [], value: text, ts: timestamp};
    const next = {
        ...record,
        clock,
        history: applyRemoteHistoryUpdate(record.history, update),
        pendingUpdates: [...record.pendingUpdates, update],
        updatedAt: new Date().toISOString(),
    };
    await saveLocalDocument(next);
    return next;
}

export async function mergeServerEvents(docId: string, events: LocalServerEvent[]) {
    const record = await requiredDocument(docId);
    const known = new Set([
        ...record.serverEvents.map(event => event.hlcTimestamp),
        ...record.pendingUpdates.map(update => latestCrdtUpdateTimestamp(update)).filter(Boolean),
    ]);
    let history = record.history;
    let clock = record.clock;
    const additions: LocalServerEvent[] = [];
    for (const event of [...events].sort((a, b) => a.eventIndex - b.eventIndex)) {
        if (!known.has(event.hlcTimestamp)) history = applyRemoteHistoryUpdate(history, event.update);
        known.add(event.hlcTimestamp);
        clock = hlc.recv(clock, hlc.unpack(event.hlcTimestamp), Date.now());
        additions.push(event);
    }
    const byTimestamp = new Map(record.serverEvents.map(event => [event.hlcTimestamp, event]));
    for (const event of additions) byTimestamp.set(event.hlcTimestamp, event);
    const next = {
        ...record,
        history,
        clock,
        serverEvents: [...byTimestamp.values()].sort((a, b) => a.eventIndex - b.eventIndex),
        lastSeenEventIndex: Math.max(record.lastSeenEventIndex, ...events.map(event => event.eventIndex), 0),
        updatedAt: new Date().toISOString(),
    };
    await saveLocalDocument(next);
    return next;
}

export async function acknowledgeUpdate(docId: string, timestamp: string, eventIndex: number) {
    const record = await requiredDocument(docId);
    const update = record.pendingUpdates.find(item => latestCrdtUpdateTimestamp(item) === timestamp);
    if (!update) return record;
    const event: LocalServerEvent = {
        kind: 'update', docId, branchId: 'main', eventIndex,
        origin: record.actorId, hlcTimestamp: timestamp,
        receivedAt: new Date().toISOString(), update,
    };
    const next = {
        ...record,
        serverEvents: [...record.serverEvents.filter(item => item.hlcTimestamp !== timestamp), event]
            .sort((a, b) => a.eventIndex - b.eventIndex),
        pendingUpdates: record.pendingUpdates.filter(item => latestCrdtUpdateTimestamp(item) !== timestamp),
        lastSeenEventIndex: Math.max(record.lastSeenEventIndex, eventIndex),
        remoteState: 'synced' as const,
        error: undefined,
        updatedAt: new Date().toISOString(),
    };
    await saveLocalDocument(next);
    return next;
}

export async function saveLocalDocument(record: LocalDocumentRecord) {
    const db = await openDatabase();
    const serializable = {...record, history: cloneSerializableCrdtLocalHistory(record.history)};
    await transactionDone(putTransaction(db, DOCUMENTS_STORE, serializable, record.docId));
    dispatchChange();
}

export async function updateLocalDocument(docId: string, update: (record: LocalDocumentRecord) => LocalDocumentRecord) {
    const next = update(await requiredDocument(docId));
    await saveLocalDocument(next);
    return next;
}

export async function deleteAccountDocuments(userId: string) {
    const db = await openDatabase();
    const tx = db.transaction([DOCUMENTS_STORE, SETTINGS_STORE], 'readwrite');
    const store = tx.objectStore(DOCUMENTS_STORE);
    const records = await request<unknown[]>(store.getAll());
    for (const input of records) {
        const record = parseRecord(input);
        if (record?.scope.kind === 'account' && record.scope.userId === userId) store.delete(record.docId);
    }
    tx.objectStore(SETTINGS_STORE).delete(`account-actor:${userId}`);
    await transactionDone(tx);
    dispatchChange();
}

export async function accountActorId(userId: string) {
    const key = `account-actor:${userId}`;
    const existing = await getSetting<string>(key);
    if (existing) return existing;
    const actorId = crypto.randomUUID();
    await setSetting(key, actorId);
    return actorId;
}

export async function saveLastAccount(account: LastAccount) {
    await setSetting(LAST_ACCOUNT_KEY, account);
}

export function loadLastAccount() {
    return getSetting<LastAccount>(LAST_ACCOUNT_KEY);
}

export async function clearLastAccount() {
    const db = await openDatabase();
    await transactionDone(deleteTransaction(db, SETTINGS_STORE, LAST_ACCOUNT_KEY));
}

export function subscribeLocalDocuments(listener: () => void) {
    window.addEventListener(CHANGE_EVENT, listener);
    return () => window.removeEventListener(CHANGE_EVENT, listener);
}

export function provisioningPayload(record: LocalDocumentRecord) {
    const events = record.history.updates.map((update, index): LocalServerEvent => {
        const timestamp = latestCrdtUpdateTimestamp(update);
        if (!timestamp) throw new Error('Local note update has no timestamp.');
        return {
            kind: 'update', docId: record.docId, branchId: 'main', eventIndex: index + 1,
            origin: hlc.unpack(timestamp).node, hlcTimestamp: timestamp,
            receivedAt: record.updatedAt, update,
        };
    });
    return {
        provisioningId: record.provisioningId,
        title: record.title,
        actorSessionIds: [...new Set(events.map(event => event.origin).concat(record.actorId))],
        docId: record.docId,
        appId: authenticatedNotesApp.id,
        schemaVersion: authenticatedNotesApp.schemaVersion,
        schemaFingerprint: authenticatedNotesSchemaFingerprint,
        schemaFingerprintHash: authenticatedNotesSchemaFingerprintHash,
        importedAt: record.createdAt,
        importedBy: record.actorId,
        branches: [{
            docId: record.docId, branchId: 'main', name: 'main', tipEventIndex: events.length,
            createdAt: record.createdAt, updatedAt: record.updatedAt,
        }],
        events,
        artifacts: [],
    };
}

export function exportArchive(record: LocalDocumentRecord) {
    return JSON.stringify({format: 'umkehr-notes-document', version: 1, document: {
        ...record, history: cloneSerializableCrdtLocalHistory(record.history),
    }}, null, 2);
}

export async function importArchive(input: unknown, replace = false) {
    if (!isRecord(input) || input.format !== 'umkehr-notes-document' || input.version !== 1) {
        throw new Error('This is not an Umkehr notes document archive.');
    }
    const record = parseRecord(input.document);
    if (!record) throw new Error('The document archive is invalid or incompatible.');
    if (!replace && await loadLocalDocument(record.docId)) throw new Error('A local document with this ID already exists.');
    const imported: LocalDocumentRecord = {
        ...record,
        scope: record.scope,
        remoteState: record.scope.kind === 'anonymous' ? 'local-only' : 'sync-error',
        error: record.scope.kind === 'anonymous' ? undefined : 'Sign in with an authorized account to resume sync.',
        updatedAt: new Date().toISOString(),
    };
    await saveLocalDocument(imported);
    return imported;
}

function parseRecord(input: unknown): LocalDocumentRecord | null {
    if (!isRecord(input) || input.storageVersion !== 1 || typeof input.docId !== 'string' ||
        typeof input.title !== 'string' || !isRecord(input.scope) || typeof input.actorId !== 'string' ||
        !isRecord(input.clock) || !isRecord(input.history) || !Array.isArray(input.history.updates) ||
        !Array.isArray(input.serverEvents) || !Array.isArray(input.pendingUpdates) ||
        typeof input.createdAt !== 'string' || typeof input.updatedAt !== 'string' ||
        typeof input.provisioningId !== 'string') return null;
    const base = validateSerializableCrdtDocument(input.history.base, authenticatedNotesApp);
    const doc = validateSerializableCrdtDocument(input.history.doc, authenticatedNotesApp);
    if (!base || !doc) return null;
    const scope = input.scope.kind === 'anonymous' ? {kind: 'anonymous'} as const :
        input.scope.kind === 'account' && typeof input.scope.userId === 'string'
            ? {kind: 'account', userId: input.scope.userId} as const : null;
    if (!scope) return null;
    return {
        ...(input as unknown as LocalDocumentRecord),
        scope,
        history: hydrateCrdtLocalHistoryForApp({base, doc, updates: input.history.updates as CrdtUpdate[]}, authenticatedNotesApp),
    };
}

async function requiredDocument(docId: string) {
    const record = await loadLocalDocument(docId);
    if (!record) throw new Error('Local document is unavailable.');
    return record;
}

function sameScope(left: LocalDocumentScope, right: LocalDocumentScope) {
    return left.kind === right.kind && (left.kind === 'anonymous' || left.userId === (right as {userId: string}).userId);
}

function dispatchChange() {
    window.dispatchEvent(new window.Event(CHANGE_EVENT));
}

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase() {
    databasePromise ??= new Promise<IDBDatabase>((resolve, reject) => {
        const opening = indexedDB.open(DB_NAME, DB_VERSION);
        opening.onupgradeneeded = () => {
            if (!opening.result.objectStoreNames.contains(DOCUMENTS_STORE)) opening.result.createObjectStore(DOCUMENTS_STORE);
            if (!opening.result.objectStoreNames.contains(SETTINGS_STORE)) opening.result.createObjectStore(SETTINGS_STORE);
        };
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(opening.error ?? new Error('Unable to open local document storage.'));
        opening.onblocked = () => reject(new Error('Local document storage is blocked by another tab.'));
    });
    return databasePromise;
}

function request<T>(value: IDBRequest<T>) {
    return new Promise<T>((resolve, reject) => {
        value.onsuccess = () => resolve(value.result);
        value.onerror = () => reject(value.error ?? new Error('Local storage request failed.'));
    });
}

function transactionDone(tx: IDBTransaction) {
    return new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Local storage transaction failed.'));
        tx.onabort = () => reject(tx.error ?? new Error('Local storage transaction was aborted.'));
    });
}

function putTransaction(db: IDBDatabase, storeName: string, value: unknown, key: IDBValidKey) {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value, key);
    return tx;
}

function deleteTransaction(db: IDBDatabase, storeName: string, key: IDBValidKey) {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    return tx;
}

async function getSetting<T>(key: string) {
    const db = await openDatabase();
    return (await request(db.transaction(SETTINGS_STORE).objectStore(SETTINGS_STORE).get(key))) as T | undefined;
}

async function setSetting(key: string, value: unknown) {
    const db = await openDatabase();
    await transactionDone(putTransaction(db, SETTINGS_STORE, value, key));
}

function isRecord(value: unknown): value is Record<string, any> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
