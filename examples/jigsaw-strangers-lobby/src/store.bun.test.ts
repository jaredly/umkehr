import {afterEach, beforeEach, describe, expect, it} from 'bun:test';
import {LobbyStoreError, PUBLIC_ACTIVE_GAME_LIMIT} from './store';
import {SqlitePublicLobbyStore} from './store.bun';

let store: SqlitePublicLobbyStore;
let admissionTokens: Map<string, string>;

beforeEach(() => {
    store = new SqlitePublicLobbyStore(':memory:');
    admissionTokens = new Map();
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

    it('lists only active, unarchived games with recent peers', async () => {
        const open = await createGame('peer-open', '203.0.113.10');
        const full = await createGame('peer-full', '203.0.113.13');
        const stale = await createGame('peer-stale', '203.0.113.11');
        const archived = await createGame('peer-archived', '203.0.113.12');
        await store.archiveGame(archived.gameId, now());

        const later = new Date('2026-07-04T12:02:00.000Z');
        await store.upsertPeer(open.gameId, {
            peerId: 'peer-open',
            admissionToken: creatorAdmissionToken(open.gameId),
        }, later);
        await store.upsertPeer(full.gameId, {
            peerId: 'peer-full',
            admissionToken: creatorAdmissionToken(full.gameId),
        }, later);
        for (let index = 0; index < 8; index++) {
            await confirmPeer(full.gameId, `peer-full-${index}`, later);
        }
        const fullLastToken = await admissionTokenForPeer(full.gameId, 'peer-full-last');
        await store.upsertPeer(full.gameId, {peerId: 'peer-full-last', admissionToken: fullLastToken}, later);
        await expect(store.upsertPeer(full.gameId, {
            peerId: 'peer-full-last',
            admissionToken: fullLastToken,
        }, afterLater())).rejects.toMatchObject({
            code: 'full',
        });

        const listed = await store.listGames(later);

        expect(listed.map((game) => game.gameId)).toContain(open.gameId);
        expect(listed.map((game) => game.gameId)).not.toContain(full.gameId);
        expect(listed.map((game) => game.gameId)).not.toContain(stale.gameId);
        expect(listed.map((game) => game.gameId)).not.toContain(archived.gameId);
    });

    it('returns recent bootstrap peers without consuming a join slot', async () => {
        const game = await createGame('peer-creator', '203.0.113.20');

        const joined = await store.joinGame(game.gameId, now());

        expect(joined.game.joinCount).toBe(1);
        expect(joined.game.activePeerCount).toBe(1);
        expect(joined.bootstrapPeers.map((peer) => peer.peerId)).toEqual(['peer-creator']);
    });

    it('fails join for expired, archived, not-found, no-peer, and full games', async () => {
        const game = await createGame('peer-creator', '203.0.113.30');
        await expect(store.joinGame('missing', now())).rejects.toBeInstanceOf(LobbyStoreError);

        await expect(store.joinGame(game.gameId, new Date('2026-07-04T12:21:00.000Z'))).rejects.toMatchObject({
            code: 'archived',
        });

        await expect(store.joinGame(game.gameId, new Date('2026-07-04T12:02:00.000Z'))).rejects.toMatchObject({
            code: 'no_peers',
        });

        await store.upsertPeer(game.gameId, {
            peerId: 'peer-creator',
            admissionToken: creatorAdmissionToken(game.gameId),
        }, confirmedAt());
        for (let index = 0; index < 8; index++) {
            await confirmPeer(game.gameId, `peer-active-${index}`, confirmedAt());
        }
        const activeLastToken = await admissionTokenForPeer(game.gameId, 'peer-active-last');
        await store.upsertPeer(game.gameId, {peerId: 'peer-active-last', admissionToken: activeLastToken}, confirmedAt());
        await expect(store.upsertPeer(game.gameId, {
            peerId: 'peer-active-last',
            admissionToken: activeLastToken,
        }, laterConfirmedAt())).rejects.toMatchObject({code: 'full'});
        await expect(store.joinGame(game.gameId, laterConfirmedAt())).rejects.toMatchObject({code: 'archived'});

        const archived = await createGame('peer-archive', '203.0.113.31');
        await store.archiveGame(archived.gameId, now());
        await expect(store.joinGame(archived.gameId, now())).rejects.toMatchObject({code: 'archived'});
    });

    it('derives join count from recent peer heartbeats', async () => {
        const game = await createGame('peer-creator', '203.0.113.40');
        await store.upsertPeer(game.gameId, {
            peerId: 'peer-two',
            actor: 'actor-two',
            admissionToken: await admissionTokenForPeer(game.gameId, 'peer-two'),
        }, now());

        const listed = await store.listGames(now());
        const joined = await store.joinGame(game.gameId, now());

        expect(listed[0].joinCount).toBe(2);
        expect(listed[0].activePeerCount).toBe(2);
        expect(joined.bootstrapPeers.map((peer) => peer.peerId).sort()).toEqual(['peer-creator', 'peer-two']);
    });

    it('reports active peer count from recent heartbeats rather than consumed join slots', async () => {
        const game = await createGame('peer-creator', '203.0.113.41');
        await store.joinGame(game.gameId, now());
        await store.upsertPeer(game.gameId, {
            peerId: 'peer-two',
            admissionToken: await admissionTokenForPeer(game.gameId, 'peer-two'),
        }, now());

        await store.upsertPeer(game.gameId, {
            peerId: 'peer-creator',
            admissionToken: creatorAdmissionToken(game.gameId),
        }, new Date('2026-07-04T12:02:00.000Z'));

        const listed = await store.listGames(new Date('2026-07-04T12:02:00.000Z'));
        expect(listed[0].joinCount).toBe(1);
        expect(listed[0].activePeerCount).toBe(1);
    });

    it('does not treat repeated public joins as full when active peers are below max', async () => {
        const game = await createGame('peer-creator', '203.0.113.42');
        for (let index = 0; index < 9; index++) await store.joinGame(game.gameId, now());

        const listed = await store.listGames(now());
        const joined = await store.joinGame(game.gameId, now());

        expect(listed.map((entry) => entry.gameId)).toContain(game.gameId);
        expect(listed.find((entry) => entry.gameId === game.gameId)?.joinCount).toBe(1);
        expect(listed.find((entry) => entry.gameId === game.gameId)?.activePeerCount).toBe(1);
        expect(joined.game.joinCount).toBe(1);
        expect(joined.game.activePeerCount).toBe(1);
    });

    it('does not archive from fresh peer ids until one heartbeat cycle confirms them', async () => {
        const game = await createGame('peer-creator', '203.0.113.43');
        for (let index = 0; index < 8; index++) {
            await store.upsertPeer(game.gameId, {
                peerId: `peer-active-${index}`,
                admissionToken: await admissionTokenForPeer(game.gameId, `peer-active-${index}`),
            }, now());
        }
        await store.upsertPeer(game.gameId, {
            peerId: 'peer-active-last',
            admissionToken: await admissionTokenForPeer(game.gameId, 'peer-active-last'),
        }, now());

        expect(await store.listGames(now())).toHaveLength(1);
        expect(peerRowCount(game.gameId)).toBe(10);
    });

    it('archives and drops lobby peer rows when max confirmed recent peer ids are reached', async () => {
        const game = await createGame('peer-creator', '203.0.113.44');
        await store.upsertPeer(game.gameId, {
            peerId: 'peer-creator',
            admissionToken: creatorAdmissionToken(game.gameId),
        }, confirmedAt());
        for (let index = 0; index < 8; index++) {
            await confirmPeer(game.gameId, `peer-active-${index}`, confirmedAt());
        }
        const activeLastToken = await admissionTokenForPeer(game.gameId, 'peer-active-last');
        await store.upsertPeer(game.gameId, {peerId: 'peer-active-last', admissionToken: activeLastToken}, confirmedAt());

        await expect(store.upsertPeer(game.gameId, {
            peerId: 'peer-active-last',
            admissionToken: activeLastToken,
        }, laterConfirmedAt())).rejects.toMatchObject({
            code: 'full',
        });

        expect(await store.listGames(laterConfirmedAt())).toEqual([]);
        await expect(store.joinGame(game.gameId, laterConfirmedAt())).rejects.toMatchObject({code: 'archived'});
        expect(peerRowCount(game.gameId)).toBe(0);
    });

    it('resumes a public game by heartbeating and returning other recent peers', async () => {
        const game = await createGame('peer-creator', '203.0.113.45');

        const resumed = await store.resumeGame(game.gameId, {
            peerId: 'peer-two',
            actor: 'actor-two',
            admissionToken: await admissionTokenForPeer(game.gameId, 'peer-two'),
        }, now());

        expect(resumed.peer).toMatchObject({peerId: 'peer-two', actor: 'actor-two'});
        expect(resumed.bootstrapPeers.map((peer) => peer.peerId)).toEqual(['peer-creator']);
        expect(resumed.game.joinCount).toBe(2);
        expect(resumed.game.activePeerCount).toBe(2);
        expect(typeof resumed.admissionToken).toBe('string');
    });

    it('requires admissions for peer heartbeat and resume', async () => {
        const game = await createGame('peer-creator', '203.0.113.46');
        const token = await admissionTokenForPeer(game.gameId, 'peer-two');

        await expect(store.upsertPeer(game.gameId, {
            peerId: 'peer-two',
            admissionToken: 'not-a-valid-admission-token',
        }, now())).rejects.toMatchObject({code: 'unauthorized'});

        await store.upsertPeer(game.gameId, {peerId: 'peer-two', admissionToken: token}, now());
        await expect(store.resumeGame(game.gameId, {
            peerId: 'peer-three',
            admissionToken: token,
        }, now())).rejects.toMatchObject({code: 'unauthorized'});
    });

    it('archives games after two minutes without active peers', async () => {
        const game = await createGame('peer-creator', '203.0.113.47');

        expect(await store.listGames(now())).toHaveLength(1);
        expect(await store.listGames(new Date('2026-07-04T12:02:01.000Z'))).toEqual([]);
        await expect(store.joinGame(game.gameId, new Date('2026-07-04T12:02:01.000Z'))).rejects.toMatchObject({
            code: 'archived',
        });
    });

    it('archive hides game from list and join', async () => {
        const game = await createGame('peer-creator', '203.0.113.50');

        await store.archiveGame(game.gameId, now());

        expect(await store.listGames(now())).toEqual([]);
        await expect(store.joinGame(game.gameId, now())).rejects.toMatchObject({code: 'archived'});
        expect(peerRowCount(game.gameId)).toBe(0);
    });
});

