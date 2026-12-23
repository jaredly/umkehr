import type {PeerMeshLobbyDurableObject} from '@umkehr/peer-mesh-lobby/cloudflare';
import type {PersistedGameDirectoryDurableObject} from './persistedDirectory.worker.js';
import type {PersistedJigsawGameDurableObject} from './persistedGame.worker.js';

export interface PersistedWorkerEnv {
    PEER_MESH_LOBBY: DurableObjectNamespace<PeerMeshLobbyDurableObject>;
    PERSISTED_GAME_DIRECTORY: DurableObjectNamespace<PersistedGameDirectoryDurableObject>;
    PERSISTED_JIGSAW_GAMES: DurableObjectNamespace<PersistedJigsawGameDurableObject>;
    PERSISTED_GAME_ARTIFACTS: R2Bucket;
    PEER_MESH_LOBBY_ALLOWED_ORIGINS?: string | string[];
    PEER_MESH_LOBBY_CONFIG?: unknown;
    PEER_MESH_LOBBY_DEV_CORS?: string;
    PEER_MESH_LOBBY_DEV_CLIENT_IP?: string;
    PERSISTED_GAME_ALLOWED_ORIGINS?: string | string[];
    PERSISTED_GAME_ACCOUNTS: unknown;
    PERSISTED_GAME_DEV?: string;
    PERSISTED_GAME_DEV_CLIENT_IP?: string;
}
