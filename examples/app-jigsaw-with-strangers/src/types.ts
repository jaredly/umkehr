import type {CrdtLocalHistory} from '@umkehr/crdt';
import type {SerializedArtifact} from '@umkehr/crdt-app';
import type {JigsawBoardOptions, JigsawImageArtifact, JigsawState} from '@umkehr/react-jigsaw-app';
import type {PublicJigsawLobbyMetadata} from './publicLobbyTypes';

export type JigsawGameVisibility = 'private' | 'public';
export type JigsawGameTransport = 'peer-mesh' | 'persisted';
type JigsawBoardSettings = JigsawBoardOptions extends infer Option
    ? Option extends JigsawBoardOptions
        ? Omit<Option, 'image'>
        : never
    : never;

export type JigsawGameSettings = JigsawBoardSettings & {
    imageArtifact?: JigsawImageArtifact;
};

export type PrivateJigsawGameSettings = JigsawGameSettings;

export type JigsawGameSession = {
    gameId: string;
    title: string;
    visibility: JigsawGameVisibility;
    transport: JigsawGameTransport;
    createdAt: string;
    updatedAt: string;
    publicCreatedAt?: string;
    publicExpiresAt?: string;
    publicLobby?: {
        kind: 'jigsaw';
        metadata: PublicJigsawLobbyMetadata;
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
    | 'created-persisted'
    | 'resumed-persisted'
    | 'joined-persisted'
    | 'created'
    | 'resumed'
    | 'joined';

export type JigsawStrangersRoute =
    | {kind: 'home'}
    | {kind: 'create'; visibility: JigsawGameVisibility; persisted?: boolean}
    | {kind: 'resuming'; gameId: string}
    | {kind: 'joining'; gameId: string; peerId: string}
    | {kind: 'joining-public'; gameId: string}
    | {kind: 'joining-persisted'; gameId: string; inviteToken: string}
    | {
          kind: 'playing';
          session: JigsawGameSession;
          source: JigsawGameSource;
          persistedInviteToken?: string;
      }
    | {kind: 'error'; message: string; recoverTo?: 'home'};
