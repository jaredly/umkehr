import {afterEach, describe, expect, it} from 'vitest';
import {schemaFingerprint, schemaFingerprintHash} from '@umkehr/crdt-app';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {CapturedEmailSender} from './email';
import {applyMigrations} from './migrations';
import {createAuthenticatedCrdtRuntime} from './runtime';
import {authenticatedNotesApp} from './test-support/authenticatedNotes';
import {testServerConfig} from './test-support/config';
import {testServerCrypto} from './test-support/crypto';
import {closeDatabase, openDatabase} from './test-support/nodeSqlite';

const paths: string[] = [];

afterEach(() => {
    for (const path of paths.splice(0)) {
        for (const suffix of ['', '-wal', '-shm']) {
            try { unlinkSync(`${path}${suffix}`); } catch { /* optional SQLite sidecar */ }
        }
    }
});

describe('local document provisioning', () => {
    it('imports once, preserves metadata, grants admin, and rejects cross-user actor claims', async () => {
        const path = join(tmpdir(), `umkehr-provision-${crypto.randomUUID()}.sqlite`);
        paths.push(path);
        const database = openDatabase(path);
        applyMigrations(database);
        const email = new CapturedEmailSender();
        const runtime = createAuthenticatedCrdtRuntime({
            config: testServerConfig(), sqlite: database, authDatabase: database,
            apps: [authenticatedNotesApp], email, crypto: testServerCrypto,
            invitationUrl: input => `http://localhost:5173/?invite=${input.token}`,
        });
        try {
            const adaCookie = await signIn(runtime, email, 'ada@example.com');
            const actor = crypto.randomUUID();
            const payload = provisionPayload(actor);

            const created = await provision(runtime, adaCookie, payload);
            expect(created.status).toBe(201);
            expect(await created.json()).toEqual({document: expect.objectContaining({
                docId: payload.docId, title: 'Offline draft', accessLevel: 'admin',
            })});

            const repeated = await provision(runtime, adaCookie, payload);
            expect(repeated.status).toBe(200);
            expect(database.query<{count: number}, []>('select count(*) as count from documents').get()?.count).toBe(1);
            expect(database.query<{count: number}, []>('select count(*) as count from branch_events').get()?.count).toBe(1);

            const nextTimestamp = `${String(Date.now() + 1).padStart(15, '0')}:00000:${actor}`;
            const pollPayload = {
                version: 1, docId: payload.docId, actor,
                appId: authenticatedNotesApp.id,
                schemaVersion: authenticatedNotesApp.schemaVersion,
                schemaFingerprint: schemaFingerprint(authenticatedNotesApp),
                schemaFingerprintHash: schemaFingerprintHash(authenticatedNotesApp),
                cursors: [{branchId: 'main', lastSeenEventIndex: 1}],
                pendingEvents: [{
                    kind: 'update', docId: payload.docId, branchId: 'main', eventIndex: 2,
                    origin: actor, hlcTimestamp: nextTimestamp, receivedAt: new Date().toISOString(),
                    update: {op: 'set', path: [], value: 'Polled', ts: nextTimestamp},
                }],
            } as const;
            const firstPoll = await poll(runtime, adaCookie, pollPayload);
            expect(firstPoll.status).toBe(200);
            expect(await firstPoll.json()).toEqual(expect.objectContaining({
                kind: 'success',
                acknowledgements: [expect.objectContaining({hlcTimestamp: nextTimestamp, eventIndex: 2})],
            }));
            const duplicatePoll = await poll(runtime, adaCookie, pollPayload);
            expect(duplicatePoll.status).toBe(200);
            expect(database.query<{count: number}, []>('select count(*) as count from branch_events').get()?.count).toBe(2);

            const benCookie = await signIn(runtime, email, 'ben@example.com');
            const conflict = await provision(runtime, benCookie, {
                ...provisionPayload(actor),
                provisioningId: crypto.randomUUID(),
                docId: `doc-${crypto.randomUUID()}`,
            });
            expect(conflict.status).toBe(409);
            expect(database.query<{count: number}, []>('select count(*) as count from documents').get()?.count).toBe(1);
        } finally {
            closeDatabase(database);
        }
    });
});

async function signIn(
    runtime: ReturnType<typeof createAuthenticatedCrdtRuntime>,
    email: CapturedEmailSender,
    address: string,
) {
    await runtime.auth.handler(new Request('http://localhost:8790/api/auth/sign-in/magic-link', {
        method: 'POST',
        headers: {'content-type': 'application/json', origin: 'http://localhost:5173'},
        body: JSON.stringify({email: address, name: address, callbackURL: 'http://localhost:5173/'}),
    }));
    const verified = await runtime.auth.handler(new Request(email.messages.at(-1)!.url, {
        redirect: 'manual', headers: {origin: 'http://localhost:5173'},
    }));
    return verified.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
}

function poll(
    runtime: ReturnType<typeof createAuthenticatedCrdtRuntime>,
    cookie: string,
    payload: object,
) {
    return runtime.handleRequest(new Request('http://localhost:8790/api/documents/poll', {
        method: 'POST',
        headers: {'content-type': 'application/json', origin: 'http://localhost:5173', cookie},
        body: JSON.stringify(payload),
    }));
}

function provision(
    runtime: ReturnType<typeof createAuthenticatedCrdtRuntime>,
    cookie: string,
    payload: ReturnType<typeof provisionPayload>,
) {
    return runtime.handleRequest(new Request('http://localhost:8790/api/documents/import', {
        method: 'POST',
        headers: {'content-type': 'application/json', origin: 'http://localhost:5173', cookie},
        body: JSON.stringify(payload),
    }));
}

function provisionPayload(actor: string) {
    const docId = `doc-${crypto.randomUUID()}`;
    const timestamp = `${String(Date.now()).padStart(15, '0')}:00000:${actor}`;
    const now = new Date().toISOString();
    return {
        provisioningId: crypto.randomUUID(), title: 'Offline draft', actorSessionIds: [actor],
        docId, appId: authenticatedNotesApp.id, schemaVersion: authenticatedNotesApp.schemaVersion,
        schemaFingerprint: schemaFingerprint(authenticatedNotesApp),
        schemaFingerprintHash: schemaFingerprintHash(authenticatedNotesApp),
        importedAt: now, importedBy: actor,
        branches: [{docId, branchId: 'main', name: 'main', tipEventIndex: 1, createdAt: now, updatedAt: now}],
        events: [{
            kind: 'update', docId, branchId: 'main', eventIndex: 1, origin: actor,
            hlcTimestamp: timestamp, receivedAt: now,
            update: {op: 'set', path: [], value: 'Saved offline', ts: timestamp},
        }],
        artifacts: [],
    } as const;
}
