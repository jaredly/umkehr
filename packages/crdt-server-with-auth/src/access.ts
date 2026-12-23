import type {SqliteDatabase} from './sqlite';
import type {ServerCrypto} from './serverCrypto';

export const ACCESS_LEVELS = ['read', 'write', 'admin'] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];
export type EffectiveAccess = AccessLevel | 'none';

export type AccessServiceOptions = {
    now?: () => Date;
    token?: () => string;
    crypto: ServerCrypto;
};

export class AccessError extends Error {
    constructor(
        readonly code:
            | 'not-found'
            | 'forbidden'
            | 'archived-user'
            | 'last-admin'
            | 'invite-invalid'
            | 'invite-expired'
            | 'invite-consumed'
            | 'invite-cancelled'
            | 'invite-email-mismatch'
            | 'inviter-no-longer-admin',
        message: string,
    ) {
        super(message);
        this.name = 'AccessError';
    }
}

export class AccessService {
    private readonly now: () => Date;
    private readonly token: () => string;
    private readonly crypto: ServerCrypto;

    constructor(
        private readonly database: SqliteDatabase,
        options: AccessServiceOptions,
    ) {
        this.now = options.now ?? (() => new Date());
        this.crypto = options.crypto;
        this.token = options.token ?? (() => this.crypto.randomToken());
    }

    effectiveAccess(userId: string | null, docId: string): EffectiveAccess {
        const row = this.database
            .query<{isPublic: number; accessLevel: AccessLevel | null; archivedAt: string | null}, [string, string]>(
                `select m.public as isPublic, a.accessLevel, u.archivedAt
                 from documents d
                 join document_metadata m on m.docId = d.docId
                 left join document_access a on a.docId = d.docId and a.userId = ?
                 left join "user" u on u.id = a.userId
                 where d.docId = ?`,
            )
            .get(userId ?? '', docId);
        if (!row) return 'none';
        if (row.accessLevel && !row.archivedAt) return row.accessLevel;
        return row.isPublic ? 'read' : 'none';
    }

    requireAccess(userId: string | null, docId: string, required: AccessLevel) {
        const effective = this.effectiveAccess(userId, docId);
        if (accessRank(effective) < accessRank(required)) {
            throw new AccessError('forbidden', `${required} access is required.`);
        }
        return effective;
    }

    createDocument(input: {
        creatorUserId: string;
        docId: string;
        appId: string;
        schemaVersion: number;
        schemaFingerprint: string;
        schemaFingerprintHash: string;
        title: string;
        public?: boolean;
    }) {
        const at = this.timestamp();
        const run = this.database.transaction(() => {
            this.requireActiveUser(input.creatorUserId);
            this.database
                .query(
                    `insert into documents
                        (docId, appId, schemaVersion, schemaFingerprintHash, schemaFingerprint, artifactsJson)
                     values (?, ?, ?, ?, ?, '[]')`,
                )
                .run(
                    input.docId,
                    input.appId,
                    input.schemaVersion,
                    input.schemaFingerprintHash,
                    input.schemaFingerprint,
                );
            this.database
                .query(
                    `insert into document_metadata
                        (docId, title, sizeLabel, sizeRank, createdAt, lastAccessedAt, public)
                     values (?, ?, '', 0, ?, ?, ?)`,
                )
                .run(input.docId, input.title, at, at, input.public ? 1 : 0);
            this.database
                .query(
                    `insert into branches
                        (docId, branchId, name, nameKey, nextEventIndex, createdAt, updatedAt)
                     values (?, 'main', 'main', 'main', 1, ?, ?)`,
                )
                .run(input.docId, at, at);
            this.database
                .query(
                    `insert into document_access
                        (userId, docId, accessLevel, createdByUserId, createdAt, updatedAt)
                     values (?, ?, 'admin', ?, ?, ?)`,
                )
                .run(input.creatorUserId, input.docId, input.creatorUserId, at, at);
            this.audit('document-created', input.creatorUserId, undefined, input.docId, {
                public: input.public ?? false,
            });
        });
        run.immediate();
    }

