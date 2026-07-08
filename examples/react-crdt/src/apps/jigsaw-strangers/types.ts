import type {CrdtLocalHistory} from 'umkehr/crdt';
import type {SerializedArtifact} from '../../lib/artifacts';
import type {
    JigsawBoardOptions,
    JigsawGenerationType,
    JigsawImageArtifact,
    JigsawPieceCount,
    JigsawState,
    JigsawSurface,
} from '../jigsaw/model';

export type JigsawGameVisibility = 'private' | 'public';
type JigsawBoardSettings = JigsawBoardOptions extends infer Option
    ? Option extends JigsawBoardOptions
        ? Omit<Option, 'image'>
        : never
    : never;
type CompactJigsawBoardSettings = {
    pieceCount: JigsawPieceCount;
    type?: Exclude<JigsawGenerationType, 'monotile'>;
    surface?: JigsawSurface;
    tabs?: boolean;
    image?: JigsawImageArtifact;
};

export type JigsawGameSettings = (JigsawBoardSettings | CompactJigsawBoardSettings) & {
    imageArtifact?: JigsawImageArtifact;
};

export type PrivateJigsawGameSettings = JigsawGameSettings;

export type JigsawGameSession = {
    gameId: string;
    title: string;
    visibility: JigsawGameVisibility;
    createdAt: string;
    updatedAt: string;
    publicCreatedAt?: string;
    publicExpiresAt?: string;
    publicLobby?: {
        boardType: JigsawGenerationType;
        surface: JigsawSurface;
        tabs: boolean;
        pieceCount: number;
    };
    history: CrdtLocalHistory<JigsawState>;
    artifacts: SerializedArtifact[];
};

export type PrivateJigsawGameSession = JigsawGameSession & {visibility: 'private'};
export type PublicJigsawGameSession = JigsawGameSession & {visibility: 'public'};
export type JigsawGameSource =
    | 'created-private'
    | 'created-public'
    | 'resumed-private'
    | 'resumed-public'
    | 'joined-private'
    | 'joined-public'
    | 'created'
    | 'resumed'
    | 'joined';

export type JigsawStrangersRoute =
    | {kind: 'home'}
    | {kind: 'create'; visibility: JigsawGameVisibility}
    | {kind: 'create-private'}
    | {kind: 'public-lobby'}
    | {kind: 'saved-games'}
    | {kind: 'joining'; gameId: string; peerId: string}
    | {kind: 'joining-public'; gameId: string}
    | {
          kind: 'playing';
          session: JigsawGameSession;
          source: JigsawGameSource;
      }
    | {kind: 'error'; message: string; recoverTo?: 'home' | 'saved-games'};
