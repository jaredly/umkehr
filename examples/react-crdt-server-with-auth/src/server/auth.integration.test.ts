import {afterEach, describe, expect, it} from 'bun:test';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createAuth} from './auth';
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

describe('Better Auth Bun integration', () => {
    it('creates a verified session from a hashed magic link and generates passkey options', async () => {
        const path = join(tmpdir(), `umkehr-auth-${crypto.randomUUID()}.sqlite`);
        paths.push(path);
        const database = openDatabase(path);
        const config = serverConfigFromEnv({
            AUTH_SECRET: 'test-secret-with-at-least-thirty-two-characters',
            AUTH_SERVER_BASE_URL: 'http://localhost:8790',
            AUTH_TRUSTED_ORIGINS: 'http://localhost:5173',
            AUTH_RP_ID: 'localhost',
            AUTH_RP_ORIGIN: 'http://localhost:5173',
        });
        const email = new CapturedEmailSender();
        try {
            applyMigrations(database, await loadMigrations());
            const auth = createAuth(config, database, email);
            const signIn = await auth.handler(
                new Request(`${config.baseUrl}/api/auth/sign-in/magic-link`, {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        origin: 'http://localhost:5173',
                    },
                    body: JSON.stringify({
                        email: 'Ada@Example.com',
                        name: 'Ada',
                        callbackURL: 'http://localhost:5173/',
                    }),
                }),
            );
            expect(signIn.status).toBe(200);
            expect(email.messages).toHaveLength(1);

            const delivered = email.messages[0];
            if (!delivered) throw new Error('Magic-link email was not captured.');
            const token = new URL(delivered.url).searchParams.get('token');
            expect(token).toBeTruthy();
            const stored = database
                .query<{value: string}, []>('select value from verification')
                .get()?.value;
            expect(stored).toBeTruthy();
            expect(stored).not.toContain(token ?? '');

            const verified = await auth.handler(
                new Request(delivered.url, {
                    redirect: 'manual',
                    headers: {origin: 'http://localhost:5173'},
                }),
            );
            expect(verified.status).toBe(302);
            const cookie = cookieHeaderFrom(verified.headers);
            expect(cookie).toContain('better-auth.session_token=');

            const session = await auth.handler(
                new Request(`${config.baseUrl}/api/auth/get-session`, {
                    headers: {cookie, origin: 'http://localhost:5173'},
                }),
            );
            expect(session.status).toBe(200);
            expect(await session.json()).toMatchObject({
                user: {
                    email: 'ada@example.com',
                    emailVerified: true,
                },
            });

            const options = await auth.handler(
                new Request(`${config.baseUrl}/api/auth/passkey/generate-register-options`, {
                    headers: {cookie, origin: 'http://localhost:5173'},
                }),
            );
            expect(options.status).toBe(200);
            expect(await options.json()).toMatchObject({
                rp: {id: 'localhost'},
                user: {name: 'ada@example.com'},
            });
        } finally {
            closeDatabase(database);
        }
    });
});

function cookieHeaderFrom(headers: Headers) {
    const values = headers.getSetCookie();
    return values.map(value => value.split(';', 1)[0]).join('; ');
}
