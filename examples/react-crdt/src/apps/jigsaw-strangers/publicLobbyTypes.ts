import type {
    CreatePublicGameRequest as GenericCreatePublicGameRequest,
    CreatePublicGameResponse as GenericCreatePublicGameResponse,
    JoinPublicGameResponse as GenericJoinPublicGameResponse,
    PublicLobbyClient as GenericPublicLobbyClient,
    PublicLobbyGame,
    PublicLobbyMetadata,
    ResumePublicGameResponse as GenericResumePublicGameResponse,
} from '../../lib/peerjs/lobbyTypes';

export const PUBLIC_JIGSAW_KIND = 'jigsaw';

export type PublicJigsawLobbyMetadata = PublicLobbyMetadata;
export type PublicGameLobbyEntry = PublicLobbyGame<PublicJigsawLobbyMetadata>;
export type PublicLobbyClient = GenericPublicLobbyClient<PublicJigsawLobbyMetadata>;
export type PublicJigsawCreateGameRequest = GenericCreatePublicGameRequest<PublicJigsawLobbyMetadata>;
export type PublicJigsawCreateGameResponse = GenericCreatePublicGameResponse<PublicJigsawLobbyMetadata>;
export type PublicJigsawJoinGameResponse = GenericJoinPublicGameResponse<PublicJigsawLobbyMetadata>;
export type PublicJigsawResumeGameResponse = GenericResumePublicGameResponse<PublicJigsawLobbyMetadata>;
export type CreatePublicGameRequest = PublicJigsawCreateGameRequest;
export type CreatePublicGameResponse = PublicJigsawCreateGameResponse;
export type JoinPublicGameResponse = PublicJigsawJoinGameResponse;
export type ResumePublicGameResponse = PublicJigsawResumeGameResponse;
export type {
    JoinPublicGameRequest,
    ListPublicGamesOptions,
    PublicLobbyKind,
    PublicLobbyPeer,
    UpsertPublicPeerRequest,
    UpsertPublicPeerResponse,
} from '../../lib/peerjs/lobbyTypes';
