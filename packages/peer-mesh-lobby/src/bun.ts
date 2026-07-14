import {Database} from 'bun:sqlite';
import {createHash, randomBytes} from 'node:crypto';
import {defaultLobbyConfig, loadLobbyConfigFromJson, type LobbyConfig} from './config.js';
import {createMemoryLobbyRateLimiter, handleLobbyRequest, type LobbyProtocolOptions} from './protocol.js';
import {
    SqlitePublicLobbyStore,
    type AdmissionTokenProvider,
    type ConfigProvider,
    type SqlValue,
    type SyncSqliteInteractor,
} from './sqlite-store.js';

export type BunPeerMeshLobbyServerOptions = {
    hostname?: string;
    port?: number;
    databasePath?: string;
    config?: ConfigProvider;
    allowedOrigins?: string[];
    devCors?: boolean;
    trustProxy?: boolean;
    rateLimiter?: LobbyProtocolOptions['rateLimiter'];
};

export type BunPeerMeshLobbyServer = {
    server: ReturnType<typeof Bun.serve>;
    store: BunSqlitePublicLobbyStore;
    hostname: string;
    port: number;
};

export class BunSqlitePublicLobbyStore extends SqlitePublicLobbyStore {
    readonly db: Database;

    constructor(path = ':memory:', config: ConfigProvider = defaultLobbyConfig) {
        const db = new Database(path);
        db.exec('pragma journal_mode = WAL;');
        db.exec('pragma foreign_keys = ON;');
        db.exec('pragma busy_timeout = 5000;');
        super({
            sqlite: createBunSqliteInteractor(db),
            config,
            tokens: createBunAdmissionTokenProvider(),
        });
        this.db = db;
    }

    close() {
        this.db.close();
    }
}

export {BunSqlitePublicLobbyStore as SqlitePublicLobbyStore};

export function createBunSqliteInteractor(db: Database): SyncSqliteInteractor {
    return {
        exec(sql) {
            db.exec(sql);
        },
        transaction(fn) {
            return db.transaction(fn)();
        },
        get<T>(query: string, params: readonly SqlValue[] = []) {
            return db.query(query).get(...(params as never[])) as T | null;
        },
        all<T>(query: string, params: readonly SqlValue[] = []) {
            return db.query(query).all(...(params as never[])) as T[];
        },
        run(query: string, params: readonly SqlValue[] = []) {
            return db.query(query).run(...(params as never[]));
        },
    };
}

export function createBunAdmissionTokenProvider(): AdmissionTokenProvider {
    return {
        randomToken() {
            return randomBytes(24).toString('base64url');
        },
        hashToken(token) {
            return createHash('sha256').update(token).digest('hex');
        },
    };
}

export function servePeerMeshLobbyWithBun(options: BunPeerMeshLobbyServerOptions = {}): BunPeerMeshLobbyServer {
    const hostname = options.hostname ?? '127.0.0.1';
    const port = options.port ?? 8788;
    const store = new BunSqlitePublicLobbyStore(options.databasePath ?? './peer-mesh-lobby.sqlite', options.config);
    const rateLimiter = options.rateLimiter === undefined ? createMemoryLobbyRateLimiter() : options.rateLimiter;
    const server = Bun.serve({
        hostname,
        port,
        fetch(request) {
            return handleLobbyRequest(request, store, {
                allowedOrigins: options.allowedOrigins,
                devCors: options.devCors,
                trustProxy: options.trustProxy,
                rateLimiter,
            });
        },
    });
    return {server, store, hostname, port};
}

export async function startPeerMeshLobbyFromBunEnv(env: Record<string, string | undefined> = process.env) {
    const port = Number(env.PORT ?? env.PEER_MESH_LOBBY_PORT ?? env.JIGSAW_LOBBY_PORT ?? 8788);
    const hostname = env.HOST ?? env.PEER_MESH_LOBBY_HOST ?? env.JIGSAW_LOBBY_HOST ?? '127.0.0.1';
    const databasePath = env.PEER_MESH_LOBBY_DB ?? env.JIGSAW_LOBBY_DB ?? './peer-mesh-lobby.sqlite';
    const allowedOrigins = parseOrigins(
        env.PEER_MESH_LOBBY_ALLOWED_ORIGINS ??
            env.PEER_MESH_LOBBY_ALLOWED_ORIGIN ??
            env.JIGSAW_LOBBY_ALLOWED_ORIGINS ??
            env.JIGSAW_LOBBY_ALLOWED_ORIGIN,
    );
    const devCors = env.PEER_MESH_LOBBY_DEV_CORS === '1' || env.JIGSAW_LOBBY_DEV_CORS === '1';
    const trustProxy = ['1', 'true', 'loopback'].includes(
        (env.PEER_MESH_LOBBY_TRUST_PROXY ?? env.JIGSAW_LOBBY_TRUST_PROXY ?? '').toLowerCase(),
    );
    const config = await loadBunLobbyConfigFromEnv(env);
    const result = servePeerMeshLobbyWithBun({
        hostname,
        port,
        databasePath,
        allowedOrigins,
        devCors,
        trustProxy,
        config,
    });
    console.log(`Peer mesh lobby listening on http://${hostname}:${port}`);
    return result;
}

export async function loadBunLobbyConfigFromEnv(
    env: Record<string, string | undefined> = process.env,
): Promise<LobbyConfig> {
    const configPath = env.PEER_MESH_LOBBY_CONFIG ?? env.JIGSAW_LOBBY_CONFIG;
    if (!configPath) return defaultLobbyConfig;
    return loadLobbyConfigFromJson(await Bun.file(configPath).text());
}

export function parseOrigins(input: string | undefined) {
    return input?.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);
}
