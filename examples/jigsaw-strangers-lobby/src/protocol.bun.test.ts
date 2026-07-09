import {afterEach, beforeEach, describe, expect, it} from 'bun:test';
import {createMemoryLobbyRateLimiter, handleLobbyRequest} from './protocol';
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
        expect(typeof createdBody.admissionToken).toBe('string');
        expect(JSON.stringify(createdBody)).not.toContain('image');

        const listed = await jsonRequest('GET', '/api/games');
        const listedBody = await listed.json();
        expect(listedBody.games).toHaveLength(1);
        expect(JSON.stringify(listedBody)).not.toContain('image');

        const joined = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/join`, {});
        const joinedBody = await joined.json();
        expect(typeof joinedBody.admissionToken).toBe('string');
        expect(joinedBody.game.joinCount).toBe(1);
        expect(joinedBody.game.activePeerCount).toBe(1);
        expect(joinedBody.bootstrapPeers[0].peerId).toBe('peer-one');
        expect(JSON.stringify(joinedBody)).not.toContain('image');

        const resumed = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/resume`, {
            peerId: 'peer-two',
            actor: 'actor-two',
            admissionToken: joinedBody.admissionToken,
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
            admissionToken: joinedBody.admissionToken,
        });
        expect(heartbeat.status).toBe(200);
        expect((await heartbeat.json()).peer.peerId).toBe('peer-two');

        const archiveGone = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/archive`, {});
        expect(archiveGone.status).toBe(404);
    });

    it('rejects malformed and oversized requests', async () => {
        expect((await request('POST', '/api/games', '{', {'content-type': 'application/json'})).status).toBe(400);
        expect((await request('POST', '/api/games', 'x'.repeat(9000), {'content-type': 'application/json'})).status).toBe(413);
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
            admissionToken: 'admission-token-missing',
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

    it('rejects wrong content type and disallowed mutation origins', async () => {
        expect((await request('POST', '/api/games', JSON.stringify(createBody('peer-one')))).status).toBe(415);

        const response = await handleLobbyRequest(
            new Request('https://lobby.example.test/api/games', {
                method: 'POST',
                headers: {
                    origin: 'https://evil.example.test',
                    'content-type': 'application/json',
                },
                body: JSON.stringify(createBody('peer-one')),
            }),
            store,
            {allowedOrigins: ['https://app.example.test']},
        );
        expect(response.status).toBe(403);
        expect((await response.json()).error.code).toBe('origin_forbidden');
    });

    it('rate limits public API buckets and resets after the window', async () => {
        const rateLimiter = createMemoryLobbyRateLimiter();
        let now = new Date('2026-07-04T12:00:00.000Z');

        for (let index = 0; index < 30; index++) {
            expect((await handleLobbyRequest(
                new Request('http://localhost/api/games', {method: 'GET'}),
                store,
                {rateLimiter, clientIp: '198.51.100.20', now: () => now},
            )).status).toBe(200);
        }

        const limited = await handleLobbyRequest(
            new Request('http://localhost/api/games', {method: 'GET'}),
            store,
            {rateLimiter, clientIp: '198.51.100.20', now: () => now},
        );
        expect(limited.status).toBe(429);
        expect(limited.headers.get('retry-after')).toBe('60');

        now = new Date('2026-07-04T12:01:01.000Z');
        expect((await handleLobbyRequest(
            new Request('http://localhost/api/games', {method: 'GET'}),
            store,
            {rateLimiter, clientIp: '198.51.100.20', now: () => now},
        )).status).toBe(200);
    });

    it('only trusts forwarded IP headers when configured', async () => {
        const first = await jsonRequest('POST', '/api/games', createBody('peer-one'), {
            'x-forwarded-for': '198.51.100.1',
        });
        expect(first.status).toBe(201);
        const spoofed = await jsonRequest('POST', '/api/games', createBody('peer-two'), {
            'x-forwarded-for': '198.51.100.2',
        });
        expect(spoofed.status).toBe(429);

        store.close();
        store = new SqlitePublicLobbyStore(':memory:');
        const trustedFirst = await jsonRequest('POST', '/api/games', createBody('peer-three'), {
            'x-forwarded-for': '198.51.100.3',
        }, {trustProxy: true});
        expect(trustedFirst.status).toBe(201);
        const trustedSecond = await jsonRequest('POST', '/api/games', createBody('peer-four'), {
            'x-forwarded-for': '198.51.100.4',
        }, {trustProxy: true});
        expect(trustedSecond.status).toBe(201);
    });
});

function jsonRequest(method: string, path: string, body?: unknown, headers: HeadersInit = {}, options = {}) {
    return request(method, path, body === undefined ? undefined : JSON.stringify(body), {
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.80',
        ...headers,
    }, options);
}

function request(method: string, path: string, body?: BodyInit, headers: HeadersInit = {}, options = {}) {
    return handleLobbyRequest(
        new Request(`http://localhost${path}`, {
            method,
            headers,
            body,
        }),
        store,
        {devCors: true, ...options},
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
