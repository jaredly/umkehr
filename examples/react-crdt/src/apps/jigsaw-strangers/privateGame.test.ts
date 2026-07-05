import {describe, expect, it} from 'vitest';
import {JIGSAW_BOARD_ARTIFACT_ID, JIGSAW_IMAGE_ARTIFACT_ID, jigsawArtifactStore} from '../jigsaw/artifacts';
import {initialJigsawState, type JigsawImageArtifact} from '../jigsaw/model';
import {createPrivateJigsawGameSession, defaultPrivateJigsawGameSettings} from './privateGame';

describe('createPrivateJigsawGameSession', () => {
    it('creates a deterministic private game session without an image', () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-test',
            now: '2026-07-04T12:00:00.000Z',
        });

        expect(session).toMatchObject({
            gameId: 'game-test',
            title: '120 piece Rectangular puzzle',
            createdAt: '2026-07-04T12:00:00.000Z',
            updatedAt: '2026-07-04T12:00:00.000Z',
            settings: {
                pieceCount: 120,
                type: 'rectangular',
                surface: 'plane',
                tabs: false,
            },
        });
        expect(session.history.doc.state).toEqual(initialJigsawState);
        expect(() => structuredClone(session)).not.toThrow();
        expect(session.artifacts).toHaveLength(1);
        expect(session.artifacts[0]).toMatchObject({id: JIGSAW_BOARD_ARTIFACT_ID, kind: 'jigsaw-board'});
    });

    it('uses supplied settings to create board artifacts', () => {
        const session = createPrivateJigsawGameSession(
            {
                pieceCount: 60,
                type: 'voronoi',
                surface: 'torus',
                tabs: true,
            },
            {gameId: 'game-voronoi', now: '2026-07-04T12:00:00.000Z'},
        );

        expect(session.settings).toMatchObject({
            pieceCount: 60,
            type: 'voronoi',
            surface: 'torus',
            tabs: true,
        });
        expect(session.artifacts[0].data).toMatchObject({
            id: JIGSAW_BOARD_ARTIFACT_ID,
            pieceCount: 60,
            surface: 'torus',
            title: '60 piece tabbed torus Voronoi hue puzzle',
        });
    });

    it('rejects invalid settings', () => {
        expect(() =>
            createPrivateJigsawGameSession({
                pieceCount: 60,
                type: 'hat',
                surface: 'mobius',
                tabs: false,
            }),
        ).toThrow('That board type only supports the plane surface.');
        expect(() =>
            createPrivateJigsawGameSession({
                pieceCount: 11 as 60,
                type: 'rectangular',
                surface: 'plane',
                tabs: false,
            }),
        ).toThrow('Choose a valid jigsaw board type and piece count.');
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
                pieceCount: 30,
                type: 'rectangular',
                surface: 'plane',
                tabs: false,
                image,
            },
            {gameId: 'game-image', now: '2026-07-04T12:00:00.000Z'},
        );

        expect(session.settings.imageName).toBe('private.webp');
        expect(session.artifacts.map((artifact) => artifact.id)).toEqual([
            JIGSAW_BOARD_ARTIFACT_ID,
            JIGSAW_IMAGE_ARTIFACT_ID,
        ]);
        expect(jigsawArtifactStore.serialize(JIGSAW_IMAGE_ARTIFACT_ID)?.data).toEqual(image);
        expect(jigsawArtifactStore.serialize(JIGSAW_BOARD_ARTIFACT_ID)?.data).toMatchObject({
            image: 'artifact:image',
            title: '30 piece private.webp puzzle',
        });
    });
});
