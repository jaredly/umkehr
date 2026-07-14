import {
    LobbyStoreError,
    PUBLIC_METADATA_KEY_MAX_LENGTH,
    PUBLIC_METADATA_MAX_KEYS,
    PUBLIC_METADATA_VALUE_MAX_LENGTH,
    type CreatePublicGameInput,
    type PublicGameMetadata,
    type PublicLobbyStore,
    type ReportPublicGameCompletionInput,
    type UpsertPublicPeerInput,
} from './store.js';
import {isValidLobbyId} from './config.js';

const MAX_BODY_BYTES = 8192;
const forbiddenImageKeys = new Set(['image', 'imageUrl', 'imageId', 'imageData', 'dataUrl', 'attribution']);
const idPattern = /^[A-Za-z0-9._:-]+$/;

export type LobbyProtocolOptions = {
    allowedOrigin?: string;
    allowedOrigins?: string[];
    devCors?: boolean;
    trustProxy?: boolean;
    clientIp?: string;
    now?: () => Date;
    rateLimiter?: LobbyRateLimiter | false;
};

export type LobbyRateLimiter = {
    check(input: {
        key: string;
        limit: number;
        windowMs: number;
        now: Date;
    }): {allowed: true} | {allowed: false; retryAfterSeconds: number};
};

type LobbyRoute =
    | {kind: 'health'}
    | {kind: 'listKinds'}
    | {kind: 'listGames'; filterKind?: string}
    | {kind: 'createGame'}
    | {kind: 'joinGame'; gameId: string}
    | {kind: 'resumeGame'; gameId: string}
    | {kind: 'upsertPeer'; gameId: string}
    | {kind: 'reportGameCompletion'; gameId: string}
    | {kind: 'notFound'};

export class MemoryLobbyRateLimiter implements LobbyRateLimiter {
    private buckets = new Map<string, {windowStart: number; count: number}>();

    check({key, limit, windowMs, now}: {
        key: string;
        limit: number;
        windowMs: number;
        now: Date;
    }) {
        const nowMs = now.getTime();
        const bucket = this.buckets.get(key);
        if (!bucket || nowMs - bucket.windowStart >= windowMs) {
            this.buckets.set(key, {windowStart: nowMs, count: 1});
            return {allowed: true as const};
        }
        if (bucket.count < limit) {
            bucket.count++;
            return {allowed: true as const};
        }
        return {
            allowed: false as const,
            retryAfterSeconds: Math.max(1, Math.ceil((bucket.windowStart + windowMs - nowMs) / 1000)),
        };
    }
}

export function createMemoryLobbyRateLimiter() {
    return new MemoryLobbyRateLimiter();
}

export async function handleLobbyRequest(
    request: Request,
    store: PublicLobbyStore,
    options: LobbyProtocolOptions = {},
): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return withCors(new Response(null, {status: 204}), request, options);
    try {
        const now = options.now?.() ?? new Date();
        const route = lobbyRoute(request, url);
        if (route.kind === 'notFound') return jsonError('not_found', 'Route not found.', 404, request, options);
        const ip = clientIp(request, options);
        const rateLimit = checkRateLimits(route, ip, options.rateLimiter, now);
        if (!rateLimit.allowed) {
            return rateLimitError(rateLimit.retryAfterSeconds, request, options);
        }
        if (isMutationRoute(route)) {
            validateMutationOrigin(request, options);
            validateJsonContentType(request);
        }

        if (route.kind === 'health') {
            return json({ok: true}, request, options);
        }
        if (route.kind === 'listKinds') {
            return json({kinds: await store.listKinds()}, request, options);
        }
        if (route.kind === 'listGames') {
            return json({games: await store.listGames(now, {kind: route.filterKind})}, request, options);
        }
        if (route.kind === 'createGame') {
            const input = validateCreateBody(await readJsonBody(request));
            const result = await store.createGame(input, ip, now);
            return json(result, request, options, 201);
        }
        if (route.kind === 'joinGame') {
            validateJoinBody(await readJsonBody(request));
            const result = await store.joinGame(route.gameId, now);
            return json(result, request, options);
        }
        if (route.kind === 'resumeGame') {
            const input = validatePeerBody(await readJsonBody(request));
            const result = await store.resumeGame(route.gameId, input, now);
            return json(result, request, options);
        }
        if (route.kind === 'upsertPeer') {
            const input = validatePeerBody(await readJsonBody(request));
            const peer = await store.upsertPeer(route.gameId, input, now);
            return json({peer}, request, options);
        }
        if (route.kind === 'reportGameCompletion') {
            const input = validateCompletionBody(await readJsonBody(request));
            const result = await store.reportGameCompletion(route.gameId, input, now);
            return json(result, request, options);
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
    const contentLength = request.headers.get('content-length');
    if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
        throw new ProtocolError('body_too_large', 'Request body is too large.', 413);
    }
    if (!request.body) return {};
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BODY_BYTES) {
            throw new ProtocolError('body_too_large', 'Request body is too large.', 413);
        }
        chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    const text = new TextDecoder().decode(bytes);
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
    rejectUnknownFields(input, ['kind', 'gameId', 'creatorPeerId', 'actor', 'metadata']);
    const kind = validateKind(input.kind);
    const gameId = validateGameId(input.gameId);
    const creatorPeerId = validatePeerId(input.creatorPeerId, 'creatorPeerId');
    const actor = validateOptionalActor(input.actor);
    const metadata = validateMetadata(input.metadata);
    return {kind, gameId, creatorPeerId, ...(actor ? {actor} : {}), metadata};
}

