import '../../../../../src/react/test-dom';

import {cleanup, fireEvent, render, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {CrdtDocument} from 'umkehr/crdt';
import {createExternalStore} from '../../lib/store';
import {createPrivateJigsawGameSession, defaultPrivateJigsawGameSettings} from './privateGame';
import {
    createMemoryPrivateJigsawMeshPersistenceDriver,
    loadPrivateJigsawMeshMetadata,
    resetPrivateJigsawMeshPersistenceForTests,
    setPrivateJigsawMeshPersistenceDriverForTests,
} from './meshPersistence';
import {JigsawStrangersPlaying} from './JigsawStrangersPlaying';
import {installFakeIndexedDb} from './testIndexedDb';
import type {JigsawState} from '../jigsaw/model';

installFakeIndexedDb();

const peerMock = vi.hoisted(() => ({
    calls: [] as Array<Record<string, unknown>>,
    localPeerId: null as string | null,
    state: {kind: 'initializing'} as
        | {kind: 'initializing'}
        | {kind: 'ready'; peerId: string}
        | {kind: 'error'; message: string},
    setSnapshotDocument: vi.fn(),
}));

vi.mock('../jigsaw/JigsawBoard', () => ({
    createInitialJigsawBoardLocalLayout: () => ({}),
    reshuffleJigsawBoardLocalLayout: (current: unknown) => current,
    JigsawBoard: () => <div data-testid="jigsaw-viewport" />,
}));

vi.mock('../../lib/peerjs/usePeerJsMeshSync', () => ({
    usePeerJsMeshSync(options: Record<string, unknown>) {
        peerMock.calls.push(options);
        return {
            transport: {
                subscribe: () => () => {},
                send: () => {},
                publishEphemeral: () => {},
                subscribeEphemeral: () => () => {},
            },
            stateStore: createExternalStore(peerMock.state),
            connectionsStore: createExternalStore([]),
            snapshotStore: createExternalStore<CrdtDocument<JigsawState> | null>(null),
            localPeerIdStore: createExternalStore(peerMock.localPeerId),
            knownPeersStore: createExternalStore([]),
            connect: vi.fn(),
            destroy: vi.fn(),
            setSnapshotDocument: peerMock.setSnapshotDocument,
        };
    },
}));

beforeEach(async () => {
    peerMock.calls = [];
    peerMock.localPeerId = null;
    peerMock.state = {kind: 'initializing'};
    peerMock.setSnapshotDocument.mockClear();
    await resetPrivateJigsawMeshPersistenceForTests();
    setPrivateJigsawMeshPersistenceDriverForTests(createMemoryPrivateJigsawMeshPersistenceDriver());
});

afterEach(async () => {
    cleanup();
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

    it('keeps the board mounted when mesh reports a non-blocking connection error', () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
            gameId: 'game-mesh-error',
            now: '2026-07-05T12:00:00.000Z',
        });
        peerMock.localPeerId = 'peer-current';
        peerMock.state = {kind: 'error', message: 'PeerJS signaling unavailable'};

        const view = render(<JigsawStrangersPlaying session={session} source="created" setRoute={() => {}} />);

        expect(view.getByRole('alert').textContent).toBe('PeerJS signaling unavailable');
        expect(view.getByTestId('jigsaw-viewport')).toBeTruthy();
        expect(view.getByRole('button', {name: 'Copy invite'})).toHaveProperty('disabled', false);
    });
});
