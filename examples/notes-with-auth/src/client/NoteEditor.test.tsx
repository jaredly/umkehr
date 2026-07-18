import '@umkehr/integration-tests/test-dom';

import {StrictMode} from 'react';
import {act, cleanup, fireEvent, render} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {NoteEditor, type EditableDocument} from './NoteEditor';

const testDocument: EditableDocument = {
    docId: 'doc-test',
    title: 'Test note',
    accessLevel: 'admin',
    public: false,
};

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    FakeWebSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    setOnline(true);
});

afterEach(() => {
    cleanup();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    setOnline(true);
});

describe('NoteEditor document sync', () => {
    it('creates one connection under StrictMode and sends the hello after opening', () => {
        const view = renderEditor(true);

        expect(FakeWebSocket.instances).toHaveLength(0);
        advance(0);
        expect(FakeWebSocket.instances).toHaveLength(1);

        const ws = FakeWebSocket.instances[0]!;
        act(() => ws.open());

        expect(view.getByText('Saved')).toBeTruthy();
        expect(view.queryByRole('alert')).toBeNull();
        expect(JSON.parse(String(ws.sent[0]))).toMatchObject({
            kind: 'hello',
            version: 4,
            docId: 'doc-test',
        });
    });

    it('backs off failed connections and clears the error after recovery', () => {
        const view = renderEditor();
        advance(0);
        const first = FakeWebSocket.instances[0]!;
        act(() => first.open());

        act(() => {
            first.fail();
            first.serverClose(1006);
        });
        expect(view.getByRole('alert').textContent).toBe('Unable to connect to document sync.');
        expect(view.getByText('Offline')).toBeTruthy();

        advance(499);
        expect(FakeWebSocket.instances).toHaveLength(1);
        advance(1);
        expect(FakeWebSocket.instances).toHaveLength(2);

        const second = FakeWebSocket.instances[1]!;
        act(() => second.serverClose(1006));
        advance(999);
        expect(FakeWebSocket.instances).toHaveLength(2);
        advance(1);
        expect(FakeWebSocket.instances).toHaveLength(3);

        const recovered = FakeWebSocket.instances[2]!;
        act(() => recovered.open());
        expect(view.queryByRole('alert')).toBeNull();
        expect(view.getByText('Saved')).toBeTruthy();

        act(() => recovered.serverClose(1006));
        advance(500);
        expect(FakeWebSocket.instances).toHaveLength(4);
    });

    it('caps repeated connection backoff at thirty seconds', () => {
        renderEditor();
        advance(0);
        const delays = [500, 1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000];

        for (const delay of delays) {
            const count = FakeWebSocket.instances.length;
            act(() => FakeWebSocket.instances.at(-1)!.serverClose(1006));
            advance(delay - 1);
            expect(FakeWebSocket.instances).toHaveLength(count);
            advance(1);
            expect(FakeWebSocket.instances).toHaveLength(count + 1);
        }
    });

    it('ignores late events from replaced sockets', () => {
        const view = renderEditor();
        advance(0);
        const first = FakeWebSocket.instances[0]!;
        act(() => first.open());
        act(() => first.serverClose(1006));
        advance(500);
        const replacement = FakeWebSocket.instances[1]!;
        act(() => replacement.open());

        act(() => {
            first.fail();
            first.serverClose(1008, 'Stale access error');
        });

        expect(view.queryByRole('alert')).toBeNull();
        expect(view.getByText('Saved')).toBeTruthy();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('does not retry a policy close', () => {
        const view = renderEditor();
        advance(0);
        const ws = FakeWebSocket.instances[0]!;
        act(() => ws.open());
        act(() => ws.serverClose(1008, 'Session expired or was revoked.'));

        expect(view.getByRole('alert').textContent).toBe('Session expired or was revoked.');
        expect(view.getByText('Offline')).toBeTruthy();
        expect(vi.getTimerCount()).toBe(0);
        act(() => window.dispatchEvent(new window.Event('online')));
        advance(60_000);
        expect(FakeWebSocket.instances).toHaveLength(1);
    });

    it('waits while offline and reconnects immediately on the online event', () => {
        renderEditor();
        advance(0);
        const ws = FakeWebSocket.instances[0]!;
        act(() => ws.open());
        setOnline(false);
        act(() => ws.serverClose(1006));

        expect(vi.getTimerCount()).toBe(0);
        setOnline(true);
        act(() => window.dispatchEvent(new window.Event('online')));
        expect(FakeWebSocket.instances).toHaveLength(1);
        advance(0);
        expect(FakeWebSocket.instances).toHaveLength(2);
    });

    it('preserves a dirty draft when a replacement sends stored events', () => {
        const view = renderEditor();
        advance(0);
        const first = FakeWebSocket.instances[0]!;
        act(() => first.open());
        act(() => first.message(branchEvents('Stored text', 1)));
        expect((view.getByLabelText('Document text') as HTMLTextAreaElement).value).toBe(
            'Stored text',
        );

        fireEvent.change(view.getByLabelText('Document text'), {target: {value: 'Offline draft'}});
        act(() => first.serverClose(1006));
        advance(500);
        const replacement = FakeWebSocket.instances[1]!;
        act(() => replacement.open());
        act(() => replacement.message(branchEvents('Stored text', 1)));

        expect((view.getByLabelText('Document text') as HTMLTextAreaElement).value).toBe(
            'Offline draft',
        );
        expect(view.getByText('Unsaved')).toBeTruthy();
        expect((view.getByRole('button', {name: 'Save'}) as HTMLButtonElement).disabled).toBe(
            false,
        );
    });

    it('cancels deferred setup and closes a live socket on unmount', () => {
        const deferred = renderEditor();
        deferred.unmount();
        advance(0);
        expect(FakeWebSocket.instances).toHaveLength(0);

        const connected = renderEditor();
        advance(0);
        const ws = FakeWebSocket.instances[0]!;
        act(() => ws.open());
        connected.unmount();

        expect(ws.closeCalls).toEqual([{code: 1000, reason: 'Editor closed'}]);
        expect(vi.getTimerCount()).toBe(0);
    });
});

function renderEditor(strict = false) {
    const editor = (
        <NoteEditor
            document={testDocument}
            userId="user-test"
            displayName="Test User"
            onBack={vi.fn()}
        />
    );
    return render(strict ? <StrictMode>{editor}</StrictMode> : editor);
}

function advance(milliseconds: number) {
    act(() => vi.advanceTimersByTime(milliseconds));
}

function setOnline(online: boolean) {
    Object.defineProperty(navigator, 'onLine', {configurable: true, value: online});
}

function branchEvents(value: string, eventIndex: number) {
    return {
        kind: 'branchEvents',
        events: [{kind: 'update', eventIndex, update: {op: 'set', value}}],
    };
}

class FakeWebSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    static instances: FakeWebSocket[] = [];

    readonly url: string;
    readyState = FakeWebSocket.CONNECTING;
    sent: unknown[] = [];
    closeCalls: Array<{code: number; reason: string}> = [];
    onopen: ((event: Event) => void) | null = null;
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;
    onclose: ((event: CloseEvent) => void) | null = null;

    constructor(url: string | URL) {
        this.url = String(url);
        FakeWebSocket.instances.push(this);
    }

    send(data: unknown) {
        this.sent.push(data);
    }

    close(code = 1000, reason = '') {
        this.closeCalls.push({code, reason});
        this.serverClose(code, reason);
    }

    open() {
        this.readyState = FakeWebSocket.OPEN;
        this.onopen?.(new Event('open'));
    }

    message(data: unknown) {
        this.onmessage?.(new MessageEvent('message', {data: JSON.stringify(data)}));
    }

    fail() {
        this.onerror?.(new Event('error'));
    }

    serverClose(code: number, reason = '') {
        this.readyState = FakeWebSocket.CLOSED;
        this.onclose?.({code, reason} as CloseEvent);
    }
}
