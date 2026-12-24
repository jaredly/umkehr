import type {LobbyKindSummary} from './config.js';
import type {
    CreatePublicGameRequest,
    CreatePublicGameResponse,
    ListPublicGamesOptions,
    PublicLobbyGame,
    PublicLobbyMetadata,
    PublicLobbyPeer,
    ReportPublicGameCompletionRequest,
    ReportPublicGameCompletionResponse,
    ResumePublicGameResponse,
    UpsertPublicPeerRequest,
} from './client.js';

export const PUBLIC_CREATE_RATE_LIMIT_MS = 60 * 1000;
export const PUBLIC_ACTIVE_GAME_LIMIT = 500;
export const PUBLIC_METADATA_MAX_KEYS = 10;
export const PUBLIC_METADATA_KEY_MAX_LENGTH = 40;
export const PUBLIC_METADATA_VALUE_MAX_LENGTH = 160;

export type PublicGameMetadata = PublicLobbyMetadata;
export type PublicGameLobbyEntry = PublicLobbyGame;
export type PublicGamePeer = PublicLobbyPeer;
export type CreatePublicGameInput = CreatePublicGameRequest;
export type UpsertPublicPeerInput = UpsertPublicPeerRequest;
export type ReportPublicGameCompletionInput = ReportPublicGameCompletionRequest;
export type CreatePublicGameResult = CreatePublicGameResponse;

export type JoinPublicGameResult = {
    game: PublicGameLobbyEntry;
    bootstrapPeers: PublicGamePeer[];
    admissionToken: string;
};

export type ResumePublicGameResult = ResumePublicGameResponse;
export type ReportPublicGameCompletionResult = ReportPublicGameCompletionResponse;
export type ListPublicGamesInput = ListPublicGamesOptions;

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
