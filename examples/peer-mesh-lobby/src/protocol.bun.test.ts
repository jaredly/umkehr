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
    it('serves health and configured kinds', async () => {
        const health = await request('GET', '/health');
        expect(health.status).toBe(200);
        expect(await health.json()).toEqual({ok: true});

        const kinds = await request('GET', '/api/kinds');
        expect(kinds.status).toBe(200);
        expect(await kinds.json()).toEqual({
            kinds: [
                {
                    kind: 'jigsaw',
                    title: 'Jigsaw Strangers',
                    joinUrlPattern: 'https://jigsaws.example/join?game={id}',
                },
            ],
        });
    });

    it('creates, lists, joins, heartbeats, and omits image data', async () => {
        const created = await jsonRequest('POST', '/api/games', createBody('peer-one'));
        expect(created.status).toBe(201);
        const createdBody = await created.json();
        expect(createdBody.game).toMatchObject({
            kind: 'jigsaw',
            kindTitle: 'Jigsaw Strangers',
            activePeerCount: 1,
            maxPlayers: 10,
            completionPercent: 0,
            metadata: {pieces: '60', board: 'Voronoi', surface: 'Plane', tabs: 'Off'},
        });
        expect(createdBody.game.joinUrl).toBe(`https://jigsaws.example/join?game=${createdBody.game.gameId}`);
        expect(typeof createdBody.admissionToken).toBe('string');
        expect(JSON.stringify(createdBody)).not.toContain('image');

        const listed = await jsonRequest('GET', '/api/games');
        const listedBody = await listed.json();
        expect(listedBody.games).toHaveLength(1);
        expect(listedBody.games[0].kind).toBe('jigsaw');
        expect(JSON.stringify(listedBody)).not.toContain('image');

        const filtered = await jsonRequest('GET', '/api/games?kind=jigsaw');
        expect((await filtered.json()).games).toHaveLength(1);

        const unknownKind = await jsonRequest('GET', '/api/games?kind=unknown-kind');
        expect((await unknownKind.json()).games).toEqual([]);

        const joined = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/join`, {});
        const joinedBody = await joined.json();
        expect(typeof joinedBody.admissionToken).toBe('string');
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
        expect(resumedBody.game.activePeerCount).toBe(2);
        expect(resumedBody.bootstrapPeers.map((peer: {peerId: string}) => peer.peerId)).toEqual(['peer-one']);
        expect(JSON.stringify(resumedBody)).not.toContain('image');

        const heartbeat = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/peers`, {
            peerId: 'peer-two',
            actor: 'actor-two',
            admissionToken: joinedBody.admissionToken,
            completed: false,
            completionPercent: 40,
        });
        expect(heartbeat.status).toBe(200);
        expect((await heartbeat.json()).peer.peerId).toBe('peer-two');
        expect((await (await jsonRequest('GET', '/api/games')).json()).games[0].completionPercent).toBe(40);

        const completion = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/completion`, {
            peerId: 'peer-two',
            actor: 'actor-two',
            admissionToken: joinedBody.admissionToken,
            completed: true,
        });
        expect(completion.status).toBe(200);
        expect(await completion.json()).toMatchObject({
            completed: true,
            activePeerCount: 2,
            completedPeerCount: 1,
            requiredCompletedPeerCount: 2,
            archived: false,
        });

        const completionClear = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/completion`, {
            peerId: 'peer-two',
            actor: 'actor-two',
            admissionToken: joinedBody.admissionToken,
            completed: false,
        });
        expect(completionClear.status).toBe(200);
        expect(await completionClear.json()).toMatchObject({
            completed: false,
            completedPeerCount: 0,
            archived: false,
        });

        const archiveGone = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/archive`, {});
        expect(archiveGone.status).toBe(404);
    });

    it('archives and removes a public game after a one-active-peer completion report', async () => {
        const created = await jsonRequest('POST', '/api/games', createBody('peer-complete'));
        const createdBody = await created.json();

        const completion = await jsonRequest('POST', `/api/games/${createdBody.game.gameId}/completion`, {
            peerId: 'peer-complete',
            actor: 'actor-peer-complete',
            admissionToken: createdBody.admissionToken,
            completed: true,
        });

        expect(completion.status).toBe(200);
        expect(await completion.json()).toMatchObject({
            completed: true,
            activePeerCount: 1,
            completedPeerCount: 1,
            requiredCompletedPeerCount: 1,
            archived: true,
        });
        expect((await (await jsonRequest('GET', '/api/games')).json()).games).toEqual([]);
    });

    it('rejects malformed and oversized requests', async () => {
        expect((await request('POST', '/api/games', '{', {'content-type': 'application/json'})).status).toBe(400);
        expect((await request('POST', '/api/games', 'x'.repeat(9000), {'content-type': 'application/json'})).status).toBe(413);
        const invalid = await jsonRequest('POST', '/api/games', {...createBody('peer-one'), metadata: {pieces: 60}});
        expect(invalid.status).toBe(400);
        expect((await invalid.json()).error.code).toBe('bad_request');

        const invalidCompletion = await jsonRequest('POST', '/api/games/game-peer-one/completion', {
            peerId: 'peer-one',
            admissionToken: 'admission-token-peer',
            completed: 'yes',
        });
        expect(invalidCompletion.status).toBe(400);
        expect((await invalidCompletion.json()).error.code).toBe('bad_request');

        const invalidProgress = await jsonRequest('POST', '/api/games/game-peer-one/peers', {
            peerId: 'peer-one',
            admissionToken: 'admission-token-peer',
            completionPercent: 45,
        });
        expect(invalidProgress.status).toBe(400);
        expect((await invalidProgress.json()).error.code).toBe('bad_request');
    });

    it('rejects unknown kinds, excess metadata, and image-bearing requests', async () => {
        const unknownKind = await jsonRequest('POST', '/api/games', {...createBody('peer-one'), kind: 'unknown-kind'});
        expect(unknownKind.status).toBe(400);
        expect((await unknownKind.json()).error.code).toBe('bad_kind');

        const tooMuchMetadata = await jsonRequest('POST', '/api/games', {
            ...createBody('peer-two'),
            metadata: Object.fromEntries(Array.from({length: 11}, (_value, index) => [`field${index}`, 'value'])),
        });
        expect(tooMuchMetadata.status).toBe(400);

        const imageField = await jsonRequest('POST', '/api/games', {
            ...createBody('peer-three'),
            metadata: {imageUrl: 'https://example.test/image.jpg'},
        });
        expect(imageField.status).toBe(400);
        expect((await imageField.json()).error.code).toBe('image_forbidden');

        await jsonRequest('POST', '/api/games', createBody('peer-four'));
        const resume = await jsonRequest('POST', '/api/games/game-peer-four/resume', {
            peerId: 'peer-resume',
            imageData: 'hidden',
        });
        expect(resume.status).toBe(400);
        expect((await resume.json()).error.code).toBe('image_forbidden');

        const completion = await jsonRequest('POST', '/api/games/game-peer-four/completion', {
            peerId: 'peer-resume',
            admissionToken: 'admission-token-peer',
            completed: true,
            imageData: 'hidden',
        });
        expect(completion.status).toBe(400);
        expect((await completion.json()).error.code).toBe('image_forbidden');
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
