import {describe, expect, it, vi} from 'vitest';
import {createPublicLobbyClient, PublicLobbyClientError} from './publicLobbyClient';

const game = {
    gameId: 'game-one',
    kind: 'jigsaw',
    kindTitle: 'Jigsaw Strangers',
    joinUrl: 'https://jigsaws.example/join?game=game-one',
    createdAt: '2026-07-04T12:00:00.000Z',
    expiresAt: '2026-07-04T12:20:00.000Z',
    activePeerCount: 1,
    maxPlayers: 10,
    completionPercent: 30,
    metadata: {
        pieces: '60',
        board: 'Voronoi',
        surface: 'Plane',
        tabs: 'Off',
    },
};

describe('public lobby client', () => {
    it('builds kind, list, create, join, resume, and peer URLs', async () => {
        const fetchImpl = vi
            .fn()
            .mockResolvedValueOnce(jsonResponse({kinds: [{kind: 'jigsaw', title: 'Jigsaw Strangers', joinUrlPattern: 'https://jigsaws.example/join?game={id}'}]}))
            .mockResolvedValueOnce(jsonResponse({games: []}))
            .mockResolvedValueOnce(jsonResponse({game, admissionToken: 'token-create'}))
            .mockResolvedValueOnce(jsonResponse({
                game,
                admissionToken: 'token-join',
                bootstrapPeers: [{peerId: 'peer-one', firstSeenAt: game.createdAt, lastSeenAt: game.createdAt}],
            }))
            .mockResolvedValueOnce(jsonResponse({
                game,
                admissionToken: 'token-resume',
                peer: {peerId: 'peer-two', firstSeenAt: game.createdAt, lastSeenAt: game.createdAt},
                bootstrapPeers: [{peerId: 'peer-one', firstSeenAt: game.createdAt, lastSeenAt: game.createdAt}],
            }))
            .mockResolvedValueOnce(jsonResponse({
                peer: {peerId: 'peer-two', firstSeenAt: game.createdAt, lastSeenAt: game.createdAt},
            }))
            .mockResolvedValueOnce(jsonResponse({
                game,
                completed: true,
                activePeerCount: 2,
                completedPeerCount: 1,
                requiredCompletedPeerCount: 2,
                archived: false,
            }));
        const client = createPublicLobbyClient({baseUrl: 'https://example.test/api/', fetchImpl});

        await client.listKinds();
        await client.listGames({kind: 'jigsaw'});
        await client.createGame({
            kind: 'jigsaw',
            gameId: 'game-one',
            creatorPeerId: 'peer-one',
            metadata: game.metadata,
        });
        await client.joinGame('game one');
        await client.resumeGame('game one', {peerId: 'peer-two', admissionToken: 'token-join'});
        await client.upsertPeer('game one', {peerId: 'peer-two', admissionToken: 'token-join'});
        await client.reportGameCompletion('game one', {
            peerId: 'peer-two',
            admissionToken: 'token-join',
            completed: true,
        });

        expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
            'https://example.test/api/kinds',
            'https://example.test/api/games?kind=jigsaw',
            'https://example.test/api/games',
            'https://example.test/api/games/game%20one/join',
            'https://example.test/api/games/game%20one/resume',
            'https://example.test/api/games/game%20one/peers',
            'https://example.test/api/games/game%20one/completion',
        ]);
        expect(fetchImpl.mock.calls[2][1]).toMatchObject({method: 'POST'});
    });

    it('handles success responses', async () => {
        const fetchImpl = vi
            .fn()
            .mockResolvedValueOnce(jsonResponse({games: [game]}))
            .mockResolvedValueOnce(jsonResponse({game, admissionToken: 'token-create'}))
            .mockResolvedValueOnce(jsonResponse({
                game: {...game, activePeerCount: 2},
                admissionToken: 'token-join',
                bootstrapPeers: [{peerId: 'peer-one', firstSeenAt: game.createdAt, lastSeenAt: game.createdAt}],
            }))
            .mockResolvedValueOnce(jsonResponse({
                game,
                admissionToken: 'token-resume',
                peer: {peerId: 'peer-two', firstSeenAt: game.createdAt, lastSeenAt: game.createdAt},
                bootstrapPeers: [{peerId: 'peer-one', firstSeenAt: game.createdAt, lastSeenAt: game.createdAt}],
            }))
            .mockResolvedValueOnce(jsonResponse({
                game,
                completed: true,
                activePeerCount: 2,
                completedPeerCount: 2,
                requiredCompletedPeerCount: 2,
                archived: true,
            }));
        const client = createPublicLobbyClient({baseUrl: '/api', fetchImpl});

        expect(await client.listGames()).toEqual([game]);
        expect(await client.createGame({
            kind: 'jigsaw',
            gameId: 'game-one',
            creatorPeerId: 'peer-one',
            metadata: game.metadata,
        })).toEqual({game, admissionToken: 'token-create'});
        expect((await client.joinGame('game-one')).bootstrapPeers[0].peerId).toBe('peer-one');
        expect((await client.resumeGame('game-one', {
            peerId: 'peer-two',
            admissionToken: 'token-join',
        })).peer.peerId).toBe('peer-two');
        expect(await client.reportGameCompletion('game-one', {
            peerId: 'peer-two',
            admissionToken: 'token-join',
            completed: true,
        })).toMatchObject({
            completed: true,
            completedPeerCount: 2,
            archived: true,
        });
    });

    it('throws structured errors', async () => {
        const fetchImpl = vi.fn(async () =>
            jsonResponse({error: {code: 'rate_limited', message: 'Wait.'}}, 429),
        );
        const client = createPublicLobbyClient({baseUrl: '/api', fetchImpl});

        await expect(client.listGames()).rejects.toMatchObject({
            code: 'rate_limited',
            message: 'Wait.',
            status: 429,
        });
    });

    it('rejects image-bearing responses and requests', async () => {
        const fetchImpl = vi.fn(async () => jsonResponse({games: [{...game, imageUrl: 'hidden'}]}));
        const client = createPublicLobbyClient({baseUrl: '/api', fetchImpl});

        await expect(client.listGames()).rejects.toBeInstanceOf(PublicLobbyClientError);
        await expect(client.createGame({
            kind: 'jigsaw',
            gameId: 'game-one',
            creatorPeerId: 'peer-one',
            metadata: {
                ...game.metadata,
                imageUrl: 'nope',
            },
        })).rejects.toMatchObject({code: 'image_forbidden'});
        await expect(client.resumeGame('game-one', {
            peerId: 'peer-two',
            imageUrl: 'nope',
        } as never)).rejects.toMatchObject({code: 'image_forbidden'});
        await expect(client.reportGameCompletion('game-one', {
            peerId: 'peer-two',
            admissionToken: 'token-join',
            completed: true,
            imageUrl: 'nope',
        } as never)).rejects.toMatchObject({code: 'image_forbidden'});
    });

    it('rejects non-string metadata responses', async () => {
        const fetchImpl = vi.fn(async () => jsonResponse({games: [{...game, metadata: {pieces: 60}}]}));
        const client = createPublicLobbyClient({baseUrl: '/api', fetchImpl});

        await expect(client.listGames()).rejects.toMatchObject({code: 'invalid_response'});
    });
});

function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {'content-type': 'application/json'},
    });
}
