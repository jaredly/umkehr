export type PublicLobbyMetadata = Record<string, string>;

export type PublicLobbyKind = {
    kind: string;
    title: string;
    joinUrlPattern: string;
};

export type PublicLobbyGame<TMetadata = PublicLobbyMetadata> = {
    gameId: string;
    kind: string;
    kindTitle: string;
    joinUrl: string;
    createdAt: string;
    expiresAt: string;
    activePeerCount: number;
    maxPlayers: number;
    completionPercent: number;
    metadata: TMetadata;
};

export type PublicLobbyPeer = {
    peerId: string;
    actor?: string;
    firstSeenAt: string;
    lastSeenAt: string;
};

export type CreatePublicGameRequest<TMetadata = PublicLobbyMetadata> = {
    kind: string;
    gameId: string;
    creatorPeerId: string;
    actor?: string;
    metadata: TMetadata;
};

export type JoinPublicGameRequest = Record<string, never>;

export type CreatePublicGameResponse<TMetadata = PublicLobbyMetadata> = {
    game: PublicLobbyGame<TMetadata>;
    admissionToken: string;
};

export type JoinPublicGameResponse<TMetadata = PublicLobbyMetadata> = {
    game: PublicLobbyGame<TMetadata>;
    bootstrapPeers: PublicLobbyPeer[];
    admissionToken: string;
};

export type ResumePublicGameResponse<TMetadata = PublicLobbyMetadata> = {
    game: PublicLobbyGame<TMetadata>;
    peer: PublicLobbyPeer;
    bootstrapPeers: PublicLobbyPeer[];
    admissionToken: string;
};

export type UpsertPublicPeerRequest = {
    peerId: string;
    actor?: string;
    admissionToken: string;
    completed?: boolean;
    completionPercent?: number;
};

export type UpsertPublicPeerResponse = {
    peer: PublicLobbyPeer;
};

export type ReportPublicGameCompletionRequest = UpsertPublicPeerRequest & {
    completed: boolean;
};

export type ReportPublicGameCompletionResponse<TMetadata = PublicLobbyMetadata> = {
    game: PublicLobbyGame<TMetadata>;
    completed: boolean;
    activePeerCount: number;
    completedPeerCount: number;
    requiredCompletedPeerCount: number;
    archived: boolean;
};

export type ListPublicGamesOptions = {
    kind?: string;
};

export type PublicLobbyClient<TMetadata = PublicLobbyMetadata> = {
    listKinds(): Promise<PublicLobbyKind[]>;
    listGames(options?: ListPublicGamesOptions): Promise<Array<PublicLobbyGame<TMetadata>>>;
    createGame(input: CreatePublicGameRequest<TMetadata>): Promise<CreatePublicGameResponse<TMetadata>>;
    joinGame(gameId: string, input?: JoinPublicGameRequest): Promise<JoinPublicGameResponse<TMetadata>>;
    resumeGame(gameId: string, input: UpsertPublicPeerRequest): Promise<ResumePublicGameResponse<TMetadata>>;
    upsertPeer(gameId: string, input: UpsertPublicPeerRequest): Promise<UpsertPublicPeerResponse>;
    reportGameCompletion(gameId: string, input: ReportPublicGameCompletionRequest): Promise<ReportPublicGameCompletionResponse<TMetadata>>;
};
