import {createMemoryLobbyRateLimiter, handleLobbyRequest} from './protocol';
import {SqlitePublicLobbyStore} from './store.bun';
import {defaultLobbyConfig, loadLobbyConfigFromJson} from './config';

const port = Number(process.env.PORT ?? process.env.PEER_MESH_LOBBY_PORT ?? process.env.JIGSAW_LOBBY_PORT ?? 8788);
const hostname = process.env.HOST ?? process.env.PEER_MESH_LOBBY_HOST ?? process.env.JIGSAW_LOBBY_HOST ?? '127.0.0.1';
const databasePath = process.env.PEER_MESH_LOBBY_DB ?? process.env.JIGSAW_LOBBY_DB ?? './peer-mesh-lobby.sqlite';
const allowedOrigins = parseOrigins(
    process.env.PEER_MESH_LOBBY_ALLOWED_ORIGINS ??
        process.env.PEER_MESH_LOBBY_ALLOWED_ORIGIN ??
        process.env.JIGSAW_LOBBY_ALLOWED_ORIGINS ??
        process.env.JIGSAW_LOBBY_ALLOWED_ORIGIN,
);
const devCors = process.env.PEER_MESH_LOBBY_DEV_CORS === '1' || process.env.JIGSAW_LOBBY_DEV_CORS === '1';
const trustProxy = ['1', 'true', 'loopback'].includes(
    (process.env.PEER_MESH_LOBBY_TRUST_PROXY ?? process.env.JIGSAW_LOBBY_TRUST_PROXY ?? '').toLowerCase(),
);
const lobbyConfig = await loadConfig();

const store = new SqlitePublicLobbyStore(databasePath, () => lobbyConfig);
const rateLimiter = createMemoryLobbyRateLimiter();

Bun.serve({
    hostname,
    port,
    fetch(request) {
        return handleLobbyRequest(request, store, {allowedOrigins, devCors, trustProxy, rateLimiter});
    },
});

console.log(`Peer mesh lobby listening on http://${hostname}:${port}`);

function parseOrigins(input: string | undefined) {
    return input?.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);
}

async function loadConfig() {
    const configPath = process.env.PEER_MESH_LOBBY_CONFIG ?? process.env.JIGSAW_LOBBY_CONFIG;
    if (!configPath) return defaultLobbyConfig;
    return loadLobbyConfigFromJson(await Bun.file(configPath).text());
}
