export const PUBLIC_GAME_TTL_MS = 20 * 60 * 1000;
export const PUBLIC_GAME_MAX_PLAYERS = 10;
export const PUBLIC_PEER_HEARTBEAT_TTL_MS = 60 * 1000;
export const PUBLIC_CREATE_RATE_LIMIT_MS = 60 * 1000;
export const PUBLIC_ACTIVE_GAME_LIMIT = 500;
export const PUBLIC_EMPTY_GAME_ARCHIVE_MS = 2 * 60 * 1000;
export const PUBLIC_LOBBY_RETENTION_MS = 30 * 60 * 1000;
export const PUBLIC_MAX_PIECE_COUNT = 1000;

export type JigsawBoardType = 'voronoi' | 'monotile';
export type JigsawSurface = 'plane' | 'torus' | 'mobius';

export type PublicGameLobbyEntry = {
    gameId: string;
    createdAt: string;
    expiresAt: string;
    joinCount: number;
    activePeerCount: number;
    maxPlayers: number;
    boardType: JigsawBoardType;
    surface: JigsawSurface;
    tabs: boolean;
    pieceCount: number;
};

export type PublicGamePeer = {
    peerId: string;
    actor?: string;
    firstSeenAt: string;
    lastSeenAt: string;
};

export type CreatePublicGameInput = {
    gameId: string;
    creatorPeerId: string;
    actor?: string;
    boardType: JigsawBoardType;
    surface: JigsawSurface;
    tabs: boolean;
    pieceCount: number;
};

export type UpsertPublicPeerInput = {
    peerId: string;
    actor?: string;
    admissionToken: string;
};

export type CreatePublicGameResult = {
    game: PublicGameLobbyEntry;
    admissionToken: string;
};

export type JoinPublicGameResult = {
    game: PublicGameLobbyEntry;
    bootstrapPeers: PublicGamePeer[];
    admissionToken: string;
};

export type ResumePublicGameResult = {
    game: PublicGameLobbyEntry;
    peer: PublicGamePeer;
    bootstrapPeers: PublicGamePeer[];
    admissionToken: string;
};

export type PublicLobbyStore = {
    createGame(input: CreatePublicGameInput, clientIp: string, now?: Date): Promise<CreatePublicGameResult>;
    listGames(now?: Date): Promise<PublicGameLobbyEntry[]>;
    joinGame(gameId: string, now?: Date): Promise<JoinPublicGameResult>;
    resumeGame(gameId: string, input: UpsertPublicPeerInput, now?: Date): Promise<ResumePublicGameResult>;
    upsertPeer(gameId: string, input: UpsertPublicPeerInput, now?: Date): Promise<PublicGamePeer>;
    close?(): void;
};

export class LobbyStoreError extends Error {
    constructor(
        public readonly code:
            | 'rate_limited'
            | 'active_limit'
            | 'unauthorized'
            | 'not_found'
            | 'expired'
            | 'full'
            | 'archived'
            | 'no_peers',
        message: string,
    ) {
        super(message);
    }
}

export function iso(date: Date) {
    return date.toISOString();
}

export function dateFromIso(value: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new Error(`Invalid stored date: ${value}`);
    return date;
}

export function publicGameExpiresAt(createdAt: Date) {
    return new Date(createdAt.getTime() + PUBLIC_GAME_TTL_MS);
}

export function recentPeerCutoff(now: Date) {
    return new Date(now.getTime() - PUBLIC_PEER_HEARTBEAT_TTL_MS);
}

export function createRateLimitCutoff(now: Date) {
    return new Date(now.getTime() - PUBLIC_CREATE_RATE_LIMIT_MS);
}
