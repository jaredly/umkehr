import '../../../../../src/react/test-dom';

import {cleanup, fireEvent, render, waitFor, within} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {maxJigsawUploadBytes} from '../jigsaw/jigsawImageProcessing';
import {JIGSAW_IMAGE_ARTIFACT_ID} from '../jigsaw/artifacts';
import {puzzleCatalogImages} from '../jigsaw/catalogImages';
import {defaultVoronoiJigsawBoardOptions, type JigsawBoardOptions, type JigsawImageArtifact} from '../jigsaw/model';
import {JigsawStrangersApp, JigsawStrangersRouteView} from './JigsawStrangersApp';
import {setPublicLobbyClientForTests} from './JigsawStrangersPublicLobby';
import {
    createPrivateJigsawGameSession,
    createPublicJigsawGameSession,
    defaultPrivateJigsawGameSettings,
} from './privateGame';
import {
    createMemoryPrivateGamePersistenceDriver,
    loadPrivateJigsawGameSession,
    listSavedPrivateJigsawGames,
    resetPrivateGamePersistenceForTests,
    saveJigsawGameSession,
    savePrivateJigsawGameSession,
    setPrivateGamePersistenceDriverForTests,
} from './privateGamePersistence';
import {
    createMemoryPrivateJigsawMeshPersistenceDriver,
    createPrivateJigsawMeshMetadata,
    resetPrivateJigsawMeshPersistenceForTests,
    savePrivateJigsawMeshMetadata,
    setPrivateJigsawMeshPersistenceDriverForTests,
} from './meshPersistence';
import {installFakeIndexedDb} from './testIndexedDb';

installFakeIndexedDb();

beforeEach(async () => {
    window.history.replaceState({}, '', '/');
    await resetPrivateGamePersistenceForTests();
    await resetPrivateJigsawMeshPersistenceForTests();
    setPrivateJigsawMeshPersistenceDriverForTests(createMemoryPrivateJigsawMeshPersistenceDriver());
    setPublicLobbyClientForTests(null);
});

afterEach(async () => {
    cleanup();
    setPublicLobbyClientForTests(null);
    await resetPrivateGamePersistenceForTests();
    await resetPrivateJigsawMeshPersistenceForTests();
    window.history.replaceState({}, '', '/');
});

