import {AccessService, normalizeEmail, tokenDigest} from './access';
import type {ServerConfig} from './config';
import {sendUserInvitation, type EmailSender} from './email';
import type {InvitationUrlBuilder} from './invitationUrl';
import type {ServerCrypto} from './serverCrypto';
import type {SqliteDatabase} from './sqlite';

export type OperatorContext = {
    sqlite: SqliteDatabase;
    config: ServerConfig;
    crypto: ServerCrypto;
    email: EmailSender;
    invitationUrl: InvitationUrlBuilder;
};

export async function runOperatorCommand(
    context: OperatorContext,
    command: string | undefined,
    args: Map<string, string | true>,
) {
    const {sqlite, config, crypto} = context;
    const access = new AccessService(sqlite, {crypto});
    switch (command) {
        case 'find-user': {
            const id = stringArg(args, 'id', false);
            const email = stringArg(args, 'email', false);
            if (!id && !email) throw new Error('find-user requires --id or --email.');
            const user = id
                ? sqlite.query('select id, email, name, emailVerified, archivedAt, createdAt, updatedAt from "user" where id = ?').get(id)
                : sqlite.query('select id, email, name, emailVerified, archivedAt, createdAt, updatedAt from "user" where email = ?').get(normalizeEmail(email!));
            return {ok: true, user: user ?? null};
        }
        case 'inspect-grants': {
            const userId = stringArg(args, 'id');
            const grants = sqlite
                .query(
                    `select a.docId, m.title, a.accessLevel, m.public, a.createdAt, a.updatedAt
                     from document_access a
                     join document_metadata m on m.docId = a.docId
                     where a.userId = ? order by lower(m.title), a.docId`,
                )
                .all(userId);
            return {ok: true, userId, grants};
        }
        case 'archive-user': {
            confirmed(args);
            const userId = stringArg(args, 'id');
            const before = counts(sqlite, userId);
            access.archiveUser(userId, {
                allowOrphanedDocuments: args.has('allow-orphaned-documents'),
            });
            return {ok: true, command, userId, affected: before};
        }
        case 'revoke-sessions': {
            confirmed(args);
            const userId = stringArg(args, 'id');
            requireUser(sqlite, userId);
            const result = sqlite.query('delete from session where userId = ?').run(userId);
            audit(sqlite, crypto, 'operator-sessions-revoked', userId, {count: result.changes});
            return {ok: true, command, userId, affected: {sessions: result.changes}};
        }
        case 'remove-passkeys': {
            confirmed(args);
            const userId = stringArg(args, 'id');
            requireUser(sqlite, userId);
            const result = sqlite.query('delete from passkey where userId = ?').run(userId);
            audit(sqlite, crypto, 'operator-passkeys-removed', userId, {count: result.changes});
            return {ok: true, command, userId, affected: {passkeys: result.changes}};
        }
        case 'send-recovery-invite': {
            confirmed(args);
            const targetEmail = normalizeEmail(stringArg(args, 'email'));
            const token = crypto.randomToken();
            const id = crypto.randomUUID();
            const now = new Date();
            sqlite
                .query(
                    `insert into user_invite
                        (id, creatorUserId, invitedEmail, tokenDigest, expiresAt, createdAt)
                     values (?, null, ?, ?, ?, ?)`,
                )
                .run(
                    id,
                    targetEmail,
                    tokenDigest(token, crypto),
                    new Date(now.getTime() + config.userInviteTtlSeconds * 1000).toISOString(),
                    now.toISOString(),
                );
            const url = context.invitationUrl({kind: 'recovery', token, email: targetEmail});
            await sendUserInvitation(context.email, targetEmail, url);
            audit(sqlite, crypto, 'operator-recovery-invite-sent', undefined, {
                inviteId: id,
                email: targetEmail,
            });
            return {ok: true, command, invite: {id, email: targetEmail}};
        }
        default:
            throw new Error(
                'Command must be find-user, inspect-grants, archive-user, revoke-sessions, remove-passkeys, or send-recovery-invite.',
            );
    }
}

function stringArg(args: Map<string, string | true>, name: string): string;
function stringArg(args: Map<string, string | true>, name: string, required: true): string;
function stringArg(args: Map<string, string | true>, name: string, required: false): string | undefined;
function stringArg(args: Map<string, string | true>, name: string, required = true) {
    const value = args.get(name);
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (required) throw new Error(`--${name} is required.`);
    return undefined;
}

function confirmed(args: Map<string, string | true>) {
    if (!args.has('confirm')) throw new Error('This command requires --confirm.');
}

function requireUser(sqlite: SqliteDatabase, userId: string) {
    if (!sqlite.query('select id from "user" where id = ?').get(userId)) {
        throw new Error('User does not exist.');
    }
}

function counts(sqlite: SqliteDatabase, userId: string) {
    requireUser(sqlite, userId);
    const count = (table: string) =>
        sqlite.query<{count: number}, [string]>(`select count(*) as count from ${table} where userId = ?`).get(userId)?.count ?? 0;
    return {grants: count('document_access'), sessions: count('session'), passkeys: count('passkey')};
}

function audit(
    sqlite: SqliteDatabase,
    crypto: ServerCrypto,
    kind: string,
    targetUserId?: string,
    details: Record<string, unknown> = {},
) {
    sqlite
        .query(
            `insert into audit_event (id, kind, targetUserId, detailsJson, createdAt)
             values (?, ?, ?, ?, ?)`,
        )
        .run(
            crypto.randomUUID(),
            kind,
            targetUserId ?? null,
            JSON.stringify(details),
            new Date().toISOString(),
        );
}