    setPublic(actorUserId: string, docId: string, isPublic: boolean) {
        const run = this.database.transaction(() => {
            this.requireActiveUser(actorUserId);
            this.requireAccess(actorUserId, docId, 'admin');
            const result = this.database
                .query('update document_metadata set public = ? where docId = ?')
                .run(isPublic ? 1 : 0, docId);
            if (result.changes !== 1) throw new AccessError('not-found', 'Document does not exist.');
            this.audit('document-public-changed', actorUserId, undefined, docId, {public: isPublic});
        });
        run.immediate();
    }

    setGrant(actorUserId: string, targetUserId: string, docId: string, level: AccessLevel) {
        assertAccessLevel(level);
        const at = this.timestamp();
        const run = this.database.transaction(() => {
            this.requireActiveUser(actorUserId);
            this.requireActiveUser(targetUserId);
            this.requireAccess(actorUserId, docId, 'admin');
            if (actorUserId === targetUserId && level !== 'admin') this.requireAnotherAdmin(docId, actorUserId);
            this.database
                .query(
                    `insert into document_access
                        (userId, docId, accessLevel, createdByUserId, createdAt, updatedAt)
                     values (?, ?, ?, ?, ?, ?)
                     on conflict (userId, docId) do update set
                        accessLevel = excluded.accessLevel,
                        updatedAt = excluded.updatedAt`,
                )
                .run(targetUserId, docId, level, actorUserId, at, at);
            this.audit('document-grant-set', actorUserId, targetUserId, docId, {accessLevel: level});
        });
        run.immediate();
    }

    removeGrant(actorUserId: string, targetUserId: string, docId: string) {
        const run = this.database.transaction(() => {
            this.requireActiveUser(actorUserId);
            this.requireAccess(actorUserId, docId, 'admin');
            const target = this.database
                .query<{accessLevel: AccessLevel}, [string, string]>(
                    'select accessLevel from document_access where userId = ? and docId = ?',
                )
                .get(targetUserId, docId);
            if (!target) throw new AccessError('not-found', 'Document grant does not exist.');
            if (target.accessLevel === 'admin') this.requireAnotherAdmin(docId, targetUserId);
            this.database
                .query('delete from document_access where userId = ? and docId = ?')
                .run(targetUserId, docId);
            this.audit('document-grant-removed', actorUserId, targetUserId, docId);
        });
        run.immediate();
    }

    createUserInvite(creatorUserId: string, invitedEmail: string, ttlSeconds: number) {
        const email = normalizeEmail(invitedEmail);
        const token = this.token();
        const now = this.now();
        const id = this.crypto.randomUUID();
        this.requireActiveUser(creatorUserId);
        this.database
            .query(
                `insert into user_invite
                    (id, creatorUserId, invitedEmail, tokenDigest, expiresAt, createdAt)
                 values (?, ?, ?, ?, ?, ?)`,
            )
            .run(id, creatorUserId, email, tokenDigest(token, this.crypto), expiresAt(now, ttlSeconds), now.toISOString());
        this.audit('user-invite-created', creatorUserId, undefined, undefined, {inviteId: id, email});
        return {id, token, email};
    }

