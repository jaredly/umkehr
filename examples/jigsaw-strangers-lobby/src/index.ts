import {createMemoryLobbyRateLimiter, handleLobbyRequest} from './protocol';
import {SqlitePublicLobbyStore} from './store.bun';

const port = Number(process.env.PORT ?? process.env.JIGSAW_LOBBY_PORT ?? 8788);
const hostname = process.env.HOST ?? process.env.JIGSAW_LOBBY_HOST ?? '127.0.0.1';
const databasePath = process.env.JIGSAW_LOBBY_DB ?? './jigsaw-strangers-lobby.sqlite';
const allowedOrigins = parseOrigins(
    process.env.JIGSAW_LOBBY_ALLOWED_ORIGINS ?? process.env.JIGSAW_LOBBY_ALLOWED_ORIGIN,
);
const devCors = process.env.JIGSAW_LOBBY_DEV_CORS === '1';
const trustProxy = ['1', 'true', 'loopback'].includes((process.env.JIGSAW_LOBBY_TRUST_PROXY ?? '').toLowerCase());

const store = new SqlitePublicLobbyStore(databasePath);
const rateLimiter = createMemoryLobbyRateLimiter();

Bun.serve({
    hostname,
    port,
    fetch(request) {
        return handleLobbyRequest(request, store, {allowedOrigins, devCors, trustProxy, rateLimiter});
    },
});

console.log(`Jigsaw strangers lobby listening on http://${hostname}:${port}`);

function parseOrigins(input: string | undefined) {
    return input?.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);
}
