import type {JigsawGenerationType, JigsawPieceCount, JigsawSurface} from '../jigsaw/model';

export type PublicGameLobbyEntry = {
    gameId: string;
    createdAt: string;
    expiresAt: string;
    joinCount: number;
    activePeerCount: number;
    maxPlayers: number;
    boardType: JigsawGenerationType;
    surface: JigsawSurface;
    tabs: boolean;
    pieceCount: JigsawPieceCount;
};

export type PublicLobbyPeer = {
    peerId: string;
    actor?: string;
    firstSeenAt: string;
    lastSeenAt: string;
};

export type CreatePublicGameRequest = {
    gameId: string;
    creatorPeerId: string;
    actor?: string;
    boardType: JigsawGenerationType;
    surface: JigsawSurface;
    tabs: boolean;
    pieceCount: JigsawPieceCount;
};

export type JoinPublicGameRequest = Record<string, never>;

export type JoinPublicGameResponse = {
    game: PublicGameLobbyEntry;
    bootstrapPeers: PublicLobbyPeer[];
};

export type UpsertPublicPeerRequest = {
    peerId: string;
    actor?: string;
};

export type UpsertPublicPeerResponse = {
    peer: PublicLobbyPeer;
};

export type PublicLobbyClient = {
    listGames(): Promise<PublicGameLobbyEntry[]>;
    createGame(input: CreatePublicGameRequest): Promise<PublicGameLobbyEntry>;
    joinGame(gameId: string, input?: JoinPublicGameRequest): Promise<JoinPublicGameResponse>;
    upsertPeer(gameId: string, input: UpsertPublicPeerRequest): Promise<UpsertPublicPeerResponse>;
    archiveGame(gameId: string): Promise<void>;
};
