import {handleLobbyRequest, type LobbyProtocolOptions} from './protocol.js';
import type {PublicLobbyStore} from './store.js';

export type PeerMeshLobbyHandlerOptions = LobbyProtocolOptions & {
    store: PublicLobbyStore;
};

export function createPeerMeshLobbyHandler(options: PeerMeshLobbyHandlerOptions) {
    return (request: Request) => handleLobbyRequest(request, options.store, options);
}
