import {Buffer} from 'node:buffer';
import {AccessService, normalizeEmail, tokenDigest} from './access';
import {serverConfigFromEnv} from './config';
import {assertDatabaseMigrated, closeDatabase, openDatabase} from './database';
import {createEmailSender, sendUserInvitation} from './email';

const config = serverConfigFromEnv();
const database = openDatabase(config.databasePath);

try {
    assertDatabaseMigrated(database);
    const [command, ...rawArgs] = process.argv.slice(2);
    const args = parseArgs(rawArgs);
    const result = await run(command, args);
    console.log(JSON.stringify(result, null, 2));
} catch (error) {
    console.error(JSON.stringify({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
    }, null, 2));
    process.exitCode = 1;
} finally {
    closeDatabase(database);
}

async function run(command: string | undefined, args: Map<string, string | true>) {
    switch (command) {
        case 'find-user': {
            const id = stringArg(args, 'id', false);
            const email = stringArg(args, 'email', false);
            if (!id && !email) throw new Error('find-user requires --id or --email.');
            const user = id
                ? database.query('select id, email, name, emailVerified, archivedAt, createdAt, updatedAt from "user" where id = ?').get(id)
                : database.query('select id, email, name, emailVerified, archivedAt, createdAt, updatedAt from "user" where email = ?').get(normalizeEmail(email!));
            return {ok: true, user: user ?? null};
        }
        case 'inspect-grants': {
            const userId = stringArg(args, 'id');
            const grants = database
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
            const before = counts(userId);
            new AccessService(database).archiveUser(userId, {
                allowOrphanedDocuments: args.has('allow-orphaned-documents'),
            });
            return {ok: true, command, userId, affected: before};
        }
        case 'revoke-sessions': {
            confirmed(args);
            const userId = stringArg(args, 'id');
            requireUser(userId);
            const result = database.query('delete from session where userId = ?').run(userId);
            audit('operator-sessions-revoked', userId, {count: result.changes});
            return {ok: true, command, userId, affected: {sessions: result.changes}};
        }
        case 'remove-passkeys': {
            confirmed(args);
            const userId = stringArg(args, 'id');
            requireUser(userId);
            const result = database.query('delete from passkey where userId = ?').run(userId);
            audit('operator-passkeys-removed', userId, {count: result.changes});
            return {ok: true, command, userId, affected: {passkeys: result.changes}};
        }
        case 'send-recovery-invite': {
            confirmed(args);
            const targetEmail = normalizeEmail(stringArg(args, 'email'));
            const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
            const id = crypto.randomUUID();
            const now = new Date();
            database
                .query(
                    `insert into user_invite
                        (id, creatorUserId, invitedEmail, tokenDigest, expiresAt, createdAt)
                     values (?, null, ?, ?, ?, ?)`,
                )
                .run(
                    id,
                    targetEmail,
                    tokenDigest(token),
                    new Date(now.getTime() + config.userInviteTtlSeconds * 1000).toISOString(),
                    now.toISOString(),
                );
            const url = new URL('/', config.baseUrl);
            url.searchParams.set('invite', token);
            url.searchParams.set('email', targetEmail);
            await sendUserInvitation(createEmailSender(config), targetEmail, url.toString());
            audit('operator-recovery-invite-sent', undefined, {inviteId: id, email: targetEmail});
            return {ok: true, command, invite: {id, email: targetEmail}};
        }
        default:
            throw new Error(
                'Command must be find-user, inspect-grants, archive-user, revoke-sessions, remove-passkeys, or send-recovery-invite.',
            );
    }
}

function parseArgs(values: string[]) {
    const result = new Map<string, string | true>();
    for (let index = 0; index < values.length; index++) {
        const value = values[index]!;
        if (!value.startsWith('--')) throw new Error(`Unexpected argument: ${value}`);
        const key = value.slice(2);
        const next = values[index + 1];
        if (!next || next.startsWith('--')) result.set(key, true);
        else {
            result.set(key, next);
            index++;
        }
    }
    return result;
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

function requireUser(userId: string) {
    if (!database.query('select id from "user" where id = ?').get(userId)) {
        throw new Error('User does not exist.');
    }
}

function counts(userId: string) {
    requireUser(userId);
    const count = (table: string) =>
        database.query<{count: number}, [string]>(`select count(*) as count from ${table} where userId = ?`).get(userId)?.count ?? 0;
    return {grants: count('document_access'), sessions: count('session'), passkeys: count('passkey')};
}

function audit(kind: string, targetUserId?: string, details: Record<string, unknown> = {}) {
    database
        .query(
            `insert into audit_event (id, kind, targetUserId, detailsJson, createdAt)
             values (?, ?, ?, ?, ?)`,
        )
        .run(crypto.randomUUID(), kind, targetUserId ?? null, JSON.stringify(details), new Date().toISOString());
}
