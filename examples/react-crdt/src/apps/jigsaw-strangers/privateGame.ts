import {cloneSerializableCrdtLocalHistory, createInitialCrdtHistory, initialArtifactsForApp} from '../../lib/crdtApp';
import {loadSerializedArtifacts} from '../../lib/artifacts';
import {jigsawApp} from '../jigsaw/JigsawApp';
import {jigsawArtifactStore} from '../jigsaw/model';
import {isPlaneOnlyJigsawGenerationType} from '../jigsaw/jigsawImageProcessing';
import type {PrivateJigsawGameSession, PrivateJigsawGameSettings} from './types';

export const defaultPrivateJigsawGameSettings: PrivateJigsawGameSettings = {
    pieceCount: 120,
    type: 'rectangular',
    surface: 'plane',
    tabs: false,
};

export function createPrivateJigsawGameSession(
    input: PrivateJigsawGameSettings,
    options: {gameId?: string; now?: string} = {},
): PrivateJigsawGameSession {
    const validated = validatePrivateJigsawGameSettings(input);
    const now = options.now ?? new Date().toISOString();
    const gameId = options.gameId ?? randomGameId();
    const history = cloneSerializableCrdtLocalHistory(createInitialCrdtHistory(jigsawApp, validated));
    const artifacts = initialArtifactsForApp(jigsawApp, validated);
    loadSerializedArtifacts(jigsawArtifactStore, artifacts);
    return {
        gameId,
        title: privateJigsawGameTitle(validated),
        createdAt: now,
        updatedAt: now,
        settings: {
            pieceCount: validated.pieceCount,
            type: validated.type,
            surface: validated.surface ?? 'plane',
            tabs: validated.tabs === true,
            ...(validated.image?.originalName ? {imageName: validated.image.originalName} : {}),
        },
        history,
        artifacts,
    };
}

export function ensurePrivateJigsawSessionArtifactsLoaded(session: PrivateJigsawGameSession) {
    loadSerializedArtifacts(jigsawArtifactStore, session.artifacts);
}

function validatePrivateJigsawGameSettings(input: PrivateJigsawGameSettings): PrivateJigsawGameSettings {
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

function privateJigsawGameTitle(settings: PrivateJigsawGameSettings) {
    const imageName = settings.image?.originalName?.trim();
    if (imageName) return `${settings.pieceCount} piece ${imageName} puzzle`;
    const shape = settings.type === 'voronoi' ? 'Voronoi' : settings.type === 'hat' ? 'Hat monotile' : 'Rectangular';
    return `${settings.pieceCount} piece ${shape} puzzle`;
}

function randomGameId() {
    return globalThis.crypto?.randomUUID?.() ?? `game-${Date.now().toString(36)}`;
}
