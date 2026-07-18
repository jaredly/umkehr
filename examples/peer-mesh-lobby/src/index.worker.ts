export {PeerMeshLobbyDurableObject} from '@umkehr/peer-mesh-lobby/cloudflare';
export {PersistedGameDirectoryDurableObject} from './persistedDirectory.worker.js';
export {PersistedJigsawGameDurableObject} from './persistedGame.worker.js';
export type {PersistedWorkerEnv as Env} from './persistedWorkerEnv.js';

import type {PersistedWorkerEnv} from './persistedWorkerEnv.js';

export default {
    async fetch(request: Request, env: PersistedWorkerEnv): Promise<Response> {
        const url = new URL(request.url);
        if (!isPersistedRoute(url.pathname)) {
            return env.PEER_MESH_LOBBY.getByName('global').fetch(request);
        }
        const origin = request.headers.get('origin');
        const allowedOrigin = allowedOriginFor(origin, env.PERSISTED_GAME_ALLOWED_ORIGINS);
        if (origin && !allowedOrigin) return new Response('Origin is not allowed.', {status: 403});
        if (request.method === 'OPTIONS') {
            return new Response(null, {status: 204, headers: corsHeaders(allowedOrigin)});
        }
        const gameRoute = persistedGameRoute(url.pathname);
        let response: Response;
        if (!gameRoute || gameRoute.action === 'metadata') {
            response = await env.PERSISTED_GAME_DIRECTORY.getByName('global').fetch(request);
            if (
                gameRoute?.action === 'metadata' &&
                request.method === 'DELETE' &&
                response.status === 202
            ) {
                const deletion = await env.PERSISTED_JIGSAW_GAMES.getByName(gameRoute.gameId).fetch(
                    new Request(
                        `${url.origin}/internal/games/${encodeURIComponent(gameRoute.gameId)}/delete`,
                        {method: 'POST'},
                    ),
                );
                if (!deletion.ok) response = deletion;
            }
        } else {
            response = await env.PERSISTED_JIGSAW_GAMES.getByName(gameRoute.gameId).fetch(request);
        }
        return withCors(response, allowedOrigin);
    },
} satisfies ExportedHandler<PersistedWorkerEnv>;

function isPersistedRoute(pathname: string) {
    return (
        pathname.startsWith('/api/auth/') ||
        pathname === '/api/persisted-games' ||
        pathname.startsWith('/api/persisted-games/')
    );
}

function persistedGameRoute(pathname: string) {
    const match = /^\/api\/persisted-games\/([^/]+)(?:\/(.*))?$/.exec(pathname);
    if (!match) return null;
    return {
        gameId: decodeURIComponent(match[1]!),
        action: match[2] ? ('game' as const) : ('metadata' as const),
    };
}

function allowedOriginFor(origin: string | null, input: string | string[] | undefined) {
    if (!origin) return null;
    const origins = Array.isArray(input) ? input : (input?.split(',') ?? []);
    return origins.map((value) => value.trim()).includes(origin) ? origin : null;
}

function corsHeaders(origin: string | null) {
    const headers = new Headers({
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
        vary: 'Origin',
    });
    if (origin) headers.set('access-control-allow-origin', origin);
    return headers;
}

function withCors(response: Response, origin: string | null) {
    const next = new Response(response.body, response);
    for (const [name, value] of corsHeaders(origin)) next.headers.set(name, value);
    return next;
}
