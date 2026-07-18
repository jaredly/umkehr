import {describe, expect, it} from 'vitest';
import {artifactFingerprintHash, type SerializedArtifact} from '@umkehr/crdt-app';
import {JIGSAW_BOARD_ARTIFACT_ID, JIGSAW_BOARD_KIND, JIGSAW_BOARD_VERSION, JIGSAW_IMAGE_ARTIFACT_ID} from '@umkehr/react-jigsaw-app';
import {defaultVoronoiJigsawBoardOptions, type JigsawBoardOptions, type JigsawImageArtifact} from '@umkehr/react-jigsaw-app';
import {createPrivateJigsawGameSession, defaultPrivateJigsawGameSettings} from './privateGame';
import {privateJigsawSessionFromRemoteSnapshot} from './meshSession';

describe('privateJigsawSessionFromRemoteSnapshot', () => {
    it('builds a joined session from the remote snapshot without saved state', () => {
        const remote = createPrivateJigsawGameSession(
            testVoronoiOptions(60, {surface: 'torus', jitterRatio: 0.18}),
            {gameId: 'game-join', now: '2026-07-05T12:00:00.000Z'},
        );

        const joined = privateJigsawSessionFromRemoteSnapshot({
            gameId: 'game-join',
            document: remote.history.doc,
            artifacts: remote.artifacts,
            now: '2026-07-05T12:30:00.000Z',
        });

        expect(joined).toMatchObject({
            gameId: 'game-join',
            title: '60 piece tabbed torus Voronoi hue puzzle',
            createdAt: '2026-07-05T12:30:00.000Z',
            updatedAt: '2026-07-05T12:30:00.000Z',
        });
        expect(joined.history.doc.state).toEqual(remote.history.doc.state);
        expect(joined.artifacts).toEqual(remote.artifacts);
    });

    it('preserves saved display metadata but uses the remote snapshot document', () => {
        const saved = createPrivateJigsawGameSession(
            testVoronoiOptions(30),
            {gameId: 'game-saved', now: '2026-07-04T12:00:00.000Z'},
        );
        const remote = createPrivateJigsawGameSession(
            testVoronoiOptions(120),
            {gameId: 'game-saved', now: '2026-07-05T12:00:00.000Z'},
        );
        const savedWithDisplayMetadata = {
            ...saved,
            title: 'My saved puzzle',
        };

        const joined = privateJigsawSessionFromRemoteSnapshot({
            gameId: 'game-saved',
            document: remote.history.doc,
            artifacts: remote.artifacts,
            savedSession: savedWithDisplayMetadata,
            now: '2026-07-05T13:00:00.000Z',
        });

        expect(joined.title).toBe('My saved puzzle');
        expect(joined.createdAt).toBe('2026-07-04T12:00:00.000Z');
        expect(joined.history.doc.state).toEqual(remote.history.doc.state);
    });

    it('derives fallback title from board artifacts', () => {
        const remote = createPrivateJigsawGameSession(
            testVoronoiOptions(9, {tabs: true}),
            {gameId: 'game-board-fallback', now: '2026-07-05T12:00:00.000Z'},
        );

        const joined = privateJigsawSessionFromRemoteSnapshot({
            gameId: 'game-board-fallback',
            document: remote.history.doc,
            artifacts: remote.artifacts,
            now: '2026-07-05T13:00:00.000Z',
        });

        expect(joined.title).toBe('9 piece tabbed Voronoi hue puzzle');
    });

    it('uses custom image artifact names for fallback title when board title is unavailable', () => {
        const image: JigsawImageArtifact = {
            id: JIGSAW_IMAGE_ARTIFACT_ID,
            mimeType: 'image/webp',
            dataUrl: 'data:image/webp;base64,AAAA',
            width: 320,
            height: 240,
            originalName: 'private.webp',
        };
        const remote = createPrivateJigsawGameSession(
            {...testVoronoiOptions(30), imageArtifact: image},
            {gameId: 'game-image-fallback', now: '2026-07-05T12:00:00.000Z'},
        );
        const artifacts = [
            serializedBoardArtifact({id: JIGSAW_BOARD_ARTIFACT_ID, title: ''}),
            remote.artifacts.find((artifact) => artifact.id === JIGSAW_IMAGE_ARTIFACT_ID)!,
        ];

        const joined = privateJigsawSessionFromRemoteSnapshot({
            gameId: 'game-image-fallback',
            document: remote.history.doc,
            artifacts,
            now: '2026-07-05T13:00:00.000Z',
        });

        expect(joined.title).toBe('private.webp puzzle');
    });

    it('falls back safely when artifact data is malformed or incomplete', () => {
        const remote = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-malformed',
            now: '2026-07-05T12:00:00.000Z',
        });
        const malformedBoard = serializedBoardArtifact({id: JIGSAW_BOARD_ARTIFACT_ID, title: ''});

        const joined = privateJigsawSessionFromRemoteSnapshot({
            gameId: 'game-malformed',
            document: remote.history.doc,
            artifacts: [malformedBoard],
            now: '2026-07-05T13:00:00.000Z',
        });

        expect(joined.title).toBe('Private puzzle');
    });
});

function serializedBoardArtifact(data: unknown): SerializedArtifact {
    return {
        id: JIGSAW_BOARD_ARTIFACT_ID,
        kind: JIGSAW_BOARD_KIND,
        version: JIGSAW_BOARD_VERSION,
        fingerprintHash: artifactFingerprintHash(data),
        data,
    };
}

function testVoronoiOptions(pieceCount: number, overrides: Partial<Extract<JigsawBoardOptions, {type: 'voronoi'}>> = {}) {
    const grid = gridForTestPieceCount(pieceCount);
    const edgeLength = 720 / grid.cols;
    return {
        ...defaultVoronoiJigsawBoardOptions({width: 720, height: edgeLength * grid.rows}),
        shapesAcross: grid.cols,
        shapesDown: grid.rows,
        ...overrides,
    };
}

function gridForTestPieceCount(pieceCount: number) {
    switch (pieceCount) {
        case 9:
            return {cols: 3, rows: 3};
        case 30:
            return {cols: 6, rows: 5};
        case 60:
            return {cols: 10, rows: 6};
        case 120:
            return {cols: 15, rows: 8};
        default:
            return {cols: 4, rows: 3};
    }
}
