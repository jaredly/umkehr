import {afterEach, describe, expect, it} from 'vitest';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {CapturedEmailSender} from './email';
import {createAuthenticatedCrdtRuntime} from './runtime';
import {applyMigrations, loadMigrations} from './migrations';
import {authenticatedNotesApp} from './test-support/authenticatedNotes';
import {testServerConfig} from './test-support/config';
import {testServerCrypto} from './test-support/crypto';
import {closeDatabase, openDatabase} from './test-support/nodeSqlite';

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

describe('authenticated CRDT runtime', () => {
    it('rejects a sync upgrade when an authenticated user has no document access', async () => {
        const path = join(tmpdir(), `umkehr-runtime-${crypto.randomUUID()}.sqlite`);
        paths.push(path);
        const database = openDatabase(path);
        applyMigrations(database, await loadMigrations());
        const email = new CapturedEmailSender();
        const runtime = createAuthenticatedCrdtRuntime({
            config: testServerConfig(),
            sqlite: database,
            authDatabase: database,
            apps: [authenticatedNotesApp],
            email,
            crypto: testServerCrypto,
            invitationUrl: input => `http://localhost:5173/?invite=${input.token}`,
        });
        try {
            const requested = await runtime.auth.handler(
                new Request('http://localhost:8790/api/auth/sign-in/magic-link', {
                    method: 'POST',
                    headers: {'content-type': 'application/json', origin: 'http://localhost:5173'},
                    body: JSON.stringify({
                        email: 'reader@example.com',
                        name: 'Reader',
                        callbackURL: 'http://localhost:5173/',
                    }),
                }),
            );
            expect(requested.status).toBe(200);
            const verified = await runtime.auth.handler(
                new Request(email.messages[0]!.url, {
                    redirect: 'manual',
                    headers: {origin: 'http://localhost:5173'},
                }),
            );
            const cookie = verified.headers
                .getSetCookie()
                .map(value => value.split(';', 1)[0])
                .join('; ');

            const result = await runtime.prepareSyncUpgrade(
                new Request(`http://localhost:8790/sync?docId=missing&actor=${crypto.randomUUID()}`, {
                    headers: {origin: 'http://localhost:5173', cookie},
                }),
            );

            expect(result.accepted).toBe(false);
            if (!result.accepted) expect(result.response.status).toBe(403);
        } finally {
            closeDatabase(database);
        }
    });
});