describe('JigsawStrangersApp', () => {
    it('renders home without invite params', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        expect(view.getByRole('heading', {name: 'Puzzles With Strangers'})).toBeTruthy();
        expect(view.queryByText('Host')).toBeNull();
        expect(view.queryByText('Disconnect')).toBeNull();
        expect(view.getByRole('button', {name: 'Create public game'})).toBeTruthy();
        expect(view.getByRole('button', {name: 'Public lobby'})).toBeTruthy();
    });

    it('opens a valid invite in the joining state', () => {
        const view = render(
            <JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html?game=game-1&peer=peer-1" />,
        );

        expect(view.getByRole('heading', {name: 'Joining Game'})).toBeTruthy();
        expect(view.getByText('game-1')).toBeTruthy();
        expect(view.getByText('peer-1')).toBeTruthy();
    });

    it('shows an error for partial invite urls and recovers home', () => {
        const view = render(
            <JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html?peer=peer-1" />,
        );

        expect(view.getByRole('heading', {name: 'Unable To Open Game'})).toBeTruthy();
        fireEvent.click(view.getByRole('button', {name: 'Continue'}));
        expect(view.getByRole('heading', {name: 'Puzzles With Strangers'})).toBeTruthy();
    });

    it('navigates from home to create and starts a private game with selected settings', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        expect(view.getByRole('heading', {name: 'Create Private Game'})).toBeTruthy();

        fireEvent.change(view.getByLabelText('Surface'), {target: {value: 'torus'}});
        fireEvent.change(view.getByLabelText('Jitter'), {target: {value: '0.18'}});
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));
        const viewport = await view.findByTestId('jigsaw-viewport');
        expect(viewport).toBeTruthy();
        expect(view.getByText('12 piece Voronoi puzzle')).toBeTruthy();
        expect(view.getByText('Created locally')).toBeTruthy();
        expect(view.getByRole('button', {name: 'Show preview'})).toBeTruthy();
        expect(view.getByRole('button', {name: 'Reshuffle'})).toBeTruthy();
        const backgroundToggle = view.getByRole('button', {name: 'Use dark board background'});
        expect(backgroundToggle.getAttribute('aria-pressed')).toBe('false');
        expect(viewport.classList.contains('darkBoardBackground')).toBe(false);
        fireEvent.click(backgroundToggle);
        const lightBackgroundToggle = view.getByRole('button', {name: 'Use light board background'});
        expect(lightBackgroundToggle.getAttribute('aria-pressed')).toBe('true');
        expect(viewport.classList.contains('darkBoardBackground')).toBe(true);
        fireEvent.click(lightBackgroundToggle);
        expect(view.getByRole('button', {name: 'Use dark board background'}).getAttribute('aria-pressed')).toBe(
            'false',
        );
        expect(viewport.classList.contains('darkBoardBackground')).toBe(false);
        expect(view.getByRole('button', {name: 'Copy invite'})).toHaveProperty('disabled', true);
        expect(view.queryByRole('button', {name: 'Undo'})).toBeNull();
        expect(view.queryByRole('button', {name: 'Redo'})).toBeNull();
        expect(view.queryByRole('button', {name: 'Download state'})).toBeNull();
        expect(await listSavedPrivateJigsawGames()).toHaveLength(1);
    });

    it('creates private monotile boards through the Strangers create form', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        fireEvent.change(view.getByLabelText('Board type'), {target: {value: 'monotile'}});

        expect(view.queryByLabelText('Surface')).toBeNull();
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));
        expect(await view.findByText(/piece Hat monotile puzzle/)).toBeTruthy();
        expect(view.getByTestId('jigsaw-viewport')).toBeTruthy();
    });

    it('creates private hexagonal Voronoi boards through the Strangers create form', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        fireEvent.change(view.getByLabelText('Shape'), {target: {value: 'hex'}});

        expect(view.getByLabelText('Surface')).toHaveProperty('value', 'plane');
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));

        expect(await view.findByText(/piece Hexagons puzzle/)).toBeTruthy();
        expect(view.getByTestId('jigsaw-viewport')).toBeTruthy();
    });

    it('shows a validation error for oversized images', () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);
        const oversized = new File([new Uint8Array(maxJigsawUploadBytes + 1)], 'huge.png', {type: 'image/png'});

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        const fileInput = view.container.querySelector('input[type="file"]');
        expect(fileInput).toBeTruthy();
        fireEvent.change(fileInput!, {target: {files: [oversized]}});

        expect(view.getByText('Choose an image smaller than 20 MB.')).toBeTruthy();
    });

    it('surfaces create save failures without entering playing', async () => {
        const failingDriver = createMemoryPrivateGamePersistenceDriver();
        failingDriver.save = async () => {
            throw new Error('IndexedDB unavailable');
        };
        setPrivateGamePersistenceDriverForTests(failingDriver);
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));

        expect(await view.findByText('IndexedDB unavailable')).toBeTruthy();
        expect(view.getByRole('heading', {name: 'Create Private Game'})).toBeTruthy();
        expect(view.queryByTestId('jigsaw-viewport')).toBeNull();
    });

    it('navigates from home to saved games', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Saved games'}));
        expect(view.getByRole('heading', {name: 'Saved Games'})).toBeTruthy();
        expect(await view.findByText('No saved games yet.')).toBeTruthy();
    });

    it('shows empty public lobby state', async () => {
        setPublicLobbyClientForTests({
            listKinds: async () => [],
            listGames: async () => [],
            createGame: async () => {
                throw new Error('unused');
            },
            joinGame: async () => ({
                game: publicLobbyGame('public-game-one', {activePeerCount: 1}),
                admissionToken: 'token-join',
                bootstrapPeers: [{peerId: 'peer-one', actor: 'actor-one', firstSeenAt: new Date().toISOString(), lastSeenAt: new Date().toISOString()}],
            }),
            resumeGame: async () => {
                throw new Error('unused');
            },
            upsertPeer: async () => {
                throw new Error('unused');
            },
        });
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Public lobby'}));

        expect(await view.findByRole('heading', {name: 'Public Lobby'})).toBeTruthy();
        expect(await view.findByText('No public games are open.')).toBeTruthy();
    });

    it('lists public lobby games without image metadata and routes join', async () => {
        setPublicLobbyClientForTests({
            listKinds: async () => [],
            listGames: async () => [
                publicLobbyGame('public-game-one', {activePeerCount: 1, metadata: {tabs: 'On'}}),
            ],
            createGame: async () => {
                throw new Error('unused');
            },
            joinGame: async () => ({
                game: publicLobbyGame('public-game-one', {activePeerCount: 1, metadata: {tabs: 'On'}}),
                admissionToken: 'token-join',
                bootstrapPeers: [
                    {
                        peerId: 'peer-one',
                        actor: 'actor-one',
                        firstSeenAt: new Date().toISOString(),
                        lastSeenAt: new Date().toISOString(),
                    },
                ],
            }),
            resumeGame: async () => {
                throw new Error('unused');
            },
            upsertPeer: async () => {
                throw new Error('unused');
            },
        });
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Public lobby'}));

        expect(await view.findByText('60 piece Voronoi')).toBeTruthy();
        expect(view.getByText('1')).toBeTruthy();
        expect(view.getByText('1/10')).toBeTruthy();
        expect(view.queryByText(/upload\.wikimedia|commons\.wikimedia|dataUrl|attribution/i)).toBeNull();
        fireEvent.click(view.getByRole('button', {name: 'Join'}));
        expect(await view.findByRole('heading', {name: 'Joining Public Game'})).toBeTruthy();
        expect(await view.findByText('Opening peer connection')).toBeTruthy();
    });

    it('shows public lobby load errors', async () => {
        setPublicLobbyClientForTests({
            listKinds: async () => [],
            listGames: async () => {
                throw new Error('Lobby offline');
            },
            createGame: async () => {
                throw new Error('unused');
            },
            joinGame: async () => {
                throw new Error('unused');
            },
            resumeGame: async () => {
                throw new Error('unused');
            },
            upsertPeer: async () => {
                throw new Error('unused');
            },
        });
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Public lobby'}));

        expect((await view.findByRole('alert')).textContent).toBe('Lobby offline');
    });

    it('lists a created game, resumes it, and shows resumed source text', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));
        expect(await view.findByText('Created locally')).toBeTruthy();

        fireEvent.click(view.getByRole('button', {name: 'Home'}));
        fireEvent.click(view.getByRole('button', {name: 'Saved games'}));
        expect(await view.findByRole('heading', {name: 'Saved Games'})).toBeTruthy();
        expect(await view.findByText('12 piece Rectangular puzzle')).toBeTruthy();

        fireEvent.click(view.getByRole('button', {name: 'Resume'}));
        expect(await view.findByText('Resumed locally')).toBeTruthy();
        expect(view.getByTestId('jigsaw-viewport')).toBeTruthy();
    });

    it('lists multiple saved games and resumes the selected record', async () => {
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
                gameId: 'game-older',
                now: '2026-07-04T12:00:00.000Z',
            }),
        );
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(
                testVoronoiOptions(60, {jitterRatio: 0.18}),
                {gameId: 'game-newer', now: '2026-07-05T12:00:00.000Z'},
            ),
        );

        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        expect(await view.findByRole('heading', {name: 'Saved Games'})).toBeTruthy();
        expect(await view.findByText('60 piece Voronoi puzzle')).toBeTruthy();
        expect(view.getByText('12 piece Rectangular puzzle')).toBeTruthy();

        fireEvent.click(view.getAllByRole('button', {name: 'Resume'})[1]);

        expect(await view.findByText('Resumed locally')).toBeTruthy();
        expect(view.getByText('12 piece Rectangular puzzle')).toBeTruthy();
    });

    it('lists and resumes a saved public game as a local saved game', async () => {
        await saveJigsawGameSession(
            createPublicJigsawGameSession(
                testVoronoiOptions(60),
                {
                    gameId: 'game-public-saved',
                    now: '2026-07-05T12:00:00.000Z',
                    publicCreatedAt: '2026-07-05T12:00:10.000Z',
                    publicExpiresAt: '2026-07-05T12:20:10.000Z',
                },
            ),
        );

        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        expect(await view.findByRole('heading', {name: 'Saved Games'})).toBeTruthy();
        expect(await view.findByText('Saved public game')).toBeTruthy();
        fireEvent.click(view.getByRole('button', {name: 'Resume'}));

        expect(await view.findByText('Resumed public save')).toBeTruthy();
        expect(view.getByTestId('jigsaw-viewport')).toBeTruthy();
    });

    it('resumes a saved game from a game-only URL', async () => {
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
                gameId: 'game-url-resume',
                now: '2026-07-04T12:00:00.000Z',
            }),
        );

        const view = render(
            <JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html?game=game-url-resume" />,
        );

        expect(await view.findByText('Resumed locally')).toBeTruthy();
        expect(view.getByTestId('jigsaw-viewport')).toBeTruthy();
    });

    it('shows a recoverable error for a missing game-only URL', async () => {
        const view = render(
            <JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html?game=missing-game" />,
        );

        expect(await view.findByRole('heading', {name: 'Unable To Open Game'})).toBeTruthy();
        expect(view.getByText('That saved game could not be loaded.')).toBeTruthy();
        expect(view.getByRole('button', {name: 'Saved games'})).toBeTruthy();
        expect(view.getByRole('button', {name: 'Home'})).toBeTruthy();
    });

    it('replaces the browser URL with the active game id while playing', async () => {
        window.history.replaceState({}, '', '/jigsaw-strangers.html');
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));

        expect(await view.findByTestId('jigsaw-viewport')).toBeTruthy();
        expect(window.location.search).toMatch(/^\?game=.+/);

        fireEvent.click(view.getByRole('button', {name: 'Home'}));
        expect(window.location.search).toBe('');
    });

    it('renders catalog attribution in game for preset images', async () => {
        const image: JigsawImageArtifact = {
            id: JIGSAW_IMAGE_ARTIFACT_ID,
            mimeType: 'image/webp',
            dataUrl: 'data:image/webp;base64,AAAA',
            width: 320,
            height: 240,
            originalName: 'Alpha Commons Image',
            catalogAttribution: {
                title: 'Alpha Commons Image',
                credit: 'Wikimedia Contributor',
                license: 'CC BY-SA 4.0',
                sourceUrl: 'https://commons.wikimedia.org/wiki/File:Alpha.jpg',
            },
        };
        await saveJigsawGameSession(
            createPublicJigsawGameSession(
                {...testVoronoiOptions(30), imageArtifact: image},
                {gameId: 'game-attribution', now: '2026-07-05T12:00:00.000Z'},
            ),
        );
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        expect(await view.findByRole('heading', {name: 'Saved Games'})).toBeTruthy();
        fireEvent.click(await view.findByRole('button', {name: 'Resume'}));

        expect(await view.findByLabelText('Image attribution')).toBeTruthy();
        expect(view.getByText('Alpha Commons Image')).toBeTruthy();
        expect(view.getByText('Wikimedia Contributor')).toBeTruthy();
    });

    it('shows public create preset options without upload controls', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Create public game'}));
        expect(view.getByRole('heading', {name: 'Create Public Game'})).toBeTruthy();
        expect(view.getByRole('button', {name: 'Start public game'})).toBeTruthy();
        expect(view.getByLabelText('Image source')).toHaveProperty('value', 'random-catalog');
        expect(view.container.querySelector('input[type="file"]')).toBeNull();

        fireEvent.change(view.getByLabelText('Shape'), {target: {value: 'hex'}});
        expect(view.getByLabelText('Shape')).toHaveProperty('value', 'hex');
        expect(view.getByLabelText('Surface')).toHaveProperty('value', 'plane');

        fireEvent.change(view.getByLabelText('Image source'), {target: {value: 'catalog'}});
        expect(view.getByText(puzzleCatalogImages[0].title)).toBeTruthy();
        fireEvent.click(view.getByRole('button', {name: new RegExp(escapeRegExp(puzzleCatalogImages[0].title))}));
        const dialog = view.getByRole('dialog', {name: 'Choose preset'});
        fireEvent.click(within(dialog).getByRole('button', {name: new RegExp(escapeRegExp(puzzleCatalogImages[1].title))}));
        expect(view.queryByRole('dialog')).toBeNull();
        expect(view.getByText(puzzleCatalogImages[1].title)).toBeTruthy();
    });

    it('does not open the board UI before public lobby setup succeeds', async () => {
        const session = createPublicJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'public-setup-game',
            now: '2026-07-05T12:00:00.000Z',
            publicLobby: {
                kind: 'jigsaw',
                metadata: {
                    pieces: '12',
                    board: 'Voronoi',
                    surface: 'Plane',
                    tabs: 'Off',
                },
            },
        });
        const view = render(
            <JigsawStrangersRouteView
                route={{kind: 'playing', session, source: 'created-public'}}
                setRoute={() => {}}
            />,
        );

        expect(await view.findByRole('heading', {name: 'Setting Up Public Game'})).toBeTruthy();
        expect(view.queryByTestId('jigsaw-viewport')).toBeNull();
    });

    it('saves local board edits back to the private game', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));
        expect(await view.findByTestId('jigsaw-viewport')).toBeTruthy();
        const [summary] = await listSavedPrivateJigsawGames();
        expect(summary).toBeTruthy();
        const before = await loadPrivateJigsawGameSession(summary!.gameId);
        const beforeUpdates = before?.history.updates.length ?? 0;

        await waitFor(() => expect(view.getByRole('button', {name: 'Clue'})).toHaveProperty('disabled', false));
        fireEvent.click(view.getByRole('button', {name: 'Clue'}));

        await waitFor(async () => {
            const after = await loadPrivateJigsawGameSession(summary!.gameId);
            expect(after?.history.updates.length).toBeGreaterThan(beforeUpdates);
        });
    });

    it('deletes a saved game from the saved-games screen', async () => {
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
                gameId: 'game-delete-ui',
                now: '2026-07-04T12:00:00.000Z',
            }),
        );
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);
        expect(await view.findByRole('heading', {name: 'Saved Games'})).toBeTruthy();
        expect(await view.findByText('12 piece Rectangular puzzle')).toBeTruthy();

        fireEvent.click(view.getByRole('button', {name: 'Delete'}));

        expect(await view.findByText('No saved games yet.')).toBeTruthy();
        expect(await listSavedPrivateJigsawGames()).toEqual([]);
    });

    it('starts on saved games when local games exist and there is no invite', async () => {
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
                gameId: 'game-startup',
                now: '2026-07-04T12:00:00.000Z',
            }),
        );

        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        expect(await view.findByRole('heading', {name: 'Saved Games'})).toBeTruthy();
        expect(await view.findByText('12 piece Rectangular puzzle')).toBeTruthy();
    });

    it('keeps a valid invite in joining even when saved games exist', async () => {
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
                gameId: 'game-startup',
                now: '2026-07-04T12:00:00.000Z',
            }),
        );

        const view = render(
            <JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html?game=game-1&peer=peer-1" />,
        );

        expect(view.getByRole('heading', {name: 'Joining Game'})).toBeTruthy();
        await waitFor(() => expect(view.queryByRole('heading', {name: 'Saved Games'})).toBeNull());
    });

    it('hard-fails an invite that points at this browser session', async () => {
        await savePrivateJigsawMeshMetadata(
            createPrivateJigsawMeshMetadata({
                gameId: 'game-self-invite',
                localActor: 'actor-self',
                lastLocalPeerId: 'peer-self',
            }),
        );

        const view = render(
            <JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html?game=game-self-invite&peer=peer-self" />,
        );

        expect((await view.findByRole('alert')).textContent).toContain('This invite points at this browser session.');
        expect(view.queryByTestId('jigsaw-viewport')).toBeNull();
    });
});

function publicLobbyGame(
    gameId: string,
    overrides: {activePeerCount?: number; metadata?: Partial<Record<string, string>>} = {},
) {
    return {
        gameId,
        kind: 'jigsaw',
        kindTitle: 'Jigsaw Strangers',
        joinUrl: `https://jigsaws.example/join?game=${gameId}`,
        createdAt: new Date(Date.now()).toISOString(),
        expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        activePeerCount: overrides.activePeerCount ?? 1,
        maxPlayers: 10,
        metadata: {
            pieces: '60',
            board: 'Voronoi',
            surface: 'Plane',
            tabs: 'Off',
            ...overrides.metadata,
        },
    };
}

function testVoronoiOptions(pieceCount: number, overrides: Partial<Extract<JigsawBoardOptions, {type: 'voronoi'}>> = {}) {
    const grid = gridForTestPieceCount(pieceCount);
    const edgeLength = 720 / grid.cols;
    return {
        ...defaultVoronoiJigsawBoardOptions({width: 720, height: edgeLength * grid.rows}),
        shapesAcross: grid.cols,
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

function escapeRegExp(input: string) {
    return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
