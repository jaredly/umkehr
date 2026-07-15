import '@umkehr/integration-tests/test-dom';

import {cleanup, fireEvent, render, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {CrdtDocument} from '@umkehr/crdt';
import {createExternalStore} from '@umkehr/crdt-app';
import {createPrivateJigsawGameSession, createPublicJigsawGameSession, defaultPrivateJigsawGameSettings} from './privateGame';
import {setPublicLobbyClientForTests} from './publicLobbyClientForApp';
import {
    createMemoryPrivateJigsawMeshPersistenceDriver,
    loadPrivateJigsawMeshMetadata,
    resetPrivateJigsawMeshPersistenceForTests,
    savePrivateJigsawMeshMetadata,
    setPrivateJigsawMeshPersistenceDriverForTests,
} from './meshPersistence';
import {JigsawStrangersPlaying} from './JigsawStrangersPlaying';
import {installFakeIndexedDb} from './testIndexedDb';
import type {JigsawState} from '@umkehr/react-jigsaw-app';
import {setPeerSelfTestForTests} from '@umkehr/peerjs';

installFakeIndexedDb();

const peerMock = vi.hoisted(() => ({
    calls: [] as Array<Record<string, unknown>>,
    localPeerId: null as string | null,
    state: {kind: 'initializing'} as
        | {kind: 'initializing'}
        | {kind: 'ready'; peerId: string}
        | {kind: 'error'; message: string},
    setSnapshotDocument: vi.fn(),
    consumeSnapshotDocument: vi.fn(),
    publishEphemeral: vi.fn(),
    connections: [] as Array<{peerId: string; actor?: string; open: boolean; queuedOutgoing: number; gotSnapshot: boolean}>,
    knownPeers: [] as Array<{peerId: string; actor: string}>,
}));

vi.mock('@umkehr/react-jigsaw-app', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@umkehr/react-jigsaw-app')>()),
    createInitialJigsawBoardLocalLayout: () => ({}),
    createInitialJigsawSubBoardLocalState: () => ({openIds: [], dimensions: {}, viewports: {}, frames: {}}),
    saveJigsawSubBoardLocalState: () => {},
    reshuffleJigsawBoardLocalLayout: (current: unknown) => current,
    JigsawBoard: (props: {
        overlay?: (context: {
            boardToViewport(point: {x: number; y: number}): {x: number; y: number};
            subBoardToViewport(subBoardId: string, point: {x: number; y: number}): {x: number; y: number} | null;
            viewportSize: {width: number; height: number};
        }) => JSX.Element;
        onPieceMoved?(event: {
            piece: number;
            boardX: number;
            boardY: number;
            viewportX: number;
            viewportY: number;
            subBoardId?: string;
        }): void;
        onStatsChange?(stats: {
            title: string;
            solvedConnections: number;
            totalConnections: number;
            tileCount: number;
            componentCount: number;
            completionRatio: number;
            completed: boolean;
            hasClue: boolean;
            contribution?: {
                localCreatedConnections: number;
                totalCreatedConnections: number;
                actorCount: number;
            };
        }): void;
    }) => (
        <div data-testid="jigsaw-viewport">
            <button
                type="button"
                onClick={() =>
                    props.onStatsChange?.({
                        title: 'Mock puzzle',
                        solvedConnections: 11,
                        totalConnections: 17,
                        tileCount: 12,
                        componentCount: 1,
                        completionRatio: 1,
                        completed: true,
                        hasClue: false,
                        contribution: {
                            localCreatedConnections: 3,
                            totalCreatedConnections: 9,
                            actorCount: 2,
                        },
                    })
                }
            >
                Mock complete
            </button>
            <button
                type="button"
                onClick={() =>
                    props.onStatsChange?.({
                        title: 'Mock puzzle',
                        solvedConnections: 10,
                        totalConnections: 17,
                        tileCount: 12,
                        componentCount: 3,
                        completionRatio: 10 / 12,
                        completed: false,
                        hasClue: true,
                    })
                }
            >
                Mock incomplete
            </button>
            <button
                type="button"
                onClick={() =>
                    props.onPieceMoved?.({
                        piece: 2,
                        boardX: 20,
                        boardY: 30,
                        viewportX: 120,
                        viewportY: 130,
                    })
                }
            >
                Mock move piece
            </button>
            <button
                type="button"
                onClick={() =>
                    props.onPieceMoved?.({
                        piece: 3,
                        boardX: 40,
                        boardY: 50,
                        viewportX: 180,
                        viewportY: 190,
                        subBoardId: 'sub-board-1',
                    })
                }
            >
                Mock move sub-board piece
            </button>
            {props.overlay?.({
                boardToViewport: (point) => point,
                subBoardToViewport: (_subBoardId, point) => ({x: point.x + 10, y: point.y + 20}),
                viewportSize: {width: 400, height: 300},
            })}
        </div>
    ),
}));

