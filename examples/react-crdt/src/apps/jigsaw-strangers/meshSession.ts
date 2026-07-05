import type {CrdtDocument} from 'umkehr/crdt';
import {
    cloneSerializableCrdtLocalHistory,
    hydrateCrdtLocalHistoryForApp,
} from '../../lib/crdtApp';
import {type SerializedArtifact} from '../../lib/artifacts';
import {jigsawApp} from '../jigsaw/JigsawApp';
import {isJigsawPieceCount, isJigsawSurface, type JigsawState} from '../jigsaw/model';
import type {PrivateJigsawGameSession} from './types';

export function privateJigsawSessionFromRemoteSnapshot(input: {
    gameId: string;
    document: CrdtDocument<JigsawState>;
    artifacts: SerializedArtifact[];
    savedSession?: PrivateJigsawGameSession | null;
    now?: string;
}): PrivateJigsawGameSession {
    const now = input.now ?? new Date().toISOString();
    const saved = input.savedSession ?? null;
    const history = hydrateCrdtLocalHistoryForApp(
        cloneSerializableCrdtLocalHistory({
            base: input.document,
            doc: input.document,
            updates: [],
        }),
        jigsawApp,
    );
    return {
        gameId: input.gameId,
        title: saved?.title ?? titleFromArtifacts(input.artifacts),
        createdAt: saved?.createdAt ?? now,
        updatedAt: now,
        settings: saved?.settings ?? settingsFromArtifacts(input.artifacts),
        history,
        artifacts: structuredClone(input.artifacts),
    };
}

function titleFromArtifacts(artifacts: readonly SerializedArtifact[]) {
    const imageName = artifacts
        .map((artifact) => {
            if (!isRecord(artifact.data)) return null;
            if (typeof artifact.data.originalName === 'string') return artifact.data.originalName;
            if (typeof artifact.data.name === 'string') return artifact.data.name;
            return null;
        })
        .find((name): name is string => Boolean(name?.trim()));
    return imageName ? `${imageName} puzzle` : 'Private puzzle';
}

function settingsFromArtifacts(
    artifacts: readonly SerializedArtifact[],
): PrivateJigsawGameSession['settings'] {
    const board = artifacts.find((artifact) => artifact.id === 'board' && isRecord(artifact.data));
    const data = isRecord(board?.data) ? board.data : {};
    const pieceCount = isJigsawPieceCount(data.pieceCount) ? data.pieceCount : 120;
    const type =
        data.type === 'voronoi' || data.type === 'hat' || data.type === 'rectangular'
            ? data.type
            : 'rectangular';
    const surface = isJigsawSurface(data.surface) ? data.surface : 'plane';
    return {
        pieceCount,
        type,
        surface,
        tabs: Boolean(data.tabs),
    };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
