import '@umkehr/integration-tests/test-dom';

import {createInitialCrdtHistory} from '@umkehr/crdt-app';
import {hlc} from '@umkehr/crdt';
import {cleanup, fireEvent, render, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {authenticatedNotesApp} from '../app/authenticatedNotes';
import {NoteEditor} from './NoteEditor';
import type {LocalDocumentRecord} from './replicaDocuments';

const mocks = vi.hoisted(() => ({
    controllerForDocument: vi.fn(),
    recordFromEntry: vi.fn(),
    applyUpdates: vi.fn(),
    whenDurable: vi.fn().mockResolvedValue(undefined),
    subscribe: vi.fn(() => () => {}),
    getSnapshot: vi.fn(),
    startNoteSync: vi.fn(),
    requestSync: vi.fn(),
    dispose: vi.fn(),
}));

vi.mock('./replicaDocuments', async importOriginal => ({
    ...await importOriginal<typeof import('./replicaDocuments')>(),
    controllerForDocument: mocks.controllerForDocument,
    recordFromEntry: mocks.recordFromEntry,
}));

vi.mock('./authenticatedNoteRemote', () => ({startNoteSync: mocks.startNoteSync}));

beforeEach(() => {
    const document = testDocument();
    mocks.getSnapshot.mockReturnValue({entry: testEntry(document), durability: 'durable'});
    mocks.recordFromEntry.mockReturnValue(document);
    mocks.controllerForDocument.mockResolvedValue({
        applyUpdates: mocks.applyUpdates,
        whenDurable: mocks.whenDurable,
        subscribe: mocks.subscribe,
        getSnapshot: mocks.getSnapshot,
    });
});

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('NoteEditor local-first behavior', () => {
    it('commits each input through the shared replica controller without a Save button', async () => {
        const document = testDocument();
        const view = render(<NoteEditor document={document} onBack={vi.fn()} />);

        fireEvent.change(await view.findByLabelText('Document text'), {target: {value: 'Offline draft'}});

        await waitFor(() => expect(mocks.applyUpdates).toHaveBeenCalledWith([
            expect.objectContaining({op: 'set', path: [], value: 'Offline draft'}),
        ]));
        expect(view.queryByRole('button', {name: 'Save'})).toBeNull();
        expect(mocks.startNoteSync).not.toHaveBeenCalled();
    });

    it('requests authenticated sync automatically after the local update', async () => {
        const document = testDocument({remoteState: 'synced', scope: {kind: 'account', userId: 'user-test'}});
        mocks.getSnapshot.mockReturnValue({entry: testEntry(document), durability: 'durable'});
        mocks.recordFromEntry.mockReturnValue(document);
        mocks.startNoteSync.mockReturnValue({requestSync: mocks.requestSync, dispose: mocks.dispose});
        const view = render(<NoteEditor document={document} userId="user-test" displayName="Test User" onBack={vi.fn()} />);

        expect(mocks.startNoteSync).toHaveBeenCalledWith(expect.objectContaining({docId: 'doc-test', userId: 'user-test'}));
        fireEvent.change(await view.findByLabelText('Document text'), {target: {value: 'Changed'}});

        await waitFor(() => expect(mocks.applyUpdates).toHaveBeenCalledWith([
            expect.objectContaining({op: 'set', path: [], value: 'Changed'}),
        ]));
        expect(mocks.requestSync).toHaveBeenCalled();
    });

    it('shows local durability in progress while the controller is saving', async () => {
        const document = testDocument();
        mocks.getSnapshot.mockReturnValue({entry: testEntry(document), durability: 'saving'});
        mocks.recordFromEntry.mockReturnValue(document);
        const view = render(<NoteEditor document={document} onBack={vi.fn()} />);

        await waitFor(() => expect(view.getByText('Saving locally')).toBeTruthy());
    });
});

function testDocument(overrides: Partial<LocalDocumentRecord> = {}): LocalDocumentRecord {
    const actorId = crypto.randomUUID();
    const now = new Date().toISOString();
    return {
        storageVersion: 1,
        docId: 'doc-test',
        title: 'Test note',
        scope: {kind: 'anonymous'},
        remoteState: 'local-only',
        accessLevel: 'admin',
        public: false,
        downloaded: true,
        actorId,
        clock: hlc.init(actorId, Date.now()),
        history: createInitialCrdtHistory(authenticatedNotesApp),
        serverEvents: [],
        pendingUpdates: [],
        lastSeenEventIndex: 0,
        provisioningId: crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
        ...overrides,
    };
}

function testEntry(document: LocalDocumentRecord) {
    return {
        localIdentity: {actor: document.actorId, clock: document.clock},
        replica: {
            activeBranchId: 'main',
            branches: {main: {history: document.history, events: []}},
        },
    };
}
