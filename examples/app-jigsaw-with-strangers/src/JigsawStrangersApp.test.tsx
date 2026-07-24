import '@umkehr/integration-tests/test-dom';

import {cleanup, fireEvent, render, waitFor, within} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {maxJigsawUploadBytes} from '@umkehr/react-jigsaw-app';
import {JIGSAW_BOARD_ARTIFACT_ID, JIGSAW_IMAGE_ARTIFACT_ID} from '@umkehr/react-jigsaw-app';
import {boardOptionsForCatalogImage} from '@umkehr/react-jigsaw-app';
import {puzzleCatalogImages} from '@umkehr/react-jigsaw-app';
import {connectionKey} from '@umkehr/react-jigsaw-app';
import {
    defaultVoronoiJigsawBoardOptions,
    type JigsawBoardArtifact,
    type JigsawBoardOptions,
    type JigsawImageArtifact,
} from '@umkehr/react-jigsaw-app';
import {JigsawStrangersApp, JigsawStrangersRouteView} from './JigsawStrangersApp';
import {setPeerSelfTestForTests} from '@umkehr/peerjs';
import {setPublicLobbyClientForTests} from './publicLobbyClientForApp';
import type {PublicLobbyClient} from './publicLobbyTypes';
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
import {
    resetPrivateGameActivityProbeForTests,
    setPrivateGameActivityProbeDriverForTests,
} from './privateGameActivityProbe';
import {installFakeIndexedDb} from './testIndexedDb';

installFakeIndexedDb();

beforeEach(async () => {
    window.history.replaceState({}, '', '/');
    await resetPrivateGamePersistenceForTests();
    await resetPrivateJigsawMeshPersistenceForTests();
    setPrivateJigsawMeshPersistenceDriverForTests(createMemoryPrivateJigsawMeshPersistenceDriver());
    resetPrivateGameActivityProbeForTests();
    setPeerSelfTestForTests(null);
    setPublicLobbyClientForTests(publicLobbyClientFixture());
});

afterEach(async () => {
    cleanup();
    vi.restoreAllMocks();
    setPublicLobbyClientForTests(null);
    resetPrivateGameActivityProbeForTests();
    setPeerSelfTestForTests(null);
    await resetPrivateGamePersistenceForTests();
    await resetPrivateJigsawMeshPersistenceForTests();
    window.history.replaceState({}, '', '/');
});

