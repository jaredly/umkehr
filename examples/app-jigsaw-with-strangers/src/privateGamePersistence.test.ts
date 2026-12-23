import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {openDB} from 'idb';
import {
    JIGSAW_BOARD_ARTIFACT_ID,
    JIGSAW_IMAGE_ARTIFACT_ID,
    jigsawArtifactStore,
} from '@umkehr/react-jigsaw-app';
import {connectionKey} from '@umkehr/react-jigsaw-app';
import {
    defaultVoronoiJigsawBoardOptions,
    type JigsawBoardArtifact,
    type JigsawBoardOptions,
    type JigsawImageArtifact,
} from '@umkehr/react-jigsaw-app';
import {
    createPrivateJigsawGameSession,
    createPublicJigsawGameSession,
    defaultPrivateJigsawGameSettings,
} from './privateGame';
import {
    createMemoryPrivateGamePersistenceDriver,
    deleteJigsawGame,
    deletePrivateJigsawGame,
    listSavedJigsawGames,
    listSavedPrivateJigsawGames,
    loadJigsawGameSession,
    loadPrivateJigsawGameSession,
    resetPrivateGamePersistenceForTests,
    saveJigsawGameSession,
    savePrivateJigsawGameSession,
    setPrivateGamePersistenceDriverForTests,
    type PrivateGamePersistenceDriver,
} from './privateGamePersistence';
import {installFakeIndexedDb} from './testIndexedDb';

installFakeIndexedDb();

beforeEach(async () => {
    await resetPrivateGamePersistenceForTests();
});

afterEach(async () => {
    await resetPrivateGamePersistenceForTests();
});

