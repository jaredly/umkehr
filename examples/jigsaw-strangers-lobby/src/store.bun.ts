import {Database} from 'bun:sqlite';
import {
    LobbyStoreError,
    PUBLIC_ACTIVE_GAME_LIMIT,
    PUBLIC_GAME_MAX_PLAYERS,
    createRateLimitCutoff,
    dateFromIso,
    iso,
    publicGameExpiresAt,
    recentPeerCutoff,
    type CreatePublicGameInput,
    type JoinPublicGameResult,
    type PublicGameLobbyEntry,
    type PublicGamePeer,
    type PublicLobbyStore,
    type UpsertPublicPeerInput,
} from './store';

type PublicGameRow = {
    game_id: string;
    created_at: string;
    expires_at: string;
    archived_at: string | null;
    creator_peer_id: string;
    creator_ip: string;
    join_count: number;
    active_peer_count?: number;
    max_players: number;
    board_type: string;
    surface: string;
    tabs: number;
    piece_count: number;
};

type PublicPeerRow = {
    game_id: string;
    peer_id: string;
    actor: string | null;
    first_seen_at: string;
    last_seen_at: string;
};

export class SqlitePublicLobbyStore implements PublicLobbyStore {
    readonly db: Database;

    constructor(path = ':memory:') {
        this.db = new Database(path);
        this.db.exec('pragma journal_mode = WAL;');
        this.db.exec('pragma foreign_keys = ON;');
        this.db.exec(schemaSql);
    }

    async createGame(
        input: CreatePublicGameInput,
        clientIp: string,
        now = new Date(),
    ): Promise<PublicGameLobbyEntry> {
        return this.db.transaction(() => {
            const activeCount = this.db.query(`
                select count(*) as count
                from public_games
                where archived_at is null and expires_at > ?
            `).get(iso(now)) as {count: number};
            if (activeCount.count >= PUBLIC_ACTIVE_GAME_LIMIT) {
                throw new LobbyStoreError('active_limit', 'Too many active public games.');
            }

            const recentCreate = this.db.query(`
                select game_id
                from public_games
                where creator_ip = ? and created_at > ?
                limit 1
            `).get(clientIp, iso(createRateLimitCutoff(now)));
            if (recentCreate) {
                throw new LobbyStoreError('rate_limited', 'Create another public game in a minute.');
            }

            const gameId = input.gameId;
            const createdAt = iso(now);
            const expiresAt = iso(publicGameExpiresAt(now));
            this.db.query(`
                insert into public_games (
                    game_id, created_at, expires_at, creator_peer_id, creator_ip,
                    join_count, max_players, board_type, surface, tabs, piece_count
                ) values (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
            `).run(
                gameId,
                createdAt,
                expiresAt,
                input.creatorPeerId,
                clientIp,
                PUBLIC_GAME_MAX_PLAYERS,
                input.boardType,
                input.surface,
                input.tabs ? 1 : 0,
                input.pieceCount,
            );
            this.upsertPeerSync(gameId, {peerId: input.creatorPeerId, actor: input.actor}, now);
            return rowToLobbyEntry(this.requireGame(gameId), 1);
        })();
    }

    async listGames(now = new Date()): Promise<PublicGameLobbyEntry[]> {
        const rows = this.db.query(`
            select g.*, count(p.peer_id) as active_peer_count
            from public_games g
            join game_peers p
              on p.game_id = g.game_id and p.last_seen_at >= ?
            where g.archived_at is null
              and g.expires_at > ?
              and g.join_count < g.max_players
            group by g.game_id
            order by g.created_at desc
        `).all(iso(recentPeerCutoff(now)), iso(now)) as PublicGameRow[];
        return rows.map((row) => rowToLobbyEntry(row));
    }

    async joinGame(gameId: string, now = new Date()): Promise<JoinPublicGameResult> {
        return this.db.transaction(() => {
            const row = this.requireGame(gameId);
            assertJoinable(row, now);
            const peers = this.recentPeers(gameId, now);
            if (peers.length === 0) {
                throw new LobbyStoreError('no_peers', 'No public peer is currently available.');
            }
            this.db.query(`
                update public_games
                set join_count = join_count + 1
                where game_id = ?
            `).run(gameId);
            return {
                game: rowToLobbyEntry({...row, join_count: row.join_count + 1}, peers.length),
                bootstrapPeers: peers,
            };
        })();
    }

