import {
    cloneSerializableCrdtLocalHistory,
    createInitialCrdtHistory,
    initialArtifactsForApp,
} from '@umkehr/crdt-app';
import {loadSerializedArtifacts} from '@umkehr/crdt-app';
import {jigsawApp} from '@umkehr/react-jigsaw-app';
import {
    defaultVoronoiJigsawBoardOptions,
    generateJigsawBoard,
    jigsawArtifactStore,
    type JigsawBoardOptions,
} from '@umkehr/react-jigsaw-app';
import type {
    JigsawGameSession,
    JigsawGameSettings,
    JigsawGameTransport,
    JigsawGameVisibility,
    PrivateJigsawGameSession,
    PrivateJigsawGameSettings,
    PublicJigsawGameSession,
} from './types';

export const defaultPrivateJigsawGameSettings: PrivateJigsawGameSettings = {
    ...defaultVoronoiJigsawBoardOptions(),
};

export const defaultJigsawGameSettings: JigsawGameSettings = defaultPrivateJigsawGameSettings;

export function createJigsawGameSession(
    input: JigsawGameSettings,
    options: {
        gameId?: string;
        now?: string;
        visibility?: JigsawGameVisibility;
        transport?: JigsawGameTransport;
        publicCreatedAt?: string;
        publicExpiresAt?: string;
        publicLobby?: JigsawGameSession['publicLobby'];
    } = {},
): JigsawGameSession {
    const validated = validateJigsawGameSettings(input);
    const now = options.now ?? new Date().toISOString();
    const gameId = options.gameId ?? randomGameId();
    const history = cloneSerializableCrdtLocalHistory(
        createInitialCrdtHistory(jigsawApp, validated),
    );
    const artifacts = initialArtifactsForApp(jigsawApp, validated);
    loadSerializedArtifacts(jigsawArtifactStore, artifacts);
    return {
        gameId,
        title: jigsawGameTitle(validated),
        visibility: options.visibility ?? 'private',
        transport: options.transport ?? 'peer-mesh',
        createdAt: now,
        updatedAt: now,
        ...(options.publicCreatedAt ? {publicCreatedAt: options.publicCreatedAt} : {}),
        ...(options.publicExpiresAt ? {publicExpiresAt: options.publicExpiresAt} : {}),
        ...(options.publicLobby ? {publicLobby: options.publicLobby} : {}),
        history,
        artifacts,
    };
}

export function createPrivateJigsawGameSession(
    input: PrivateJigsawGameSettings,
    options: {gameId?: string; now?: string} = {},
): PrivateJigsawGameSession {
    return createJigsawGameSession(input, {
        ...options,
        visibility: 'private',
    }) as PrivateJigsawGameSession;
}

export function createPublicJigsawGameSession(
    input: JigsawGameSettings,
    options: {
        gameId?: string;
        now?: string;
        publicCreatedAt?: string;
        publicExpiresAt?: string;
        publicLobby?: JigsawGameSession['publicLobby'];
    } = {},
): PublicJigsawGameSession {
    return createJigsawGameSession(input, {
        ...options,
        visibility: 'public',
    }) as PublicJigsawGameSession;
}

export function ensureJigsawSessionArtifactsLoaded(session: JigsawGameSession) {
    loadSerializedArtifacts(jigsawArtifactStore, session.artifacts);
}

export function ensurePrivateJigsawSessionArtifactsLoaded(session: JigsawGameSession) {
    ensureJigsawSessionArtifactsLoaded(session);
}

function validateJigsawGameSettings(input: JigsawGameSettings): JigsawGameSettings {
    const result = jigsawApp.documentInit?.validate(documentInitParamsForSettings(input));
    if (!result?.success) throw new Error(result?.message ?? 'Choose valid private game settings.');
    return {
        ...boardOptionsForSettings(result.data),
        ...(result.data.imageArtifact ? {imageArtifact: result.data.imageArtifact} : {}),
    };
}

function jigsawGameTitle(settings: JigsawGameSettings) {
    const imageName = settings.imageArtifact?.originalName?.trim();
    const boardOptions = boardOptionsForSettings(settings);
    const pieceCount = generateJigsawBoard(boardOptions).pieceCount;
    if (imageName) return `${pieceCount} piece ${imageName} puzzle`;
    const shape = boardShapeTitle(boardOptions);
    return `${pieceCount} piece ${shape} puzzle`;
}

export function publicLobbyMetadataForJigsawSettings(
    settings: JigsawGameSettings,
): JigsawGameSession['publicLobby'] {
    const boardOptions = boardOptionsForSettings(settings);
    const pieceCount = generateJigsawBoard(boardOptions).pieceCount;
    return {
        kind: 'jigsaw',
        metadata: {
            pieces: String(pieceCount),
            board: boardShapeTitle(boardOptions),
            surface: surfaceTitle(boardOptions),
            tabs: boardOptions.type === 'tessellated' ? 'Off' : boardOptions.tabs ? 'On' : 'Off',
        },
    };
}

function documentInitParamsForSettings(settings: JigsawGameSettings) {
    return {
        ...boardOptionsForSettings(settings),
        ...(settings.imageArtifact ? {imageArtifact: settings.imageArtifact} : {}),
    };
}

function boardOptionsForSettings(settings: JigsawGameSettings): JigsawBoardOptions {
    const {imageArtifact: _imageArtifact, ...boardOptions} = settings;
    return boardOptions as JigsawBoardOptions;
}

function boardShapeTitle(settings: JigsawBoardOptions) {
    if (settings.type === 'monotile') return 'Hat monotile';
    if (settings.type === 'tessellated') return `Tessellated ${settings.tileShape}`;
    if (
        settings.fundamentalShape === 'hex' &&
        settings.jitterRatio === 0 &&
        settings.dropAreaRatio === 0
    )
        return 'Hexagons';
    if (
        settings.fundamentalShape === 'square' &&
        settings.jitterRatio === 0 &&
        settings.dropAreaRatio === 0
    )
        return 'Rectangular';
    return 'Voronoi';
}

function surfaceTitle(settings: JigsawBoardOptions) {
    if (settings.type !== 'voronoi') return 'Plane';
    if (settings.surface === 'torus') return 'Torus';
    if (settings.surface === 'mobius') return 'Mobius strip';
    return 'Plane';
}

function randomGameId() {
    return globalThis.crypto?.randomUUID?.() ?? `game-${Date.now().toString(36)}`;
}