function validateJoinBody(input: unknown) {
    rejectImageFields(input);
    if (!isRecord(input)) throw new ProtocolError('bad_request', 'Join request must be an object.');
    rejectUnknownFields(input, []);
}

function validatePeerBody(input: unknown): UpsertPublicPeerInput {
    rejectImageFields(input);
    if (!isRecord(input)) throw new ProtocolError('bad_request', 'Peer request must be an object.');
    rejectUnknownFields(input, ['peerId', 'actor', 'admissionToken', 'completed', 'completionPercent']);
    const progress = validateOptionalProgressFields(input);
    return {
        peerId: validatePeerId(input.peerId, 'peerId'),
        admissionToken: validateAdmissionToken(input.admissionToken),
        ...progress,
        ...optionalActorField(input.actor),
    };
}

function validateCompletionBody(input: unknown): ReportPublicGameCompletionInput {
    rejectImageFields(input);
    if (!isRecord(input)) throw new ProtocolError('bad_request', 'Completion request must be an object.');
    rejectUnknownFields(input, ['peerId', 'actor', 'admissionToken', 'completed', 'completionPercent']);
    if (typeof input.completed !== 'boolean') {
        throw new ProtocolError('bad_request', 'completed must be a boolean.');
    }
    const progress = validateOptionalProgressFields(input);
    return {
        peerId: validatePeerId(input.peerId, 'peerId'),
        admissionToken: validateAdmissionToken(input.admissionToken),
        completed: input.completed,
        ...progress,
        ...optionalActorField(input.actor),
    };
}

function validateOptionalProgressFields(input: Record<string, unknown>) {
    const result: {completed?: boolean; completionPercent?: number} = {};
    if (input.completed !== undefined) {
        if (typeof input.completed !== 'boolean') {
            throw new ProtocolError('bad_request', 'completed must be a boolean.');
        }
        result.completed = input.completed;
    }
    if (input.completionPercent !== undefined) {
        if (
            typeof input.completionPercent !== 'number' ||
            !Number.isInteger(input.completionPercent) ||
            input.completionPercent < 0 ||
            input.completionPercent > 100 ||
            input.completionPercent % 10 !== 0
        ) {
            throw new ProtocolError(
                'bad_request',
                'completionPercent must be a 10% increment from 0 to 100.',
            );
        }
        result.completionPercent = input.completionPercent;
    }
    return result;
}

function rejectImageFields(input: unknown) {
    if (Array.isArray(input)) {
        for (const item of input) rejectImageFields(item);
        return;
    }
    if (!isRecord(input)) return;
    for (const key of Object.keys(input)) {
        if (forbiddenImageKeys.has(key) || /image|attribution|dataurl/i.test(key)) {
            throw new ProtocolError('image_forbidden', 'Lobby requests must not include image fields.');
        }
        rejectImageFields(input[key]);
    }
}

function validatePeerId(input: unknown, field: string) {
    if (!isValidId(input)) {
        throw new ProtocolError('bad_request', `${field} must be a short string.`);
    }
    return input;
}

