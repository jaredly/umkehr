import '@umkehr/integration-tests/test-dom';

import {createInitialCrdtHistory} from '@umkehr/crdt-app';
import {hlc} from '@umkehr/crdt';
import {act, cleanup, fireEvent, render, waitFor} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {authenticatedNotesApp} from '../app/authenticatedNotes';
import {NoteEditor} from './NoteEditor';
import type {LocalDocumentRecord} from './localDocuments';

const mocks = vi.hoisted(() => ({
    saveLocalText: vi.fn(),
    startNoteSync: vi.fn(),
    requestSync: vi.fn(),
    dispose: vi.fn(),
}));

vi.mock('./localDocuments', async importOriginal => ({
    ...await importOriginal<typeof import('./localDocuments')>(),
    saveLocalText: mocks.saveLocalText,
}));

vi.mock('./noteSync', () => ({
    startNoteSync: mocks.startNoteSync,
}));

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('NoteEditor local-first behavior', () => {
    it('saves locally while no authenticated sync is available', async () => {
        const document = testDocument();
        const saved = {...document, pendingUpdates: [{op: 'set', path: [], value: 'Offline draft', ts: timestamp(document.actorId)}]};
        mocks.saveLocalText.mockResolvedValue(saved);
        const view = render(<NoteEditor document={document} onBack={vi.fn()} />);

        fireEvent.change(view.getByLabelText('Document text'), {target: {value: 'Offline draft'}});
        fireEvent.click(view.getByRole('button', {name: 'Save'}));

        await waitFor(() => expect(mocks.saveLocalText).toHaveBeenCalledWith('doc-test', 'Offline draft'));
        expect(view.getByText('Saved locally - pending sync')).toBeTruthy();
        expect(mocks.startNoteSync).not.toHaveBeenCalled();
    });

    it('starts authenticated sync and requests a flush after the local commit', async () => {
        const document = testDocument({remoteState: 'synced', scope: {kind: 'account', userId: 'user-test'}});
        const saved = {...document, pendingUpdates: [{op: 'set', path: [], value: 'Changed', ts: timestamp(document.actorId)}]};
        mocks.saveLocalText.mockResolvedValue(saved);
        mocks.startNoteSync.mockReturnValue({requestSync: mocks.requestSync, dispose: mocks.dispose});
        const view = render(<NoteEditor document={document} userId="user-test" displayName="Test User" onBack={vi.fn()} />);

        expect(mocks.startNoteSync).toHaveBeenCalledWith(expect.objectContaining({docId: 'doc-test', userId: 'user-test'}));
        fireEvent.change(view.getByLabelText('Document text'), {target: {value: 'Changed'}});
        fireEvent.click(view.getByRole('button', {name: 'Save'}));

        await waitFor(() => expect(mocks.requestSync).toHaveBeenCalled());
    });

    it('does not replace unsaved text when catch-up finishes late', async () => {
        const document = testDocument({remoteState: 'synced', scope: {kind: 'account', userId: 'user-test'}});
        let onDocument: ((document: LocalDocumentRecord) => void) | undefined;
        mocks.startNoteSync.mockImplementation((options: {onDocument?(next: LocalDocumentRecord): void}) => {
            onDocument = options.onDocument;
            return {requestSync: mocks.requestSync, dispose: mocks.dispose};
        });
        const view = render(<NoteEditor document={document} userId="user-test" displayName="Test User" onBack={vi.fn()} />);

        fireEvent.change(view.getByLabelText('Document text'), {target: {value: 'Unsaved local draft'}});
        act(() => onDocument?.(document));

        expect((view.getByLabelText('Document text') as HTMLTextAreaElement).value).toBe('Unsaved local draft');
        expect(view.getByText('Unsaved')).toBeTruthy();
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

function timestamp(actor: string) {
    return `${String(Date.now()).padStart(15, '0')}:00000:${actor}`;
}
