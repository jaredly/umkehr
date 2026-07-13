import {DurableObject} from 'cloudflare:workers';
import {loadLobbyConfigFromEnvValue, type LobbyConfig} from './config';
import {handleLobbyRequest} from './protocol';
import {DurableObjectPublicLobbyStore, initializeDurableObjectLobbyStorage} from './store.cloudflare';

export interface Env {
    PEER_MESH_LOBBY: DurableObjectNamespace<PeerMeshLobbyDurableObject>;
    PEER_MESH_LOBBY_ALLOWED_ORIGINS?: string | string[];
    PEER_MESH_LOBBY_CONFIG?: unknown;
    PEER_MESH_LOBBY_DEV_CORS?: string;
    PEER_MESH_LOBBY_DEV_CLIENT_IP?: string;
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
