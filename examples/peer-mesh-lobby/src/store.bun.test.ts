import {afterEach, beforeEach, describe, expect, it} from 'bun:test';
import {defaultLobbyConfig, type LobbyConfig} from './config';
import {LobbyStoreError, PUBLIC_ACTIVE_GAME_LIMIT} from './store';
import {SqlitePublicLobbyStore} from './store.bun';

let config: LobbyConfig;
let store: SqlitePublicLobbyStore;
let admissionTokens: Map<string, string>;

beforeEach(() => {
    config = testConfig();
    store = new SqlitePublicLobbyStore(':memory:', () => config);
    admissionTokens = new Map();
});

afterEach(() => {
    store.close();
});

describe('SqlitePublicLobbyStore', () => {
    it('lists configured kinds', async () => {
        expect(await store.listKinds()).toEqual([
            {
                kind: 'fast-game',
                title: 'Fast Game',
                joinUrlPattern: 'https://fast.example/join/{id}',
            },
            {
                kind: 'jigsaw',
                title: 'Jigsaw Strangers',
                joinUrlPattern: 'https://jigsaws.example/join?game={id}',
            },
        ]);
    });

    it('creates a generic game with creator peer and display metadata', async () => {
        const game = await createGame('peer-one', '203.0.113.1');

        expect(game).toMatchObject({
            gameId: 'game-peer-one',
            kind: 'jigsaw',
            kindTitle: 'Jigsaw Strangers',
            joinUrl: 'https://jigsaws.example/join?game=game-peer-one',
            activePeerCount: 1,
            maxPlayers: 10,
            metadata: {
                pieces: '60',
                board: 'Voronoi',
                surface: 'Plane',
                tabs: 'Off',
            },
        });
        expect(game.expiresAt).toBe('2026-07-04T12:20:00.000Z');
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

    it('lists all active games or filters by kind', async () => {
        const jigsaw = await createGame('peer-jigsaw', '203.0.113.10');
        const fast = await createGame('peer-fast', '203.0.113.11', {kind: 'fast-game', metadata: {mode: 'Blitz'}});

        const listed = await store.listGames(now());
        const jigsaws = await store.listGames(now(), {kind: 'jigsaw'});
        const fastGames = await store.listGames(now(), {kind: 'fast-game'});
        const unknown = await store.listGames(now(), {kind: 'missing-kind'});

        expect(listed.map((game) => game.gameId).sort()).toEqual([fast.gameId, jigsaw.gameId].sort());
        expect(jigsaws.map((game) => game.gameId)).toEqual([jigsaw.gameId]);
        expect(fastGames.map((game) => game.gameId)).toEqual([fast.gameId]);
        expect(unknown).toEqual([]);
    });

    it('uses current kind config for max players and expiration', async () => {
        const game = await createGame('peer-fast', '203.0.113.12', {kind: 'fast-game', metadata: {mode: 'Blitz'}});

        expect(game.maxPlayers).toBe(3);
        expect(game.expiresAt).toBe('2026-07-04T12:05:00.000Z');

        config = {
            kinds: {
                ...config.kinds,
                'fast-game': {
                    ...config.kinds['fast-game'],
                    maxPlayers: 4,
                    joinWindowMs: 10 * 60 * 1000,
                },
            },
        };

        const listed = await store.listGames(now(), {kind: 'fast-game'});
        expect(listed[0].maxPlayers).toBe(4);
        expect(listed[0].expiresAt).toBe('2026-07-04T12:10:00.000Z');
    });

    it('rejects unknown configured kinds on create and hides removed kinds from listings', async () => {
        await expect(createGame('peer-missing', '203.0.113.13', {kind: 'missing-kind'})).rejects.toMatchObject({
            code: 'bad_kind',
        });
        const game = await createGame('peer-fast', '203.0.113.14', {kind: 'fast-game', metadata: {mode: 'Blitz'}});

        config = {kinds: {jigsaw: config.kinds.jigsaw}};

        expect(await store.listGames(now())).toEqual([]);
        await expect(store.joinGame(game.gameId, now())).rejects.toMatchObject({code: 'not_found'});
    });

    it('lists only active, unarchived games with recent peers', async () => {
        const open = await createGame('peer-open', '203.0.113.20');
        const full = await createGame('peer-full', '203.0.113.21');
        const stale = await createGame('peer-stale', '203.0.113.22');
        const archived = await createGame('peer-archived', '203.0.113.23');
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
        const game = await createGame('peer-creator', '203.0.113.30');

        const joined = await store.joinGame(game.gameId, now());

        expect(joined.game.activePeerCount).toBe(1);
        expect(joined.bootstrapPeers.map((peer) => peer.peerId)).toEqual(['peer-creator']);
        expect(typeof joined.admissionToken).toBe('string');
    });

    it('fails join for expired, archived, not-found, no-peer, and full games', async () => {
        const game = await createGame('peer-creator', '203.0.113.31');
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

        const archived = await createGame('peer-archive', '203.0.113.32');
        await store.archiveGame(archived.gameId, now());
        await expect(store.joinGame(archived.gameId, now())).rejects.toMatchObject({code: 'archived'});
    });

    it('reports active peer count from recent heartbeats', async () => {
        const game = await createGame('peer-count', '203.0.113.40');
        await store.upsertPeer(game.gameId, {
            peerId: 'peer-two',
            actor: 'actor-two',
            admissionToken: await admissionTokenForPeer(game.gameId, 'peer-two'),
        }, now());

        const listed = await store.listGames(now());
        const joined = await store.joinGame(game.gameId, now());

        expect(listed[0].activePeerCount).toBe(2);
        expect(joined.bootstrapPeers.map((peer) => peer.peerId).sort()).toEqual(['peer-count', 'peer-two']);

        await store.upsertPeer(game.gameId, {
            peerId: 'peer-count',
            admissionToken: creatorAdmissionToken(game.gameId),
        }, new Date('2026-07-04T12:02:00.000Z'));

        const laterListed = await store.listGames(new Date('2026-07-04T12:02:00.000Z'));
        expect(laterListed[0].activePeerCount).toBe(1);
    });

    it('does not treat repeated public joins as full when active peers are below max', async () => {
        const game = await createGame('peer-joins', '203.0.113.41');
        for (let index = 0; index < 9; index++) await store.joinGame(game.gameId, now());

        const listed = await store.listGames(now());
        const joined = await store.joinGame(game.gameId, now());

        expect(listed.map((entry) => entry.gameId)).toContain(game.gameId);
        expect(listed.find((entry) => entry.gameId === game.gameId)?.activePeerCount).toBe(1);
        expect(joined.game.activePeerCount).toBe(1);
    });

    it('does not archive from fresh peer ids until one heartbeat cycle confirms them', async () => {
        const game = await createGame('peer-fresh', '203.0.113.42');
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
        const game = await createGame('peer-confirmed', '203.0.113.43');
        await store.upsertPeer(game.gameId, {
            peerId: 'peer-confirmed',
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
        const game = await createGame('peer-resume', '203.0.113.44');

        const resumed = await store.resumeGame(game.gameId, {
            peerId: 'peer-two',
            actor: 'actor-two',
            admissionToken: await admissionTokenForPeer(game.gameId, 'peer-two'),
        }, now());

        expect(resumed.peer).toMatchObject({peerId: 'peer-two', actor: 'actor-two'});
        expect(resumed.bootstrapPeers.map((peer) => peer.peerId)).toEqual(['peer-resume']);
        expect(resumed.game.activePeerCount).toBe(2);
        expect(typeof resumed.admissionToken).toBe('string');
    });

    it('requires admissions for peer heartbeat and resume', async () => {
        const game = await createGame('peer-admission', '203.0.113.45');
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

    it('archives completed games after one active peer report when only one peer is active', async () => {
        const game = await createGame('peer-complete-one', '203.0.113.47');

        const result = await store.reportGameCompletion(game.gameId, {
            peerId: 'peer-complete-one',
            admissionToken: creatorAdmissionToken(game.gameId),
            completed: true,
        }, confirmedAt());

        expect(result).toMatchObject({
            completed: true,
            activePeerCount: 1,
            completedPeerCount: 1,
            requiredCompletedPeerCount: 1,
            archived: true,
        });
        expect(await store.listGames(confirmedAt())).toEqual([]);
        expect(peerRowCount(game.gameId)).toBe(0);
        expect(completionReportCount(game.gameId)).toBe(1);
        await expect(store.joinGame(game.gameId, confirmedAt())).rejects.toMatchObject({code: 'archived'});
    });

    it('archives completed games after two active peer reports when two peers are active', async () => {
        const game = await createGame('peer-complete-two', '203.0.113.48');
        const peerTwoToken = await admissionTokenForPeer(game.gameId, 'peer-two');
        await store.upsertPeer(game.gameId, {peerId: 'peer-two', admissionToken: peerTwoToken}, confirmedAt());

        const first = await store.reportGameCompletion(game.gameId, {
            peerId: 'peer-complete-two',
            admissionToken: creatorAdmissionToken(game.gameId),
            completed: true,
        }, confirmedAt());

        expect(first).toMatchObject({
            activePeerCount: 2,
            completedPeerCount: 1,
            requiredCompletedPeerCount: 2,
            archived: false,
        });
        expect((await store.listGames(confirmedAt())).map((entry) => entry.gameId)).toContain(game.gameId);

        const second = await store.reportGameCompletion(game.gameId, {
            peerId: 'peer-two',
            admissionToken: peerTwoToken,
            completed: true,
        }, confirmedAt());

        expect(second).toMatchObject({
            activePeerCount: 2,
            completedPeerCount: 2,
            requiredCompletedPeerCount: 2,
            archived: true,
        });
        expect(await store.listGames(confirmedAt())).toEqual([]);
    });

    it('does not count stale completion reports and archives when active count drops to one', async () => {
        const game = await createGame('peer-complete-stale', '203.0.113.49');
        const peerTwoToken = await admissionTokenForPeer(game.gameId, 'peer-two');
        await store.upsertPeer(game.gameId, {peerId: 'peer-two', admissionToken: peerTwoToken}, now());
        await store.reportGameCompletion(game.gameId, {
            peerId: 'peer-two',
            admissionToken: peerTwoToken,
            completed: true,
        }, now());

        const later = new Date('2026-07-04T12:01:10.000Z');
        const result = await store.reportGameCompletion(game.gameId, {
            peerId: 'peer-complete-stale',
            admissionToken: creatorAdmissionToken(game.gameId),
            completed: true,
        }, later);

        expect(result).toMatchObject({
            activePeerCount: 1,
            completedPeerCount: 1,
            requiredCompletedPeerCount: 1,
            archived: true,
        });
        expect(completionReportCount(game.gameId)).toBe(2);
    });

    it('clears completion flags when a peer reports incomplete', async () => {
        const game = await createGame('peer-complete-clear', '203.0.113.51');
        const peerTwoToken = await admissionTokenForPeer(game.gameId, 'peer-two');
        await store.upsertPeer(game.gameId, {peerId: 'peer-two', admissionToken: peerTwoToken}, confirmedAt());
        await store.reportGameCompletion(game.gameId, {
            peerId: 'peer-two',
            admissionToken: peerTwoToken,
            completed: true,
        }, confirmedAt());

        const cleared = await store.reportGameCompletion(game.gameId, {
            peerId: 'peer-two',
            admissionToken: peerTwoToken,
            completed: false,
        }, laterConfirmedAt());

        expect(cleared).toMatchObject({
            completed: false,
            activePeerCount: 2,
            completedPeerCount: 0,
            requiredCompletedPeerCount: 2,
            archived: false,
        });
        expect(completionReportCount(game.gameId)).toBe(1);

        const creatorOnly = await store.reportGameCompletion(game.gameId, {
            peerId: 'peer-complete-clear',
            admissionToken: creatorAdmissionToken(game.gameId),
            completed: true,
        }, laterConfirmedAt());
        expect(creatorOnly.archived).toBe(false);
    });

    it('aggregates max active completion progress from peer heartbeats', async () => {
        const game = await createGame('peer-progress', '203.0.113.52');
        const peerTwoToken = await admissionTokenForPeer(game.gameId, 'peer-two');
        await store.upsertPeer(game.gameId, {
            peerId: 'peer-two',
            admissionToken: peerTwoToken,
            completed: false,
            completionPercent: 70,
        }, now());
        await store.upsertPeer(game.gameId, {
            peerId: 'peer-progress',
            admissionToken: creatorAdmissionToken(game.gameId),
            completed: false,
            completionPercent: 30,
        }, laterConfirmedAt());

        expect((await store.listGames(laterConfirmedAt()))[0].completionPercent).toBe(70);

        const later = new Date('2026-07-04T12:01:15.000Z');
        expect((await store.listGames(later))[0].completionPercent).toBe(30);
    });

    it('archives games after two minutes without active peers', async () => {
        const game = await createGame('peer-stale', '203.0.113.46');

        expect(await store.listGames(now())).toHaveLength(1);
        expect(await store.listGames(new Date('2026-07-04T12:02:01.000Z'))).toEqual([]);
        await expect(store.joinGame(game.gameId, new Date('2026-07-04T12:02:01.000Z'))).rejects.toMatchObject({
            code: 'archived',
        });
    });

    it('archive helper hides game from list and join', async () => {
        const game = await createGame('peer-archive-helper', '203.0.113.50');

        await store.archiveGame(game.gameId, now());

        expect(await store.listGames(now())).toEqual([]);
        await expect(store.joinGame(game.gameId, now())).rejects.toMatchObject({code: 'archived'});
        expect(peerRowCount(game.gameId)).toBe(0);
    });

    it('fresh schema does not require jigsaw-specific columns', () => {
        const columns = store.db
            .query('pragma table_info(public_games)')
            .all()
            .map((row) => (row as {name: string}).name);

        expect(columns).toContain('kind');
        expect(columns).toContain('metadata_json');
        expect(columns).not.toContain('board_type');
        expect(columns).not.toContain('surface');
        expect(columns).not.toContain('tabs');
        expect(columns).not.toContain('piece_count');
        expect(columns).not.toContain('join_count');
    });
});

function peerRowCount(gameId: string) {
    return (store.db.query('select count(*) as count from game_peers where game_id = ?').get(gameId) as {count: number}).count;
}

function completionReportCount(gameId: string) {
    return (store.db.query('select count(*) as count from game_completion_reports where game_id = ?').get(gameId) as {count: number}).count;
}

function createGame(
    peerId: string,
    ip: string,
    options: {kind?: string; metadata?: Record<string, string>} = {},
) {
    return store.createGame(
        {
            kind: options.kind ?? 'jigsaw',
            gameId: `game-${peerId}`,
            creatorPeerId: peerId,
            actor: `actor-${peerId}`,
            metadata: options.metadata ?? {
                pieces: '60',
                board: 'Voronoi',
                surface: 'Plane',
                tabs: 'Off',
            },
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

function testConfig(): LobbyConfig {
    return {
        kinds: {
            jigsaw: defaultLobbyConfig.kinds.jigsaw,
            'fast-game': {
                kind: 'fast-game',
                title: 'Fast Game',
                joinUrlPattern: 'https://fast.example/join/{id}',
                maxPlayers: 3,
                joinWindowMs: 5 * 60 * 1000,
                peerHeartbeatTtlMs: 60 * 1000,
                emptyArchiveMs: 2 * 60 * 1000,
                retentionMs: 30 * 60 * 1000,
            },
        },
    };
}
