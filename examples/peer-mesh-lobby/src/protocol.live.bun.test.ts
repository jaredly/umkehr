import {describe, expect, it} from 'bun:test';

const configuredBaseUrl = (
    process.env.PEER_MESH_LOBBY_TEST_URL ??
        process.env.JIGSAW_LOBBY_TEST_URL
);
const shouldRunLiveTest = configuredBaseUrl !== undefined ||
    process.env.PEER_MESH_LOBBY_RUN_LIVE_TEST === '1' ||
    process.env.JIGSAW_LOBBY_RUN_LIVE_TEST === '1';
const liveIt = shouldRunLiveTest ? it : it.skip;
const baseUrl = (configuredBaseUrl ?? 'http://127.0.0.1:8788').replace(/\/+$/, '');

describe('live lobby protocol', () => {
    liveIt('creates, lists, joins, and heartbeats a lobby record', async () => {
        const requestedGameId = `live-game-${crypto.randomUUID()}`;
        const creatorPeerId = `live-peer-${crypto.randomUUID()}`;
        const clientIp = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
        const response = await fetch(`${baseUrl}/api/games`, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                'cf-connecting-ip': clientIp,
                'x-forwarded-for': clientIp,
            },
            body: JSON.stringify({
                gameId: requestedGameId,
                kind: 'jigsaw',
                creatorPeerId,
                actor: `live-actor-${crypto.randomUUID()}`,
                metadata: {
                    pieces: '60',
                    board: 'Voronoi',
                    surface: 'Plane',
                    tabs: 'Off',
                },
            }),
        });
        const body = await response.json();

        expect(response.status).toBe(201);
        expect(body).toMatchObject({
            game: {
                gameId: requestedGameId,
                kind: 'jigsaw',
                activePeerCount: 1,
            },
        });

        const listResponse = await fetch(`${baseUrl}/api/games`);
        const listBody = await listResponse.json();
        expect(listBody.games.map((game: {gameId: string}) => game.gameId)).toContain(requestedGameId);
        expect(listBody.games.find((game: {gameId: string}) => game.gameId === requestedGameId)).toMatchObject({
            activePeerCount: 1,
        });

        const joinResponse = await fetch(`${baseUrl}/api/games/${requestedGameId}/join`, {
            method: 'POST',
            headers: {'content-type': 'application/json'},
            body: JSON.stringify({}),
        });
        const joinBody = await joinResponse.json();

        expect(joinResponse.status).toBe(200);
        expect(joinBody.bootstrapPeers.map((peer: {peerId: string}) => peer.peerId)).toEqual([creatorPeerId]);
        expect(typeof joinBody.admissionToken).toBe('string');

        const joinedPeerId = `live-joined-peer-${crypto.randomUUID()}`;
        const heartbeatResponse = await fetch(`${baseUrl}/api/games/${requestedGameId}/peers`, {
            method: 'POST',
            headers: {'content-type': 'application/json'},
            body: JSON.stringify({
                peerId: joinedPeerId,
                actor: `live-joined-actor-${crypto.randomUUID()}`,
                admissionToken: joinBody.admissionToken,
            }),
        });
        const heartbeatBody = await heartbeatResponse.json();

        expect(heartbeatResponse.status).toBe(200);
        expect(heartbeatBody.peer.peerId).toBe(joinedPeerId);
    });
});
