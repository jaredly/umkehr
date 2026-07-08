import {cloneSerializableCrdtLocalHistory, createInitialCrdtHistory, initialArtifactsForApp} from '../../lib/crdtApp';
import {loadSerializedArtifacts} from '../../lib/artifacts';
import {jigsawApp} from '../jigsaw/JigsawApp';
import {jigsawArtifactStore} from '../jigsaw/model';
import {isPlaneOnlyJigsawGenerationType} from '../jigsaw/jigsawImageProcessing';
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
    const result = jigsawApp.documentInit?.validate(input);
    if (!result?.success) throw new Error(result?.message ?? 'Choose valid private game settings.');
    if (isPlaneOnlyJigsawGenerationType(result.data.type) && result.data.surface !== 'plane') {
        throw new Error('That board type only supports the plane surface.');
    }
    return {
        pieceCount: result.data.pieceCount,
        type: result.data.type,
        surface: result.data.surface ?? 'plane',
        tabs: result.data.tabs === true,
        ...(result.data.image ? {image: result.data.image} : {}),
    };
}

function jigsawGameTitle(settings: JigsawGameSettings) {
    const imageName = settings.image?.originalName?.trim();
    if (imageName) return `${settings.pieceCount} piece ${imageName} puzzle`;
    const shape =
        settings.type === 'voronoi'
            ? 'Voronoi'
            : settings.type === 'hat'
              ? 'Hat monotile'
              : settings.type === 'hex'
                ? 'Hexagons'
                : 'Rectangular';
    return `${settings.pieceCount} piece ${shape} puzzle`;
}

function randomGameId() {
    return globalThis.crypto?.randomUUID?.() ?? `game-${Date.now().toString(36)}`;
}
