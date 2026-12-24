import {describe, expect, it} from 'vitest';
import {
    JIGSAW_BOARD_ARTIFACT_ID,
    JIGSAW_IMAGE_ARTIFACT_ID,
    jigsawArtifactStore,
} from '@umkehr/react-jigsaw-app';
import {
    defaultTessellatedJigsawBoardOptions,
    defaultVoronoiJigsawBoardOptions,
    initialJigsawState,
    type JigsawBoardOptions,
    type JigsawImageArtifact,
} from '@umkehr/react-jigsaw-app';
import {
    createPrivateJigsawGameSession,
    defaultPrivateJigsawGameSettings,
    publicLobbyMetadataForJigsawSettings,
} from './privateGame';

describe('createPrivateJigsawGameSession', () => {
    it('creates a deterministic private game session without an image', () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-test',
            now: '2026-07-04T12:00:00.000Z',
        });

        expect(session).toMatchObject({
            gameId: 'game-test',
            title: '100 piece Voronoi puzzle',
            createdAt: '2026-07-04T12:00:00.000Z',
            updatedAt: '2026-07-04T12:00:00.000Z',
        });
        expect(session.history.doc.state).toEqual(initialJigsawState);
        expect(() => structuredClone(session)).not.toThrow();
        expect(session.artifacts).toHaveLength(1);
        expect(session.artifacts[0]).toMatchObject({
            id: JIGSAW_BOARD_ARTIFACT_ID,
            kind: 'jigsaw-board',
        });
    });

    it('uses supplied settings to create board artifacts', () => {
        const session = createPrivateJigsawGameSession(
            testVoronoiOptions(60, {
                surface: 'torus',
                tabs: true,
                jitterRatio: 0.18,
            }),
            {gameId: 'game-voronoi', now: '2026-07-04T12:00:00.000Z'},
        );

        expect(session.artifacts[0].data).toMatchObject({
            id: JIGSAW_BOARD_ARTIFACT_ID,
            pieceCount: 60,
            surface: 'torus',
            title: '60 piece tabbed torus Voronoi hue puzzle',
        });
    });

    it('creates tessellated artifacts and lobby metadata without tabs', () => {
        const options = {
            ...defaultTessellatedJigsawBoardOptions('hex'),
            seed: 'private-tessellated',
        };
        const session = createPrivateJigsawGameSession(options, {
            gameId: 'game-tessellated',
            now: '2026-07-04T12:00:00.000Z',
        });
        const pieceCount = generatePieceCount(session.artifacts[0].data);

        expect(session.title).toBe(`${pieceCount} piece Tessellated hex puzzle`);
        expect(session.artifacts[0].data).toMatchObject({
            title: `${pieceCount} piece Tessellated hex hue puzzle`,
        });
        expect(publicLobbyMetadataForJigsawSettings(options)).toEqual({
            kind: 'jigsaw',
            metadata: {
                pieces: String(pieceCount),
                board: 'Tessellated hex',
                surface: 'Plane',
                tabs: 'Off',
            },
        });
    });

    it('rejects invalid settings', () => {
        expect(() =>
            createPrivateJigsawGameSession({...testVoronoiOptions(60), surface: 'sphere'} as never),
        ).toThrow('Choose valid jigsaw board settings.');
    });

    it('loads custom image artifacts without resetting them to the stock board', () => {
        const image: JigsawImageArtifact = {
            id: JIGSAW_IMAGE_ARTIFACT_ID,
            mimeType: 'image/webp',
            dataUrl: 'data:image/webp;base64,AAAA',
            width: 320,
            height: 240,
            originalName: 'private.webp',
        };

        const session = createPrivateJigsawGameSession(
            {
                ...testVoronoiOptions(30),
                imageArtifact: image,
            },
            {gameId: 'game-image', now: '2026-07-04T12:00:00.000Z'},
        );

        expect(session.artifacts.map((artifact) => artifact.id)).toEqual([
            JIGSAW_BOARD_ARTIFACT_ID,
            JIGSAW_IMAGE_ARTIFACT_ID,
        ]);
        expect(jigsawArtifactStore.serialize(JIGSAW_IMAGE_ARTIFACT_ID)?.data).toEqual(image);
        expect(jigsawArtifactStore.serialize(JIGSAW_BOARD_ARTIFACT_ID)?.data).toMatchObject({
            image: 'artifact:image',
            title: '30 piece tabbed Voronoi private.webp puzzle',
        });
    });
});

function testVoronoiOptions(
    pieceCount: number,
    overrides: Partial<Extract<JigsawBoardOptions, {type: 'voronoi'}>> = {},
) {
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
        case 30:
            return {cols: 6, rows: 5};
        case 60:
            return {cols: 10, rows: 6};
        default:
            return {cols: 4, rows: 3};
    }
}

function generatePieceCount(board: unknown) {
    return (board as {pieceCount: number}).pieceCount;
}
