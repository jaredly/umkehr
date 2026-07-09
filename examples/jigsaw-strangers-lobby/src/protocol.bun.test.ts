import {afterEach, beforeEach, describe, expect, it} from 'bun:test';
import {handleLobbyRequest} from './protocol';
import {SqlitePublicLobbyStore} from './store.bun';

let store: SqlitePublicLobbyStore;

beforeEach(() => {
    store = new SqlitePublicLobbyStore(':memory:');
});

afterEach(() => {
    store.close();
});

describe('lobby protocol', () => {
    it('serves health', async () => {
        const response = await request('GET', '/health');
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ok: true});
    });

    it('creates, lists, joins, heartbeats, and archives with image-free responses', async () => {
        const created = await jsonRequest('POST', '/api/games', createBody('peer-one'));
        expect(created.status).toBe(201);
        const createdBody = await created.json();
        expect(createdBody.game.joinCount).toBe(1);
        expect(createdBody.game.activePeerCount).toBe(1);
        expect(JSON.stringify(createdBody)).not.toContain('image');

        const listed = await jsonRequest('GET', '/api/games');
        const listedBody = await listed.json();
        expect(listedBody.games).toHaveLength(1);
        expect(JSON.stringify(listedBody)).not.toContain('image');

        const joined = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/join`, {});
        const joinedBody = await joined.json();
        expect(joinedBody.game.joinCount).toBe(1);
        expect(joinedBody.game.activePeerCount).toBe(1);
        expect(joinedBody.bootstrapPeers[0].peerId).toBe('peer-one');
        expect(JSON.stringify(joinedBody)).not.toContain('image');

        const resumed = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/resume`, {
            peerId: 'peer-two',
            actor: 'actor-two',
        });
        const resumedBody = await resumed.json();
        expect(resumed.status).toBe(200);
        expect(resumedBody.peer.peerId).toBe('peer-two');
        expect(resumedBody.game.joinCount).toBe(2);
        expect(resumedBody.bootstrapPeers.map((peer: {peerId: string}) => peer.peerId)).toEqual(['peer-one']);
        expect(JSON.stringify(resumedBody)).not.toContain('image');

        const heartbeat = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/peers`, {
            peerId: 'peer-two',
            actor: 'actor-two',
        });
        expect(heartbeat.status).toBe(200);
        expect((await heartbeat.json()).peer.peerId).toBe('peer-two');

        const archived = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/archive`, {});
        expect(archived.status).toBe(200);
        expect((await jsonRequest('GET', '/api/games').then((response) => response.json())).games).toEqual([]);
    });

    it('rejects malformed and oversized requests', async () => {
        expect((await request('POST', '/api/games', '{')).status).toBe(400);
        expect((await request('POST', '/api/games', 'x'.repeat(9000))).status).toBe(413);
        const invalid = await jsonRequest('POST', '/api/games', {...createBody('peer-one'), pieceCount: 0});
        expect(invalid.status).toBe(400);
        expect((await invalid.json()).error.code).toBe('bad_request');
    });

    it('rejects image-bearing requests', async () => {
        const response = await jsonRequest('POST', '/api/games', {
            ...createBody('peer-one'),
            imageUrl: 'https://example.test/image.jpg',
        });

        expect(response.status).toBe(400);
        expect((await response.json()).error.code).toBe('image_forbidden');

        await jsonRequest('POST', '/api/games', createBody('peer-two'));
        const resume = await jsonRequest('POST', '/api/games/game-peer-two/resume', {
            peerId: 'peer-resume',
            imageData: 'hidden',
        });
        expect(resume.status).toBe(400);
        expect((await resume.json()).error.code).toBe('image_forbidden');
    });

    it('maps store errors to structured protocol errors', async () => {
        await jsonRequest('POST', '/api/games', createBody('peer-one'));
        const rateLimited = await jsonRequest('POST', '/api/games', createBody('peer-two'));
        expect(rateLimited.status).toBe(429);
        expect((await rateLimited.json()).error.code).toBe('rate_limited');

        const missingJoin = await jsonRequest('POST', '/api/games/missing/join', {});
        expect(missingJoin.status).toBe(404);
        expect((await missingJoin.json()).error.code).toBe('not_found');

        const missingResume = await jsonRequest('POST', '/api/games/missing/resume', {
            peerId: 'peer-two',
        });
        expect(missingResume.status).toBe(404);
        expect((await missingResume.json()).error.code).toBe('not_found');
    });

    it('allows local dev CORS only when configured', async () => {
        const response = await handleLobbyRequest(
            new Request('http://localhost/api/games', {
                method: 'GET',
                headers: {origin: 'http://127.0.0.1:5173'},
            }),
            store,
            {devCors: true},
        );
        expect(response.headers.get('access-control-allow-origin')).toBe('http://127.0.0.1:5173');
    });
});

function jsonRequest(method: string, path: string, body?: unknown) {
    return request(method, path, body === undefined ? undefined : JSON.stringify(body), {
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.80',
    });
}

function request(method: string, path: string, body?: BodyInit, headers: HeadersInit = {}) {
    return handleLobbyRequest(
        new Request(`http://localhost${path}`, {
            method,
            headers,
            body,
        }),
        store,
        {devCors: true},
    );
}

function createBody(peerId: string) {
    return {
        gameId: `game-${peerId}`,
        creatorPeerId: peerId,
        actor: `actor-${peerId}`,
        boardType: 'voronoi',
        surface: 'plane',
        tabs: false,
        pieceCount: 60,
    };
}
