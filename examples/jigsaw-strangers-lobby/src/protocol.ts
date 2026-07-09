import {
    LobbyStoreError,
    type CreatePublicGameInput,
    type JigsawBoardType,
    type JigsawSurface,
    type PublicLobbyStore,
    type UpsertPublicPeerInput,
} from './store';

const MAX_BODY_BYTES = 8192;
const allowedBoardTypes = new Set<JigsawBoardType>(['voronoi', 'monotile']);
const allowedSurfaces = new Set<JigsawSurface>(['plane', 'torus', 'mobius']);
const forbiddenImageKeys = new Set(['image', 'imageUrl', 'imageId', 'imageData', 'dataUrl', 'attribution']);

export type LobbyProtocolOptions = {
    allowedOrigin?: string;
    devCors?: boolean;
};

export async function handleLobbyRequest(
    request: Request,
    store: PublicLobbyStore,
    options: LobbyProtocolOptions = {},
): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return withCors(new Response(null, {status: 204}), request, options);
    try {
        if (request.method === 'GET' && url.pathname === '/health') {
            return json({ok: true}, request, options);
        }
        if (request.method === 'GET' && url.pathname === '/api/games') {
            return json({games: await store.listGames()}, request, options);
        }
        if (request.method === 'POST' && url.pathname === '/api/games') {
            const input = validateCreateBody(await readJsonBody(request));
            const game = await store.createGame(input, clientIp(request));
            return json({game}, request, options, 201);
        }
        const joinMatch = url.pathname.match(/^\/api\/games\/([^/]+)\/join$/);
        if (request.method === 'POST' && joinMatch) {
            validateJoinBody(await readJsonBody(request));
            const result = await store.joinGame(decodeURIComponent(joinMatch[1]));
            return json(result, request, options);
        }
        const resumeMatch = url.pathname.match(/^\/api\/games\/([^/]+)\/resume$/);
        if (request.method === 'POST' && resumeMatch) {
            const input = validatePeerBody(await readJsonBody(request));
            const result = await store.resumeGame(decodeURIComponent(resumeMatch[1]), input);
            return json(result, request, options);
        }
        const peersMatch = url.pathname.match(/^\/api\/games\/([^/]+)\/peers$/);
        if (request.method === 'POST' && peersMatch) {
            const input = validatePeerBody(await readJsonBody(request));
            const peer = await store.upsertPeer(decodeURIComponent(peersMatch[1]), input);
            return json({peer}, request, options);
        }
        const archiveMatch = url.pathname.match(/^\/api\/games\/([^/]+)\/archive$/);
        if (request.method === 'POST' && archiveMatch) {
            rejectImageFields(await readJsonBody(request));
            await store.archiveGame(decodeURIComponent(archiveMatch[1]));
            return json({ok: true}, request, options);
        }
        return jsonError('not_found', 'Route not found.', 404, request, options);
    } catch (error) {
        if (error instanceof ProtocolError) {
            return jsonError(error.code, error.message, error.status, request, options);
        }
        if (error instanceof LobbyStoreError) {
            return jsonError(error.code, error.message, statusForStoreError(error), request, options);
        }
        return jsonError('internal_error', 'Internal lobby error.', 500, request, options);
    }
}

class ProtocolError extends Error {
    constructor(
        readonly code: string,
        message: string,
        readonly status = 400,
    ) {
        super(message);
    }
}

async function readJsonBody(request: Request): Promise<unknown> {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) {
        throw new ProtocolError('body_too_large', 'Request body is too large.', 413);
    }
    if (!text.trim()) return {};
    try {
        return JSON.parse(text) as unknown;
    } catch {
        throw new ProtocolError('bad_json', 'Request body must be valid JSON.');
    }
}

function validateCreateBody(input: unknown): CreatePublicGameInput {
    rejectImageFields(input);
    if (!isRecord(input)) throw new ProtocolError('bad_request', 'Create request must be an object.');
    const gameId = validateGameId(input.gameId);
    const creatorPeerId = validatePeerId(input.creatorPeerId, 'creatorPeerId');
    const actor = validateOptionalActor(input.actor);
    const boardType = validateBoardType(input.boardType);
    const surface = validateSurface(input.surface);
    const tabs = validateBoolean(input.tabs, 'tabs');
    const pieceCount = validatePieceCount(input.pieceCount);
    return {gameId, creatorPeerId, ...(actor ? {actor} : {}), boardType, surface, tabs, pieceCount};
}

