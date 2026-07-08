import {cloneSerializableCrdtLocalHistory, createInitialCrdtHistory, initialArtifactsForApp} from '../../lib/crdtApp';
import {loadSerializedArtifacts} from '../../lib/artifacts';
import {jigsawApp} from '../jigsaw/JigsawApp';
import {
    generateJigsawBoard,
    jigsawArtifactStore,
    type JigsawBoardOptions,
} from '../jigsaw/model';
import type {
    JigsawGameSession,
    JigsawGameSettings,
    JigsawGameVisibility,
    PrivateJigsawGameSession,
    PrivateJigsawGameSettings,
    PublicJigsawGameSession,
} from './types';

export const defaultPrivateJigsawGameSettings: PrivateJigsawGameSettings = {
    pieceCount: 120,
    type: 'rectangular',
    surface: 'plane',
    tabs: false,
};

export const defaultJigsawGameSettings: JigsawGameSettings = defaultPrivateJigsawGameSettings;

export function createJigsawGameSession(
    input: JigsawGameSettings,
    options: {
        gameId?: string;
        now?: string;
        visibility?: JigsawGameVisibility;
        publicCreatedAt?: string;
        publicExpiresAt?: string;
        publicLobby?: JigsawGameSession['publicLobby'];
    } = {},
): JigsawGameSession {
    const validated = validateJigsawGameSettings(input);
    const now = options.now ?? new Date().toISOString();
    const gameId = options.gameId ?? randomGameId();
    const history = cloneSerializableCrdtLocalHistory(createInitialCrdtHistory(jigsawApp, validated));
    const artifacts = initialArtifactsForApp(jigsawApp, validated);
    loadSerializedArtifacts(jigsawArtifactStore, artifacts);
    return {
        gameId,
        title: jigsawGameTitle(validated),
        visibility: options.visibility ?? 'private',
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
    return createJigsawGameSession(input, {...options, visibility: 'private'}) as PrivateJigsawGameSession;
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
    return createJigsawGameSession(input, {...options, visibility: 'public'}) as PublicJigsawGameSession;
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
    const imageName = (settings.imageArtifact ?? ('image' in settings ? settings.image : undefined))?.originalName?.trim();
    const boardOptions = boardOptionsForSettings(settings);
    const pieceCount = 'pieceCount' in settings ? settings.pieceCount : generateJigsawBoard(boardOptions).pieceCount;
    if (imageName) return `${pieceCount} piece ${imageName} puzzle`;
    const shape = boardShapeTitle(boardOptions);
    return `${pieceCount} piece ${shape} puzzle`;
}

export function publicLobbyMetadataForJigsawSettings(settings: JigsawGameSettings): JigsawGameSession['publicLobby'] {
    const boardOptions = boardOptionsForSettings(settings);
    return {
        boardType: lobbyBoardType(boardOptions),
        surface: boardOptions.type === 'voronoi' ? boardOptions.surface : 'plane',
        tabs: boardOptions.tabs,
        pieceCount: generateJigsawBoard(boardOptions).pieceCount,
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

function lobbyBoardType(settings: JigsawBoardOptions): NonNullable<JigsawGameSession['publicLobby']>['boardType'] {
    if ('pieceCount' in settings) return settings.type ?? 'rectangular';
    if (settings.type === 'monotile') return 'hat';
    if (settings.fundamentalShape === 'hex' && settings.jitterRatio === 0 && settings.dropAreaRatio === 0) return 'hex';
    if (settings.fundamentalShape === 'square' && settings.jitterRatio === 0 && settings.dropAreaRatio === 0) return 'rectangular';
    return 'voronoi';
}

function boardShapeTitle(settings: JigsawBoardOptions) {
    if ('pieceCount' in settings) {
        const type = settings.type ?? 'rectangular';
        if (type === 'rectangular') return 'Rectangular';
        if (type === 'hat') return 'Hat monotile';
        if (type === 'hex') return 'Hexagons';
        return 'Voronoi';
    }
    if (settings.type === 'monotile') return 'Hat monotile';
    if (settings.fundamentalShape === 'hex' && settings.jitterRatio === 0 && settings.dropAreaRatio === 0) return 'Hexagons';
    if (settings.fundamentalShape === 'square' && settings.jitterRatio === 0 && settings.dropAreaRatio === 0) return 'Rectangular';
    return 'Voronoi';
}

function randomGameId() {
    return globalThis.crypto?.randomUUID?.() ?? `game-${Date.now().toString(36)}`;
}