describe('JigsawStrangersApp', () => {
    it('renders home without invite params', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        expect(view.getByRole('heading', {name: 'Puzzles With Strangers'})).toBeTruthy();
        expect(view.queryByText('Host')).toBeNull();
        expect(view.queryByText('Disconnect')).toBeNull();
        expect(view.getByRole('button', {name: 'Create new game'})).toBeTruthy();
        expect(view.getByRole('button', {name: 'Account'})).toBeTruthy();
        expect(view.queryByLabelText('Username')).toBeNull();
        expect(view.queryByLabelText('Password')).toBeNull();
        expect(view.queryByRole('button', {name: 'Create public game'})).toBeNull();
        expect(view.queryByRole('button', {name: 'Create private game'})).toBeNull();
        expect(view.queryByRole('button', {name: 'Public lobby'})).toBeNull();
        expect(await view.findByText('No active games are open.')).toBeTruthy();
        expect(await view.findByText('No inactive saved games yet.')).toBeTruthy();
    });

    it('opens the account modal, preserves username, and restores focus on close', async () => {
        installPersistedFetchFixture();
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);
        const accountButton = view.getByRole('button', {name: 'Account'});

        fireEvent.click(accountButton);
        const dialog = await view.findByRole('dialog', {name: 'Log in'});
        const username = within(dialog).getByLabelText('Username');
        const password = within(dialog).getByLabelText('Password');
        await waitFor(() => expect(document.activeElement).toBe(username));

        fireEvent.change(username, {target: {value: 'Ada'}});
        fireEvent.change(password, {target: {value: 'incorrect'}});
        fireEvent.click(within(dialog).getByRole('button', {name: 'Close'}));

        await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
        expect(document.activeElement).toBe(accountButton);

        fireEvent.click(accountButton);
        const reopened = await view.findByRole('dialog', {name: 'Log in'});
        expect(within(reopened).getByLabelText('Username')).toHaveProperty('value', 'Ada');
        expect(within(reopened).getByLabelText('Password')).toHaveProperty('value', '');

        const close = within(reopened).getByRole('button', {name: 'Close'});
        const login = within(reopened).getByRole('button', {name: 'Log in'});
        fireEvent.change(within(reopened).getByLabelText('Password'), {
            target: {value: 'secret'},
        });
        login.focus();
        fireEvent.keyDown(document, {key: 'Tab'});
        expect(document.activeElement).toBe(close);
        fireEvent.keyDown(document, {key: 'Tab', shiftKey: true});
        expect(document.activeElement).toBe(login);

        fireEvent.keyDown(document, {key: 'Escape'});
        await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
        expect(document.activeElement).toBe(accountButton);
    });

    it('logs in and out through the account modal and updates persisted creation', async () => {
        const persisted = installPersistedFetchFixture();
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        fireEvent.click(view.getByRole('button', {name: 'Account'}));
        const loginDialog = await view.findByRole('dialog', {name: 'Log in'});
        fireEvent.change(within(loginDialog).getByLabelText('Username'), {
            target: {value: 'Ada'},
        });
        fireEvent.change(within(loginDialog).getByLabelText('Password'), {
            target: {value: 'secret'},
        });
        fireEvent.click(within(loginDialog).getByRole('button', {name: 'Log in'}));

        expect(await view.findByRole('heading', {name: 'Persisted games'})).toBeTruthy();
        expect(view.queryByRole('dialog')).toBeNull();
        expect(persisted.loggedIn()).toBe(true);

        const newGameDialog = openNewGameModal(view);
        fireEvent.click(within(newGameDialog).getByLabelText('Private'));
        expect(within(newGameDialog).getByLabelText('Persist game')).toBeTruthy();
        fireEvent.click(within(newGameDialog).getByRole('button', {name: 'Close'}));

        fireEvent.click(view.getByRole('button', {name: 'Account'}));
        const accountDialog = await view.findByRole('dialog', {name: 'Account'});
        expect(within(accountDialog).getByText(/Logged in as/).textContent).toContain('Ada');
        expect(within(accountDialog).queryByLabelText('Password')).toBeNull();
        fireEvent.click(within(accountDialog).getByRole('button', {name: 'Log out'}));

        await waitFor(() =>
            expect(view.queryByRole('heading', {name: 'Persisted games'})).toBeNull(),
        );
        expect(view.queryByRole('dialog')).toBeNull();
        expect(persisted.loggedIn()).toBe(false);

        const anonymousNewGameDialog = openNewGameModal(view);
        fireEvent.click(within(anonymousNewGameDialog).getByLabelText('Private'));
        expect(within(anonymousNewGameDialog).queryByLabelText('Persist game')).toBeNull();
    });

    it('keeps failed login actionable and clears the error when closed', async () => {
        installPersistedFetchFixture({loginError: 'Wrong username or password.'});
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        fireEvent.click(view.getByRole('button', {name: 'Account'}));
        const dialog = await view.findByRole('dialog', {name: 'Log in'});
        fireEvent.change(within(dialog).getByLabelText('Username'), {target: {value: 'Ada'}});
        fireEvent.change(within(dialog).getByLabelText('Password'), {
            target: {value: 'incorrect'},
        });
        fireEvent.click(within(dialog).getByRole('button', {name: 'Log in'}));

        expect((await within(dialog).findByRole('alert')).textContent).toContain(
            'Wrong username or password.',
        );
        expect(view.getByRole('dialog', {name: 'Log in'})).toBeTruthy();
        fireEvent.click(within(dialog).getByRole('button', {name: 'Close'}));

        fireEvent.click(view.getByRole('button', {name: 'Account'}));
        const reopened = await view.findByRole('dialog', {name: 'Log in'});
        expect(within(reopened).queryByRole('alert')).toBeNull();
        expect(within(reopened).getByLabelText('Username')).toHaveProperty('value', 'Ada');
        expect(within(reopened).getByLabelText('Password')).toHaveProperty('value', '');
    });

    it('shows service errors in the account modal and retries the session check', async () => {
        installPersistedFetchFixture({sessionFailures: 1});
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        fireEvent.click(view.getByRole('button', {name: 'Account'}));
        const dialog = await view.findByRole('dialog', {name: 'Account'});
        expect(
            await within(dialog).findByText('Persisted games are currently unavailable.'),
        ).toBeTruthy();
        expect(within(dialog).queryByLabelText('Username')).toBeNull();
        fireEvent.click(within(dialog).getByRole('button', {name: 'Retry'}));

        expect(await view.findByRole('dialog', {name: 'Log in'})).toBeTruthy();
        expect(view.getByLabelText('Username')).toBeTruthy();
    });

    it('opens and closes the simplified create modal', () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        const dialog = openNewGameModal(view);
        expect(within(dialog).getByText('Preset image')).toBeTruthy();
        expect(within(dialog).getByText('Swirling colors')).toBeTruthy();
        expect(within(dialog).getByText('Custom image')).toBeTruthy();
        expect(within(dialog).getByLabelText('Beetles')).toBeTruthy();

        fireEvent.click(within(dialog).getByRole('button', {name: 'Close'}));
        expect(view.queryByRole('dialog', {name: 'Create New Game'})).toBeNull();
    });

    it('opens advanced board creation from the simplified modal', () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        openAdvancedCreate(view, 'private');

        expect(view.getByRole('heading', {name: 'Create Private Game'})).toBeTruthy();
        expect(view.getByRole('group', {name: 'Board type'})).toBeTruthy();
    });

    it('starts a simplified private stock-color game', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        const dialog = openNewGameModal(view);
        fireEvent.click(within(dialog).getByLabelText('Swirling colors'));
        fireEvent.click(within(dialog).getByLabelText('Private'));
        fireEvent.click(within(dialog).getByLabelText('Small'));
        fireEvent.click(within(dialog).getByLabelText('Square'));
        fireEvent.click(within(dialog).getByRole('button', {name: 'Create game'}));

        expect(await view.findByTestId('jigsaw-viewport')).toBeTruthy();
        expect(view.getByText('30 piece Rectangular puzzle')).toBeTruthy();
        expect(view.getByText('Created locally')).toBeTruthy();
        expect(await listSavedPrivateJigsawGames()).toHaveLength(1);
    });

    it('forces custom-image games to private in the simplified modal', () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);
        const oversized = new File([new Uint8Array(maxJigsawUploadBytes + 1)], 'huge.png', {
            type: 'image/png',
        });

        const dialog = openNewGameModal(view);
        fireEvent.click(within(dialog).getByLabelText('Custom image'));

        expect(within(dialog).getByLabelText('Private')).toHaveProperty('checked', true);
        expect(within(dialog).getByLabelText('Public')).toHaveProperty('disabled', true);
        expect(
            within(dialog).getByLabelText('Custom images are only available for private games.'),
        ).toBeTruthy();
        expect(within(dialog).getByRole('button', {name: 'Create game'})).toHaveProperty(
            'disabled',
            true,
        );

        const fileInput = dialog.querySelector('input[type="file"]');
        expect(fileInput).toBeTruthy();
        fireEvent.change(fileInput!, {target: {files: [oversized]}});

        expect(within(dialog).getByText('Choose an image smaller than 20 MB.')).toBeTruthy();
    });

    it('opens a valid invite in the joining state', () => {
        const view = render(
            <JigsawStrangersApp initialUrl="https://example.test/?game=game-1&peer=peer-1" />,
        );

        expect(view.getByRole('heading', {name: 'Joining Game'})).toBeTruthy();
        expect(view.getByText('game-1')).toBeTruthy();
        expect(view.getByText('peer-1')).toBeTruthy();
    });

    it('shows an error for partial invite urls and recovers home', () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/?peer=peer-1" />);

        expect(view.getByRole('heading', {name: 'Unable To Open Game'})).toBeTruthy();
        fireEvent.click(view.getByRole('button', {name: 'Continue'}));
        expect(view.getByRole('heading', {name: 'Puzzles With Strangers'})).toBeTruthy();
    });

    it('navigates from home to create and starts a private game with selected settings', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        openAdvancedCreate(view, 'private');
        expect(view.getByRole('heading', {name: 'Create Private Game'})).toBeTruthy();

        fireEvent.click(
            within(view.getByRole('group', {name: 'Surface'})).getByRole('button', {
                name: 'Torus',
            }),
        );
        fireEvent.change(view.getByLabelText('Jitter'), {target: {value: '0.18'}});
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));
        const viewport = await view.findByTestId('jigsaw-viewport');
        expect(viewport).toBeTruthy();
        expect(view.getByText('100 piece Voronoi puzzle')).toBeTruthy();
        expect(view.getByText('Created locally')).toBeTruthy();
        expect(view.getByRole('button', {name: 'Show preview'})).toBeTruthy();
        expect(view.getByRole('button', {name: 'Reshuffle'})).toBeTruthy();
        const backgroundToggle = view.getByRole('button', {name: 'Use dark board background'});
        expect(backgroundToggle.getAttribute('aria-pressed')).toBe('false');
        expect(viewport.classList.contains('darkBoardBackground')).toBe(false);
        fireEvent.click(backgroundToggle);
        const lightBackgroundToggle = view.getByRole('button', {
            name: 'Use light board background',
        });
        expect(lightBackgroundToggle.getAttribute('aria-pressed')).toBe('true');
        expect(viewport.classList.contains('darkBoardBackground')).toBe(true);
        fireEvent.click(lightBackgroundToggle);
        expect(
            view
                .getByRole('button', {name: 'Use dark board background'})
                .getAttribute('aria-pressed'),
        ).toBe('false');
        expect(viewport.classList.contains('darkBoardBackground')).toBe(false);
        expect(view.getByRole('button', {name: 'Copy invite'})).toHaveProperty('disabled', true);
        expect(view.queryByRole('button', {name: 'Undo'})).toBeNull();
        expect(view.queryByRole('button', {name: 'Redo'})).toBeNull();
        expect(view.queryByRole('button', {name: 'Download state'})).toBeNull();
        expect(await listSavedPrivateJigsawGames()).toHaveLength(1);
    });

    it('creates private monotile boards through the Strangers create form', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        openAdvancedCreate(view, 'private');
        fireEvent.click(
            within(view.getByRole('group', {name: 'Board type'})).getByRole('button', {
                name: 'Monotile',
            }),
        );

        expect(view.queryByRole('group', {name: 'Surface'})).toBeNull();
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));
        expect(await view.findByText(/piece Hat monotile puzzle/)).toBeTruthy();
        expect(view.getByTestId('jigsaw-viewport')).toBeTruthy();
    }, 15_000);

    it('creates private hexagonal Voronoi boards through the Strangers create form', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        openAdvancedCreate(view, 'private');
        fireEvent.click(
            within(view.getByRole('group', {name: 'Shape'})).getByRole('button', {
                name: 'Hex',
            }),
        );

        expect(
            within(view.getByRole('group', {name: 'Surface'})).getByRole('button', {
                name: 'Plane',
            }),
        ).toHaveProperty('ariaPressed', 'true');
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));

        expect(await view.findByText(/piece Voronoi puzzle/)).toBeTruthy();
        expect(view.getByTestId('jigsaw-viewport')).toBeTruthy();
    });

    it('shows a validation error for oversized images', () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);
        const oversized = new File([new Uint8Array(maxJigsawUploadBytes + 1)], 'huge.png', {
            type: 'image/png',
        });

        openAdvancedCreate(view, 'private');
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
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        openAdvancedCreate(view, 'private');
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));

        expect(await view.findByText('IndexedDB unavailable')).toBeTruthy();
        expect(view.getByRole('heading', {name: 'Create Private Game'})).toBeTruthy();
        expect(view.queryByTestId('jigsaw-viewport')).toBeNull();
    });

    it('keeps public and saved empty states on home', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        expect(await view.findByText('No active games are open.')).toBeTruthy();
        expect(await view.findByText('No inactive saved games yet.')).toBeTruthy();
        expect(view.queryByRole('button', {name: 'Saved games'})).toBeNull();
    });

    it('shows suggested browser fixes when the PeerJS self-test fails', async () => {
        setPeerSelfTestForTests({
            kind: 'failed',
            message: 'Timed out opening PeerJS test data channel.',
            details: {
                step: 'connecting',
                elapsedMs: 7000,
                initiator: {
                    peerId: 'peer-a',
                    peerOpen: true,
                    connectionOpen: false,
                    iceConnectionState: 'new',
                    iceGatheringState: 'complete',
                    connectionState: 'new',
                    signalingState: 'stable',
                    dataChannelState: 'connecting',
                    localCandidateTypes: ['host'],
                    remoteCandidateTypes: ['host'],
                    localCandidateAddressKinds: ['mdns-hostname'],
                    remoteCandidateAddressKinds: ['mdns-hostname'],
                },
                receiver: {
                    peerId: 'peer-b',
                    peerOpen: true,
                    connectionOpen: false,
                    iceConnectionState: 'new',
                    iceGatheringState: 'complete',
                    connectionState: 'new',
                    signalingState: 'stable',
                    dataChannelState: undefined,
                    localCandidateTypes: ['host'],
                    remoteCandidateTypes: ['host'],
                    localCandidateAddressKinds: ['mdns-hostname'],
                    remoteCandidateAddressKinds: ['mdns-hostname'],
                },
            },
        });
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        const alert = await view.findByRole('alert');
        expect(alert.textContent).toContain('Peer-to-peer connection test failed');
        expect(alert.textContent).toContain('Local Network');
        expect(alert.textContent).toContain(
            'Find and communicate with devices on your local network',
        );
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
            reportGameCompletion: async () => {
                throw new Error('unused');
            },
        });
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        expect(await view.findByText('No active games are open.')).toBeTruthy();
    });

    it('lists public lobby games without image metadata and routes join', async () => {
        setPublicLobbyClientForTests({
            listKinds: async () => [],
            listGames: async () => [
                publicLobbyGame('public-game-one', {
                    activePeerCount: 1,
                    completionPercent: 70,
                    metadata: {tabs: 'On'},
                }),
            ],
            createGame: async () => {
                throw new Error('unused');
            },
            joinGame: async () => ({
                game: publicLobbyGame('public-game-one', {
                    activePeerCount: 1,
                    metadata: {tabs: 'On'},
                }),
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
            reportGameCompletion: async () => {
                throw new Error('unused');
            },
        });
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        expect(await view.findByText('60 piece Voronoi')).toBeTruthy();
        expect(view.getByText('1')).toBeTruthy();
        expect(view.getByText('1/10')).toBeTruthy();
        expect(view.getByText('70%')).toBeTruthy();
        expect(
            view.queryByText(/upload\.wikimedia|commons\.wikimedia|dataUrl|attribution/i),
        ).toBeNull();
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
            reportGameCompletion: async () => {
                throw new Error('unused');
            },
        });
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        expect((await view.findByRole('alert')).textContent).toBe('Lobby offline');
    });

    it('renders public saved duplicates once as active local games', async () => {
        await saveJigsawGameSession(
            createPublicJigsawGameSession(testVoronoiOptions(60), {
                gameId: 'public-game-one',
                now: '2026-07-05T12:00:00.000Z',
            }),
        );
        setPublicLobbyClientForTests(
            publicLobbyClientFixture({
                listGames: async () => [
                    publicLobbyGame('public-game-one', {activePeerCount: 2, completionPercent: 70}),
                ],
            }),
        );
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        expect(await view.findByText('60 piece Voronoi')).toBeTruthy();
        expect(await view.findByText('Saved locally')).toBeTruthy();
        expect(view.getByText('0%')).toBeTruthy();
        expect(view.queryByText('70%')).toBeNull();
        expect(view.queryByText('60 piece Voronoi puzzle')).toBeNull();
        expect(view.getByRole('button', {name: 'Resume'})).toBeTruthy();
        expect(view.getByRole('button', {name: 'Clear local data'})).toBeTruthy();

        fireEvent.click(view.getByRole('button', {name: 'Clear local data'}));

        await waitFor(() => expect(view.getByRole('button', {name: 'Join'})).toBeTruthy());
        expect(view.queryByRole('button', {name: 'Resume'})).toBeNull();
    });

    it('lists a created game, resumes it, and shows resumed source text', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        openAdvancedCreate(view, 'private');
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));
        expect(await view.findByText('Created locally')).toBeTruthy();

        fireEvent.click(view.getByRole('button', {name: 'Home'}));
        expect(await view.findByText('100 piece Voronoi puzzle')).toBeTruthy();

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
            createPrivateJigsawGameSession(testVoronoiOptions(60, {jitterRatio: 0.18}), {
                gameId: 'game-newer',
                now: '2026-07-05T12:00:00.000Z',
            }),
        );

        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        expect(await view.findByRole('heading', {name: 'Puzzles With Strangers'})).toBeTruthy();
        expect(await view.findByText('60 piece Voronoi puzzle')).toBeTruthy();
        expect(view.getByText('100 piece Voronoi puzzle')).toBeTruthy();

        fireEvent.click(view.getAllByRole('button', {name: 'Resume'})[1]);

        expect(await view.findByText('Resumed locally')).toBeTruthy();
        expect(view.getByText('100 piece Voronoi puzzle')).toBeTruthy();
    });

    it('shows reachable private saved games as active before resume', async () => {
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
                gameId: 'game-private-active',
                now: '2026-07-04T12:00:00.000Z',
            }),
        );
        setPrivateGameActivityProbeDriverForTests(async ({games, now = Date.now()}) => {
            return new Map(
                games.map((game) => [
                    game.gameId,
                    {kind: 'active' as const, activePeerCount: 2, checkedAt: now},
                ]),
            );
        });

        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        const activeList = await view.findByRole('list', {name: 'Active games'});
        expect(within(activeList).getByText('100 piece Voronoi puzzle')).toBeTruthy();
        expect(within(activeList).getByText('Private saved game')).toBeTruthy();
        expect(within(activeList).getByText('2')).toBeTruthy();
        expect(view.getByText('No inactive saved games yet.')).toBeTruthy();
    });

    it('shows unknown private activity when probing cannot use PeerJS signaling', async () => {
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
                gameId: 'game-private-unknown',
                now: '2026-07-04T12:00:00.000Z',
            }),
        );
        setPrivateGameActivityProbeDriverForTests(async ({games, now = Date.now()}) => {
            return new Map(
                games.map((game) => [
                    game.gameId,
                    {kind: 'unknown' as const, checkedAt: now, message: 'PeerJS unavailable'},
                ]),
            );
        });

        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        const inactiveList = await view.findByRole('list', {name: 'Inactive saved games'});
        expect(within(inactiveList).getByText('100 piece Voronoi puzzle')).toBeTruthy();
        await waitFor(() => expect(within(inactiveList).getByText('Unknown')).toBeTruthy());
    });

    it('does not probe completed private saved games', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-private-complete-no-probe',
            now: '2026-07-04T12:00:00.000Z',
        });
        const board = session.artifacts.find((artifact) => artifact.id === JIGSAW_BOARD_ARTIFACT_ID)
            ?.data as JigsawBoardArtifact;
        session.history.doc.state.connections = spanningTreeConnectionsForBoard(board);
        await savePrivateJigsawGameSession(session);
        let probeCalls = 0;
        setPrivateGameActivityProbeDriverForTests(async () => {
            probeCalls += 1;
            return new Map();
        });

        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        expect(await view.findByText('100 piece Voronoi puzzle')).toBeTruthy();
        expect(view.getByText('Completed')).toBeTruthy();
        await waitFor(() => expect(probeCalls).toBe(0));
    });

    it('shows completed badges on completed saved games', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-complete',
            now: '2026-07-04T12:00:00.000Z',
        });
        const board = session.artifacts.find((artifact) => artifact.id === JIGSAW_BOARD_ARTIFACT_ID)
            ?.data as JigsawBoardArtifact;
        session.history.doc.state.connections = spanningTreeConnectionsForBoard(board);
        await savePrivateJigsawGameSession(session);

        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        expect(await view.findByText('100 piece Voronoi puzzle')).toBeTruthy();
        expect(view.getByText('Completed')).toBeTruthy();
        expect(view.getByText('100%')).toBeTruthy();
    });

    it('lists and resumes a saved public game as a local saved game', async () => {
        await saveJigsawGameSession(
            createPublicJigsawGameSession(testVoronoiOptions(60), {
                gameId: 'game-public-saved',
                now: '2026-07-05T12:00:00.000Z',
                publicCreatedAt: '2026-07-05T12:00:10.000Z',
                publicExpiresAt: '2026-07-05T12:20:10.000Z',
            }),
        );

        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        expect(await view.findByRole('heading', {name: 'Puzzles With Strangers'})).toBeTruthy();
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
            <JigsawStrangersApp initialUrl="https://example.test/?game=game-url-resume" />,
        );

        expect(await view.findByText('Resumed locally')).toBeTruthy();
        expect(view.getByTestId('jigsaw-viewport')).toBeTruthy();
    });

    it('shows a recoverable error for a missing game-only URL', async () => {
        const view = render(
            <JigsawStrangersApp initialUrl="https://example.test/?game=missing-game" />,
        );

        expect(await view.findByRole('heading', {name: 'Unable To Open Game'})).toBeTruthy();
        expect(view.getByText('That saved game could not be loaded.')).toBeTruthy();
        expect(view.getByRole('button', {name: 'Home'})).toBeTruthy();
    });

    it('replaces the browser URL with the active game id while playing', async () => {
        window.history.replaceState({}, '', '/');
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        openAdvancedCreate(view, 'private');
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
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        expect(await view.findByRole('heading', {name: 'Puzzles With Strangers'})).toBeTruthy();
        fireEvent.click(await view.findByRole('button', {name: 'Resume'}));

        expect(await view.findByLabelText('Image attribution')).toBeTruthy();
        expect(view.getByText('Alpha Commons Image')).toBeTruthy();
        expect(view.getByText('Wikimedia Contributor')).toBeTruthy();
    });

    it('shows public create preset options without upload controls', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        openAdvancedCreate(view, 'public');
        expect(view.getByRole('heading', {name: 'Create Public Game'})).toBeTruthy();
        expect(view.getByRole('button', {name: 'Start public game'})).toBeTruthy();
        expect(view.getByLabelText('Image source')).toHaveProperty('value', 'random-catalog');
        expect(imageSourceOptions(view.getByLabelText('Image source'))).toEqual([
            'stock',
            'catalog',
            'random-catalog',
        ]);
        expect(view.container.querySelector('input[type="file"]')).toBeNull();

        fireEvent.click(
            within(view.getByRole('group', {name: 'Shape'})).getByRole('button', {
                name: 'Hex',
            }),
        );
        expect(
            within(view.getByRole('group', {name: 'Shape'})).getByRole('button', {name: 'Hex'}),
        ).toHaveProperty('ariaPressed', 'true');
        expect(
            within(view.getByRole('group', {name: 'Surface'})).getByRole('button', {
                name: 'Plane',
            }),
        ).toHaveProperty('ariaPressed', 'true');

        fireEvent.change(view.getByLabelText('Image source'), {target: {value: 'catalog'}});
        expect(view.getByText(puzzleCatalogImages[0].title)).toBeTruthy();
        fireEvent.click(
            view.getByRole('button', {
                name: new RegExp(escapeRegExp(puzzleCatalogImages[0].title)),
            }),
        );
        const dialog = view.getByRole('dialog', {name: 'Choose preset'});
        fireEvent.click(
            within(dialog).getByRole('button', {
                name: new RegExp(escapeRegExp(puzzleCatalogImages[1].title)),
            }),
        );
        expect(view.queryByRole('dialog')).toBeNull();
        expect(view.getByText(puzzleCatalogImages[1].title)).toBeTruthy();
    });

    it('uses hidden random preset dimensions for the public create preview', async () => {
        const randomIndex = 1;
        const randomImage = puzzleCatalogImages[randomIndex];
        vi.spyOn(Math, 'random').mockReturnValue(randomValueForCatalogIndex(randomIndex));
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        openAdvancedCreate(view, 'public');
        fireEvent.click(view.getByLabelText('Tabs'));

        expect(view.getByLabelText('Image source')).toHaveProperty('value', 'random-catalog');
        expect(previewSvgSize(view.container)).toEqual(expectedCatalogPreviewSize(randomIndex));
        expect(view.queryByText(randomImage.title)).toBeNull();
    });

    it('updates public create preview dimensions when the selected preset changes', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        openAdvancedCreate(view, 'public');
        fireEvent.change(view.getByLabelText('Image source'), {target: {value: 'catalog'}});
        fireEvent.click(view.getByLabelText('Tabs'));
        expect(previewSvgSize(view.container)).toEqual(expectedCatalogPreviewSize(0));

        fireEvent.click(
            view.getByRole('button', {
                name: new RegExp(escapeRegExp(puzzleCatalogImages[0].title)),
            }),
        );
        const dialog = view.getByRole('dialog', {name: 'Choose preset'});
        fireEvent.click(
            within(dialog).getByRole('button', {
                name: new RegExp(escapeRegExp(puzzleCatalogImages[1].title)),
            }),
        );

        expect(view.queryByRole('dialog')).toBeNull();
        expect(previewSvgSize(view.container)).toEqual(expectedCatalogPreviewSize(1));
    });

    it('preserves public stock image source when toggling to private', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        openAdvancedCreate(view, 'public');
        fireEvent.change(view.getByLabelText('Image source'), {target: {value: 'stock'}});
        fireEvent.click(view.getByLabelText('Private'));

        expect(view.getByRole('heading', {name: 'Create Private Game'})).toBeTruthy();
        expect(view.getByLabelText('Image source')).toHaveProperty('value', 'stock');
    });

    it('confirms before switching private uploaded images to public', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);
        const oversized = new File([new Uint8Array(maxJigsawUploadBytes + 1)], 'huge.png', {
            type: 'image/png',
        });

        openAdvancedCreate(view, 'private');
        const fileInput = view.container.querySelector('input[type="file"]');
        expect(fileInput).toBeTruthy();
        fireEvent.change(fileInput!, {target: {files: [oversized]}});
        expect(view.getByText('Choose an image smaller than 20 MB.')).toBeTruthy();

        fireEvent.click(view.getByLabelText('Public'));
        const dialog = view.getByRole('dialog', {name: 'Switch to public game?'});
        expect(dialog).toBeTruthy();
        fireEvent.click(within(dialog).getByRole('button', {name: 'Cancel'}));
        expect(view.getByRole('heading', {name: 'Create Private Game'})).toBeTruthy();
        expect(view.container.querySelector('input[type="file"]')).toBeTruthy();

        fireEvent.click(view.getByLabelText('Public'));
        fireEvent.click(view.getByRole('button', {name: 'Switch to public'}));

        expect(view.getByRole('heading', {name: 'Create Public Game'})).toBeTruthy();
        expect(view.getByLabelText('Image source')).toHaveProperty('value', 'random-catalog');
        expect(view.container.querySelector('input[type="file"]')).toBeNull();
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
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        openAdvancedCreate(view, 'private');
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));
        expect(await view.findByTestId('jigsaw-viewport')).toBeTruthy();
        const [summary] = await listSavedPrivateJigsawGames();
        expect(summary).toBeTruthy();
        const before = await loadPrivateJigsawGameSession(summary!.gameId);
        const beforeUpdates = before?.history.updates.length ?? 0;

        await waitFor(() =>
            expect(view.getByRole('button', {name: 'Clue'})).toHaveProperty('disabled', false),
        );
        fireEvent.click(view.getByRole('button', {name: 'Clue'}));

        await waitFor(async () => {
            const after = await loadPrivateJigsawGameSession(summary!.gameId);
            expect(after?.history.updates.length).toBeGreaterThan(beforeUpdates);
        });
    });

    it('deletes an inactive saved game from home', async () => {
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
                gameId: 'game-delete-ui',
                now: '2026-07-04T12:00:00.000Z',
            }),
        );
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);
        expect(await view.findByRole('heading', {name: 'Puzzles With Strangers'})).toBeTruthy();
        expect(await view.findByText('100 piece Voronoi puzzle')).toBeTruthy();

        fireEvent.click(view.getByRole('button', {name: 'Delete'}));

        expect(await view.findByText('No inactive saved games yet.')).toBeTruthy();
        expect(await listSavedPrivateJigsawGames()).toEqual([]);
    });

    it('starts on home when local games exist and there is no invite', async () => {
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
                gameId: 'game-startup',
                now: '2026-07-04T12:00:00.000Z',
            }),
        );

        const view = render(<JigsawStrangersApp initialUrl="https://example.test/" />);

        expect(await view.findByRole('heading', {name: 'Puzzles With Strangers'})).toBeTruthy();
        expect(await view.findByText('100 piece Voronoi puzzle')).toBeTruthy();
    });

    it('keeps a valid invite in joining even when saved games exist', async () => {
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
                gameId: 'game-startup',
                now: '2026-07-04T12:00:00.000Z',
            }),
        );

        const view = render(
            <JigsawStrangersApp initialUrl="https://example.test/?game=game-1&peer=peer-1" />,
        );

        expect(view.getByRole('heading', {name: 'Joining Game'})).toBeTruthy();
        await waitFor(() =>
            expect(view.queryByRole('heading', {name: 'Puzzles With Strangers'})).toBeNull(),
        );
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
            <JigsawStrangersApp initialUrl="https://example.test/?game=game-self-invite&peer=peer-self" />,
        );

        expect((await view.findByRole('alert')).textContent).toContain(
            'This invite points at this browser session.',
        );
        expect(view.queryByTestId('jigsaw-viewport')).toBeNull();
    });
});