function peerRowCount(gameId: string) {
    return (store.db.query('select count(*) as count from game_peers where game_id = ?').get(gameId) as {count: number}).count;
}

function createGame(peerId: string, ip: string) {
    return store.createGame(
        {
            gameId: `game-${peerId}`,
            creatorPeerId: peerId,
            actor: `actor-${peerId}`,
            boardType: 'voronoi',
            surface: 'plane',
            tabs: false,
            pieceCount: 60,
        },
        ip,
        now(),
    ).then((result) => {
        admissionTokens.set(result.game.gameId, result.admissionToken);
        return result.game;
    });
}

function now() {
    return new Date('2026-07-04T12:00:00.000Z');
}

function confirmedAt() {
    return new Date('2026-07-04T12:00:10.000Z');
}

function laterConfirmedAt() {
    return new Date('2026-07-04T12:00:20.000Z');
}

function afterLater() {
    return new Date('2026-07-04T12:02:10.000Z');
}

async function confirmPeer(gameId: string, peerId: string, at: Date) {
    const admissionToken = await admissionTokenForPeer(gameId, peerId);
    await store.upsertPeer(gameId, {peerId, admissionToken}, now());
    await store.upsertPeer(gameId, {peerId, admissionToken}, at);
}

async function admissionTokenForPeer(gameId: string, peerId: string) {
    const key = `${gameId}:${peerId}`;
    const existing = admissionTokens.get(key);
    if (existing) return existing;
    const joined = await store.joinGame(gameId, now());
    admissionTokens.set(key, joined.admissionToken);
    return joined.admissionToken;
}

function creatorAdmissionToken(gameId: string) {
    const token = admissionTokens.get(gameId);
    if (!token) throw new Error(`Missing creator admission token for ${gameId}`);
    return token;
}
