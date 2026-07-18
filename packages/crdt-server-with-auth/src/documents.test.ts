import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {testServerCrypto} from './test-support/crypto';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {AccessService} from './access';
import {closeDatabase, openDatabase} from './test-support/nodeSqlite';
import {DocumentRepository} from './documents';
import {applyMigrations, loadMigrations} from './migrations';

let database: ReturnType<typeof openDatabase>;
let path: string;
let access: AccessService;
let documents: DocumentRepository;

beforeEach(async () => {
    path = join(tmpdir(), `umkehr-documents-${crypto.randomUUID()}.sqlite`);
    database = openDatabase(path);
    applyMigrations(database, await loadMigrations());
    insertUser('ada', 'ada@example.com', 'Ada');
    insertUser('ben', 'ben@example.com', 'Ben');
    access = new AccessService(database, {crypto: testServerCrypto});
    documents = new DocumentRepository(database);
    createDocument('private', 'Private document', false);
    createDocument('public', 'Public document', true);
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

describe('DocumentRepository', () => {
    it('shows anonymous callers only public documents and public metadata', () => {
        expect(documents.listVisible(null)).toEqual([
            expect.objectContaining({
                docId: 'public',
                title: 'Public document',
                public: true,
                accessLevel: 'read',
                appId: 'todos',
                schemaFingerprintHash: 'schema-hash',
            }),
        ]);
    });

    it('shows private grants and preserves the strongest explicit access', () => {
        access.setGrant('ada', 'ben', 'private', 'write');
        expect(documents.listVisible('ben').map(document => [document.docId, document.accessLevel])).toEqual([
            ['private', 'write'],
            ['public', 'read'],
        ]);
    });

    it('lists access details only from active users', () => {
        access.setGrant('ada', 'ben', 'private', 'read');
        expect(documents.listGrants('private')).toEqual([
            expect.objectContaining({userId: 'ada', accessLevel: 'admin'}),
            expect.objectContaining({userId: 'ben', accessLevel: 'read'}),
        ]);
        access.archiveUser('ben');
        expect(documents.listGrants('private').map(grant => grant.userId)).toEqual(['ada']);
    });
});

function insertUser(id: string, email: string, name: string) {
    const now = new Date().toISOString();
    database
        .query(
            `insert into "user"
                (id, name, email, emailVerified, createdAt, updatedAt, profileComplete)
             values (?, ?, ?, 1, ?, ?, 1)`,
        )
        .run(id, name, email, now, now);
}

function createDocument(docId: string, title: string, isPublic: boolean) {
    access.createDocument({
        creatorUserId: 'ada',
        docId,
        title,
        public: isPublic,
        appId: 'todos',
        schemaVersion: 1,
        schemaFingerprint: 'schema',
        schemaFingerprintHash: 'schema-hash',
    });
}
