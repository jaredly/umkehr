import type {
    CreatePublicGameRequest,
    CreatePublicGameResponse,
    JoinPublicGameRequest,
    JoinPublicGameResponse,
    ListPublicGamesOptions,
    PublicLobbyClient,
    PublicLobbyGame,
    PublicLobbyKind,
    PublicLobbyMetadata,
    ReportPublicGameCompletionRequest,
    ReportPublicGameCompletionResponse,
    ResumePublicGameResponse,
    UpsertPublicPeerRequest,
    UpsertPublicPeerResponse,
} from '@umkehr/peer-mesh-lobby/client';

export class PublicLobbyClientError extends Error {
    constructor(
        readonly code: string,
        message: string,
        readonly status: number,
    ) {
        super(message);
    }
}

export function createPublicLobbyClient<TMetadata extends PublicLobbyMetadata = PublicLobbyMetadata>(options: {
    baseUrl?: string;
    fetchImpl?: typeof fetch;
} = {}): PublicLobbyClient<TMetadata> {
    const fetchImpl = options.fetchImpl ?? fetch;
    const baseUrl = normalizeBaseUrl(options.baseUrl ?? defaultLobbyBaseUrl());
    return {
        async listKinds() {
            const body = await request(fetchImpl, baseUrl, '/kinds');
            if (!isRecord(body) || !Array.isArray(body.kinds)) throw invalidResponse();
            return body.kinds.map(validateKind);
        },
        async listGames(options: ListPublicGamesOptions = {}) {
            const query = options.kind ? `?kind=${encodeURIComponent(options.kind)}` : '';
            const body = await request(fetchImpl, baseUrl, `/games${query}`);
            if (!isRecord(body) || !Array.isArray(body.games)) throw invalidResponse();
            return body.games.map(validateGameEntry<TMetadata>);
        },
        async createGame(input: CreatePublicGameRequest<TMetadata>) {
            rejectImageFields(input);
            const body = await request(fetchImpl, baseUrl, '/games', {method: 'POST', body: input});
            return validateCreateResponse<TMetadata>(body);
        },
        async joinGame(gameId, input: JoinPublicGameRequest = {}) {
            rejectImageFields(input);
            const body = await request(fetchImpl, baseUrl, `/games/${encodeURIComponent(gameId)}/join`, {
                method: 'POST',
                body: input,
            });
            return validateJoinResponse<TMetadata>(body);
        },
        async resumeGame(gameId, input) {
            validateProgressInput(input);
            rejectImageFields(input);
            const body = await request(fetchImpl, baseUrl, `/games/${encodeURIComponent(gameId)}/resume`, {
                method: 'POST',
                body: input,
            });
            return validateResumeResponse<TMetadata>(body);
        },
        async upsertPeer(gameId, input: UpsertPublicPeerRequest) {
            validateProgressInput(input);
            rejectImageFields(input);
            const body = await request(fetchImpl, baseUrl, `/games/${encodeURIComponent(gameId)}/peers`, {
                method: 'POST',
                body: input,
            });
            return validatePeerResponse(body);
        },
        async reportGameCompletion(gameId, input: ReportPublicGameCompletionRequest) {
            validateProgressInput(input);
            rejectImageFields(input);
            const body = await request(fetchImpl, baseUrl, `/games/${encodeURIComponent(gameId)}/completion`, {
                method: 'POST',
                body: input,
            });
            return validateCompletionResponse<TMetadata>(body);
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

function validateKind(input: unknown): PublicLobbyKind {
    if (!isRecord(input)) throw invalidResponse();
    if (
        typeof input.kind !== 'string' ||
        typeof input.title !== 'string' ||
        typeof input.joinUrlPattern !== 'string'
    ) {
        throw invalidResponse();
    }
    return input as PublicLobbyKind;
}

function validateCreateResponse<TMetadata extends PublicLobbyMetadata>(input: unknown): CreatePublicGameResponse<TMetadata> {
    if (!isRecord(input) || typeof input.admissionToken !== 'string') throw invalidResponse();
    return {
        game: validateGameEntry<TMetadata>(input.game),
        admissionToken: input.admissionToken,
    };
}

function validateJoinResponse<TMetadata extends PublicLobbyMetadata>(input: unknown): JoinPublicGameResponse<TMetadata> {
    if (!isRecord(input) || !Array.isArray(input.bootstrapPeers) || typeof input.admissionToken !== 'string') {
        throw invalidResponse();
    }
    return {
        game: validateGameEntry<TMetadata>(input.game),
        bootstrapPeers: input.bootstrapPeers.map(validatePeer),
        admissionToken: input.admissionToken,
    };
}

function validateResumeResponse<TMetadata extends PublicLobbyMetadata>(input: unknown): ResumePublicGameResponse<TMetadata> {
    if (!isRecord(input) || !Array.isArray(input.bootstrapPeers) || typeof input.admissionToken !== 'string') {
        throw invalidResponse();
    }
    return {
        game: validateGameEntry<TMetadata>(input.game),
        peer: validatePeer(input.peer),
        bootstrapPeers: input.bootstrapPeers.map(validatePeer),
        admissionToken: input.admissionToken,
    };
}

function validatePeerResponse(input: unknown): UpsertPublicPeerResponse {
    if (!isRecord(input)) throw invalidResponse();
    return {peer: validatePeer(input.peer)};
}

function validateCompletionResponse<TMetadata extends PublicLobbyMetadata>(
    input: unknown,
): ReportPublicGameCompletionResponse<TMetadata> {
    if (
        !isRecord(input) ||
        typeof input.completed !== 'boolean' ||
        typeof input.activePeerCount !== 'number' ||
        typeof input.completedPeerCount !== 'number' ||
        typeof input.requiredCompletedPeerCount !== 'number' ||
        typeof input.archived !== 'boolean'
    ) {
        throw invalidResponse();
    }
    return {
        game: validateGameEntry<TMetadata>(input.game),
        completed: input.completed,
        activePeerCount: input.activePeerCount,
        completedPeerCount: input.completedPeerCount,
        requiredCompletedPeerCount: input.requiredCompletedPeerCount,
        archived: input.archived,
    };
}

function validateGameEntry<TMetadata extends PublicLobbyMetadata>(input: unknown): PublicLobbyGame<TMetadata> {
    if (!isRecord(input)) throw invalidResponse();
    if (
        typeof input.gameId !== 'string' ||
        typeof input.kind !== 'string' ||
        typeof input.kindTitle !== 'string' ||
        typeof input.joinUrl !== 'string' ||
        typeof input.createdAt !== 'string' ||
        typeof input.expiresAt !== 'string' ||
        typeof input.activePeerCount !== 'number' ||
        typeof input.maxPlayers !== 'number' ||
        !isCompletionPercent(input.completionPercent) ||
        !isPublicMetadata(input.metadata)
    ) {
        throw invalidResponse();
    }
    return input as PublicLobbyGame<TMetadata>;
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

function isPublicMetadata(input: unknown): input is PublicLobbyMetadata {
    if (!isRecord(input)) return false;
    return Object.values(input).every((value) => typeof value === 'string');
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

function validateProgressInput(input: UpsertPublicPeerRequest) {
    if (input.completed !== undefined && typeof input.completed !== 'boolean') {
        throw new PublicLobbyClientError('bad_request', 'completed must be a boolean.', 0);
    }
    if (input.completionPercent !== undefined && !isCompletionPercent(input.completionPercent)) {
        throw new PublicLobbyClientError(
            'bad_request',
            'completionPercent must be an integer from 0 to 100.',
            0,
        );
    }
}

function isCompletionPercent(input: unknown): input is number {
    return typeof input === 'number' && Number.isInteger(input) && input >= 0 && input <= 100;
}

function invalidResponse() {
    return new PublicLobbyClientError('invalid_response', 'Lobby response was not recognized.', 0);
}

function normalizeBaseUrl(input: string) {
    return input.replace(/\/+$/, '');
}

function defaultLobbyBaseUrl() {
    const env = import.meta.env?.VITE_PEER_MESH_LOBBY_URL ?? import.meta.env?.VITE_JIGSAW_LOBBY_URL;
    return typeof env === 'string' && env.trim() ? env : '/api';
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}