vi.mock('@umkehr/react-crdt-architecture-peerjs-mesh', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@umkehr/react-crdt-architecture-peerjs-mesh')>()),
    usePeerJsMeshSync(options: Record<string, unknown>) {
        peerMock.calls.push(options);
        return {
            transport: {
                subscribe: () => () => {},
                send: () => {},
                publishEphemeral: peerMock.publishEphemeral,
                subscribeEphemeral: () => () => {},
            },
            stateStore: createExternalStore(peerMock.state),
            connectionsStore: createExternalStore(peerMock.connections),
            snapshotStore: createExternalStore<CrdtDocument<JigsawState> | null>(null),
            localPeerIdStore: createExternalStore(peerMock.localPeerId),
            knownPeersStore: createExternalStore(peerMock.knownPeers),
            connect: vi.fn(),
            destroy: vi.fn(),
            setSnapshotDocument: peerMock.setSnapshotDocument,
            consumeSnapshotDocument: peerMock.consumeSnapshotDocument,
        };
    },
}));

beforeEach(async () => {
    peerMock.calls = [];
    peerMock.localPeerId = null;
    peerMock.state = {kind: 'initializing'};
    peerMock.setSnapshotDocument.mockClear();
    peerMock.consumeSnapshotDocument.mockClear();
    peerMock.publishEphemeral.mockClear();
    peerMock.connections = [];
    peerMock.knownPeers = [];
    setPeerSelfTestForTests(null);
    await resetPrivateJigsawMeshPersistenceForTests();
    setPrivateJigsawMeshPersistenceDriverForTests(createMemoryPrivateJigsawMeshPersistenceDriver());
    setPublicLobbyClientForTests(null);
});

afterEach(async () => {
    cleanup();
    setPublicLobbyClientForTests(null);
    setPeerSelfTestForTests(null);
    await resetPrivateJigsawMeshPersistenceForTests();
    vi.restoreAllMocks();
});

