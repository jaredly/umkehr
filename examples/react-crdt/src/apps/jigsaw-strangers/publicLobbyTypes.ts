import type {JigsawSurface} from '../jigsaw/model';

export type PublicJigsawBoardType = 'voronoi' | 'monotile';

export type PublicGameLobbyEntry = {
    gameId: string;
    createdAt: string;
    expiresAt: string;
    joinCount: number;
    activePeerCount: number;
    maxPlayers: number;
    boardType: PublicJigsawBoardType;
    surface: JigsawSurface;
    tabs: boolean;
    pieceCount: number;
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
    boardType: PublicJigsawBoardType;
    surface: JigsawSurface;
    tabs: boolean;
    pieceCount: number;
};

export type JoinPublicGameRequest = Record<string, never>;

export type JoinPublicGameResponse = {
    game: PublicGameLobbyEntry;
    bootstrapPeers: PublicLobbyPeer[];
};

export type ResumePublicGameResponse = {
    game: PublicGameLobbyEntry;
    peer: PublicLobbyPeer;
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
    resumeGame(gameId: string, input: UpsertPublicPeerRequest): Promise<ResumePublicGameResponse>;
    upsertPeer(gameId: string, input: UpsertPublicPeerRequest): Promise<UpsertPublicPeerResponse>;
    archiveGame(gameId: string): Promise<void>;
};
