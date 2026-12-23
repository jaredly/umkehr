import type {CrdtDocument} from '@umkehr/crdt';
import {cloneSerializableCrdtLocalHistory, hydrateCrdtLocalHistoryForApp} from '@umkehr/crdt-app';
import {type SerializedArtifact} from '@umkehr/crdt-app';
import {jigsawApp} from '@umkehr/react-jigsaw-app';
import {
    type JigsawBoardArtifact,
    type JigsawImageArtifact,
    type JigsawState,
} from '@umkehr/react-jigsaw-app';
import type {JigsawGameSession, JigsawGameVisibility, PrivateJigsawGameSession} from './types';

export function privateJigsawSessionFromRemoteSnapshot(input: {
    gameId: string;
    document: CrdtDocument<JigsawState>;
    artifacts: SerializedArtifact[];
    savedSession?: JigsawGameSession | null;
    visibility?: JigsawGameVisibility;
    transport?: JigsawGameSession['transport'];
    now?: string;
}): JigsawGameSession {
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
        visibility: saved?.visibility ?? input.visibility ?? 'private',
        transport: saved?.transport ?? input.transport ?? 'peer-mesh',
        createdAt: saved?.createdAt ?? now,
        updatedAt: now,
        history,
        artifacts: structuredClone(input.artifacts),
    };
}

function titleFromArtifacts(artifacts: readonly SerializedArtifact[]) {
    const board = boardArtifactData(artifacts);
    const boardTitle = typeof board?.title === 'string' && board.title.trim() ? board.title : null;
    if (boardTitle) return boardTitle;
    const imageName = imageNameFromArtifacts(artifacts);
    return imageName ? `${imageName} puzzle` : 'Private puzzle';
}

function boardArtifactData(
    artifacts: readonly SerializedArtifact[],
): Partial<JigsawBoardArtifact> | null {
    const board = artifacts.find((artifact) => artifact.id === 'board' && isRecord(artifact.data));
    return isRecord(board?.data) ? board.data : null;
}

function imageNameFromArtifacts(artifacts: readonly SerializedArtifact[]) {
    const imageArtifact = artifacts.find(
        (artifact) => artifact.id === 'image' && isRecord(artifact.data),
    );
    const image = isRecord(imageArtifact?.data)
        ? (imageArtifact.data as Partial<JigsawImageArtifact>)
        : null;
    if (typeof image?.originalName === 'string' && image.originalName.trim())
        return image.originalName;
    return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