describe('JigsawStrangersPlaying host flow', () => {
    it('persists created mesh metadata and disables invite copy until PeerJS is ready', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-created-host',
            now: '2026-07-05T12:00:00.000Z',
        });

        const view = render(<JigsawStrangersPlaying session={session} source="created" setRoute={() => {}} />);

        expect(view.getByRole('button', {name: 'Copy invite'})).toHaveProperty('disabled', true);
        expect(view.getByTitle('Invite will be ready after PeerJS connects.')).toBeTruthy();
        await waitFor(async () => {
            expect((await loadPrivateJigsawMeshMetadata('game-created-host'))?.localActor).toBeTruthy();
        });
    });

    it('toggles the jigsaw header menu and keeps header actions reachable', () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-header-menu',
            now: '2026-07-05T12:00:00.000Z',
        });
        peerMock.localPeerId = 'peer-current';
        peerMock.state = {kind: 'ready', peerId: 'peer-current'};

        const view = render(<JigsawStrangersPlaying session={session} source="created" setRoute={() => {}} />);
        const menuButton = view.getByRole('button', {name: 'Jigsaw menu'});
        const menuId = menuButton.getAttribute('aria-controls');
        expect(menuId).toBeTruthy();
        const menu = view.container.ownerDocument.getElementById(menuId!);
        expect(menu).toBeTruthy();
        expect(menuButton.getAttribute('aria-expanded')).toBe('false');
        expect(menu?.classList.contains('open')).toBe(false);

        fireEvent.click(menuButton);

        expect(menuButton.getAttribute('aria-expanded')).toBe('true');
        expect(menu?.classList.contains('open')).toBe(true);
        expect(view.getByRole('button', {name: 'Copy invite'})).toHaveProperty('disabled', false);
        fireEvent.click(view.getByRole('button', {name: 'Mock incomplete'}));
        expect(view.getByText('83% complete')).toBeTruthy();
        expect(view.getByText('Invite ready')).toBeTruthy();
    });

    it('enables invite copy with the current local peer id and exposes a fallback URL on clipboard failure', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-copy-host',
            now: '2026-07-05T12:00:00.000Z',
        });
        peerMock.localPeerId = 'peer-current';
        peerMock.state = {kind: 'ready', peerId: 'peer-current'};
        const writeText = vi.fn().mockRejectedValue(new Error('denied'));
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: {writeText},
        });

        const view = render(<JigsawStrangersPlaying session={session} source="created" setRoute={() => {}} />);
        const copy = view.getByRole('button', {name: 'Copy invite'});

        expect(copy).toHaveProperty('disabled', false);
        expect(copy.getAttribute('title')).toContain('game=game-copy-host');
        expect(copy.getAttribute('title')).toContain('peer=peer-current');
        fireEvent.click(copy);

        expect(await view.findByText(/Copy failed:/)).toBeTruthy();
        expect(writeText).toHaveBeenCalledWith(
            expect.stringContaining('peer=peer-current'),
        );
    });

    it('disables invite copy as a red blocked action when the PeerJS self-test fails', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-copy-blocked',
            now: '2026-07-05T12:00:00.000Z',
        });
        peerMock.localPeerId = 'peer-current';
        peerMock.state = {kind: 'ready', peerId: 'peer-current'};
        setPeerSelfTestForTests({
            kind: 'failed',
            message: 'PeerJS test gathered ICE candidates, but ICE never started connectivity checks.',
            details: {
                step: 'connecting',
                elapsedMs: 450,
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

        const view = render(<JigsawStrangersPlaying session={session} source="created" setRoute={() => {}} />);
        const copy = view.getByRole('button', {name: 'Copy invite'});

        await waitFor(() => {
            expect(copy).toHaveProperty('disabled', true);
        });
        expect(copy.classList.contains('jigsawStrangersInviteBlocked')).toBe(true);
        expect(copy.getAttribute('title')).toContain('mDNS WebRTC candidates');
        expect(view.getByRole('alert').textContent).toBe('1 error');
        expect(view.getByRole('alert').getAttribute('aria-label')).toContain('Peer-to-peer unavailable');
    });

    it('keeps the board mounted when mesh reports a non-blocking connection error', () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-mesh-error',
            now: '2026-07-05T12:00:00.000Z',
        });
        peerMock.localPeerId = 'peer-current';
        peerMock.state = {kind: 'error', message: 'PeerJS signaling unavailable'};

        const view = render(<JigsawStrangersPlaying session={session} source="created" setRoute={() => {}} />);

        expect(view.getByRole('alert').textContent).toBe('1 error');
        expect(view.getByRole('alert').getAttribute('aria-label')).toContain('PeerJS signaling unavailable');
        expect(view.getByText('PeerJS signaling unavailable')).toBeTruthy();
        expect(view.getByTestId('jigsaw-viewport')).toBeTruthy();
        expect(view.getByRole('button', {name: 'Copy invite'})).toHaveProperty('disabled', false);
    });

    it('summarizes multiple header errors and exposes their details', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-multiple-header-errors',
            now: '2026-07-05T12:00:00.000Z',
        });
        peerMock.localPeerId = 'peer-current';
        peerMock.state = {kind: 'error', message: 'PeerJS signaling unavailable'};
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: {writeText: vi.fn().mockRejectedValue(new Error('denied'))},
        });

        const view = render(<JigsawStrangersPlaying session={session} source="created" setRoute={() => {}} />);
        fireEvent.click(view.getByRole('button', {name: 'Copy invite'}));

        await waitFor(() => {
            expect(view.getByRole('alert').textContent).toBe('2 errors');
        });
        expect(view.getByText('PeerJS signaling unavailable')).toBeTruthy();
        expect(await view.findByText(/Copy failed:/)).toBeTruthy();
    });

    it('opens chat, sends a plain-text social message, and keeps the local message visible', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-chat',
            now: '2026-07-05T12:00:00.000Z',
        });
        peerMock.localPeerId = 'peer-current';
        peerMock.state = {kind: 'ready', peerId: 'peer-current'};

        const view = render(<JigsawStrangersPlaying session={session} source="created" setRoute={() => {}} />);
        fireEvent.click(view.getByRole('button', {name: 'Chat'}));
        fireEvent.change(view.getByLabelText('Chat message'), {target: {value: 'hello social'}});
        fireEvent.click(view.getByRole('button', {name: 'Send'}));

        expect(await view.findByText('hello social')).toBeTruthy();
        expect(peerMock.publishEphemeral).toHaveBeenCalledWith([
            expect.objectContaining({
                kind: 'jigsaw-strangers:social',
                data: expect.objectContaining({
                    type: 'jigsaw-strangers:social',
                    message: expect.objectContaining({kind: 'chat', text: 'hello social'}),
                }),
            }),
        ]);
    });

    it('publishes cursor presence only after completed piece moves', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-cursor-move',
            now: '2026-07-05T12:00:00.000Z',
        });
        peerMock.localPeerId = 'peer-current';
        peerMock.state = {kind: 'ready', peerId: 'peer-current'};

        const view = render(<JigsawStrangersPlaying session={session} source="created" setRoute={() => {}} />);

        await waitFor(() => {
            expect(peerMock.publishEphemeral).toHaveBeenCalled();
        });
        peerMock.publishEphemeral.mockClear();

        fireEvent.pointerMove(view.getByTestId('jigsaw-viewport'));

        expect(peerMock.publishEphemeral).not.toHaveBeenCalled();

        const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
        fireEvent.click(view.getByRole('button', {name: 'Mock move piece'}));

        expect(peerMock.publishEphemeral).toHaveBeenCalledWith([
            expect.objectContaining({
                kind: 'jigsaw-strangers:social',
                data: expect.objectContaining({
                    message: expect.objectContaining({
                        kind: 'cursor',
                        boardX: 20,
                        boardY: 30,
                        viewportX: 120,
                        viewportY: 130,
                        dragging: false,
                    }),
                }),
            }),
        ]);

        peerMock.publishEphemeral.mockClear();
        nowSpy.mockReturnValue(1_000_100);
        fireEvent.click(view.getByRole('button', {name: 'Mock move sub-board piece'}));

        expect(peerMock.publishEphemeral).toHaveBeenCalledWith([
            expect.objectContaining({
                data: expect.objectContaining({
                    message: expect.objectContaining({
                        kind: 'cursor',
                        boardX: 40,
                        boardY: 50,
                        subBoardId: 'sub-board-1',
                        dragging: false,
                    }),
                }),
            }),
        ]);
    });

    it('edits the local presence name', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-presence',
            now: '2026-07-05T12:00:00.000Z',
        });
        peerMock.localPeerId = 'peer-current';
        peerMock.state = {kind: 'ready', peerId: 'peer-current'};

        const view = render(<JigsawStrangersPlaying session={session} source="created" setRoute={() => {}} />);
        fireEvent.click(view.getByRole('button', {name: 'Players 1'}));
        fireEvent.change(view.getByLabelText('Your name'), {target: {value: 'Ada'}});

        expect(await view.findByDisplayValue('Ada')).toBeTruthy();
        expect(peerMock.publishEphemeral).toHaveBeenCalledWith([
            expect.objectContaining({
                data: expect.objectContaining({
                    message: expect.objectContaining({kind: 'profile', name: 'Ada'}),
                }),
            }),
        ]);
    });

    it('continues as an invite-only game when public lobby create fails', async () => {
        const session = createPublicJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'public-create-failure',
            now: '2026-07-05T12:00:00.000Z',
            publicLobby: {
                kind: 'jigsaw',
                metadata: {
                    pieces: '120',
                    board: 'Voronoi',
                    surface: 'Plane',
                    tabs: 'Off',
                },
            },
        });
        peerMock.localPeerId = 'peer-current';
        peerMock.state = {kind: 'ready', peerId: 'peer-current'};
        setPublicLobbyClientForTests({
            listKinds: async () => [],
            listGames: async () => [],
            createGame: async () => {
                throw new Error('Lobby offline');
            },
            joinGame: async () => {
                throw new Error('unused');
            },
            resumeGame: async () => {
                throw new Error('unused');
            },
            upsertPeer: async () => ({peer: {peerId: 'peer-current', firstSeenAt: '', lastSeenAt: ''}}),
            reportGameCompletion: async () => completionReportResponse(false),
        });

        const view = render(<JigsawStrangersPlaying session={session} source="created-public" setRoute={() => {}} />);

        expect(await view.findByRole('heading', {name: 'Setting Up Public Game'})).toBeTruthy();
        expect((await view.findByRole('alert')).textContent).toBe('Lobby offline');
        fireEvent.click(view.getByRole('button', {name: 'Continue unlisted'}));

        expect(await view.findByTestId('jigsaw-viewport')).toBeTruthy();
        expect(view.getByRole('button', {name: 'Copy invite'})).toHaveProperty('disabled', false);
        expect(view.getByText(/Public lobby setup failed: Lobby offline/)).toBeTruthy();
    });

    it('reports public progress buckets for created public games', async () => {
        const session = createPublicJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'public-completion-created',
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
        peerMock.localPeerId = 'peer-current';
        peerMock.state = {kind: 'ready', peerId: 'peer-current'};
        const upsertPeer = vi.fn(async () => ({peer: {peerId: 'peer-current', firstSeenAt: '', lastSeenAt: ''}}));
        setPublicLobbyClientForTests({
            listKinds: async () => [],
            listGames: async () => [],
            createGame: async () => ({
                game: completionLobbyGame('public-completion-created'),
                admissionToken: 'token-create',
            }),
            joinGame: async () => {
                throw new Error('unused');
            },
            resumeGame: async () => {
                throw new Error('unused');
            },
            upsertPeer,
            reportGameCompletion: async () => {
                throw new Error('unused');
            },
        });

        const view = render(<JigsawStrangersPlaying session={session} source="created-public" setRoute={() => {}} />);

        expect(await view.findByTestId('jigsaw-viewport')).toBeTruthy();
        fireEvent.click(view.getByRole('button', {name: 'Mock complete'}));
        expect(await view.findByText('100% complete')).toBeTruthy();
        expect(view.getByText('You: 3/9 joins')).toBeTruthy();
        await waitFor(() => {
            expect(upsertPeer).toHaveBeenCalledWith('public-completion-created', {
                peerId: 'peer-current',
                actor: expect.any(String),
                admissionToken: 'token-create',
                completed: true,
                completionPercent: 100,
            });
        });

        const completeCallCount = upsertPeer.mock.calls.length;
        fireEvent.click(view.getByRole('button', {name: 'Mock complete'}));
        expect(upsertPeer).toHaveBeenCalledTimes(completeCallCount);

        fireEvent.click(view.getByRole('button', {name: 'Mock incomplete'}));
        expect(await view.findByText('83% complete')).toBeTruthy();
        expect(view.queryByText('You: 3/9 joins')).toBeNull();
        await waitFor(() => {
            expect(upsertPeer).toHaveBeenLastCalledWith('public-completion-created', {
                peerId: 'peer-current',
                actor: expect.any(String),
                admissionToken: 'token-create',
                completed: false,
                completionPercent: 80,
            });
        });
        const incompleteCallCount = upsertPeer.mock.calls.length;
        fireEvent.click(view.getByRole('button', {name: 'Mock incomplete'}));
        expect(upsertPeer).toHaveBeenCalledTimes(incompleteCallCount);
    });

    it('does not report private progress', () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'private-completion',
            now: '2026-07-05T12:00:00.000Z',
        });
        const upsertPeer = vi.fn(async () => ({peer: {peerId: 'peer-current', firstSeenAt: '', lastSeenAt: ''}}));
        setPublicLobbyClientForTests({
            listKinds: async () => [],
            listGames: async () => [],
            createGame: async () => {
                throw new Error('unused');
            },
            joinGame: async () => {
                throw new Error('unused');
            },
            resumeGame: async () => {
                throw new Error('unused');
            },
            upsertPeer,
            reportGameCompletion: async () => {
                throw new Error('unused');
            },
        });

        const view = render(<JigsawStrangersPlaying session={session} source="created" setRoute={() => {}} />);
        fireEvent.click(view.getByRole('button', {name: 'Mock complete'}));

        expect(upsertPeer).not.toHaveBeenCalled();
    });

    it('uses public lobby resume peers for saved public games', async () => {
        const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
        const session = createPublicJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'public-resume-game',
            now: new Date(Date.now() - 60_000).toISOString(),
            publicCreatedAt: new Date(Date.now() - 60_000).toISOString(),
            publicExpiresAt: expiresAt,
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
        peerMock.localPeerId = 'peer-current';
        peerMock.state = {kind: 'ready', peerId: 'peer-current'};
        const resumeGame = vi.fn(async () => ({
            game: {
                gameId: 'public-resume-game',
                kind: 'jigsaw',
                kindTitle: 'Jigsaw Strangers',
                joinUrl: 'https://jigsaws.example/join?game=public-resume-game',
                createdAt: session.publicCreatedAt!,
                expiresAt,
                activePeerCount: 2,
                maxPlayers: 10,
                completionPercent: 0,
                metadata: {
                    pieces: '12',
                    board: 'Voronoi',
                    surface: 'Plane',
                    tabs: 'Off',
                },
            },
            admissionToken: 'token-resume',
            peer: {
                peerId: 'peer-current',
                actor: 'actor-current',
                firstSeenAt: session.publicCreatedAt!,
                lastSeenAt: session.publicCreatedAt!,
            },
            bootstrapPeers: [
                {
                    peerId: 'peer-lobby',
                    actor: 'actor-lobby',
                    firstSeenAt: session.publicCreatedAt!,
                    lastSeenAt: session.publicCreatedAt!,
                },
            ],
        }));
        setPublicLobbyClientForTests({
            listKinds: async () => [],
            listGames: async () => [],
            createGame: async () => {
                throw new Error('unused');
            },
            joinGame: async () => {
                throw new Error('unused');
            },
            resumeGame,
            upsertPeer: async () => ({peer: {peerId: 'peer-current', firstSeenAt: '', lastSeenAt: ''}}),
            reportGameCompletion: async () => completionReportResponse(false),
        });
        await savePrivateJigsawMeshMetadata({
            gameId: 'public-resume-game',
            localActor: 'actor-current',
            knownPeers: [],
            publicLobbyAdmissionToken: 'token-resume',
            updatedAt: new Date().toISOString(),
        });

        const view = render(<JigsawStrangersPlaying session={session} source="resumed-public" setRoute={() => {}} />);

        expect(await view.findByTestId('jigsaw-viewport')).toBeTruthy();
        await waitFor(() => {
            expect(resumeGame).toHaveBeenCalledWith('public-resume-game', {
                peerId: 'peer-current',
                actor: expect.any(String),
                admissionToken: 'token-resume',
            });
        });
        await waitFor(() => {
            expect(peerMock.calls.at(-1)?.bootstrapPeers).toEqual([
                {peerId: 'peer-lobby', actor: 'actor-lobby'},
            ]);
        });
        await waitFor(async () => {
            expect((await loadPrivateJigsawMeshMetadata('public-resume-game'))?.knownPeers).toEqual([
                expect.objectContaining({peerId: 'peer-lobby', actor: 'actor-lobby'}),
            ]);
        });
        expect(await view.findAllByText('Rejoined public lobby')).toHaveLength(2);
    });

    it('opens a saved public game when public lobby resume fails', async () => {
        const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
        const session = createPublicJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'public-resume-fallback',
            now: new Date(Date.now() - 60_000).toISOString(),
            publicCreatedAt: new Date(Date.now() - 60_000).toISOString(),
            publicExpiresAt: expiresAt,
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
        peerMock.localPeerId = 'peer-current';
        peerMock.state = {kind: 'ready', peerId: 'peer-current'};
        const resumeGame = vi.fn(async () => {
            throw new Error('Lobby offline');
        });
        setPublicLobbyClientForTests({
            listKinds: async () => [],
            listGames: async () => [],
            createGame: async () => {
                throw new Error('unused');
            },
            joinGame: async () => {
                throw new Error('unused');
            },
            resumeGame,
            upsertPeer: async () => ({peer: {peerId: 'peer-current', firstSeenAt: '', lastSeenAt: ''}}),
            reportGameCompletion: async () => completionReportResponse(false),
        });
        await savePrivateJigsawMeshMetadata({
            gameId: 'public-resume-fallback',
            localActor: 'actor-current',
            knownPeers: [],
            publicLobbyAdmissionToken: 'token-resume-fallback',
            updatedAt: new Date().toISOString(),
        });

        const view = render(<JigsawStrangersPlaying session={session} source="resumed-public" setRoute={() => {}} />);

        expect(await view.findByTestId('jigsaw-viewport')).toBeTruthy();
        await waitFor(() => expect(resumeGame).toHaveBeenCalled());
        expect(view.queryByRole('alert')).toBeNull();
    });
});

function completionLobbyGame(gameId: string) {
    return {
        gameId,
        kind: 'jigsaw',
        kindTitle: 'Jigsaw Strangers',
        joinUrl: `https://jigsaws.example/join?game=${gameId}`,
        createdAt: '2026-07-05T12:00:00.000Z',
        expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        activePeerCount: 2,
        maxPlayers: 10,
        completionPercent: 0,
        metadata: {
            pieces: '12',
            board: 'Voronoi',
            surface: 'Plane',
            tabs: 'Off',
        },
    };
}

function completionReportResponse(completed: boolean, archived = false) {
    return {
        game: completionLobbyGame('completion-game'),
        completed,
        activePeerCount: 2,
        completedPeerCount: completed ? 1 : 0,
        requiredCompletedPeerCount: 2,
        archived,
    };
}