function validateGameId(input: unknown) {
    if (!isValidLobbyId(input)) {
        throw new ProtocolError('bad_request', 'gameId must be a short string.');
    }
    return input;
}

function validateKind(input: unknown) {
    if (!isValidLobbyId(input)) {
        throw new ProtocolError('bad_request', 'kind must be a short string.');
    }
    return input;
}

function validateOptionalActor(input: unknown) {
    if (input === undefined) return undefined;
    if (typeof input !== 'string' || input.length > 128 || (input.length > 0 && !idPattern.test(input))) {
        throw new ProtocolError('bad_request', 'actor must be a short string.');
    }
    return input || undefined;
}

function optionalActorField(input: unknown) {
    const actor = validateOptionalActor(input);
    return actor ? {actor} : {};
}

function validateAdmissionToken(input: unknown) {
    if (typeof input !== 'string' || input.length < 16 || input.length > 256 || !/^[A-Za-z0-9_-]+$/.test(input)) {
        throw new ProtocolError('bad_request', 'admissionToken must be a short token string.');
    }
    return input;
}

function validateMetadata(input: unknown): PublicGameMetadata {
    rejectImageFields(input);
    if (!isRecord(input)) throw new ProtocolError('bad_request', 'metadata must be an object.');
    const entries = Object.entries(input);
    if (entries.length > PUBLIC_METADATA_MAX_KEYS) {
        throw new ProtocolError('bad_request', `metadata must include at most ${PUBLIC_METADATA_MAX_KEYS} fields.`);
    }
    const metadata: PublicGameMetadata = {};
    for (const [key, value] of entries) {
        if (
            key.length < 1 ||
            key.length > PUBLIC_METADATA_KEY_MAX_LENGTH ||
            !idPattern.test(key) ||
            forbiddenImageKeys.has(key) ||
            /image|attribution|dataurl/i.test(key)
        ) {
            throw new ProtocolError('bad_request', 'metadata keys must be short public display keys.');
        }
        if (typeof value !== 'string' || value.length > PUBLIC_METADATA_VALUE_MAX_LENGTH) {
            throw new ProtocolError('bad_request', 'metadata values must be short strings.');
        }
        metadata[key] = value;
    }
    return metadata;
}

function rejectUnknownFields(input: Record<string, unknown>, allowed: string[]) {
    const allowedSet = new Set(allowed);
    for (const key of Object.keys(input)) {
        if (!allowedSet.has(key)) {
            throw new ProtocolError('bad_request', `Unexpected field: ${key}.`);
        }
    }
}

function isValidId(input: unknown): input is string {
    return typeof input === 'string' && input.length >= 1 && input.length <= 128 && idPattern.test(input);
}

