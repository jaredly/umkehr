import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {testServerCrypto} from './test-support/crypto';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {AccessError, AccessService, tokenDigest} from './access';
import {closeDatabase, openDatabase} from './test-support/nodeSqlite';
import {applyMigrations, loadMigrations} from './migrations';

const paths: string[] = [];
let path = '';
let database: ReturnType<typeof openDatabase>;
let access: AccessService;
const now = new Date('2026-07-16T12:00:00.000Z');
let nextToken = 0;

beforeEach(async () => {
    path = join(tmpdir(), `umkehr-access-${crypto.randomUUID()}.sqlite`);
    paths.push(path);
    database = openDatabase(path);
    applyMigrations(database, await loadMigrations());
    access = new AccessService(database, {
        crypto: testServerCrypto,
        now: () => new Date(now),
        token: () => `test-token-${++nextToken}`,
    });
    insertUser('ada', 'ada@example.com', 'Ada');
    insertUser('ben', 'ben@example.com', 'Ben');
    insertUser('cy', 'cy@example.com', 'Cy');
});

afterEach(() => {
    closeDatabase(database);
    for (const file of paths.splice(0)) {
        for (const suffix of ['', '-wal', '-shm']) {
            try {
                unlinkSync(`${file}${suffix}`);
            } catch {
                // SQLite may not create every sidecar file.
            }
        }
    }
});

