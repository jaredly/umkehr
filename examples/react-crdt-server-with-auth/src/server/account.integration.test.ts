import {afterEach, describe, expect, it} from 'bun:test';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {AccessService} from './access';
import {handleAccountApi} from './api';
import {createAuth} from './auth';
import {handleAuthRequest} from './authHandler';
import {serverConfigFromEnv} from './config';
import {closeDatabase, openDatabase} from './database';
import {CapturedEmailSender} from './email';
import {applyMigrations, loadMigrations} from './migrations';

const paths: string[] = [];

afterEach(() => {
    for (const path of paths.splice(0)) {
        for (const suffix of ['', '-wal', '-shm']) {
            try {
                unlinkSync(`${path}${suffix}`);
            } catch {
                // SQLite may not create every sidecar file.
            }
        }
    }
});

describe('account lifecycle integration', () => {
    it('silently gates new magic-link signup by an email-bound invitation', async () => {
        const fixture = await createFixture('invite-only');
        try {
            insertUser(fixture.database, 'inviter', 'inviter@example.com', 'Inviter');
            const invite = fixture.access.createUserInvite('inviter', 'new@example.com', 600);

            const denied = await requestMagicLink(fixture, 'other@example.com');
            expect(denied.status).toBe(200);
            expect(await denied.json()).toEqual({status: true});
            expect(fixture.email.messages).toHaveLength(0);

            const allowed = await requestMagicLink(fixture, 'new@example.com', invite.token);
            expect(allowed.status).toBe(200);
            expect(fixture.email.messages).toHaveLength(1);
        } finally {
            fixture.close();
        }
    });

    it('completes a profile and archives a fresh session', async () => {
        const fixture = await createFixture('open');
        try {
            const cookie = await signIn(fixture, 'ada@example.com');
            const profile = await handleAccountApi(
                new Request('http://localhost:5173/api/profile', {
                    method: 'PATCH',
                    headers: {'content-type': 'application/json', cookie},
                    body: JSON.stringify({displayName: 'Ada Lovelace'}),
                }),
                fixture.auth,
                fixture.config,
                fixture.database,
                fixture.access,
            );
            expect(profile?.status).toBe(200);
            expect(await profile?.json()).toMatchObject({
                user: {name: 'Ada Lovelace', profileComplete: true},
            });

            const archive = await handleAccountApi(
                new Request('http://localhost:5173/api/account/archive', {
                    method: 'POST',
                    headers: {cookie},
                }),
                fixture.auth,
                fixture.config,
                fixture.database,
                fixture.access,
            );
            expect(archive?.status).toBe(200);
            expect(
                fixture.database
                    .query<{archivedAt: string | null}, []>(
                        'select archivedAt from "user" where email = \'ada@example.com\'',
                    )
                    .get()?.archivedAt,
            ).toBeTruthy();
            expect(fixture.database.query<{count: number}, []>('select count(*) as count from session').get()?.count).toBe(0);
        } finally {
            fixture.close();
        }
    });

    it('reactivates an archived email as the same user without grants', async () => {
        const fixture = await createFixture('invite-only');
        try {
            insertUser(fixture.database, 'ada', 'ada@example.com', 'Ada');
            fixture.database
                .query('update "user" set archivedAt = ? where id = ?')
                .run('2026-07-16T00:00:00.000Z', 'ada');

            const cookie = await signIn(fixture, 'ada@example.com');
            expect(cookie).toContain('better-auth.session_token=');
            expect(
                fixture.database
                    .query<{id: string; archivedAt: string | null}, []>(
                        'select id, archivedAt from "user" where email = \'ada@example.com\'',
                    )
                    .get(),
            ).toEqual({id: 'ada', archivedAt: null});
            expect(fixture.database.query<{count: number}, []>('select count(*) as count from document_access').get()?.count).toBe(0);
        } finally {
            fixture.close();
        }
    });

    it('returns a stable fresh-auth error instead of throwing through an auth route', async () => {
        const fixture = await createFixture('open');
        try {
            const cookie = await signIn(fixture, 'ada@example.com');
            fixture.database
                .query('update session set createdAt = ?')
                .run('2020-01-01T00:00:00.000Z');
            const response = await handleAuthRequest(
                new Request('http://localhost:5173/api/auth/passkey/delete-passkey', {
                    method: 'POST',
                    headers: {'content-type': 'application/json', cookie},
                    body: JSON.stringify({id: 'missing'}),
                }),
                fixture.auth,
                fixture.config,
                fixture.database,
                fixture.access,
            );
            expect(response.status).toBe(403);
            expect(await response.json()).toEqual({
                error: {
                    code: 'fresh-auth-required',
                    message: 'Recent authentication is required.',
                },
            });
        } finally {
            fixture.close();
        }
    });
});

async function createFixture(signupMode: 'open' | 'invite-only') {
    const path = join(tmpdir(), `umkehr-account-${crypto.randomUUID()}.sqlite`);
    paths.push(path);
    const database = openDatabase(path);
    await applyMigrations(database, await loadMigrations());
    const config = serverConfigFromEnv({
        AUTH_SECRET: 'test-secret-with-at-least-thirty-two-characters',
        AUTH_SERVER_BASE_URL: 'http://localhost:5173',
        AUTH_TRUSTED_ORIGINS: 'http://localhost:5173',
        AUTH_RP_ID: 'localhost',
        AUTH_RP_ORIGIN: 'http://localhost:5173',
        AUTH_SIGNUP_MODE: signupMode,
    });
    const email = new CapturedEmailSender();
    const access = new AccessService(database);
    const auth = createAuth(config, database, email, access);
    return {
        database,
        config,
        email,
        access,
        auth,
        close: () => closeDatabase(database),
    };
}

async function requestMagicLink(
    fixture: Awaited<ReturnType<typeof createFixture>>,
    email: string,
    inviteToken?: string,
) {
    return handleAuthRequest(
        new Request('http://localhost:5173/api/auth/sign-in/magic-link', {
            method: 'POST',
            headers: {'content-type': 'application/json', origin: 'http://localhost:5173'},
            body: JSON.stringify({
                email,
                name: email,
                callbackURL: '/',
                metadata: inviteToken ? {inviteToken} : undefined,
            }),
        }),
        fixture.auth,
        fixture.config,
        fixture.database,
        fixture.access,
    );
}

async function signIn(fixture: Awaited<ReturnType<typeof createFixture>>, email: string) {
    const sent = await requestMagicLink(fixture, email);
    expect(sent.status).toBe(200);
    const message = fixture.email.messages.at(-1);
    if (!message) throw new Error('Magic link was not captured.');
    const verified = await handleAuthRequest(
        new Request(message.url, {redirect: 'manual', headers: {origin: 'http://localhost:5173'}}),
        fixture.auth,
        fixture.config,
        fixture.database,
        fixture.access,
    );
    expect(verified.status).toBe(302);
    return verified.headers
        .getSetCookie()
        .map(value => value.split(';', 1)[0])
        .join('; ');
}

function insertUser(
    database: ReturnType<typeof openDatabase>,
    id: string,
    email: string,
    name: string,
) {
    const now = new Date().toISOString();
    database
        .query(
            `insert into "user"
                (id, name, email, emailVerified, createdAt, updatedAt, profileComplete)
             values (?, ?, ?, 1, ?, ?, 1)`,
        )
        .run(id, name, email, now, now);
}
