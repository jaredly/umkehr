import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {testServerCrypto} from './test-support/crypto';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {AccessService} from './access';
import {closeDatabase, openDatabase} from './test-support/nodeSqlite';
import {applyMigrations, loadMigrations} from './migrations';
import {ServerStore} from './store';
import type {ServerDocumentImportUpload} from './types';

let database: ReturnType<typeof openDatabase>;
let path: string;
let access: AccessService;
let store: ServerStore;

beforeEach(async () => {
    path = join(tmpdir(), `umkehr-store-${crypto.randomUUID()}.sqlite`);
    database = openDatabase(path);
    applyMigrations(database, await loadMigrations());
    insertUser('ada', 'ada@example.com');
    insertUser('ben', 'ben@example.com');
    access = new AccessService(database, {crypto: testServerCrypto});
    store = new ServerStore(database, {crypto: testServerCrypto});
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

describe('authenticated ServerStore integration', () => {
    it('creates the protocol main branch without changing document access', () => {
        access.createDocument({
            creatorUserId: 'ada',
            docId: 'note',
            title: 'Note',
            appId: 'authenticated-notes',
            schemaVersion: 1,
            schemaFingerprint: 'notes-v1',
            schemaFingerprintHash: 'notes-v1',
            public: false,
        });
        store.ensureDocument('note', 'authenticated-notes', 1, 'notes-v1', 'notes-v1');

        expect(store.listBranches('note')).toHaveLength(1);
        expect(access.effectiveAccess('ada', 'note')).toBe('admin');
    });

    it('atomically grants the importer admin access to a new document', () => {
        store.importDocument(upload('imported'), {creatorUserId: 'ada'});

        expect(access.effectiveAccess('ada', 'imported')).toBe('admin');
        expect(store.listBranches('imported').map(branch => branch.branchId)).toEqual(['main']);
    });

    it('preserves grants and public metadata when replacing an imported document', () => {
        store.importDocument(upload('imported'), {creatorUserId: 'ada'});
        access.setGrant('ada', 'ben', 'imported', 'write');
        access.setPublic('ada', 'imported', true);

        store.importDocument({...upload('imported'), replace: true});

        expect(access.effectiveAccess('ada', 'imported')).toBe('admin');
        expect(access.effectiveAccess('ben', 'imported')).toBe('write');
        expect(access.effectiveAccess(null, 'imported')).toBe('read');
    });
});

function insertUser(id: string, email: string) {
    const now = new Date().toISOString();
    database
        .query(
            `insert into "user"
                (id, name, email, emailVerified, createdAt, updatedAt, profileComplete)
             values (?, ?, ?, 1, ?, ?, 1)`,
        )
        .run(id, id, email, now, now);
}

function upload(docId: string): ServerDocumentImportUpload {
    const now = new Date().toISOString();
    return {
        appId: 'authenticated-notes',
        docId,
        schemaVersion: 1,
        schemaFingerprint: 'notes-v1',
        schemaFingerprintHash: 'notes-v1',
        importedAt: now,
        importedBy: 'client-claim-is-ignored',
        branches: [
            {
                docId,
                branchId: 'main',
                name: 'main',
                tipEventIndex: 0,
                createdAt: now,
                updatedAt: now,
            },
        ],
        events: [],
    };
}