describe('private game persistence', () => {
    it('saves and lists one created game summary', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-one',
            now: '2026-07-04T12:00:00.000Z',
        });

        await savePrivateJigsawGameSession(session);

        expect(await listSavedPrivateJigsawGames()).toEqual([
            {
                gameId: 'game-one',
                title: session.title,
                transport: 'peer-mesh',
                createdAt: '2026-07-04T12:00:00.000Z',
                updatedAt: '2026-07-04T12:00:00.000Z',
                artifactCount: 1,
                completed: false,
                completionPercent: 0,
            },
        ]);
    });

    it('sorts multiple games by updated time descending', async () => {
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
                gameId: 'game-old',
                now: '2026-07-04T12:00:00.000Z',
            }),
        );
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(testVoronoiOptions(60), {
                gameId: 'game-new',
                now: '2026-07-05T12:00:00.000Z',
            }),
        );

        expect((await listSavedPrivateJigsawGames()).map((game) => game.gameId)).toEqual([
            'game-new',
            'game-old',
        ]);
    });

    it('loads a saved game with history and artifacts intact', async () => {
        const session = createPrivateJigsawGameSession(
            testVoronoiOptions(60, {
                surface: 'torus',
                tabs: true,
                jitterRatio: 0.18,
            }),
            {gameId: 'game-load', now: '2026-07-04T12:00:00.000Z'},
        );

        await savePrivateJigsawGameSession(session);
        const loaded = await loadPrivateJigsawGameSession('game-load');

        expect(loaded).toMatchObject({
            gameId: 'game-load',
            title: session.title,
            history: {
                doc: {
                    state: session.history.doc.state,
                },
            },
        });
        expect(loaded?.artifacts).toEqual(session.artifacts);
    });

    it('saves, lists, loads, and deletes public sessions through generic persistence', async () => {
        const session = createPublicJigsawGameSession(testVoronoiOptions(60), {
            gameId: 'public-game',
            now: '2026-07-04T12:00:00.000Z',
            publicCreatedAt: '2026-07-04T12:01:00.000Z',
            publicExpiresAt: '2026-07-04T12:21:00.000Z',
        });

        await saveJigsawGameSession(session);

        expect(await listSavedJigsawGames()).toEqual([
            {
                gameId: 'public-game',
                title: session.title,
                visibility: 'public',
                transport: 'peer-mesh',
                createdAt: '2026-07-04T12:00:00.000Z',
                updatedAt: '2026-07-04T12:00:00.000Z',
                publicCreatedAt: '2026-07-04T12:01:00.000Z',
                publicExpiresAt: '2026-07-04T12:21:00.000Z',
                artifactCount: 1,
                completed: false,
                completionPercent: 0,
            },
        ]);
        expect(await listSavedPrivateJigsawGames()).toEqual([]);

        const loaded = await loadJigsawGameSession('public-game');
        expect(loaded).toMatchObject({
            gameId: 'public-game',
            visibility: 'public',
            publicCreatedAt: '2026-07-04T12:01:00.000Z',
            publicExpiresAt: '2026-07-04T12:21:00.000Z',
        });
        expect(await loadPrivateJigsawGameSession('public-game')).toBeNull();

        await deleteJigsawGame('public-game');
        expect(await loadJigsawGameSession('public-game')).toBeNull();
    });

    it('loads custom image artifact records intact', async () => {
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
        createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-other',
            now: '2026-07-04T13:00:00.000Z',
        });

        await savePrivateJigsawGameSession(session);
        const loaded = await loadPrivateJigsawGameSession('game-image');

        expect(loaded?.artifacts.map((artifact) => artifact.id)).toEqual([
            JIGSAW_BOARD_ARTIFACT_ID,
            JIGSAW_IMAGE_ARTIFACT_ID,
        ]);
        expect(jigsawArtifactStore.serialize(JIGSAW_IMAGE_ARTIFACT_ID)?.data).toEqual(image);
    });

    it('deletes a game and its artifacts', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-delete',
            now: '2026-07-04T12:00:00.000Z',
        });
        await savePrivateJigsawGameSession(session);

        await deletePrivateJigsawGame('game-delete');

        expect(await listSavedPrivateJigsawGames()).toEqual([]);
        expect(await loadPrivateJigsawGameSession('game-delete')).toBeNull();
        expect(await rawArtifactsForGame('game-delete')).toEqual([]);
    });

    it('ignores records with the wrong kind', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-kind',
            now: '2026-07-04T12:00:00.000Z',
        });
        await savePrivateJigsawGameSession(session);
        await updateRawGame('game-kind', {kind: 'wrong-kind'});

        expect(await listSavedPrivateJigsawGames()).toEqual([]);
        expect(await loadPrivateJigsawGameSession('game-kind')).toBeNull();
    });

    it('ignores records with the wrong schema fingerprint', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-fingerprint',
            now: '2026-07-04T12:00:00.000Z',
        });
        await savePrivateJigsawGameSession(session);
        await updateRawGame('game-fingerprint', {schemaFingerprintHash: 'not-current'});

        expect(await listSavedPrivateJigsawGames()).toEqual([]);
        expect(await loadPrivateJigsawGameSession('game-fingerprint')).toBeNull();
    });

    it('returns null when any manifest artifact is missing', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-missing-artifact',
            now: '2026-07-04T12:00:00.000Z',
        });
        await savePrivateJigsawGameSession(session);
        await deleteRawArtifact('game-missing-artifact:board');

        expect(await loadPrivateJigsawGameSession('game-missing-artifact')).toBeNull();
    });

    it('derives completed saved-game summaries from saved board and state', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-complete',
            now: '2026-07-04T12:00:00.000Z',
        });
        const board = session.artifacts.find((artifact) => artifact.id === JIGSAW_BOARD_ARTIFACT_ID)
            ?.data as JigsawBoardArtifact;
        session.history.doc.state.connections = spanningTreeConnectionsForBoard(board);

        await savePrivateJigsawGameSession(session);

        expect(await listSavedPrivateJigsawGames()).toEqual([
            expect.objectContaining({
                gameId: 'game-complete',
                completed: true,
            }),
        ]);
    });

    it('saves the session artifacts without regenerating them', async () => {
        const image: JigsawImageArtifact = {
            id: JIGSAW_IMAGE_ARTIFACT_ID,
            mimeType: 'image/jpeg',
            dataUrl: 'data:image/jpeg;base64,BBBB',
            width: 640,
            height: 480,
            originalName: 'family.jpg',
        };
        const session = createPrivateJigsawGameSession(
            {
                ...testVoronoiOptions(30),
                imageArtifact: image,
            },
            {gameId: 'game-no-regen', now: '2026-07-04T12:00:00.000Z'},
        );
        const savedArtifacts = structuredClone(session.artifacts);
        createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-reset-store',
            now: '2026-07-04T13:00:00.000Z',
        });

        await savePrivateJigsawGameSession(session);
        const loaded = await loadPrivateJigsawGameSession('game-no-regen');

        expect(loaded?.artifacts).toEqual(savedArtifacts);
        expect(jigsawArtifactStore.serialize(JIGSAW_IMAGE_ARTIFACT_ID)?.data).toEqual(image);
    });

    it('keeps custom image artifact fingerprints and payloads stable across save/load/save', async () => {
        const image: JigsawImageArtifact = {
            id: JIGSAW_IMAGE_ARTIFACT_ID,
            mimeType: 'image/jpeg',
            dataUrl: 'data:image/jpeg;base64,CCCC',
            width: 800,
            height: 600,
            originalName: 'stable.jpg',
        };
        const session = createPrivateJigsawGameSession(
            {
                ...testVoronoiOptions(30),
                imageArtifact: image,
            },
            {gameId: 'game-stable-image', now: '2026-07-04T12:00:00.000Z'},
        );
        const initialArtifacts = structuredClone(session.artifacts);

        await savePrivateJigsawGameSession(session);
        const loaded = await loadPrivateJigsawGameSession('game-stable-image');
        expect(loaded).toBeTruthy();
        await savePrivateJigsawGameSession({
            ...loaded!,
            updatedAt: '2026-07-04T12:05:00.000Z',
        });

        const savedAgain = await loadPrivateJigsawGameSession('game-stable-image');
        expect(
            savedAgain?.artifacts.map((artifact) => ({
                id: artifact.id,
                fingerprintHash: artifact.fingerprintHash,
                data: artifact.data,
            })),
        ).toEqual(
            initialArtifacts.map((artifact) => ({
                id: artifact.id,
                fingerprintHash: artifact.fingerprintHash,
                data: artifact.data,
            })),
        );
    });

    it('writes immutable artifacts only when their manifest changes', async () => {
        const driver = createMemoryPrivateGamePersistenceDriver();
        setPrivateGamePersistenceDriverForTests(driver);
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-artifact-writes',
            now: '2026-07-04T12:00:00.000Z',
        });

        await savePrivateJigsawGameSession(session);
        await savePrivateJigsawGameSession({
            ...session,
            updatedAt: '2026-07-04T12:01:00.000Z',
            history: structuredClone(session.history),
        });

        expect(driver.stats).toEqual({
            gameWrites: 2,
            artifactWrites: session.artifacts.length,
            artifactDeletes: 0,
        });

        const changed = createPrivateJigsawGameSession(testVoronoiOptions(60), {
            gameId: session.gameId,
            now: '2026-07-04T12:02:00.000Z',
        });
        await savePrivateJigsawGameSession(changed);
        expect(driver.stats.gameWrites).toBe(3);
        expect(driver.stats.artifactWrites).toBe(
            session.artifacts.length + changed.artifacts.length,
        );
        expect(driver.stats.artifactDeletes).toBe(session.artifacts.length);
        expect((await loadPrivateJigsawGameSession(session.gameId))?.artifacts).toEqual(
            changed.artifacts,
        );
    });

    it('serializes rapid saves and lets a newer save recover after an older failure', async () => {
        const memory = createMemoryPrivateGamePersistenceDriver();
        let active = 0;
        let maxActive = 0;
        let calls = 0;
        const delayedDriver: PrivateGamePersistenceDriver = {
            ...memory,
            async save(game, artifacts) {
                calls += 1;
                active += 1;
                maxActive = Math.max(maxActive, active);
                await new Promise((resolve) => setTimeout(resolve, calls === 1 ? 20 : 0));
                active -= 1;
                if (calls === 1) throw new Error('first write failed');
                return memory.save(game, artifacts);
            },
        };
        setPrivateGamePersistenceDriverForTests(delayedDriver);
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-save-queue',
            now: '2026-07-04T12:00:00.000Z',
        });
        const newer = {
            ...session,
            updatedAt: '2026-07-04T12:02:00.000Z',
            history: structuredClone(session.history),
        };
        newer.history.doc.state.positions['0'] = {x: 123, y: 456};

        const results = await Promise.allSettled([
            savePrivateJigsawGameSession(session),
            savePrivateJigsawGameSession(newer),
        ]);

        expect(results.map((result) => result.status)).toEqual(['rejected', 'fulfilled']);
        expect(maxActive).toBe(1);
        expect((await loadPrivateJigsawGameSession(session.gameId))?.updatedAt).toBe(
            newer.updatedAt,
        );
        expect(
            (await loadPrivateJigsawGameSession(session.gameId))?.history.doc.state.positions['0'],
        ).toEqual({x: 123, y: 456});
    });
});

async function updateRawGame(gameId: string, patch: Record<string, unknown>) {
    const db = await openRawDb();
    const game = await db.get('games', gameId);
    await db.put('games', {...(game as Record<string, unknown>), ...patch});
    db.close();
}

async function deleteRawArtifact(key: string) {
    const db = await openRawDb();
    await db.delete('artifacts', key);
    db.close();
}

async function rawArtifactsForGame(gameId: string) {
    const db = await openRawDb();
    const artifacts = await db.getAllFromIndex('artifacts', 'gameId', gameId);
    db.close();
    return artifacts;
}

function openRawDb() {
    return openDB('umkehr:jigsaw-strangers', 1);
}

function spanningTreeConnectionsForBoard(board: JigsawBoardArtifact) {
    const connections: Record<string, number> = {};
    const seen = new Set([0]);
    const queue = [0];
    while (queue.length) {
        const from = queue.shift()!;
        for (const neighbor of board.pieces[from]?.neighbors ?? []) {
            if (seen.has(neighbor.piece)) continue;
            seen.add(neighbor.piece);
            queue.push(neighbor.piece);
            connections[connectionKey(from, neighbor.piece)] = 1;
        }
    }
    return connections;
}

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
