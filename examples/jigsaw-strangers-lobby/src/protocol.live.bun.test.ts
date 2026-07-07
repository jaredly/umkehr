import {describe, expect, it} from 'bun:test';

const baseUrl = (process.env.JIGSAW_LOBBY_TEST_URL ?? 'http://127.0.0.1:8788').replace(/\/+$/, '');

describe('live lobby protocol', () => {
    it('creates a lobby record with the requested local game id', async () => {
        const requestedGameId = `live-game-${crypto.randomUUID()}`;
        const response = await fetch(`${baseUrl}/api/games`, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                'x-forwarded-for': `198.51.100.${Math.floor(Math.random() * 200) + 1}`,
            },
            body: JSON.stringify({
                gameId: requestedGameId,
                creatorPeerId: `live-peer-${crypto.randomUUID()}`,
                actor: `live-actor-${crypto.randomUUID()}`,
                boardType: 'rectangular',
                surface: 'plane',
                tabs: false,
                pieceCount: 60,
            }),
        });
        const body = await response.json();

        expect(response.status).toBe(201);
        expect(body).toMatchObject({
            game: {
                gameId: requestedGameId,
                activePeerCount: 1,
            },
        });

        const listResponse = await fetch(`${baseUrl}/api/games`);
        const listBody = await listResponse.json();
        expect(listBody.games.map((game: {gameId: string}) => game.gameId)).toContain(requestedGameId);
        expect(listBody.games.find((game: {gameId: string}) => game.gameId === requestedGameId)).toMatchObject({
            activePeerCount: 1,
        });
    });
});
