import type {
    CreatePublicGameRequest as GenericCreatePublicGameRequest,
    CreatePublicGameResponse as GenericCreatePublicGameResponse,
    JoinPublicGameResponse as GenericJoinPublicGameResponse,
    PublicLobbyClient as GenericPublicLobbyClient,
    PublicLobbyGame,
    PublicLobbyMetadata,
    ResumePublicGameResponse as GenericResumePublicGameResponse,
    ReportPublicGameCompletionRequest as GenericReportPublicGameCompletionRequest,
    ReportPublicGameCompletionResponse as GenericReportPublicGameCompletionResponse,
} from '@umkehr/react-crdt-architecture-peerjs-mesh';

export const PUBLIC_JIGSAW_KIND = 'jigsaw';

export type PublicJigsawLobbyMetadata = PublicLobbyMetadata;
export type PublicGameLobbyEntry = PublicLobbyGame<PublicJigsawLobbyMetadata>;
export type PublicLobbyClient = GenericPublicLobbyClient<PublicJigsawLobbyMetadata>;
export type PublicJigsawCreateGameRequest = GenericCreatePublicGameRequest<PublicJigsawLobbyMetadata>;
export type PublicJigsawCreateGameResponse = GenericCreatePublicGameResponse<PublicJigsawLobbyMetadata>;
export type PublicJigsawJoinGameResponse = GenericJoinPublicGameResponse<PublicJigsawLobbyMetadata>;
export type PublicJigsawResumeGameResponse = GenericResumePublicGameResponse<PublicJigsawLobbyMetadata>;
export type PublicJigsawCompletionRequest = GenericReportPublicGameCompletionRequest;
export type PublicJigsawCompletionResponse = GenericReportPublicGameCompletionResponse<PublicJigsawLobbyMetadata>;
export type CreatePublicGameRequest = PublicJigsawCreateGameRequest;
export type CreatePublicGameResponse = PublicJigsawCreateGameResponse;
export type JoinPublicGameResponse = PublicJigsawJoinGameResponse;
export type ResumePublicGameResponse = PublicJigsawResumeGameResponse;
export type ReportPublicGameCompletionRequest = PublicJigsawCompletionRequest;
export type ReportPublicGameCompletionResponse = PublicJigsawCompletionResponse;
export type {
    JoinPublicGameRequest,
    ListPublicGamesOptions,
    PublicLobbyKind,
    PublicLobbyPeer,
    UpsertPublicPeerRequest,
    UpsertPublicPeerResponse,
} from '@umkehr/react-crdt-architecture-peerjs-mesh';
