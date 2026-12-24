import '../test-support/test-dom';
import {act, cleanup, renderHook, waitFor} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import typia from 'typia';
import {createPatchBuilder} from '@umkehr/core';
import {
    applyCrdtUpdate,
    createCrdtDocument,
    createCrdtUpdates,
    hlc,
    type CrdtDocument,
} from '@umkehr/crdt';
import {usePeerJsSync, validatePeerSnapshot} from '@umkehr/react-crdt-architecture-peerjs';
import {usePeerJsMeshSync} from '@umkehr/react-crdt-architecture-peerjs-mesh';
import {
    materializeRichTextValue,
    richText,
    richTextBuilderExtension,
    richTextLeafPlugin,
    type RichCollaborativeText,
} from '@umkehr/richtext';

// Peers in one process, whose messages still go through PeerJS's own binary encoding.
vi.mock('peerjs', async (importOriginal) => {
    const {util} = await importOriginal<typeof import('peerjs')>();
    type Listener = (value?: unknown) => void;
    class Emitter {
        private listeners = new Map<string, Listener[]>();
        on(event: string, listener: Listener) {
            this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
        }
        off() {}
        emit(event: string, value?: unknown) {
            for (const listener of this.listeners.get(event) ?? []) listener(value);
        }
    }
    class Connection extends Emitter {
        open = false;
        other!: Connection;
        constructor(readonly peer: string) {
            super();
        }
        send(message: unknown) {
            const packed = util.pack(message as never);
            setTimeout(async () => this.other.emit('data', util.unpack((await packed) as ArrayBuffer)));
        }
        close() {
            this.open = false;
        }
    }
    const peers = new Map<string, FakePeer>();
    class FakePeer extends Emitter {
        id = `peer-${peers.size + 1}`;
        constructor() {
            super();
            peers.set(this.id, this);
            setTimeout(() => this.emit('open', this.id));
        }
        connect(peerId: string) {
            const near = new Connection(peerId);
            const far = new Connection(this.id);
            near.other = far;
            far.other = near;
            setTimeout(() => {
                peers.get(peerId)!.emit('connection', far);
                near.open = far.open = true;
                far.emit('open');
                near.emit('open');
            });
            return near;
        }
        destroy() {}
    }
    return {default: FakePeer, Peer: FakePeer, util};
});

type State = {todos: string[]; body: RichCollaborativeText};

const schema = typia.json.schemas<[State], '3.1'>();
const leafPlugins = [richTextLeafPlugin];
const $ = createPatchBuilder<State, [typeof richTextBuilderExtension]>({
    builderExtensions: [richTextBuilderExtension],
});
const config = {
    docId: 'doc',
    tagKey: 'type',
    schema,
    leafPlugins,
    validateState: typia.createValidate<State>(),
};

let time = 1;
const edit = (doc: CrdtDocument<State>, draft: unknown) =>
    createCrdtUpdates(
        doc,
        draft as Parameters<typeof createCrdtUpdates<State>>[1],
        hlc.pack(hlc.init('host', ++time)),
    );
const text = (doc: CrdtDocument<State>) => materializeRichTextValue(doc.state.body).plainText;

/** A deleted array item, and rich text. */
function editedDocument() {
    const initial = createCrdtDocument<State>({todos: ['a', 'b'], body: richText()}, schema, {
        timestamp: hlc.pack(hlc.init('seed', 1)),
        leafPlugins,
    });
    return [$.todos[0].$remove(), $.body.$text.insert({at: {index: 0}, text: 'hello'})].reduce(
        (doc, draft) => edit(doc, draft).reduce(applyCrdtUpdate, doc),
        initial,
    );
}

function expectUsableCopy(received: CrdtDocument<State>, original: CrdtDocument<State>) {
    expect(received.state).toEqual(original.state);
    expect(received.meta).toEqual(original.meta);
    // Applying rich text edits needs the plugin, which is code and is not part of the message.
    const updates = edit(original, $.body.$text.insert({at: {index: 5}, text: '!'}));
    expect(text(updates.reduce(applyCrdtUpdate, received))).toBe('hello!');
}

describe('sending a full document to a peer', () => {
    afterEach(cleanup);

    it('works between a host and a client', async () => {
        const document = editedDocument();
        const host = renderHook(() =>
            usePeerJsSync<State>({
                role: 'host',
                actor: 'host',
                initialDocument: document,
                protocol: config,
            }),
        );
        const client = renderHook(() =>
            usePeerJsSync<State>({role: 'client', actor: 'client', protocol: config}),
        );
        await waitFor(() =>
            expect(host.result.current.stateStore.getSnapshot().kind).toBe('ready'),
        );
        const hostState = host.result.current.stateStore.getSnapshot() as {peerId: string};
        act(() => client.result.current.connect(hostState.peerId));

        await waitFor(() => expect(client.result.current.snapshotStore.getSnapshot()).toBeTruthy());
        expectUsableCopy(client.result.current.snapshotStore.getSnapshot()!, document);
    });

    it('works in a mesh', async () => {
        const document = editedDocument();
        const first = renderHook(() =>
            usePeerJsMeshSync<State>({
                actor: 'host',
                docId: 'doc',
                initialDocument: document,
                protocol: config,
            }),
        );
        await waitFor(() =>
            expect(first.result.current.localPeerIdStore.getSnapshot()).toBeTruthy(),
        );
        const invitePeerId = first.result.current.localPeerIdStore.getSnapshot()!;
        const onSnapshotReady = vi.fn();
        renderHook(() =>
            usePeerJsMeshSync<State>({
                actor: 'guest',
                docId: 'doc',
                protocol: config,
                invitePeerId,
                onSnapshotReady,
            }),
        );

        await waitFor(() => expect(onSnapshotReady).toHaveBeenCalled());
        expectUsableCopy(onSnapshotReady.mock.calls[0][0], document);
    });

    it('still rejects a malformed deleted item or an unknown leaf plugin', () => {
        const tampered = (change: (fields: Record<string, any>) => void) => {
            const {state, meta, pending, schema} = editedDocument();
            const copy = JSON.parse(
                JSON.stringify({state, meta, pending, schema: {...schema, leafPlugins: {}}}),
            );
            change(copy.meta.fields);
            return validatePeerSnapshot(copy, config);
        };
        const deletedItem = (fields: Record<string, any>) =>
            Object.values<any>(fields.todos.items).find((item) => item.kind === 'deleted');

        expect(tampered(() => {})).toBeTruthy();
        // Items deleted by older versions have no order.
        expect(tampered((fields) => delete deletedItem(fields).order)).toBeTruthy();
        expect(tampered((fields) => delete deletedItem(fields).deleted)).toBeNull();
        expect(tampered((fields) => (deletedItem(fields).order = {value: 1}))).toBeNull();
        expect(tampered((fields) => (fields.body.plugin = 'unknown'))).toBeNull();
    });
});
