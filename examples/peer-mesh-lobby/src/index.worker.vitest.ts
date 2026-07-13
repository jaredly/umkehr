/// <reference types="@cloudflare/vitest-pool-workers/types" />

import {env} from 'cloudflare:workers';
import {createExecutionContext, reset, runInDurableObject, waitOnExecutionContext} from 'cloudflare:test';
import {afterEach, describe, expect, it} from 'vitest';
import {defaultLobbyConfig} from './config';
import worker, {type Env} from './index.worker';
import {DurableObjectPublicLobbyStore} from './store.cloudflare';

type WorkerEnv = Env;

declare global {
    namespace Cloudflare {
        interface Env extends WorkerEnv {}
    }
}

afterEach(async () => {
    await reset();
});

describe('Cloudflare Worker lobby', () => {
    it('serves health and configured kinds through the Durable Object binding', async () => {
        const health = await workerRequest('GET', '/health');
        expect(health.status).toBe(200);
        expect(await health.json()).toEqual({ok: true});

        const kinds = await workerRequest('GET', '/api/kinds');
        expect(kinds.status).toBe(200);
        expect(await kinds.json()).toEqual({
            kinds: [
                {
                    kind: 'jigsaw',
                    title: 'Jigsaw with Strangers',
                    joinUrlPattern: 'https://jigsaws.example/join?game={id}',
                },
            ],
        });
    });

    it('creates, lists, joins, resumes, and heartbeats with Durable Object storage', async () => {
        const created = await jsonRequest('POST', '/api/games', createBody('peer-one'));
        expect(created.status).toBe(201);
        const createdBody = await created.json() as {
            game: {gameId: string; activePeerCount: number; joinUrl: string};
            admissionToken: string;
        };
        expect(createdBody.game.activePeerCount).toBe(1);
        expect(createdBody.game.joinUrl).toBe(`https://jigsaws.example/join?game=${createdBody.game.gameId}`);
        expect(typeof createdBody.admissionToken).toBe('string');
        expect(JSON.stringify(createdBody)).not.toContain('image');

        const listed = await jsonRequest('GET', '/api/games');
        const listedBody = await listed.json() as {games: Array<{gameId: string; activePeerCount: number}>};
        expect(listedBody.games.map((game) => game.gameId)).toEqual([createdBody.game.gameId]);

        const joined = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/join`, {});
        expect(joined.status).toBe(200);
        const joinedBody = await joined.json() as {
            admissionToken: string;
            bootstrapPeers: Array<{peerId: string}>;
        };
        expect(typeof joinedBody.admissionToken).toBe('string');
        expect(joinedBody.bootstrapPeers.map((peer) => peer.peerId)).toEqual(['peer-one']);

        const resumed = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/resume`, {
            peerId: 'peer-two',
            actor: 'actor-two',
            admissionToken: joinedBody.admissionToken,
        });
        expect(resumed.status).toBe(200);
        const resumedBody = await resumed.json() as {
            game: {activePeerCount: number};
            peer: {peerId: string};
            bootstrapPeers: Array<{peerId: string}>;
        };
        expect(resumedBody.peer.peerId).toBe('peer-two');
        expect(resumedBody.game.activePeerCount).toBe(2);
        expect(resumedBody.bootstrapPeers.map((peer) => peer.peerId)).toEqual(['peer-one']);

        const heartbeat = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/peers`, {
            peerId: 'peer-two',
            actor: 'actor-two',
            admissionToken: joinedBody.admissionToken,
        });
        expect(heartbeat.status).toBe(200);
        expect(((await heartbeat.json()) as {peer: {peerId: string}}).peer.peerId).toBe('peer-two');
    });

    it('uses CF-Connecting-IP for store create limits and ignores spoofed X-Forwarded-For headers', async () => {
        const first = await jsonRequest('POST', '/api/games', createBody('peer-one'), {
            'cf-connecting-ip': '203.0.113.10',
            'x-forwarded-for': '198.51.100.1',
        });
        expect(first.status).toBe(201);

        const spoofed = await jsonRequest('POST', '/api/games', createBody('peer-two'), {
            'cf-connecting-ip': '203.0.113.10',
            'x-forwarded-for': '198.51.100.2',
        });
        expect(spoofed.status).toBe(429);
        expect(((await spoofed.json()) as {error: {code: string}}).error.code).toBe('rate_limited');

        const differentConnectingIp = await jsonRequest('POST', '/api/games', createBody('peer-three'), {
            'cf-connecting-ip': '203.0.113.11',
            'x-forwarded-for': '198.51.100.2',
        });
        expect(differentConnectingIp.status).toBe(201);
    });

    it('leaves protocol rate limiting to Cloudflare controls', async () => {
        for (let index = 0; index < 35; index++) {
            const response = await workerRequest('GET', '/api/games', undefined, {
                'cf-connecting-ip': '203.0.113.20',
            });
            expect(response.status).toBe(200);
        }
    });

    it('rejects image-bearing requests in the Worker runtime', async () => {
        const response = await jsonRequest('POST', '/api/games', {
            ...createBody('peer-image'),
            metadata: {imageUrl: 'https://example.test/image.jpg'},
        });

        expect(response.status).toBe(400);
        expect(((await response.json()) as {error: {code: string}}).error.code).toBe('image_forbidden');
    });

    it('binds admission tokens to one peer id', async () => {
        const created = await jsonRequest('POST', '/api/games', createBody('peer-token'));
        expect(created.status).toBe(201);
        const gameId = ((await created.json()) as {game: {gameId: string}}).game.gameId;

        const joined = await jsonRequest('POST', `/api/games/${gameId}/join`, {});
        const admissionToken = ((await joined.json()) as {admissionToken: string}).admissionToken;

        const firstPeer = await jsonRequest('POST', `/api/games/${gameId}/peers`, {
            peerId: 'peer-token-two',
            admissionToken,
        });
        expect(firstPeer.status).toBe(200);

        const secondPeer = await jsonRequest('POST', `/api/games/${gameId}/peers`, {
            peerId: 'peer-token-three',
            admissionToken,
        });
        expect(secondPeer.status).toBe(403);
        expect(((await secondPeer.json()) as {error: {code: string}}).error.code).toBe('unauthorized');
    });

    it('archives stale games through Durable Object SQL storage', async () => {
        const stub = env.PEER_MESH_LOBBY.getByName('stale-cleanup-test');
        const result = await runInDurableObject(stub, async (_instance, state) => {
            const store = new DurableObjectPublicLobbyStore(state.storage, () => defaultLobbyConfig);
            const now = new Date('2026-07-04T12:00:00.000Z');
            const stale = new Date('2026-07-04T12:02:01.000Z');
            const created = await store.createGame(createBody('peer-stale'), '203.0.113.30', now);
            const before = await store.listGames(now);
            const after = await store.listGames(stale);
            let joinCode = 'none';
            try {
                await store.joinGame(created.game.gameId, stale);
            } catch (error) {
                joinCode = (error as {code?: string}).code ?? 'unknown';
            }
            return {before: before.length, after: after.length, joinCode};
        });

        expect(result).toEqual({before: 1, after: 0, joinCode: 'archived'});
    });
});

async function workerRequest(method: string, path: string, body?: BodyInit, headers: HeadersInit = {}) {
    const ctx = createExecutionContext();
    const response = await worker.fetch(new Request(`http://localhost${path}`, {
        method,
        headers,
        body,
    }), env as Env, ctx);
    await waitOnExecutionContext(ctx);
    return response;
}

function jsonRequest(method: string, path: string, body?: unknown, headers: HeadersInit = {}) {
    return workerRequest(method, path, body === undefined ? undefined : JSON.stringify(body), {
        'content-type': 'application/json',
        'cf-connecting-ip': '203.0.113.80',
        ...headers,
    });
}

function createBody(peerId: string) {
    return {
        kind: 'jigsaw',
        gameId: `game-${peerId}`,
        creatorPeerId: peerId,
        actor: `actor-${peerId}`,
        metadata: {
            pieces: '60',
            board: 'Voronoi',
            surface: 'Plane',
            tabs: 'Off',
        },
    };
}
