import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {testServerCrypto} from './test-support/crypto';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {AccessService} from './access';
import {closeDatabase, openDatabase} from './test-support/nodeSqlite';
import {applyMigrations, loadMigrations} from './migrations';
import {ServerStore} from './store';
import {createSyncRuntime, type SyncClientData} from './sync';

let database: ReturnType<typeof openDatabase>;
let path: string;
let access: AccessService;
let store: ServerStore;
let sync: ReturnType<typeof createSyncRuntime>;

beforeEach(async () => {
    path = join(tmpdir(), `umkehr-sync-${crypto.randomUUID()}.sqlite`);
    database = openDatabase(path);
    applyMigrations(database, await loadMigrations());
    insertUser('admin');
    insertUser('reader');
    insertUser('writer');
    access = new AccessService(database, {crypto: testServerCrypto});
    store = new ServerStore(database, {crypto: testServerCrypto});
    sync = createSyncRuntime(store, access, 600, () => true, testServerCrypto);
    access.createDocument({
        creatorUserId: 'admin',
        docId: 'note',
        title: 'Note',
        appId: 'authenticated-notes',
        schemaVersion: 1,
        schemaFingerprint: 'notes-v1',
        schemaFingerprintHash: 'notes-v1',
        public: true,
    });
    store.ensureDocument('note', 'authenticated-notes', 1, 'notes-v1', 'notes-v1');
    access.setGrant('admin', 'reader', 'note', 'read');
    access.setGrant('admin', 'writer', 'note', 'write');
});

afterEach(() => {
    closeDatabase(database);
    for (const suffix of ['', '-wal', '-shm']) {
        try {
            unlinkSync(`${path}${suffix}`);
        } catch {
            // SQLite may not create every sidecar file.
        }
    }
});

describe('authenticated sync authorization', () => {
    it('rejects anonymous sync messages even for a public document', () => {
        const socket = fakeSocket(sync.clientData({docId: 'note'}));
        open(socket);
        message(socket, base('hello', 'public', 'note', {appId: 'authenticated-notes', schemaVersion: 1, schemaFingerprint: 'notes-v1', schemaFingerprintHash: 'notes-v1'}));
        message(socket, base('presenceHello', 'public', 'note', {branchId: 'main', nickname: 'Claimed', color: '#407e55'}));

        expect(socket.messages.some(item => item.kind === 'hello')).toBe(false);
        expect(socket.messages.some(item => item.kind === 'presenceSnapshot')).toBe(false);
        expect(lastMessage(socket).message).toContain('Authentication is required');
    });

    it('rejects reader updates without appending an event', () => {
        const actor = crypto.randomUUID();
        const socket = fakeSocket(sync.clientData({docId: 'note', actor, userId: 'reader', displayName: 'Reader'}));
        open(socket);
        const timestamp = hlc(actor);
        message(socket, base('clientUpdate', 'reader', 'note', {
            actor,
            appId: 'authenticated-notes',
            branchId: 'main',
            schemaVersion: 1,
            schemaFingerprint: 'notes-v1',
            schemaFingerprintHash: 'notes-v1',
            hlcTimestamp: timestamp,
            update: {op: 'set', path: [], value: 'forged', ts: timestamp},
        }));

        expect(store.listEventsAfter('note', 'main', 0)).toEqual([]);
        expect(lastMessage(socket).message).toContain('write access is required');
    });

    it('rejects a message claiming another authenticated user', () => {
        const actor = crypto.randomUUID();
        const socket = fakeSocket(sync.clientData({docId: 'note', actor, userId: 'writer', displayName: 'Writer'}));
        open(socket);
        message(socket, base('hello', 'admin', 'note', {actor, appId: 'authenticated-notes', schemaVersion: 1, schemaFingerprint: 'notes-v1', schemaFingerprintHash: 'notes-v1'}));

        expect(lastMessage(socket).message).toContain('does not match the authenticated session');
    });

    it('does not let a client update create an unknown document', () => {
        const actor = crypto.randomUUID();
        const socket = fakeSocket(sync.clientData({docId: 'unknown', actor, userId: 'writer'}));
        open(socket);
        const timestamp = hlc(actor);
        message(socket, base('clientUpdate', 'writer', 'unknown', {
            actor,
            appId: 'authenticated-notes',
            branchId: 'main',
            schemaVersion: 1,
            schemaFingerprint: 'notes-v1',
            schemaFingerprintHash: 'notes-v1',
            hlcTimestamp: timestamp,
            update: {op: 'set', path: [], value: 'forged', ts: timestamp},
        }));

        expect(store.getDocument('unknown')).toBeNull();
    });

    it('closes an active socket immediately after read access is revoked', () => {
        const socket = fakeSocket(sync.clientData({docId: 'note', userId: 'reader'}));
        open(socket);
        access.removeGrant('admin', 'reader', 'note');
        access.setPublic('admin', 'note', false);

        sync.revalidateDocument('note');

        expect(socket.closed).toEqual({code: 1008, reason: 'Document access was revoked.'});
    });

    it('closes an authenticated socket when its server session is revoked', () => {
        let sessionActive = true;
        sync = createSyncRuntime(store, access, 600, () => sessionActive, testServerCrypto);
        const socket = fakeSocket(sync.clientData({
            docId: 'note',
            userId: 'writer',
            authSessionId: 'session-id',
            sessionExpiresAt: new Date(Date.now() + 60_000),
        }));
        open(socket);
        sessionActive = false;

        sync.revalidateSessions();

        expect(socket.closed).toEqual({code: 1008, reason: 'Session expired or was revoked.'});
    });
});

type FakeSocket = {
    data: SyncClientData;
    messages: Array<Record<string, unknown>>;
    closed?: {code?: number; reason?: string};
    send(value: string): void;
    close(code?: number, reason?: string): void;
};

function fakeSocket(data: SyncClientData): FakeSocket {
    return {
        data,
        messages: [],
        send(value) {
            this.messages.push(JSON.parse(value));
        },
        close(code, reason) {
            this.closed = {code, reason};
        },
    };
}

function open(socket: FakeSocket) {
    sync.websocket.open?.(socket as never);
}

function message(socket: FakeSocket, value: Record<string, unknown>) {
    sync.websocket.message?.(socket as never, JSON.stringify(value));
}

function base(kind: string, userId: string, docId: string, fields: Record<string, unknown>) {
    return {kind, version: 4, actor: crypto.randomUUID(), userId, docId, ...fields};
}

function lastMessage(socket: FakeSocket) {
    return socket.messages.at(-1) ?? {};
}

function hlc(actor: string) {
    return `${String(Date.now()).padStart(15, '0')}:00000:${actor}`;
}

function insertUser(id: string) {
    const now = new Date().toISOString();
    database
        .query(
            `insert into "user"
                (id, name, email, emailVerified, createdAt, updatedAt, profileComplete)
             values (?, ?, ?, 1, ?, ?, 1)`,
        )
        .run(id, id, `${id}@example.com`, now, now);
}
