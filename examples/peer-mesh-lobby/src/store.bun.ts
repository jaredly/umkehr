import {Database} from 'bun:sqlite';
import {admissionTokenHash, randomAdmissionToken} from './admission.bun';
import {
    defaultLobbyConfig,
    joinUrlForGame,
    lobbyKindSummaries,
    type LobbyConfig,
    type LobbyKindConfig,
} from './config';
import {
    LobbyStoreError,
    PUBLIC_ACTIVE_GAME_LIMIT,
    createRateLimitCutoff,
    dateFromIso,
    iso,
    publicGameExpiresAt,
    recentPeerCutoff,
    type CreatePublicGameInput,
    type CreatePublicGameResult,
    type JoinPublicGameResult,
    type ListPublicGamesInput,
    type PublicGameLobbyEntry,
    type PublicGameMetadata,
    type PublicGamePeer,
    type PublicLobbyStore,
    type ReportPublicGameCompletionInput,
    type ReportPublicGameCompletionResult,
    type ResumePublicGameResult,
    type UpsertPublicPeerInput,
} from './store';
import {schemaSql} from './schema';

type ConfigProvider = LobbyConfig | (() => LobbyConfig);

type PublicGameRow = {
    game_id: string;
    kind: string;
    metadata_json: string;
    created_at: string;
    archived_at: string | null;
    creator_peer_id: string;
    creator_ip: string;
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
    private readonly configProvider: ConfigProvider;

    constructor(path = ':memory:', configProvider: ConfigProvider = defaultLobbyConfig) {
        this.configProvider = configProvider;
        this.db = new Database(path);
        this.db.exec('pragma journal_mode = WAL;');
        this.db.exec('pragma foreign_keys = ON;');
        this.db.exec('pragma busy_timeout = 5000;');
        this.db.exec(schemaSql);
        this.migrateSchemaSync();
    }

    async listKinds() {
        return lobbyKindSummaries(this.currentConfig());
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
            const kindConfig = this.requireKindConfig(input.kind);
            const activeCount = this.activeGameCount(now);
            if (activeCount >= PUBLIC_ACTIVE_GAME_LIMIT) {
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
            this.db.query(`
                insert into public_games (
                    game_id, kind, metadata_json, created_at, creator_peer_id, creator_ip
                ) values (?, ?, ?, ?, ?, ?)
            `).run(
                gameId,
                input.kind,
                JSON.stringify(input.metadata),
                createdAt,
                input.creatorPeerId,
                clientIp,
            );
            this.upsertPeerSync(gameId, {peerId: input.creatorPeerId, actor: input.actor}, now);
            this.insertAdmissionSync(gameId, admissionHash, input.creatorPeerId, now);
            return {
                game: rowToLobbyEntry(
                    this.requireGame(gameId),
                    kindConfig,
                    this.recentPeerCount(gameId, now, kindConfig),
                    this.activeCompletionPercent(gameId, now, kindConfig),
                ),
                admissionToken,
            };
        })();
    }

    async listGames(now = new Date(), input: ListPublicGamesInput = {}): Promise<PublicGameLobbyEntry[]> {
        this.cleanupSync(now);
        const config = this.currentConfig();
        const rows = this.db.query(`
            select *
            from public_games
            where archived_at is null
              and (? is null or kind = ?)
            order by created_at desc
        `).all(input.kind ?? null, input.kind ?? null) as PublicGameRow[];
        const games: PublicGameLobbyEntry[] = [];
        for (const row of rows) {
            const kindConfig = config.kinds[row.kind];
            if (!kindConfig) continue;
            if (!isOpen(row, kindConfig, now)) continue;
            const activePeerCount = this.recentPeerCount(row.game_id, now, kindConfig);
            if (activePeerCount === 0) continue;
            games.push(rowToLobbyEntry(row, kindConfig, activePeerCount, this.activeCompletionPercent(row.game_id, now, kindConfig)));
        }
        return games;
    }

    async joinGame(gameId: string, now = new Date()): Promise<JoinPublicGameResult> {
        const admissionToken = randomAdmissionToken();
        const admissionHash = admissionTokenHash(admissionToken);
        const result = this.db.transaction(():
            | {kind: 'joined'; result: JoinPublicGameResult}
            | {kind: 'full'} => {
            this.cleanupSync(now);
            const row = this.requireGame(gameId);
            const kindConfig = this.requireRowKindConfig(row);
            assertOpen(row, kindConfig, now);
            if (this.confirmedRecentPeerCount(gameId, now, kindConfig) >= kindConfig.maxPlayers) {
                this.archiveGameSync(gameId, now);
                return {kind: 'full'};
            }
            const peers = this.recentPeers(gameId, now, kindConfig);
            if (peers.length === 0) {
                throw new LobbyStoreError('no_peers', 'No public peer is currently available.');
            }
            this.insertAdmissionSync(gameId, admissionHash, null, now);
            return {
                kind: 'joined',
                result: {
                    game: rowToLobbyEntry(row, kindConfig, peers.length, this.activeCompletionPercent(gameId, now, kindConfig)),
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
            const kindConfig = this.requireRowKindConfig(row);
            assertOpen(row, kindConfig, now);
            this.validateAdmissionSync(gameId, input, now);
            this.upsertPeerSync(gameId, input, now);
            this.upsertProgressFromInputSync(gameId, input, now);
            if (this.confirmedRecentPeerCount(gameId, now, kindConfig) >= kindConfig.maxPlayers) {
                this.archiveGameSync(gameId, now);
                return {kind: 'full'};
            }
            const peer = this.requirePeer(gameId, input.peerId);
            const bootstrapPeers = this.recentPeers(gameId, now, kindConfig, input.peerId);
            return {
                kind: 'resumed',
                result: {
                    game: rowToLobbyEntry(
                        row,
                        kindConfig,
                        this.recentPeerCount(gameId, now, kindConfig),
                        this.activeCompletionPercent(gameId, now, kindConfig),
                    ),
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
            const kindConfig = this.requireRowKindConfig(row);
            if (row.archived_at) throw new LobbyStoreError('archived', 'That public game is archived.');
            if (dateFromIso(expiresAtForRow(row, kindConfig)).getTime() <= now.getTime()) {
                throw new LobbyStoreError('expired', 'That public game has expired.');
            }
            this.validateAdmissionSync(gameId, input, now);
            this.upsertPeerSync(gameId, input, now);
            this.upsertProgressFromInputSync(gameId, input, now);
            const peer = this.requirePeer(gameId, input.peerId);
            if (this.confirmedRecentPeerCount(gameId, now, kindConfig) >= kindConfig.maxPlayers) {
                this.archiveGameSync(gameId, now);
                return {kind: 'full'};
            }
            const activePeerCount = this.recentPeerCount(gameId, now, kindConfig);
            const completedPeerCount = this.activeCompletionReportCount(gameId, now, kindConfig);
            if (input.completed && completedPeerCount >= requiredCompletionReports(activePeerCount)) {
                this.archiveGameSync(gameId, now);
            }
            return {kind: 'peer', peer};
        })();
        if (result.kind === 'full') throw new LobbyStoreError('full', 'That public game is full.');
        return result.peer;
    }

    async reportGameCompletion(
        gameId: string,
        input: ReportPublicGameCompletionInput,
        now = new Date(),
    ): Promise<ReportPublicGameCompletionResult> {
        return this.db.transaction(() => {
            this.cleanupSync(now);
            const row = this.requireGame(gameId);
            const kindConfig = this.requireRowKindConfig(row);
            assertOpen(row, kindConfig, now);
            this.validateAdmissionSync(gameId, input, now);
            this.upsertPeerSync(gameId, input, now);
            this.upsertCompletionReportSync(gameId, input.peerId, input.completed, completionPercentForInput(input), now);
            const activePeerCount = this.recentPeerCount(gameId, now, kindConfig);
            const completedPeerCount = this.activeCompletionReportCount(gameId, now, kindConfig);
            const requiredCompletedPeerCount = requiredCompletionReports(activePeerCount);
            const archived = input.completed && completedPeerCount >= requiredCompletedPeerCount;
            if (archived) this.archiveGameSync(gameId, now);
            return {
                game: rowToLobbyEntry(row, kindConfig, activePeerCount, this.activeCompletionPercent(gameId, now, kindConfig)),
                completed: input.completed,
                activePeerCount,
                completedPeerCount,
                requiredCompletedPeerCount,
                archived,
            };
        })();
    }

    async archiveGame(gameId: string, now = new Date()): Promise<void> {
        const result = this.archiveGameSync(gameId, now);
        if (result.changes === 0) throw new LobbyStoreError('not_found', 'Public game not found.');
    }

    close() {
        this.db.close();
    }

    private migrateSchemaSync() {
        const columns = new Set(
            (this.db.query('pragma table_info(game_completion_reports)').all() as Array<{name: string}>)
                .map((column) => column.name),
        );
        if (!columns.has('completed')) {
            this.db.query('alter table game_completion_reports add column completed integer not null default 1').run();
        }
        if (!columns.has('completion_percent')) {
            this.db.query('alter table game_completion_reports add column completion_percent integer not null default 100').run();
        }
    }

    private currentConfig() {
        return typeof this.configProvider === 'function' ? this.configProvider() : this.configProvider;
    }

    private requireKindConfig(kind: string) {
        const kindConfig = this.currentConfig().kinds[kind];
        if (!kindConfig) throw new LobbyStoreError('bad_kind', 'Choose a valid public game kind.');
        return kindConfig;
    }

    private requireRowKindConfig(row: PublicGameRow) {
        const kindConfig = this.currentConfig().kinds[row.kind];
        if (!kindConfig) throw new LobbyStoreError('not_found', 'Public game not found.');
        return kindConfig;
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

    private recentPeers(
        gameId: string,
        now: Date,
        kindConfig: LobbyKindConfig,
        excludePeerId?: string,
    ): PublicGamePeer[] {
        const rows = this.db.query(`
            select *
            from game_peers
            where game_id = ? and last_seen_at >= ? and (? is null or peer_id != ?)
            order by last_seen_at desc
        `).all(
            gameId,
            iso(recentPeerCutoff(now, kindConfig.peerHeartbeatTtlMs)),
            excludePeerId ?? null,
            excludePeerId ?? null,
        ) as PublicPeerRow[];
        return rows.map(rowToPeer);
    }

    private recentPeerCount(gameId: string, now: Date, kindConfig: LobbyKindConfig): number {
        const row = this.db.query(`
            select count(*) as count
            from game_peers
            where game_id = ? and last_seen_at >= ?
        `).get(gameId, iso(recentPeerCutoff(now, kindConfig.peerHeartbeatTtlMs))) as {count: number};
        return row.count;
    }

    private confirmedRecentPeerCount(gameId: string, now: Date, kindConfig: LobbyKindConfig): number {
        const row = this.db.query(`
            select count(*) as count
            from game_peers
            where game_id = ? and last_seen_at >= ? and last_seen_at > first_seen_at
        `).get(gameId, iso(recentPeerCutoff(now, kindConfig.peerHeartbeatTtlMs))) as {count: number};
        return row.count;
    }

    private activeCompletionReportCount(gameId: string, now: Date, kindConfig: LobbyKindConfig): number {
        const row = this.db.query(`
            select count(*) as count
            from game_completion_reports reports
            join game_peers peers
              on peers.game_id = reports.game_id and peers.peer_id = reports.peer_id
            where reports.game_id = ? and peers.last_seen_at >= ? and reports.completed = 1
        `).get(gameId, iso(recentPeerCutoff(now, kindConfig.peerHeartbeatTtlMs))) as {count: number};
        return row.count;
    }

    private activeCompletionPercent(gameId: string, now: Date, kindConfig: LobbyKindConfig): number {
        const row = this.db.query(`
            select max(reports.completion_percent) as completion_percent
            from game_completion_reports reports
            join game_peers peers
              on peers.game_id = reports.game_id and peers.peer_id = reports.peer_id
            where reports.game_id = ? and peers.last_seen_at >= ?
        `).get(gameId, iso(recentPeerCutoff(now, kindConfig.peerHeartbeatTtlMs))) as {completion_percent: number | null};
        return row.completion_percent ?? 0;
    }

    private newestPeerLastSeen(gameId: string): string | null {
        const row = this.db.query(`
            select max(last_seen_at) as last_seen_at
            from game_peers
            where game_id = ?
        `).get(gameId) as {last_seen_at: string | null};
        return row.last_seen_at;
    }

    private activeGameCount(now: Date) {
        const config = this.currentConfig();
        const rows = this.db.query(`
            select *
            from public_games
            where archived_at is null
        `).all() as PublicGameRow[];
        let count = 0;
        for (const row of rows) {
            const kindConfig = config.kinds[row.kind];
            if (!kindConfig) continue;
            if (isOpen(row, kindConfig, now)) count++;
        }
        return count;
    }

    private archiveFullGamesSync(now: Date) {
        const config = this.currentConfig();
        const rows = this.db.query(`
            select *
            from public_games
            where archived_at is null
        `).all() as PublicGameRow[];
        for (const row of rows) {
            const kindConfig = config.kinds[row.kind];
            if (!kindConfig) continue;
            if (this.confirmedRecentPeerCount(row.game_id, now, kindConfig) >= kindConfig.maxPlayers) {
                this.archiveGameSync(row.game_id, now);
            }
        }
        this.purgeArchivedPeerRowsSync();
    }

    private archiveInactiveGamesSync(now: Date) {
        const config = this.currentConfig();
        const rows = this.db.query(`
            select *
            from public_games
            where archived_at is null
        `).all() as PublicGameRow[];
        for (const row of rows) {
            const kindConfig = config.kinds[row.kind];
            if (!kindConfig) {
                this.archiveGameSync(row.game_id, now);
                continue;
            }
            const lastSeenAt = this.newestPeerLastSeen(row.game_id);
            if (!lastSeenAt) continue;
            if (dateFromIso(lastSeenAt).getTime() < now.getTime() - kindConfig.emptyArchiveMs) {
                this.archiveGameSync(row.game_id, now);
            }
        }
        this.purgeArchivedPeerRowsSync();
    }

    private purgeOldGamesSync(now: Date) {
        const config = this.currentConfig();
        const rows = this.db.query('select * from public_games').all() as PublicGameRow[];
        for (const row of rows) {
            const kindConfig = config.kinds[row.kind];
            const retentionMs = kindConfig?.retentionMs ?? defaultLobbyConfig.kinds.jigsaw.retentionMs;
            const cutoffMs = now.getTime() - retentionMs;
            const archivedAt = row.archived_at ? dateFromIso(row.archived_at).getTime() : null;
            const expiredAt = kindConfig ? dateFromIso(expiresAtForRow(row, kindConfig)).getTime() : dateFromIso(row.created_at).getTime();
            if ((archivedAt !== null && archivedAt <= cutoffMs) || expiredAt <= cutoffMs) {
                this.db.query('delete from public_games where game_id = ?').run(row.game_id);
            }
        }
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

    private upsertProgressFromInputSync(gameId: string, input: UpsertPublicPeerInput, now: Date) {
        if (input.completed === undefined && input.completionPercent === undefined) return;
        this.upsertCompletionReportSync(
            gameId,
            input.peerId,
            input.completed ?? false,
            completionPercentForInput(input),
            now,
        );
    }

    private upsertCompletionReportSync(
        gameId: string,
        peerId: string,
        completed: boolean,
        completionPercent: number,
        now: Date,
    ) {
        this.db.query(`
            insert into game_completion_reports (game_id, peer_id, completed, completion_percent, reported_at)
            values (?, ?, ?, ?, ?)
            on conflict(game_id, peer_id) do update set
                completed = excluded.completed,
                completion_percent = excluded.completion_percent,
                reported_at = excluded.reported_at
        `).run(gameId, peerId, completed ? 1 : 0, completionPercent, iso(now));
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

function assertOpen(row: PublicGameRow, kindConfig: LobbyKindConfig, now: Date) {
    if (row.archived_at) throw new LobbyStoreError('archived', 'That public game is archived.');
    if (dateFromIso(expiresAtForRow(row, kindConfig)).getTime() <= now.getTime()) {
        throw new LobbyStoreError('expired', 'That public game has expired.');
    }
}

function isOpen(row: PublicGameRow, kindConfig: LobbyKindConfig, now: Date) {
    return !row.archived_at && dateFromIso(expiresAtForRow(row, kindConfig)).getTime() > now.getTime();
}

function requiredCompletionReports(activePeerCount: number) {
    return activePeerCount <= 1 ? 1 : 2;
}

function completionPercentForInput(input: Pick<UpsertPublicPeerInput, 'completed' | 'completionPercent'>) {
    if (input.completionPercent !== undefined) return input.completionPercent;
    return input.completed ? 100 : 0;
}

function expiresAtForRow(row: PublicGameRow, kindConfig: LobbyKindConfig) {
    return iso(publicGameExpiresAt(dateFromIso(row.created_at), kindConfig.joinWindowMs));
}

function rowToLobbyEntry(
    row: PublicGameRow,
    kindConfig: LobbyKindConfig,
    activePeerCount: number,
    completionPercent: number,
): PublicGameLobbyEntry {
    return {
        gameId: row.game_id,
        kind: row.kind,
        kindTitle: kindConfig.title,
        joinUrl: joinUrlForGame(kindConfig, row.game_id),
        createdAt: row.created_at,
        expiresAt: expiresAtForRow(row, kindConfig),
        activePeerCount,
        maxPlayers: kindConfig.maxPlayers,
        completionPercent,
        metadata: parseMetadata(row.metadata_json),
    };
}

function parseMetadata(value: string): PublicGameMetadata {
    const parsed = JSON.parse(value) as unknown;
    if (!isRecord(parsed)) throw new Error('Stored public metadata is not an object.');
    const metadata: PublicGameMetadata = {};
    for (const [key, item] of Object.entries(parsed)) {
        if (typeof item !== 'string') throw new Error('Stored public metadata value is not a string.');
        metadata[key] = item;
    }
    return metadata;
}

function rowToPeer(row: PublicPeerRow): PublicGamePeer {
    return {
        peerId: row.peer_id,
        ...(row.actor ? {actor: row.actor} : {}),
        firstSeenAt: row.first_seen_at,
        lastSeenAt: row.last_seen_at,
    };
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}
