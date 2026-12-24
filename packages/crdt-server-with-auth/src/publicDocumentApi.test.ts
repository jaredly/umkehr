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
import {handlePublicDocumentApi} from './publicDocumentApi';
import {BranchSnapshotService} from './snapshots';
import {ServerStore} from './store';

let database: ReturnType<typeof openDatabase>;
let path: string;
let access: AccessService;
let store: ServerStore;
let snapshots: BranchSnapshotService;

beforeEach(async () => {
    path = join(tmpdir(), `umkehr-public-api-${crypto.randomUUID()}.sqlite`);
    database = openDatabase(path);
    applyMigrations(database, await loadMigrations());
    const now = new Date().toISOString();
    database.query(`insert into "user" (id, name, email, emailVerified, createdAt, updatedAt, profileComplete)
                    values ('admin', 'Admin', 'admin@example.com', 1, ?, ?, 1)`).run(now, now);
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
        creatorUserId: 'admin', docId: 'note', title: 'Note', appId: authenticatedNotesApp.id,
        schemaVersion: authenticatedNotesApp.schemaVersion,
        schemaFingerprint: authenticatedNotesSchemaFingerprint,
        schemaFingerprintHash: authenticatedNotesSchemaFingerprintHash,
        public: true,
    });
    store.ensureDocument('note', authenticatedNotesApp.id, authenticatedNotesApp.schemaVersion,
        authenticatedNotesSchemaFingerprint, authenticatedNotesSchemaFingerprintHash);
});

afterEach(() => {
    closeDatabase(database);
    for (const suffix of ['', '-wal', '-shm']) {
        try { unlinkSync(`${path}${suffix}`); } catch {}
    }
});

describe('public document API', () => {
    it('serves cacheable GET, HEAD, and conditional branch snapshots', async () => {
        const get = handle(request('/api/public/documents/note/branches/main/snapshot'));
        expect(get.status).toBe(200);
        expect(get.headers.get('cloudflare-cdn-cache-control')).toBe('public, max-age=600, must-revalidate');
        expect(get.headers.get('set-cookie')).toBeNull();
        const body = await get.json() as {branch: {branchId: string}; snapshot: {state: string}};
        expect(body.branch.branchId).toBe('main');
        expect(body.snapshot.state).toBe('');
        const etag = get.headers.get('etag')!;

        const head = handle(request('/api/public/documents/note/branches/main/snapshot', {method: 'HEAD'}));
        expect(head.status).toBe(200);
        expect(await head.text()).toBe('');
        const unchanged = handle(request('/api/public/documents/note/branches/main/snapshot', {
            headers: {'if-none-match': etag},
        }));
        expect(unchanged.status).toBe(304);
    });

    it('serves artifact data separately and fails closed after privacy changes', async () => {
        const artifact = {id: 'cover', kind: 'image', version: 1, fingerprintHash: 'cover-v1', data: {src: 'image'}};
        database.query('update documents set artifactsJson = ? where docId = ?').run(JSON.stringify([artifact]), 'note');
        snapshots.rebuildDocument('note');
        const snapshot = await handle(request('/api/public/documents/note/branches/main/snapshot')).json() as {artifacts: unknown[]; snapshot: unknown};
        expect(snapshot.artifacts).toEqual([{id: 'cover', kind: 'image', version: 1, fingerprintHash: 'cover-v1'}]);
        expect(JSON.stringify(snapshot)).not.toContain('"src"');
        const response = handle(request('/api/public/documents/note/artifacts/cover/cover-v1'));
        expect(await response.json()).toEqual(artifact);

        access.setPublic('admin', 'note', false);
        const hidden = handle(request('/api/public/documents/note/branches/main/snapshot'));
        const missing = handle(request('/api/public/documents/missing/branches/main/snapshot'));
        expect([hidden.status, missing.status]).toEqual([404, 404]);
        expect(hidden.headers.get('cache-control')).toBe('no-store');
        expect(await hidden.text()).toBe(await missing.text());
    });
});

function request(pathname: string, init?: RequestInit) {
    return new Request(`https://example.test${pathname}`, init);
}

function handle(request: Request) {
    return handlePublicDocumentApi(request, access, snapshots, store, testServerCrypto)!;
}