    createDocumentInvite(
        invitingUserId: string,
        invitedEmail: string,
        docId: string,
        level: AccessLevel,
        ttlSeconds: number,
    ) {
        assertAccessLevel(level);
        const email = normalizeEmail(invitedEmail);
        const token = this.token();
        const now = this.now();
        const id = this.crypto.randomUUID();
        const run = this.database.transaction(() => {
            this.requireActiveUser(invitingUserId);
            this.requireAccess(invitingUserId, docId, 'admin');
            this.database
                .query(
                    `insert into document_access_invite
                        (id, invitingUserId, invitedEmail, docId, accessLevel, tokenDigest,
                         expiresAt, createdAt, updatedAt)
                     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                    id,
                    invitingUserId,
                    email,
                    docId,
                    level,
                    tokenDigest(token, this.crypto),
                    expiresAt(now, ttlSeconds),
                    now.toISOString(),
                    now.toISOString(),
                );
            this.audit('document-invite-created', invitingUserId, undefined, docId, {
                inviteId: id,
                email,
                accessLevel: level,
            });
        });
        run.immediate();
        return {id, token, email, docId, accessLevel: level};
    }

    invitationAllowsSignup(invitedEmail: string, token: string) {
        const email = normalizeEmail(invitedEmail);
        const digest = tokenDigest(token, this.crypto);
        const userInvite = this.database
            .query<InviteState, [string]>('select * from user_invite where tokenDigest = ?')
            .get(digest);
        if (userInvite) {
            this.validateInviteState(userInvite, email);
            return {kind: 'user' as const, id: userInvite.id};
        }
        const documentInvite = this.database
            .query<DocumentInviteState, [string]>(
                'select * from document_access_invite where tokenDigest = ?',
            )
            .get(digest);
        if (!documentInvite) throw new AccessError('invite-invalid', 'Invitation is invalid.');
        this.validateDocumentInvite(documentInvite, email);
        if (this.effectiveAccess(documentInvite.invitingUserId, documentInvite.docId) !== 'admin') {
            throw new AccessError(
                'inviter-no-longer-admin',
                'The inviter is no longer a document admin.',
            );
        }
        return {kind: 'document' as const, id: documentInvite.id};
    }

    consumeUserInvite(token: string, userId: string) {
        const user = this.requireActiveUser(userId);
        const run = this.database.transaction(() => {
            const invite = this.database
                .query<InviteState, [string]>('select * from user_invite where tokenDigest = ?')
                .get(tokenDigest(token, this.crypto));
            if (!invite) throw new AccessError('invite-invalid', 'Invitation is invalid.');
            this.validateInviteState(invite, user.email);
            const at = this.timestamp();
            this.database
                .query('update user_invite set consumedAt = ?, consumedByUserId = ? where id = ?')
                .run(at, userId, invite.id);
            this.audit('user-invite-consumed', userId, userId, undefined, {inviteId: invite.id});
        });
        run.immediate();
    }

    acceptDocumentInvite(token: string, userId: string) {
        const user = this.requireActiveUser(userId);
        const at = this.timestamp();
        let accepted: {docId: string; accessLevel: AccessLevel} | undefined;
        const run = this.database.transaction(() => {
            const invite = this.database
                .query<DocumentInviteState, [string]>(
                    'select * from document_access_invite where tokenDigest = ?',
                )
                .get(tokenDigest(token, this.crypto));
            if (!invite) throw new AccessError('invite-invalid', 'Invitation is invalid.');
            this.validateDocumentInvite(invite, user.email);
            if (this.effectiveAccess(invite.invitingUserId, invite.docId) !== 'admin') {
                throw new AccessError(
                    'inviter-no-longer-admin',
                    'The inviter is no longer a document admin.',
                );
            }
            this.database
                .query(
                    `insert into document_access
                        (userId, docId, accessLevel, createdByUserId, createdAt, updatedAt)
                     values (?, ?, ?, ?, ?, ?)
                     on conflict (userId, docId) do update set
                        accessLevel = excluded.accessLevel,
                        updatedAt = excluded.updatedAt`,
                )
                .run(userId, invite.docId, invite.accessLevel, invite.invitingUserId, at, at);
            this.database
                .query(
                    `update document_access_invite
                     set acceptedAt = ?, acceptedByUserId = ?, updatedAt = ?
                     where id = ?`,
                )
                .run(at, userId, at, invite.id);
            this.audit('document-invite-accepted', userId, userId, invite.docId, {
                inviteId: invite.id,
                accessLevel: invite.accessLevel,
            });
            accepted = {docId: invite.docId, accessLevel: invite.accessLevel};
        });
        run.immediate();
        if (!accepted) throw new Error('Document invitation transaction did not complete.');
        return accepted;
    }

    cancelDocumentInvite(actorUserId: string, inviteId: string) {
        const run = this.database.transaction(() => {
            const invite = this.database
                .query<DocumentInviteState, [string]>('select * from document_access_invite where id = ?')
                .get(inviteId);
            if (!invite) throw new AccessError('not-found', 'Document invitation does not exist.');
            this.requireAccess(actorUserId, invite.docId, 'admin');
            if (invite.acceptedAt) throw new AccessError('invite-consumed', 'Invitation was already accepted.');
            this.database
                .query('update document_access_invite set cancelledAt = ?, updatedAt = ? where id = ?')
                .run(this.timestamp(), this.timestamp(), inviteId);
            this.audit('document-invite-cancelled', actorUserId, undefined, invite.docId, {inviteId});
        });
        run.immediate();
    }

    cancelUserInvite(actorUserId: string, inviteId: string) {
        this.requireActiveUser(actorUserId);
        const invite = this.database
            .query<InviteState & {creatorUserId: string | null}, [string]>(
                'select * from user_invite where id = ?',
            )
            .get(inviteId);
        if (!invite) throw new AccessError('not-found', 'User invitation does not exist.');
        if (invite.creatorUserId !== actorUserId) {
            throw new AccessError('forbidden', 'Only the invitation creator may cancel it.');
        }
        if (invite.consumedAt) throw new AccessError('invite-consumed', 'Invitation was already consumed.');
        this.database
            .query('update user_invite set cancelledAt = ? where id = ?')
            .run(this.timestamp(), inviteId);
        this.audit('user-invite-cancelled', actorUserId, undefined, undefined, {inviteId});
    }

    archiveUser(userId: string, options: {allowOrphanedDocuments?: boolean} = {}) {
        const at = this.timestamp();
        const run = this.database.transaction(() => {
            this.requireActiveUser(userId);
            if (!options.allowOrphanedDocuments) {
                const soleAdmin = this.database
                    .query<{docId: string}, [string, string]>(
                        `select own.docId
                         from document_access own
                         where own.userId = ? and own.accessLevel = 'admin'
                           and not exists (
                               select 1 from document_access other
                               where other.docId = own.docId
                                 and other.userId != ?
                                 and other.accessLevel = 'admin'
                           )
                         limit 1`,
                    )
                    .get(userId, userId);
                if (soleAdmin) {
                    throw new AccessError(
                        'last-admin',
                        `Another admin is required for document ${soleAdmin.docId} before archival.`,
                    );
                }
            }
            this.database.query('delete from document_access where userId = ?').run(userId);
            this.database
                .query(
                    `update user_invite set cancelledAt = coalesce(cancelledAt, ?)
                     where creatorUserId = ? and consumedAt is null`,
                )
                .run(at, userId);
            this.database
                .query(
                    `update document_access_invite
                     set cancelledAt = coalesce(cancelledAt, ?), updatedAt = ?
                     where invitingUserId = ? and acceptedAt is null`,
                )
                .run(at, at, userId);
            const user = this.database
                .query<{email: string}, [string]>('select email from "user" where id = ?')
                .get(userId);
            if (user) {
                this.database
                    .query(
                        `update document_access_invite
                         set cancelledAt = coalesce(cancelledAt, ?), updatedAt = ?
                         where invitedEmail = ? and acceptedAt is null`,
                    )
                    .run(at, at, normalizeEmail(user.email));
                this.database
                    .query(
                        `update user_invite set cancelledAt = coalesce(cancelledAt, ?)
                         where invitedEmail = ? and consumedAt is null`,
                    )
                    .run(at, normalizeEmail(user.email));
            }
            this.database.query('delete from session where userId = ?').run(userId);
            this.database.query('delete from passkey where userId = ?').run(userId);
            this.database.query('update "user" set archivedAt = ?, updatedAt = ? where id = ?').run(at, at, userId);
            this.audit('user-archived', userId, userId);
        });
        run.immediate();
    }

    reactivateByVerifiedEmail(email: string, displayName?: string) {
        const normalized = normalizeEmail(email);
        const at = this.timestamp();
        const result = displayName?.trim()
            ? this.database
                  .query(
                      `update "user" set archivedAt = null, name = ?, updatedAt = ?
                       where email = ? and archivedAt is not null and emailVerified = 1`,
                  )
                  .run(displayName.trim(), at, normalized)
            : this.database
                  .query(
                      `update "user" set archivedAt = null, updatedAt = ?
                       where email = ? and archivedAt is not null and emailVerified = 1`,
                  )
                  .run(at, normalized);
        if (result.changes !== 1) return null;
        const user = this.database
            .query<UserRow, [string]>('select id, email, name, archivedAt from "user" where email = ?')
            .get(normalized);
        if (user) this.audit('user-reactivated', user.id, user.id);
        return user ?? null;
    }

    private requireAnotherAdmin(docId: string, excludingUserId: string) {
        const other = this.database
            .query<{count: number}, [string, string]>(
                `select count(*) as count
                 from document_access a
                 join "user" u on u.id = a.userId
                 where a.docId = ? and a.userId != ? and a.accessLevel = 'admin'
                   and u.archivedAt is null`,
            )
            .get(docId, excludingUserId);
        if (!other?.count) {
            throw new AccessError('last-admin', 'Another active admin is required.');
        }
    }

    private requireActiveUser(userId: string) {
        const user = this.database
            .query<UserRow, [string]>('select id, email, name, archivedAt from "user" where id = ?')
            .get(userId);
        if (!user) throw new AccessError('not-found', 'User does not exist.');
        if (user.archivedAt) throw new AccessError('archived-user', 'User is archived.');
        return user;
    }

    private validateInviteState(invite: InviteState, email: string) {
        if (invite.consumedAt) throw new AccessError('invite-consumed', 'Invitation was already consumed.');
        if (invite.cancelledAt) throw new AccessError('invite-cancelled', 'Invitation was cancelled.');
        if (Date.parse(invite.expiresAt) <= this.now().getTime()) {
            throw new AccessError('invite-expired', 'Invitation expired.');
        }
        if (invite.invitedEmail !== normalizeEmail(email)) {
            throw new AccessError('invite-email-mismatch', 'Invitation belongs to another email.');
        }
    }

    private validateDocumentInvite(invite: DocumentInviteState, email: string) {
        this.validateInviteState(
            {
                ...invite,
                consumedAt: invite.acceptedAt,
            },
            email,
        );
    }

    private audit(
        kind: string,
        actorUserId?: string,
        targetUserId?: string,
        docId?: string,
        details: Record<string, unknown> = {},
    ) {
        this.database
            .query(
                `insert into audit_event
                    (id, kind, actorUserId, targetUserId, docId, detailsJson, createdAt)
                 values (?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(
                this.crypto.randomUUID(),
                kind,
                actorUserId ?? null,
                targetUserId ?? null,
                docId ?? null,
                JSON.stringify(details),
                this.timestamp(),
            );
    }

    private timestamp() {
        return this.now().toISOString();
    }
}

type UserRow = {
    id: string;
    email: string;
    name: string;
    archivedAt: string | null;
};

type InviteState = {
    id: string;
    invitedEmail: string;
    expiresAt: string;
    consumedAt: string | null;
    cancelledAt: string | null;
};

type DocumentInviteState = InviteState & {
    invitingUserId: string;
    docId: string;
    accessLevel: AccessLevel;
    acceptedAt: string | null;
};

export function accessRank(level: EffectiveAccess) {
    return level === 'none' ? 0 : ACCESS_LEVELS.indexOf(level) + 1;
}

export function normalizeEmail(email: string) {
    const normalized = email.trim().toLowerCase();
    if (!normalized || !normalized.includes('@')) throw new Error('A valid email address is required.');
    return normalized;
}

export function tokenDigest(token: string, crypto: ServerCrypto) {
    return crypto.sha256Hex(token);
}

function expiresAt(now: Date, ttlSeconds: number) {
    if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) throw new Error('Invite TTL must be positive.');
    return new Date(now.getTime() + ttlSeconds * 1000).toISOString();
}

function assertAccessLevel(level: string): asserts level is AccessLevel {
    if (!(ACCESS_LEVELS as readonly string[]).includes(level)) {
        throw new Error(`Invalid access level: ${level}.`);
    }
}
