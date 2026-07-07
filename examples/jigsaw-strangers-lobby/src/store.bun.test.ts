import {afterEach, beforeEach, describe, expect, it} from 'bun:test';
import {LobbyStoreError, PUBLIC_ACTIVE_GAME_LIMIT} from './store';
import {SqlitePublicLobbyStore} from './store.bun';

let store: SqlitePublicLobbyStore;

beforeEach(() => {
    store = new SqlitePublicLobbyStore(':memory:');
});

afterEach(() => {
    store.close();
});

describe('SqlitePublicLobbyStore', () => {
    it('creates a game with joinCount 1 and creator peer', async () => {
        const game = await createGame('peer-one', '203.0.113.1');

        expect(game.gameId).toBe('game-peer-one');
        expect(game.joinCount).toBe(1);
        expect(game.activePeerCount).toBe(1);
        expect(game.maxPlayers).toBe(10);
        expect(await store.listGames(now())).toHaveLength(1);
    });

    it('enforces IP create rate limit', async () => {
        await createGame('peer-one', '203.0.113.2');

        await expect(createGame('peer-two', '203.0.113.2')).rejects.toMatchObject({
            code: 'rate_limited',
        });
    });

    it('enforces active game cap', async () => {
        for (let index = 0; index < PUBLIC_ACTIVE_GAME_LIMIT; index++) {
            await createGame(`peer-${index}`, `203.0.113.${index}`);
        }

        await expect(createGame('peer-over', '198.51.100.1')).rejects.toMatchObject({
            code: 'active_limit',
        });
    });

    it('lists only active, not-full, unarchived games with recent peers', async () => {
        const active = await createGame('peer-active', '203.0.113.10');
        const stale = await createGame('peer-stale', '203.0.113.11');
        const archived = await createGame('peer-archived', '203.0.113.12');
        await store.archiveGame(archived.gameId, now());

        for (let index = 0; index < 9; index++) await store.joinGame(active.gameId, now());

        const listed = await store.listGames(new Date('2026-07-04T12:02:00.000Z'));

        expect(listed.map((game) => game.gameId)).not.toContain(stale.gameId);
        expect(listed.map((game) => game.gameId)).not.toContain(archived.gameId);
        expect(listed.map((game) => game.gameId)).not.toContain(active.gameId);
    });

    it('increments join count atomically and returns recent bootstrap peers', async () => {
        const game = await createGame('peer-creator', '203.0.113.20');

        const joined = await store.joinGame(game.gameId, now());

        expect(joined.game.joinCount).toBe(2);
        expect(joined.game.activePeerCount).toBe(1);
        expect(joined.bootstrapPeers.map((peer) => peer.peerId)).toEqual(['peer-creator']);
    });

    it('fails join for expired, full, archived, not-found, and no-peer games', async () => {
        const game = await createGame('peer-creator', '203.0.113.30');
        await expect(store.joinGame('missing', now())).rejects.toBeInstanceOf(LobbyStoreError);

        await expect(store.joinGame(game.gameId, new Date('2026-07-04T12:21:00.000Z'))).rejects.toMatchObject({
            code: 'expired',
        });

        await expect(store.joinGame(game.gameId, new Date('2026-07-04T12:02:00.000Z'))).rejects.toMatchObject({
            code: 'no_peers',
        });

        await store.upsertPeer(game.gameId, {peerId: 'peer-creator'}, now());
        for (let index = 0; index < 9; index++) await store.joinGame(game.gameId, now());
        await expect(store.joinGame(game.gameId, now())).rejects.toMatchObject({code: 'full'});

        const archived = await createGame('peer-archive', '203.0.113.31');
        await store.archiveGame(archived.gameId, now());
        await expect(store.joinGame(archived.gameId, now())).rejects.toMatchObject({code: 'archived'});
    });

    it('heartbeats peers without incrementing join count', async () => {
        const game = await createGame('peer-creator', '203.0.113.40');
        await store.upsertPeer(game.gameId, {peerId: 'peer-two', actor: 'actor-two'}, now());

        const listed = await store.listGames(now());
        const joined = await store.joinGame(game.gameId, now());

        expect(listed[0].joinCount).toBe(1);
        expect(listed[0].activePeerCount).toBe(2);
        expect(joined.bootstrapPeers.map((peer) => peer.peerId)).toEqual(['peer-creator', 'peer-two']);
    });

    it('reports active peer count from recent heartbeats rather than consumed join slots', async () => {
        const game = await createGame('peer-creator', '203.0.113.41');
        await store.joinGame(game.gameId, now());
        await store.upsertPeer(game.gameId, {peerId: 'peer-two'}, now());

        await store.upsertPeer(game.gameId, {peerId: 'peer-creator'}, new Date('2026-07-04T12:02:00.000Z'));

        const listed = await store.listGames(new Date('2026-07-04T12:02:00.000Z'));
        expect(listed[0].joinCount).toBe(2);
        expect(listed[0].activePeerCount).toBe(1);
    });

    it('archive hides game from list and join', async () => {
        const game = await createGame('peer-creator', '203.0.113.50');

        await store.archiveGame(game.gameId, now());

        expect(await store.listGames(now())).toEqual([]);
        await expect(store.joinGame(game.gameId, now())).rejects.toMatchObject({code: 'archived'});
    });
});

function createGame(peerId: string, ip: string) {
    return store.createGame(
        {
            gameId: `game-${peerId}`,
            creatorPeerId: peerId,
            actor: `actor-${peerId}`,
            boardType: 'rectangular',
            surface: 'plane',
            tabs: false,
            pieceCount: 60,
        },
        ip,
        now(),
    );
}

function now() {
    return new Date('2026-07-04T12:00:00.000Z');
}
