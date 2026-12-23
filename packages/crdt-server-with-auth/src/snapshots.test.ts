import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {testServerCrypto} from './test-support/crypto';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {authenticatedNotesApp, authenticatedNotesSchemaFingerprint, authenticatedNotesSchemaFingerprintHash} from './test-support/authenticatedNotes';
import {AccessService} from './access';
import {ServerAppRegistry} from './appRegistry';
import {closeDatabase, openDatabase} from './test-support/nodeSqlite';
import {applyMigrations, loadMigrations} from './migrations';
import {BranchSnapshotService, type PublicBranchSnapshot} from './snapshots';
import {ServerStore} from './store';

let database: ReturnType<typeof openDatabase>;
let path: string;
let access: AccessService;
let store: ServerStore;
let snapshots: BranchSnapshotService;

beforeEach(async () => {
    path = join(tmpdir(), `umkehr-snapshots-${crypto.randomUUID()}.sqlite`);
    database = openDatabase(path);
    applyMigrations(database, await loadMigrations());
    insertUser('admin');
    access = new AccessService(database, {crypto: testServerCrypto});
    store = new ServerStore(database, {crypto: testServerCrypto});
    snapshots = new BranchSnapshotService(
        database,
        store,
        new ServerAppRegistry([authenticatedNotesApp]),
        testServerCrypto,
    );
    store.setSnapshotUpdater(snapshots);
    access.createDocument({
        creatorUserId: 'admin',
        docId: 'note',
        title: 'Note',
        appId: authenticatedNotesApp.id,
        schemaVersion: authenticatedNotesApp.schemaVersion,
        schemaFingerprint: authenticatedNotesSchemaFingerprint,
        schemaFingerprintHash: authenticatedNotesSchemaFingerprintHash,
        public: false,
    });
    store.ensureDocument(
        'note',
        authenticatedNotesApp.id,
        authenticatedNotesApp.schemaVersion,
        authenticatedNotesSchemaFingerprint,
        authenticatedNotesSchemaFingerprintHash,
    );
});

afterEach(() => {
    closeDatabase(database);
    for (const suffix of ['', '-wal', '-shm']) {
        try { unlinkSync(`${path}${suffix}`); } catch {}
    }
});

describe('branch snapshots', () => {
    it('materializes updates and fork ancestry without event payloads', () => {
        const before = read('main');
        expect(before.snapshot.state).toBe('');
        const ts = `${String(Date.now()).padStart(15, '0')}:00000:admin:test`;
        store.appendUpdateEvent({
            docId: 'note',
            branchId: 'main',
            origin: 'admin:test',
            hlcTimestamp: ts,
            update: {op: 'set', path: [], value: 'Published', ts},
        });
        const after = read('main');
        expect(after.snapshot.state).toBe('Published');
        expect(after.branch.throughEventIndex).toBe(1);
        expect(after.revision).not.toBe(before.revision);
        expect(JSON.stringify(after)).not.toContain('branchEvents');

        store.createBranch({docId: 'note', sourceBranchId: 'main', forkEventIndex: 1, name: 'Release'});
        const release = JSON.parse(snapshots.get('note', store.listBranches('note').find(item => item.name === 'Release')!.branchId)!.payloadJson) as PublicBranchSnapshot;
        expect((release.snapshot as {state: string}).state).toBe('Published');
        expect(release.artifacts).toEqual([]);
    });

    it('rolls back an event when snapshot generation fails', () => {
        store.setSnapshotUpdater({
            rebuildBranch() { throw new Error('snapshot failed'); },
            rebuildDocument() { throw new Error('snapshot failed'); },
        });
        const ts = `${String(Date.now()).padStart(15, '0')}:00000:admin:failure`;
        expect(() => store.appendUpdateEvent({
            docId: 'note', branchId: 'main', origin: 'admin:failure', hlcTimestamp: ts,
            update: {op: 'set', path: [], value: 'Nope', ts},
        })).toThrow('snapshot failed');
        expect(store.listEventsAfter('note', 'main', 0)).toEqual([]);
    });

    it('preserves the exact stored representation when reconciliation finds no changes', () => {
        const before = snapshots.get('note', 'main')!;
        snapshots.reconcileAll();
        const after = snapshots.get('note', 'main')!;
        expect(after.payloadJson).toBe(before.payloadJson);
        expect(after.revision).toBe(before.revision);
        expect(after.generatedAt).toBe(before.generatedAt);
    });
});

function read(branchId: string) {
    return JSON.parse(snapshots.get('note', branchId)!.payloadJson) as PublicBranchSnapshot & {snapshot: {state: string}};
}

function insertUser(id: string) {
    const now = new Date().toISOString();
    database.query(`insert into "user" (id, name, email, emailVerified, createdAt, updatedAt, profileComplete)
                    values (?, ?, ?, 1, ?, ?, 1)`).run(id, id, `${id}@example.com`, now, now);
}
