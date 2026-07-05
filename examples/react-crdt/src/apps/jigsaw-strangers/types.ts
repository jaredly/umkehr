import type {CrdtLocalHistory} from 'umkehr/crdt';
import type {SerializedArtifact} from '../../lib/artifacts';
import type {
    JigsawGenerationType,
    JigsawImageArtifact,
    JigsawPieceCount,
    JigsawState,
    JigsawSurface,
} from '../jigsaw/model';

export type PrivateJigsawGameSettings = {
    pieceCount: JigsawPieceCount;
    type: JigsawGenerationType;
    surface: JigsawSurface;
    tabs: boolean;
    image?: JigsawImageArtifact;
};

export type PrivateJigsawGameSession = {
    gameId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    settings: Omit<PrivateJigsawGameSettings, 'image'> & {
        imageName?: string;
    };
    history: CrdtLocalHistory<JigsawState>;
    artifacts: SerializedArtifact[];
};

export type JigsawStrangersRoute =
    | {kind: 'home'}
    | {kind: 'create-private'}
    | {kind: 'saved-games'}
    | {kind: 'joining'; gameId: string; peerId: string}
    | {kind: 'playing'; session: PrivateJigsawGameSession; source: 'created' | 'resumed' | 'joined'}
    | {kind: 'error'; message: string; recoverTo?: 'home' | 'saved-games'};