function statusForStoreError(error: LobbyStoreError) {
    if (error.code === 'rate_limited') return 429;
    if (error.code === 'active_limit') return 503;
    if (error.code === 'unauthorized') return 403;
    if (error.code === 'bad_kind') return 400;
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

function rateLimitError(retryAfterSeconds: number, request: Request, options: LobbyProtocolOptions) {
    const response = jsonError('rate_limited', 'Too many lobby requests. Try again shortly.', 429, request, options);
    response.headers.set('retry-after', String(retryAfterSeconds));
    return response;
}

function lobbyRoute(request: Request, url: URL): LobbyRoute {
    if (request.method === 'GET' && url.pathname === '/health') return {kind: 'health'};
    if (request.method === 'GET' && url.pathname === '/api/kinds') return {kind: 'listKinds'};
    if (request.method === 'GET' && url.pathname === '/api/games') {
        const filterKind = url.searchParams.get('kind')?.trim() || undefined;
        if (filterKind !== undefined && !isValidLobbyId(filterKind)) {
            throw new ProtocolError('bad_request', 'kind must be a short string.');
        }
        return {kind: 'listGames', ...(filterKind ? {filterKind} : {})};
    }
    if (request.method === 'POST' && url.pathname === '/api/games') return {kind: 'createGame'};
    const joinMatch = url.pathname.match(/^\/api\/games\/([^/]+)\/join$/);
    if (request.method === 'POST' && joinMatch) return {kind: 'joinGame', gameId: validateRouteGameId(joinMatch[1])};
    const resumeMatch = url.pathname.match(/^\/api\/games\/([^/]+)\/resume$/);
    if (request.method === 'POST' && resumeMatch) return {kind: 'resumeGame', gameId: validateRouteGameId(resumeMatch[1])};
    const peersMatch = url.pathname.match(/^\/api\/games\/([^/]+)\/peers$/);
    if (request.method === 'POST' && peersMatch) return {kind: 'upsertPeer', gameId: validateRouteGameId(peersMatch[1])};
    const completionMatch = url.pathname.match(/^\/api\/games\/([^/]+)\/completion$/);
    if (request.method === 'POST' && completionMatch) {
        return {kind: 'reportGameCompletion', gameId: validateRouteGameId(completionMatch[1])};
    }
    return {kind: 'notFound'};
}

function validateRouteGameId(encoded: string) {
    try {
        return validateGameId(decodeURIComponent(encoded));
    } catch (error) {
        if (error instanceof ProtocolError) throw error;
        throw new ProtocolError('bad_request', 'gameId must be a short string.');
    }
}

function isMutationRoute(route: LobbyRoute) {
    return route.kind === 'createGame' ||
        route.kind === 'joinGame' ||
        route.kind === 'resumeGame' ||
        route.kind === 'upsertPeer' ||
        route.kind === 'reportGameCompletion';
}

function checkRateLimits(
    route: LobbyRoute,
    ip: string,
    rateLimiter: LobbyRateLimiter | false | undefined,
    now: Date,
) {
    if (!rateLimiter || route.kind === 'health') return {allowed: true as const};
    const checks: Array<{key: string; limit: number; windowMs: number}> = [
        {key: `global:${ip}`, limit: 120, windowMs: 60_000},
    ];
    if (route.kind === 'listGames') {
        checks.push({key: `list:${ip}`, limit: 30, windowMs: 60_000});
    } else if (route.kind === 'createGame') {
        checks.push({key: `create:${ip}`, limit: 1, windowMs: 60_000});
        checks.push({key: `create-hour:${ip}`, limit: 10, windowMs: 60 * 60_000});
    } else if (route.kind === 'joinGame') {
        checks.push({key: `join-ip:${ip}`, limit: 20, windowMs: 60_000});
        checks.push({key: `join-game:${route.gameId}`, limit: 30, windowMs: 60_000});
    } else if (route.kind === 'resumeGame') {
        checks.push({key: `resume-ip:${ip}`, limit: 20, windowMs: 60_000});
        checks.push({key: `resume-game:${route.gameId}`, limit: 60, windowMs: 60_000});
    } else if (route.kind === 'upsertPeer') {
        checks.push({key: `peers-ip:${ip}`, limit: 60, windowMs: 60_000});
        checks.push({key: `peers-game:${route.gameId}`, limit: 120, windowMs: 60_000});
    } else if (route.kind === 'reportGameCompletion') {
        checks.push({key: `completion-ip:${ip}`, limit: 60, windowMs: 60_000});
        checks.push({key: `completion-game:${route.gameId}`, limit: 120, windowMs: 60_000});
    }
    for (const check of checks) {
        const result = rateLimiter.check({...check, now});
        if (!result.allowed) return result;
    }
    return {allowed: true as const};
}

function validateMutationOrigin(request: Request, options: LobbyProtocolOptions) {
    const origin = request.headers.get('origin');
    if (!origin) return;
    if (origin === new URL(request.url).origin) return;
    if (corsOrigin(origin, options)) return;
    throw new ProtocolError('origin_forbidden', 'Origin is not allowed for this lobby.', 403);
}

function validateJsonContentType(request: Request) {
    const contentType = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (contentType !== 'application/json') {
        throw new ProtocolError('bad_content_type', 'POST requests must use application/json.', 415);
    }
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
    const allowedOrigins = options.allowedOrigins ?? (options.allowedOrigin ? [options.allowedOrigin] : []);
    if (allowedOrigins.includes(origin)) return origin;
    if (options.devCors && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
    return null;
}

function clientIp(request: Request, options: LobbyProtocolOptions) {
    if (options.clientIp) return options.clientIp;
    if (!options.trustProxy) return '127.0.0.1';
    const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    return forwarded || request.headers.get('x-real-ip')?.trim() || '127.0.0.1';
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}