describe('AccessService', () => {
    it('creates a document, metadata, main branch, and first admin atomically', () => {
        createDocument('ada', false);

        expect(access.effectiveAccess('ada', 'doc')).toBe('admin');
        expect(access.effectiveAccess('ben', 'doc')).toBe('none');
        expect(access.effectiveAccess(null, 'doc')).toBe('none');
        expect(database.query<{count: number}, []>('select count(*) as count from branches').get()?.count).toBe(1);
        expect(
            database.query<{isPublic: number}, []>('select public as isPublic from document_metadata').get()?.isPublic,
        ).toBe(0);
    });

    it('grants public read without upgrading it to write', () => {
        createDocument('ada', true);
        expect(access.effectiveAccess(null, 'doc')).toBe('read');
        expect(access.effectiveAccess('ben', 'doc')).toBe('read');
        expect(() => access.requireAccess('ben', 'doc', 'write')).toThrow(AccessError);

        access.setGrant('ada', 'ben', 'doc', 'write');
        expect(access.effectiveAccess('ben', 'doc')).toBe('write');
    });

    it('protects the last admin but permits self-demotion when another admin exists', () => {
        createDocument('ada', false);
        expect(() => access.setGrant('ada', 'ada', 'doc', 'write')).toThrow('Another active admin');
        expect(() => access.removeGrant('ada', 'ada', 'doc')).toThrow('Another active admin');

        access.setGrant('ada', 'ben', 'doc', 'admin');
        access.setGrant('ada', 'ada', 'doc', 'write');
        expect(access.effectiveAccess('ada', 'doc')).toBe('write');
        expect(access.effectiveAccess('ben', 'doc')).toBe('admin');
    });

    it('stores invite digests and consumes an email-bound user invite once', () => {
        const invite = access.createUserInvite('ada', 'New@Example.com', 600);
        const stored = database
            .query<{tokenDigest: string}, [string]>('select tokenDigest from user_invite where id = ?')
            .get(invite.id);
        expect(stored?.tokenDigest).toBe(tokenDigest(invite.token, testServerCrypto));
        expect(stored?.tokenDigest).not.toBe(invite.token);
        expect(access.invitationAllowsSignup('new@example.com', invite.token)).toEqual({
            kind: 'user',
            id: invite.id,
        });
        expect(() => access.invitationAllowsSignup('other@example.com', invite.token)).toThrow(
            'Invitation belongs to another email',
        );

        insertUser('new', 'new@example.com', 'New');
        access.consumeUserInvite(invite.token, 'new');
        expect(() => access.consumeUserInvite(invite.token, 'new')).toThrow('already consumed');
    });

    it('accepts document invitations once and rechecks inviter authority', () => {
        createDocument('ada', false);
        const invite = access.createDocumentInvite('ada', 'ben@example.com', 'doc', 'write', 600);
        expect(access.acceptDocumentInvite(invite.token, 'ben')).toEqual({
            docId: 'doc',
            accessLevel: 'write',
        });
        expect(access.effectiveAccess('ben', 'doc')).toBe('write');
        expect(() => access.acceptDocumentInvite(invite.token, 'ben')).toThrow('already consumed');

        access.setGrant('ada', 'cy', 'doc', 'admin');
        const stale = access.createDocumentInvite('ada', 'ben@example.com', 'doc', 'admin', 600);
        access.setGrant('cy', 'ada', 'doc', 'write');
        expect(() => access.acceptDocumentInvite(stale.token, 'ben')).toThrow(
            'inviter is no longer a document admin',
        );
    });

    it('expires and cancels invitations', () => {
        createDocument('ada', false);
        const expiredAccess = new AccessService(database, {
            crypto: testServerCrypto,
            now: () => new Date('2026-07-16T12:11:00.000Z'),
        });
        const userInvite = access.createUserInvite('ada', 'new@example.com', 600);
        expect(() => expiredAccess.invitationAllowsSignup('new@example.com', userInvite.token)).toThrow(
            'Invitation expired',
        );

        const documentInvite = access.createDocumentInvite('ada', 'ben@example.com', 'doc', 'read', 600);
        access.cancelDocumentInvite('ada', documentInvite.id);
        expect(() => access.acceptDocumentInvite(documentInvite.token, 'ben')).toThrow(
            'Invitation was cancelled',
        );
    });

    it('archives and reactivates the same identity without restoring grants or credentials', () => {
        createDocument('ada', false);
        access.setGrant('ada', 'ben', 'doc', 'read');
        insertSessionAndPasskey('ben');

        access.archiveUser('ben');
        expect(access.effectiveAccess('ben', 'doc')).toBe('none');
        expect(database.query<{count: number}, []>('select count(*) as count from session where userId = \'ben\'').get()?.count).toBe(0);
        expect(database.query<{count: number}, []>('select count(*) as count from passkey where userId = \'ben\'').get()?.count).toBe(0);

        const reactivated = access.reactivateByVerifiedEmail('BEN@example.com', 'Ben Again');
        expect(reactivated).toMatchObject({id: 'ben', name: 'Ben Again', archivedAt: null});
        expect(access.effectiveAccess('ben', 'doc')).toBe('none');
    });

    it('does not allow normal archival to orphan a document', () => {
        createDocument('ada', false);
        expect(() => access.archiveUser('ada')).toThrow('Another admin is required');

        access.setGrant('ada', 'ben', 'doc', 'admin');
        access.archiveUser('ada');
        expect(access.effectiveAccess('ada', 'doc')).toBe('none');
        expect(access.effectiveAccess('ben', 'doc')).toBe('admin');
    });
});

function insertUser(id: string, email: string, name: string) {
    database
        .query(
            `insert into "user" (id, name, email, emailVerified, createdAt, updatedAt)
             values (?, ?, ?, 1, ?, ?)`,
        )
        .run(id, name, email, now.toISOString(), now.toISOString());
}

function createDocument(creatorUserId: string, isPublic: boolean) {
    access.createDocument({
        creatorUserId,
        docId: 'doc',
        appId: 'todos',
        schemaVersion: 1,
        schemaFingerprint: 'schema',
        schemaFingerprintHash: 'schema-hash',
        title: 'Document',
        public: isPublic,
    });
}

function insertSessionAndPasskey(userId: string) {
    database
        .query(
            `insert into session
                (id, expiresAt, token, createdAt, updatedAt, userId)
             values ('session', ?, 'session-token', ?, ?, ?)`,
        )
        .run('2026-07-17T12:00:00.000Z', now.toISOString(), now.toISOString(), userId);
    database
        .query(
            `insert into passkey
                (id, publicKey, userId, credentialID, counter, deviceType, backedUp)
             values ('passkey', 'public-key', ?, 'credential', 0, 'singleDevice', 0)`,
        )
        .run(userId);
}
