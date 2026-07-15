import {hlc, type CrdtUpdate} from '@umkehr/crdt';
import type {EphemeralMessage, SyncedTransport} from '@umkehr/react-crdt';

export function createLocalJigsawTransport(
    actor = `local-${randomActorSuffix()}`,
    onPublish?: (updates: CrdtUpdate[]) => void,
): SyncedTransport {
    let clock = hlc.init(actor, Date.now());
    return {
        actor,
        tick() {
            clock = hlc.inc(clock, Date.now());
            return clock;
        },
        publish(updates) {
            onPublish?.(updates);
        },
        subscribe() {
            return () => {};
        },
        publishEphemeral<Data>(_messages: EphemeralMessage<Data>[]) {},
        subscribeEphemeral<Data>(_receive: (message: EphemeralMessage<Data>) => void) {
            return () => {};
        },
        clearEphemeralActor() {},
    };
}

function randomActorSuffix() {
    return (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)).slice(0, 8);
}