    async upsertPeer(
        gameId: string,
        input: UpsertPublicPeerInput,
        now = new Date(),
    ): Promise<PublicGamePeer> {
        return this.db.transaction(() => {
            const row = this.requireGame(gameId);
            if (row.archived_at) throw new LobbyStoreError('archived', 'That public game is archived.');
            if (dateFromIso(row.expires_at).getTime() <= now.getTime()) {
                throw new LobbyStoreError('expired', 'That public game has expired.');
            }
            this.upsertPeerSync(gameId, input, now);
            const peer = this.db.query(`
                select * from game_peers where game_id = ? and peer_id = ?
            `).get(gameId, input.peerId) as PublicPeerRow;
            return rowToPeer(peer);
        })();
    }

    async archiveGame(gameId: string, now = new Date()): Promise<void> {
        const result = this.db.query(`
            update public_games
            set archived_at = coalesce(archived_at, ?)
            where game_id = ?
        `).run(iso(now), gameId);
        if (result.changes === 0) throw new LobbyStoreError('not_found', 'Public game not found.');
    }

    close() {
        this.db.close();
    }

    private requireGame(gameId: string): PublicGameRow {
        const row = this.db.query('select * from public_games where game_id = ?').get(gameId) as PublicGameRow | null;
        if (!row) throw new LobbyStoreError('not_found', 'Public game not found.');
        return row;
    }

    private recentPeers(gameId: string, now: Date): PublicGamePeer[] {
        const rows = this.db.query(`
            select *
            from game_peers
            where game_id = ? and last_seen_at >= ?
            order by last_seen_at desc
        `).all(gameId, iso(recentPeerCutoff(now))) as PublicPeerRow[];
        return rows.map(rowToPeer);
    }

    private upsertPeerSync(gameId: string, input: UpsertPublicPeerInput, now: Date) {
        const timestamp = iso(now);
        this.db.query(`
            insert into game_peers (game_id, peer_id, actor, first_seen_at, last_seen_at)
            values (?, ?, ?, ?, ?)
            on conflict(game_id, peer_id) do update set
                actor = excluded.actor,
                last_seen_at = excluded.last_seen_at
        `).run(gameId, input.peerId, input.actor ?? null, timestamp, timestamp);
    }
}

function assertJoinable(row: PublicGameRow, now: Date) {
    if (row.archived_at) throw new LobbyStoreError('archived', 'That public game is archived.');
    if (dateFromIso(row.expires_at).getTime() <= now.getTime()) {
        throw new LobbyStoreError('expired', 'That public game has expired.');
    }
    if (row.join_count >= row.max_players) {
        throw new LobbyStoreError('full', 'That public game is full.');
    }
}

function rowToLobbyEntry(row: PublicGameRow, activePeerCount = row.active_peer_count ?? 0): PublicGameLobbyEntry {
    return {
        gameId: row.game_id,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        joinCount: row.join_count,
        activePeerCount,
        maxPlayers: row.max_players,
        boardType: row.board_type as PublicGameLobbyEntry['boardType'],
        surface: row.surface as PublicGameLobbyEntry['surface'],
        tabs: row.tabs === 1,
        pieceCount: row.piece_count,
    };
}

function rowToPeer(row: PublicPeerRow): PublicGamePeer {
    return {
        peerId: row.peer_id,
        ...(row.actor ? {actor: row.actor} : {}),
        firstSeenAt: row.first_seen_at,
        lastSeenAt: row.last_seen_at,
    };
}

const schemaSql = `
create table if not exists public_games (
    game_id text primary key,
    created_at text not null,
    expires_at text not null,
    archived_at text,
    creator_peer_id text not null,
    creator_ip text not null,
    join_count integer not null default 1,
    max_players integer not null default 10,
    board_type text not null,
    surface text not null,
    tabs integer not null,
    piece_count integer not null,
    check (join_count >= 0),
    check (max_players > 0),
    check (tabs in (0, 1))
);

create table if not exists game_peers (
    game_id text not null,
    peer_id text not null,
    actor text,
    first_seen_at text not null,
    last_seen_at text not null,
    primary key (game_id, peer_id),
    foreign key (game_id) references public_games(game_id) on delete cascade
);
`;
