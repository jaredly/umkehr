import {DurableObject} from 'cloudflare:workers';
import {loadLobbyConfigFromEnvValue, type LobbyConfig} from './config.js';
import {handleLobbyRequest} from './protocol.js';
import {
    initializeSqliteLobbySchema,
    SqlitePublicLobbyStore,
    type AdmissionTokenProvider,
    type ConfigProvider,
    type SqlValue,
    type SyncSqliteInteractor,
} from './sqlite-store.js';

export interface Env {
    PEER_MESH_LOBBY: DurableObjectNamespace<PeerMeshLobbyDurableObject>;
    PEER_MESH_LOBBY_ALLOWED_ORIGINS?: string | string[];
    PEER_MESH_LOBBY_CONFIG?: unknown;
    PEER_MESH_LOBBY_DEV_CORS?: string;
    PEER_MESH_LOBBY_DEV_CLIENT_IP?: string;
}

export function initializeDurableObjectLobbyStorage(storage: DurableObjectStorage) {
    const sqlite = createDurableObjectSqliteInteractor(storage);
    sqlite.exec('pragma foreign_keys = ON;');
    initializeSqliteLobbySchema(sqlite);
}

export class DurableObjectPublicLobbyStore extends SqlitePublicLobbyStore {
    constructor(storage: DurableObjectStorage, configProvider: ConfigProvider) {
        super({
            sqlite: createDurableObjectSqliteInteractor(storage),
            config: configProvider,
            tokens: createCloudflareAdmissionTokenProvider(),
            initializeSchema: false,
        });
    }
}

export function createDurableObjectSqliteInteractor(storage: DurableObjectStorage): SyncSqliteInteractor {
    const sql = storage.sql;
    return {
        exec(query) {
            sql.exec(query);
        },
        transaction(fn) {
            return storage.transactionSync(fn);
        },
        get<T>(query: string, params: readonly SqlValue[] = []) {
            return (sql.exec<Record<string, SqlValue>>(query, ...params).toArray() as T[])[0] ?? null;
        },
        all<T>(query: string, params: readonly SqlValue[] = []) {
            return sql.exec<Record<string, SqlValue>>(query, ...params).toArray() as T[];
        },
        run(query: string, params: readonly SqlValue[] = []) {
            const cursor = sql.exec<Record<string, SqlValue>>(query, ...params);
            return {changes: cursor.rowsWritten};
        },
    };
}

export function createCloudflareAdmissionTokenProvider(): AdmissionTokenProvider {
    return {
        randomToken() {
            const bytes = new Uint8Array(24);
            crypto.getRandomValues(bytes);
            return base64UrlEncode(bytes);
        },
        async hashToken(token) {
            const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
            return hex(new Uint8Array(digest));
        },
    };
}

export class PeerMeshLobbyDurableObject extends DurableObject<Env> {
    private config: LobbyConfig | null = null;

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        ctx.blockConcurrencyWhile(async () => {
            initializeDurableObjectLobbyStorage(this.ctx.storage);
        });
    }

    async fetch(request: Request): Promise<Response> {
        const store = new DurableObjectPublicLobbyStore(this.ctx.storage, () => this.currentConfig());
        return handleLobbyRequest(request, store, {
            allowedOrigins: parseAllowedOrigins(this.env.PEER_MESH_LOBBY_ALLOWED_ORIGINS),
            clientIp: clientIp(request, this.env),
            devCors: this.env.PEER_MESH_LOBBY_DEV_CORS === '1',
            rateLimiter: false,
        });
    }

    private currentConfig() {
        if (!this.config) this.config = loadLobbyConfigFromEnvValue(this.env.PEER_MESH_LOBBY_CONFIG);
        return this.config;
    }
}

export default {
    async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
        const stub = env.PEER_MESH_LOBBY.getByName('global');
        return stub.fetch(request);
    },
} satisfies ExportedHandler<Env>;

function parseAllowedOrigins(input: string | string[] | undefined) {
    if (Array.isArray(input)) return input.map((origin) => origin.trim()).filter(Boolean);
    return input?.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);
}

function clientIp(request: Request, env: Env) {
    return request.headers.get('cf-connecting-ip')?.trim() || env.PEER_MESH_LOBBY_DEV_CLIENT_IP || '127.0.0.1';
}

function base64UrlEncode(bytes: Uint8Array) {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function hex(bytes: Uint8Array) {
    let output = '';
    for (const byte of bytes) output += byte.toString(16).padStart(2, '0');
    return output;
}
