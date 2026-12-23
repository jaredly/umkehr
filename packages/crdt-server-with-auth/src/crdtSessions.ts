import type {SqliteDatabase} from './sqlite';

export class CrdtSessionError extends Error {
    constructor(
        readonly code: 'invalid-session' | 'session-owned-by-another-user',
        message: string,
    ) {
        super(message);
        this.name = 'CrdtSessionError';
    }
}

export class CrdtSessionService {
    constructor(
        private readonly database: SqliteDatabase,
        private readonly now: () => Date = () => new Date(),
    ) {}

    claim(sessionId: string, userId: string) {
        validateSessionId(sessionId);
        if (!userId.trim()) throw new CrdtSessionError('invalid-session', 'User id is required.');
        const timestamp = this.now().toISOString();
        const run = this.database.transaction(() => {
            const existing = this.database
                .query<{userId: string | null}, [string]>(
                    'select userId from crdt_session where sessionId = ?',
                )
                .get(sessionId);
            if (existing?.userId && existing.userId !== userId) {
                throw new CrdtSessionError(
                    'session-owned-by-another-user',
                    'CRDT session belongs to another user.',
                );
            }
            if (!existing) {
                this.database
                    .query(
                        `insert into crdt_session
                            (sessionId, userId, createdAt, updatedAt, claimedAt)
                         values (?, ?, ?, ?, ?)`,
                    )
                    .run(sessionId, userId, timestamp, timestamp, timestamp);
            } else if (!existing.userId) {
                this.database
                    .query(
                        `update crdt_session
                         set userId = ?, updatedAt = ?, claimedAt = ?
                         where sessionId = ? and userId is null`,
                    )
                    .run(userId, timestamp, timestamp, sessionId);
            } else {
                this.database
                    .query('update crdt_session set updatedAt = ? where sessionId = ?')
                    .run(timestamp, sessionId);
            }
        });
        run.immediate();
        return {sessionId, userId};
    }

    belongsTo(sessionId: string, userId: string) {
        if (!isValidSessionId(sessionId) || !userId.trim()) return false;
        return Boolean(
            this.database
                .query<{sessionId: string}, [string, string]>(
                    'select sessionId from crdt_session where sessionId = ? and userId = ?',
                )
                .get(sessionId, userId),
        );
    }
}

function validateSessionId(sessionId: string) {
    if (!isValidSessionId(sessionId)) {
        throw new CrdtSessionError(
            'invalid-session',
            'CRDT session id must be a UUID.',
        );
    }
}

function isValidSessionId(sessionId: string) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        sessionId,
    );
}
