import {beforeEach, describe, expect, it} from 'vitest';
import {CrdtSessionError, CrdtSessionService} from './crdtSessions';
import {applyMigrations} from './migrations';
import {closeDatabase, openDatabase, type TestDatabase} from './test-support/nodeSqlite';

let database: TestDatabase;
let sessions: CrdtSessionService;

beforeEach(() => {
    database = openDatabase();
    applyMigrations(database);
    insertUser('ada');
    insertUser('ben');
    sessions = new CrdtSessionService(database, () => new Date('2026-07-18T12:00:00.000Z'));
    return () => closeDatabase(database);
});

describe('CRDT sessions', () => {
    it('claims an opaque actor idempotently for one user', () => {
        const sessionId = crypto.randomUUID();

        expect(sessions.claim(sessionId, 'ada')).toEqual({sessionId, userId: 'ada'});
        expect(sessions.claim(sessionId, 'ada')).toEqual({sessionId, userId: 'ada'});
        expect(sessions.belongsTo(sessionId, 'ada')).toBe(true);
        expect(sessions.belongsTo(sessionId, 'ben')).toBe(false);
    });

    it('never transfers a claimed actor to another user', () => {
        const sessionId = crypto.randomUUID();
        sessions.claim(sessionId, 'ada');

        expect(() => sessions.claim(sessionId, 'ben')).toThrowError(CrdtSessionError);
        expect(sessions.belongsTo(sessionId, 'ada')).toBe(true);
    });

    it('rejects malformed actor ids', () => {
        expect(() => sessions.claim('not-an-actor', 'ada')).toThrow('must be a UUID');
    });
});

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