function publicLobbyGame(
    gameId: string,
    overrides: {
        activePeerCount?: number;
        completionPercent?: number;
        metadata?: Partial<Record<string, string>>;
    } = {},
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
        completionPercent: overrides.completionPercent ?? 0,
        metadata: {
            pieces: '60',
            board: 'Voronoi',
            surface: 'Plane',
            tabs: 'Off',
            ...overrides.metadata,
        },
    };
}

function openNewGameModal(view: ReturnType<typeof render>) {
    fireEvent.click(view.getByRole('button', {name: 'Create new game'}));
    return view.getByRole('dialog', {name: 'Create New Game'});
}

function openAdvancedCreate(view: ReturnType<typeof render>, visibility: 'private' | 'public') {
    const dialog = openNewGameModal(view);
    fireEvent.click(within(dialog).getByLabelText(visibility === 'private' ? 'Private' : 'Public'));
    fireEvent.click(within(dialog).getByRole('button', {name: 'Advanced board creation'}));
}

function publicLobbyClientFixture(overrides: Partial<PublicLobbyClient> = {}): PublicLobbyClient {
    return {
        listKinds: async () => [],
        listGames: async () => [],
        createGame: async () => {
            throw new Error('unused');
        },
        joinGame: async () => ({
            game: publicLobbyGame('public-game-one', {activePeerCount: 1}),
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
        reportGameCompletion: async () => {
            throw new Error('unused');
        },
        ...overrides,
    };
}

function installPersistedFetchFixture({
    loginError,
    logoutError,
    sessionFailures = 0,
}: {
    loginError?: string;
    logoutError?: string;
    sessionFailures?: number;
} = {}) {
    let isLoggedIn = false;
    let remainingSessionFailures = sessionFailures;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = new URL(
            typeof input === 'string' ? input : input instanceof URL ? input : input.url,
        );
        if (url.pathname === '/api/auth/session') {
            if (remainingSessionFailures > 0) {
                remainingSessionFailures -= 1;
                return persistedJsonResponse({error: 'Persisted service unavailable.'}, 503);
            }
            return persistedJsonResponse({
                user: isLoggedIn ? {id: 'owner-ada', username: 'Ada'} : null,
            });
        }
        if (url.pathname === '/api/auth/login' && init?.method === 'POST') {
            if (loginError) return persistedJsonResponse({error: loginError}, 401);
            isLoggedIn = true;
            return persistedJsonResponse({
                user: {id: 'owner-ada', username: 'Ada'},
                expiresAt: '2030-01-01T00:00:00.000Z',
            });
        }
        if (url.pathname === '/api/auth/logout' && init?.method === 'POST') {
            if (logoutError) return persistedJsonResponse({error: logoutError}, 503);
            isLoggedIn = false;
            return persistedJsonResponse({});
        }
        if (url.pathname === '/api/persisted-games') {
            return persistedJsonResponse({games: [], limit: 5, remaining: 5});
        }
        throw new Error(`Unexpected persisted request: ${init?.method ?? 'GET'} ${url.pathname}`);
    });
    return {loggedIn: () => isLoggedIn};
}

function persistedJsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {'content-type': 'application/json'},
    });
}

function randomValueForCatalogIndex(index: number) {
    return (index + 0.1) / puzzleCatalogImages.length;
}

function expectedCatalogPreviewSize(index: number) {
    const image = puzzleCatalogImages[index] ?? puzzleCatalogImages[0];
    const options = boardOptionsForCatalogImage(image, {
        ...defaultVoronoiJigsawBoardOptions(),
        tabs: false,
    });
    return options.imageSize;
}

function previewSvgSize(container: HTMLElement) {
    const svg = container.querySelector('.documentJigsawPreview svg');
    expect(svg).toBeTruthy();
    return {
        width: Number(svg?.getAttribute('width')),
        height: Number(svg?.getAttribute('height')),
    };
}

function imageSourceOptions(input: HTMLElement) {
    return Array.from((input as HTMLSelectElement).options).map((option) => option.value);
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

function escapeRegExp(input: string) {
    return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
