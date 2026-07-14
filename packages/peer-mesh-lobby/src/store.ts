import type {LobbyKindSummary} from './config.js';

export const PUBLIC_CREATE_RATE_LIMIT_MS = 60 * 1000;
export const PUBLIC_ACTIVE_GAME_LIMIT = 500;
export const PUBLIC_METADATA_MAX_KEYS = 10;
export const PUBLIC_METADATA_KEY_MAX_LENGTH = 40;
export const PUBLIC_METADATA_VALUE_MAX_LENGTH = 160;

export type PublicGameMetadata = Record<string, string>;

export type PublicGameLobbyEntry = {
    gameId: string;
    kind: string;
    kindTitle: string;
    joinUrl: string;
    createdAt: string;
    expiresAt: string;
    activePeerCount: number;
    maxPlayers: number;
    completionPercent: number;
    metadata: PublicGameMetadata;
};

export type PublicGamePeer = {
    peerId: string;
    actor?: string;
    firstSeenAt: string;
    lastSeenAt: string;
};

export type CreatePublicGameInput = {
    kind: string;
    gameId: string;
    creatorPeerId: string;
    actor?: string;
    metadata: PublicGameMetadata;
};

export type UpsertPublicPeerInput = {
    peerId: string;
    actor?: string;
    admissionToken: string;
    completed?: boolean;
    completionPercent?: number;
};

export type ReportPublicGameCompletionInput = UpsertPublicPeerInput & {
    completed: boolean;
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

export type ReportPublicGameCompletionResult = {
    game: PublicGameLobbyEntry;
    completed: boolean;
    activePeerCount: number;
    completedPeerCount: number;
    requiredCompletedPeerCount: number;
    archived: boolean;
};

export type ListPublicGamesInput = {
    kind?: string;
};

export type PublicLobbyStore = {
    listKinds(): Promise<LobbyKindSummary[]>;
    createGame(input: CreatePublicGameInput, clientIp: string, now?: Date): Promise<CreatePublicGameResult>;
    listGames(now?: Date, input?: ListPublicGamesInput): Promise<PublicGameLobbyEntry[]>;
    joinGame(gameId: string, now?: Date): Promise<JoinPublicGameResult>;
    resumeGame(gameId: string, input: UpsertPublicPeerInput, now?: Date): Promise<ResumePublicGameResult>;
    upsertPeer(gameId: string, input: UpsertPublicPeerInput, now?: Date): Promise<PublicGamePeer>;
    reportGameCompletion(gameId: string, input: ReportPublicGameCompletionInput, now?: Date): Promise<ReportPublicGameCompletionResult>;
    close?(): void;
};

export class LobbyStoreError extends Error {
    constructor(
        public readonly code:
            | 'rate_limited'
            | 'active_limit'
            | 'unauthorized'
            | 'bad_kind'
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

export function publicGameExpiresAt(createdAt: Date, joinWindowMs: number) {
    return new Date(createdAt.getTime() + joinWindowMs);
}

export function recentPeerCutoff(now: Date, heartbeatTtlMs: number) {
    return new Date(now.getTime() - heartbeatTtlMs);
}

export function createRateLimitCutoff(now: Date) {
    return new Date(now.getTime() - PUBLIC_CREATE_RATE_LIMIT_MS);
}
