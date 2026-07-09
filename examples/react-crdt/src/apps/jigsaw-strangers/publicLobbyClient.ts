import type {
    CreatePublicGameRequest,
    JoinPublicGameRequest,
    JoinPublicGameResponse,
    CreatePublicGameResponse,
    PublicGameLobbyEntry,
    PublicLobbyClient,
    ResumePublicGameResponse,
    UpsertPublicPeerRequest,
    UpsertPublicPeerResponse,
} from './publicLobbyTypes';

export class PublicLobbyClientError extends Error {
    constructor(
        readonly code: string,
        message: string,
        readonly status: number,
    ) {
        super(message);
    }
}

export function createPublicLobbyClient(options: {
    baseUrl?: string;
    fetchImpl?: typeof fetch;
} = {}): PublicLobbyClient {
    const fetchImpl = options.fetchImpl ?? fetch;
    const baseUrl = normalizeBaseUrl(options.baseUrl ?? defaultLobbyBaseUrl());
    return {
        async listGames() {
            const body = await request(fetchImpl, baseUrl, '/games');
            if (!isRecord(body) || !Array.isArray(body.games)) throw invalidResponse();
            return body.games.map(validateGameEntry);
        },
        async createGame(input) {
            rejectImageFields(input);
            const body = await request(fetchImpl, baseUrl, '/games', {method: 'POST', body: input});
            return validateCreateResponse(body);
        },
        async joinGame(gameId, input: JoinPublicGameRequest = {}) {
            rejectImageFields(input);
            const body = await request(fetchImpl, baseUrl, `/games/${encodeURIComponent(gameId)}/join`, {
                method: 'POST',
                body: input,
            });
            return validateJoinResponse(body);
        },
        async resumeGame(gameId, input) {
            rejectImageFields(input);
            const body = await request(fetchImpl, baseUrl, `/games/${encodeURIComponent(gameId)}/resume`, {
                method: 'POST',
                body: input,
            });
            return validateResumeResponse(body);
        },
        async upsertPeer(gameId, input: UpsertPublicPeerRequest) {
            rejectImageFields(input);
            const body = await request(fetchImpl, baseUrl, `/games/${encodeURIComponent(gameId)}/peers`, {
                method: 'POST',
                body: input,
            });
            return validatePeerResponse(body);
        },
    };
}

async function request(
    fetchImpl: typeof fetch,
    baseUrl: string,
    path: string,
    options: {method?: string; body?: unknown} = {},
): Promise<unknown> {
    const response = await fetchImpl(`${baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers: options.body === undefined ? undefined : {'content-type': 'application/json'},
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
        const error = isRecord(body) && isRecord(body.error) ? body.error : null;
        throw new PublicLobbyClientError(
            typeof error?.code === 'string' ? error.code : 'lobby_error',
            typeof error?.message === 'string' ? error.message : 'Lobby request failed.',
            response.status,
        );
    }
    rejectImageFields(body);
    return body;
}

function validateCreateResponse(input: unknown): CreatePublicGameResponse {
    if (!isRecord(input) || typeof input.admissionToken !== 'string') throw invalidResponse();
    return {
        game: validateGameEntry(input.game),
        admissionToken: input.admissionToken,
    };
}

function validateJoinResponse(input: unknown): JoinPublicGameResponse {
    if (!isRecord(input) || !Array.isArray(input.bootstrapPeers) || typeof input.admissionToken !== 'string') {
        throw invalidResponse();
    }
    return {
        game: validateGameEntry(input.game),
        bootstrapPeers: input.bootstrapPeers.map(validatePeer),
        admissionToken: input.admissionToken,
    };
}

function validateResumeResponse(input: unknown): ResumePublicGameResponse {
    if (!isRecord(input) || !Array.isArray(input.bootstrapPeers) || typeof input.admissionToken !== 'string') {
        throw invalidResponse();
    }
    return {
        game: validateGameEntry(input.game),
        peer: validatePeer(input.peer),
        bootstrapPeers: input.bootstrapPeers.map(validatePeer),
        admissionToken: input.admissionToken,
    };
}

function validatePeerResponse(input: unknown): UpsertPublicPeerResponse {
    if (!isRecord(input)) throw invalidResponse();
    return {peer: validatePeer(input.peer)};
}

function validateGameEntry(input: unknown): PublicGameLobbyEntry {
    if (!isRecord(input)) throw invalidResponse();
    if (
        typeof input.gameId !== 'string' ||
        typeof input.createdAt !== 'string' ||
        typeof input.expiresAt !== 'string' ||
        typeof input.joinCount !== 'number' ||
        typeof input.activePeerCount !== 'number' ||
        typeof input.maxPlayers !== 'number' ||
        !isBoardType(input.boardType) ||
        !isSurface(input.surface) ||
        typeof input.tabs !== 'boolean' ||
        !isPositivePieceCount(input.pieceCount)
    ) {
        throw invalidResponse();
    }
    return input as PublicGameLobbyEntry;
}

function validatePeer(input: unknown) {
    if (!isRecord(input)) throw invalidResponse();
    if (
        typeof input.peerId !== 'string' ||
        (input.actor !== undefined && typeof input.actor !== 'string') ||
        typeof input.firstSeenAt !== 'string' ||
        typeof input.lastSeenAt !== 'string'
    ) {
        throw invalidResponse();
    }
    return input as JoinPublicGameResponse['bootstrapPeers'][number];
}

function rejectImageFields(input: unknown) {
    if (Array.isArray(input)) {
        for (const item of input) rejectImageFields(item);
        return;
    }
    if (!isRecord(input)) return;
    for (const key of Object.keys(input)) {
        if (/image|attribution|dataUrl/i.test(key)) {
            throw new PublicLobbyClientError('image_forbidden', 'Lobby payloads must not include image data.', 0);
        }
        rejectImageFields(input[key]);
    }
}

function invalidResponse() {
    return new PublicLobbyClientError('invalid_response', 'Lobby response was not recognized.', 0);
}

function normalizeBaseUrl(input: string) {
    return input.replace(/\/+$/, '');
}

function defaultLobbyBaseUrl() {
    const env = import.meta.env?.VITE_JIGSAW_LOBBY_URL;
    return typeof env === 'string' && env.trim() ? env : '/api';
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}

function isBoardType(input: unknown) {
    return input === 'voronoi' || input === 'monotile';
}

function isSurface(input: unknown) {
    return input === 'plane' || input === 'torus' || input === 'mobius';
}

function isPositivePieceCount(input: unknown) {
    return typeof input === 'number' && Number.isInteger(input) && input > 0;
}