function validateJoinBody(input: unknown) {
    rejectImageFields(input);
    if (!isRecord(input)) throw new ProtocolError('bad_request', 'Join request must be an object.');
}

function validatePeerBody(input: unknown): UpsertPublicPeerInput {
    rejectImageFields(input);
    if (!isRecord(input)) throw new ProtocolError('bad_request', 'Peer request must be an object.');
    return {
        peerId: validatePeerId(input.peerId, 'peerId'),
        ...optionalActorField(input.actor),
    };
}

function rejectImageFields(input: unknown) {
    if (!isRecord(input)) return;
    for (const key of Object.keys(input)) {
        if (forbiddenImageKeys.has(key)) {
            throw new ProtocolError('image_forbidden', 'Lobby requests must not include image fields.');
        }
    }
}

function validatePeerId(input: unknown, field: string) {
    if (typeof input !== 'string' || input.length < 1 || input.length > 128) {
        throw new ProtocolError('bad_request', `${field} must be a short string.`);
    }
    return input;
}

function validateGameId(input: unknown) {
    if (typeof input !== 'string' || input.length < 1 || input.length > 128) {
        throw new ProtocolError('bad_request', 'gameId must be a short string.');
    }
    return input;
}

function validateOptionalActor(input: unknown) {
    if (input === undefined) return undefined;
    if (typeof input !== 'string' || input.length > 128) {
        throw new ProtocolError('bad_request', 'actor must be a short string.');
    }
    return input || undefined;
}

function optionalActorField(input: unknown) {
    const actor = validateOptionalActor(input);
    return actor ? {actor} : {};
}

function validateBoardType(input: unknown): JigsawBoardType {
    if (!allowedBoardTypes.has(input as JigsawBoardType)) {
        throw new ProtocolError('bad_request', 'Choose a valid board type.');
    }
    return input as JigsawBoardType;
}

function validateSurface(input: unknown): JigsawSurface {
    if (!allowedSurfaces.has(input as JigsawSurface)) {
        throw new ProtocolError('bad_request', 'Choose a valid surface.');
    }
    return input as JigsawSurface;
}

function validateBoolean(input: unknown, field: string) {
    if (typeof input !== 'boolean') throw new ProtocolError('bad_request', `${field} must be boolean.`);
    return input;
}

function validatePieceCount(input: unknown) {
    if (typeof input !== 'number' || !Number.isInteger(input) || input <= 0) {
        throw new ProtocolError('bad_request', 'Choose a valid piece count.');
    }
    return input;
}

function statusForStoreError(error: LobbyStoreError) {
    if (error.code === 'rate_limited') return 429;
    if (error.code === 'active_limit') return 503;
    if (error.code === 'not_found') return 404;
    if (error.code === 'expired' || error.code === 'full' || error.code === 'archived' || error.code === 'no_peers') {
        return 409;
    }
    return 400;
}

function json(data: unknown, request: Request, options: LobbyProtocolOptions, status = 200) {
    return withCors(
        Response.json(data, {
            status,
            headers: {'cache-control': 'no-store'},
        }),
        request,
        options,
    );
}

function jsonError(
    code: string,
    message: string,
    status: number,
    request: Request,
    options: LobbyProtocolOptions,
) {
    return json({error: {code, message}}, request, options, status);
}

function withCors(response: Response, request: Request, options: LobbyProtocolOptions) {
    const origin = request.headers.get('origin');
    const allowedOrigin = corsOrigin(origin, options);
    if (!allowedOrigin) return response;
    response.headers.set('access-control-allow-origin', allowedOrigin);
    response.headers.set('access-control-allow-methods', 'GET,POST,OPTIONS');
    response.headers.set('access-control-allow-headers', 'content-type');
    response.headers.set('vary', 'origin');
    return response;
}

function corsOrigin(origin: string | null, options: LobbyProtocolOptions) {
    if (!origin) return null;
    if (options.allowedOrigin && origin === options.allowedOrigin) return origin;
    if (options.devCors && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
    return null;
}

function clientIp(request: Request) {
    return (
        request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        request.headers.get('x-real-ip') ||
        '127.0.0.1'
    );
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}
