import {Database} from 'bun:sqlite';
import {createHash, randomBytes} from 'node:crypto';
import {
    LobbyStoreError,
    PUBLIC_ACTIVE_GAME_LIMIT,
    PUBLIC_EMPTY_GAME_ARCHIVE_MS,
    PUBLIC_GAME_MAX_PLAYERS,
    PUBLIC_LOBBY_RETENTION_MS,
    createRateLimitCutoff,
    dateFromIso,
    iso,
    publicGameExpiresAt,
    recentPeerCutoff,
    type CreatePublicGameInput,
    type CreatePublicGameResult,
    type JoinPublicGameResult,
    type PublicGameLobbyEntry,
    type PublicGamePeer,
    type PublicLobbyStore,
    type ResumePublicGameResult,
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

type GameAdmissionRow = {
    game_id: string;
    token_hash: string;
    peer_id: string | null;
    created_at: string;
    last_used_at: string;
};

export class SqlitePublicLobbyStore implements PublicLobbyStore {
    readonly db: Database;

    constructor(path = ':memory:') {
        this.db = new Database(path);
        this.db.exec('pragma journal_mode = WAL;');
        this.db.exec('pragma foreign_keys = ON;');
        this.db.exec('pragma busy_timeout = 5000;');
        this.db.exec(schemaSql);
    }

    async createGame(
        input: CreatePublicGameInput,
        clientIp: string,
        now = new Date(),
    ): Promise<CreatePublicGameResult> {
        const admissionToken = randomAdmissionToken();
        const admissionHash = admissionTokenHash(admissionToken);
        return this.db.transaction(() => {
            this.cleanupSync(now);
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
            this.insertAdmissionSync(gameId, admissionHash, input.creatorPeerId, now);
            return {
                game: rowToLobbyEntry(this.requireGame(gameId), this.recentPeerCount(gameId, now)),
                admissionToken,
            };
        })();
    }

    async listGames(now = new Date()): Promise<PublicGameLobbyEntry[]> {
        this.cleanupSync(now);
        const rows = this.db.query(`
            select g.*, count(p.peer_id) as active_peer_count
            from public_games g
            join game_peers p
              on p.game_id = g.game_id and p.last_seen_at >= ?
            where g.archived_at is null
              and g.expires_at > ?
            group by g.game_id
            order by g.created_at desc
        `).all(iso(recentPeerCutoff(now)), iso(now)) as PublicGameRow[];
        return rows.map((row) => rowToLobbyEntry(row));
    }

    async joinGame(gameId: string, now = new Date()): Promise<JoinPublicGameResult> {
        const admissionToken = randomAdmissionToken();
        const admissionHash = admissionTokenHash(admissionToken);
        const result = this.db.transaction(():
            | {kind: 'joined'; result: JoinPublicGameResult}
            | {kind: 'full'} => {
            this.cleanupSync(now);
            const row = this.requireGame(gameId);
            assertOpen(row, now);
            if (this.confirmedRecentPeerCount(gameId, now) >= row.max_players) {
                this.archiveGameSync(gameId, now);
                return {kind: 'full'};
            }
            const peers = this.recentPeers(gameId, now);
            if (peers.length === 0) {
                throw new LobbyStoreError('no_peers', 'No public peer is currently available.');
            }
            this.insertAdmissionSync(gameId, admissionHash, null, now);
            return {
                kind: 'joined',
                result: {
                    game: rowToLobbyEntry(row, peers.length),
                    bootstrapPeers: peers,
                    admissionToken,
                },
            };
        })();
        if (result.kind === 'full') throw new LobbyStoreError('full', 'That public game is full.');
        return result.result;
    }

    async resumeGame(
        gameId: string,
        input: UpsertPublicPeerInput,
        now = new Date(),
    ): Promise<ResumePublicGameResult> {
        const result = this.db.transaction(():
            | {kind: 'resumed'; result: ResumePublicGameResult}
            | {kind: 'full'} => {
            this.cleanupSync(now);
            const row = this.requireGame(gameId);
            assertOpen(row, now);
            this.validateAdmissionSync(gameId, input, now);
            this.upsertPeerSync(gameId, input, now);
            if (this.confirmedRecentPeerCount(gameId, now) >= row.max_players) {
                this.archiveGameSync(gameId, now);
                return {kind: 'full'};
            }
            const peer = this.requirePeer(gameId, input.peerId);
            const bootstrapPeers = this.recentPeers(gameId, now, input.peerId);
            return {
                kind: 'resumed',
                result: {
                    game: rowToLobbyEntry(row, this.recentPeerCount(gameId, now)),
                    peer,
                    bootstrapPeers,
                    admissionToken: input.admissionToken,
                },
            };
        })();
        if (result.kind === 'full') throw new LobbyStoreError('full', 'That public game is full.');
        return result.result;
    }

    async upsertPeer(
        gameId: string,
        input: UpsertPublicPeerInput,
        now = new Date(),
    ): Promise<PublicGamePeer> {
        const result = this.db.transaction(():
            | {kind: 'peer'; peer: PublicGamePeer}
            | {kind: 'full'} => {
            this.cleanupSync(now);
            const row = this.requireGame(gameId);
            if (row.archived_at) throw new LobbyStoreError('archived', 'That public game is archived.');
            if (dateFromIso(row.expires_at).getTime() <= now.getTime()) {
                throw new LobbyStoreError('expired', 'That public game has expired.');
            }
            this.validateAdmissionSync(gameId, input, now);
            this.upsertPeerSync(gameId, input, now);
            if (this.confirmedRecentPeerCount(gameId, now) >= row.max_players) {
                this.archiveGameSync(gameId, now);
                return {kind: 'full'};
            }
            return {kind: 'peer', peer: this.requirePeer(gameId, input.peerId)};
        })();
        if (result.kind === 'full') throw new LobbyStoreError('full', 'That public game is full.');
        return result.peer;
    }

    async archiveGame(gameId: string, now = new Date()): Promise<void> {
        const result = this.archiveGameSync(gameId, now);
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

    private requirePeer(gameId: string, peerId: string): PublicGamePeer {
        const row = this.db.query(`
            select * from game_peers where game_id = ? and peer_id = ?
        `).get(gameId, peerId) as PublicPeerRow | null;
        if (!row) throw new LobbyStoreError('not_found', 'Public peer not found.');
        return rowToPeer(row);
    }

    private recentPeers(gameId: string, now: Date, excludePeerId?: string): PublicGamePeer[] {
        const rows = this.db.query(`
            select *
            from game_peers
            where game_id = ? and last_seen_at >= ? and (? is null or peer_id != ?)
            order by last_seen_at desc
        `).all(gameId, iso(recentPeerCutoff(now)), excludePeerId ?? null, excludePeerId ?? null) as PublicPeerRow[];
        return rows.map(rowToPeer);
    }

    private recentPeerCount(gameId: string, now: Date): number {
        const row = this.db.query(`
            select count(*) as count
            from game_peers
            where game_id = ? and last_seen_at >= ?
        `).get(gameId, iso(recentPeerCutoff(now))) as {count: number};
        return row.count;
    }

    private confirmedRecentPeerCount(gameId: string, now: Date): number {
        const row = this.db.query(`
            select count(*) as count
            from game_peers
            where game_id = ? and last_seen_at >= ? and last_seen_at > first_seen_at
        `).get(gameId, iso(recentPeerCutoff(now))) as {count: number};
        return row.count;
    }

    private archiveFullGamesSync(now: Date) {
        this.db.query(`
            update public_games
            set archived_at = coalesce(archived_at, ?)
            where archived_at is null
              and max_players <= (
                select count(*)
                from game_peers
                where game_peers.game_id = public_games.game_id
                  and game_peers.last_seen_at >= ?
                  and game_peers.last_seen_at > game_peers.first_seen_at
              )
        `).run(iso(now), iso(recentPeerCutoff(now)));
        this.purgeArchivedPeerRowsSync();
    }

    private archiveInactiveGamesSync(now: Date) {
        this.db.query(`
            update public_games
            set archived_at = coalesce(archived_at, ?)
            where archived_at is null
              and (
                select max(last_seen_at)
                from game_peers
                where game_peers.game_id = public_games.game_id
              ) < ?
        `).run(iso(now), iso(new Date(now.getTime() - PUBLIC_EMPTY_GAME_ARCHIVE_MS)));
        this.purgeArchivedPeerRowsSync();
    }

    private purgeOldGamesSync(now: Date) {
        const cutoff = iso(new Date(now.getTime() - PUBLIC_LOBBY_RETENTION_MS));
        this.db.query(`
            delete from public_games
            where (archived_at is not null and archived_at <= ?)
               or expires_at <= ?
        `).run(cutoff, cutoff);
    }

    private cleanupSync(now: Date) {
        this.archiveFullGamesSync(now);
        this.archiveInactiveGamesSync(now);
        this.purgeOldGamesSync(now);
    }

    private archiveGameSync(gameId: string, now: Date) {
        const result = this.db.query(`
            update public_games
            set archived_at = coalesce(archived_at, ?)
            where game_id = ?
        `).run(iso(now), gameId);
        if (result.changes > 0) {
            this.db.query('delete from game_peers where game_id = ?').run(gameId);
        }
        return result;
    }

    private purgeArchivedPeerRowsSync() {
        this.db.query(`
            delete from game_peers
            where game_id in (
                select game_id from public_games where archived_at is not null
            )
        `).run();
    }

    private upsertPeerSync(gameId: string, input: {peerId: string; actor?: string}, now: Date) {
        const timestamp = iso(now);
        this.db.query(`
            insert into game_peers (game_id, peer_id, actor, first_seen_at, last_seen_at)
            values (?, ?, ?, ?, ?)
            on conflict(game_id, peer_id) do update set
                actor = excluded.actor,
                last_seen_at = excluded.last_seen_at
        `).run(gameId, input.peerId, input.actor ?? null, timestamp, timestamp);
    }

    private insertAdmissionSync(gameId: string, tokenHash: string, peerId: string | null, now: Date) {
        const timestamp = iso(now);
        this.db.query(`
            insert into game_admissions (game_id, token_hash, peer_id, created_at, last_used_at)
            values (?, ?, ?, ?, ?)
        `).run(gameId, tokenHash, peerId, timestamp, timestamp);
    }

    private validateAdmissionSync(gameId: string, input: UpsertPublicPeerInput, now: Date) {
        const tokenHash = admissionTokenHash(input.admissionToken);
        const row = this.db.query(`
            select *
            from game_admissions
            where game_id = ? and token_hash = ?
        `).get(gameId, tokenHash) as GameAdmissionRow | null;
        if (!row) throw new LobbyStoreError('unauthorized', 'Public lobby admission is required.');
        if (row.peer_id && row.peer_id !== input.peerId) {
            throw new LobbyStoreError('unauthorized', 'Public lobby admission belongs to another peer.');
        }
        this.db.query(`
            update game_admissions
            set peer_id = coalesce(peer_id, ?),
                last_used_at = ?
            where token_hash = ?
        `).run(input.peerId, iso(now), tokenHash);
    }
}

function assertOpen(row: PublicGameRow, now: Date) {
    if (row.archived_at) throw new LobbyStoreError('archived', 'That public game is archived.');
    if (dateFromIso(row.expires_at).getTime() <= now.getTime()) {
        throw new LobbyStoreError('expired', 'That public game has expired.');
    }
}

function rowToLobbyEntry(row: PublicGameRow, activePeerCount = row.active_peer_count ?? 0): PublicGameLobbyEntry {
    return {
        gameId: row.game_id,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        joinCount: activePeerCount,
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

create table if not exists game_admissions (
    game_id text not null,
    token_hash text primary key,
    peer_id text,
    created_at text not null,
    last_used_at text not null,
    foreign key (game_id) references public_games(game_id) on delete cascade
);

create index if not exists public_games_creator_created_idx
    on public_games(creator_ip, created_at);

create index if not exists public_games_archive_expiry_created_idx
    on public_games(archived_at, expires_at, created_at);

create index if not exists game_peers_game_last_seen_idx
    on game_peers(game_id, last_seen_at);

create index if not exists game_admissions_game_peer_idx
    on game_admissions(game_id, peer_id);

create index if not exists game_admissions_last_used_idx
    on game_admissions(last_used_at);
`;

function randomAdmissionToken() {
    return randomBytes(24).toString('base64url');
}

function admissionTokenHash(token: string) {
    return createHash('sha256').update(token).digest('hex');
}
