// src/transport.ts
import {hlc, latestCrdtUpdateBatchTimestamp, type CrdtUpdate} from 'umkehr/crdt';
import type {SyncedTransport} from 'umkehr/react-crdt';
import {parseUpdate} from './validate';

type Message = {kind: 'hello'} | {kind: 'updates'; updates: unknown[]};

export function createBroadcastTransport(
    channelName: string,
    actor: string,
    stored: CrdtUpdate[] = [],
): SyncedTransport & {close(): void} {
    const channel = new BroadcastChannel(channelName);
    const listeners = new Set<(update: CrdtUpdate) => void>();
    // Every update this tab has seen, to send to tabs that open later.
    const log = new Map<string, CrdtUpdate>();
    let clock = hlc.init(actor, Date.now());

    // Records updates, and moves the clock past them so that later changes win over them.
    const remember = (updates: CrdtUpdate[]) => {
        for (const update of updates) log.set(JSON.stringify(update), update);
        const latest = latestCrdtUpdateBatchTimestamp(updates);
        if (latest) clock = hlc.recv(clock, hlc.unpack(latest), Date.now());
    };
    const send = (message: Message) => channel.postMessage(message);
    remember(stored);

    channel.onmessage = ({data}: MessageEvent<Message>) => {
        // Nothing is listening yet. `subscribe` will ask for whatever this was.
        if (!listeners.size) return;
        if (data.kind === 'hello') {
            send({kind: 'updates', updates: [...log.values()]});
            return;
        }
        for (const input of data.updates) {
            const update = parseUpdate(input);
            if (!update || log.has(JSON.stringify(update))) continue;
            remember([update]);
            for (const receive of listeners) receive(update);
        }
    };

    return {
        actor,
        tick() {
            clock = hlc.inc(clock, Date.now());
            return clock;
        },
        publish(updates) {
            remember(updates);
            send({kind: 'updates', updates});
        },
        subscribe(receive) {
            listeners.add(receive);
            send({kind: 'hello'});
            return () => {
                listeners.delete(receive);
            };
        },
        // For cursors and presence, which this example does not have.
        publishEphemeral() {},
        subscribeEphemeral: () => () => {},
        close: () => channel.close(),
    };
}
