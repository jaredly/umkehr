import {useEffect, useMemo, useSyncExternalStore} from 'react';
import {hlc, latestCrdtUpdateTimestamp, type CrdtUpdate, type JsonValue} from '@umkehr/crdt';
import type {EphemeralMessage, SyncedTransport} from '@umkehr/react-crdt';
import type {
    ReplicaController,
    ReplicaLiveSync,
    ReplicaControllerState,
} from '@umkehr/crdt-server-sync';

export type ServerReplicaTransportOptions = {
    live?: Pick<ReplicaLiveSync, 'requestSync'>;
    publishEphemeral?<Data>(messages: EphemeralMessage<Data>[]): void;
    subscribeEphemeral?<Data>(receive: (message: EphemeralMessage<Data>) => void): () => void;
    clearEphemeralActor?(actor: string): void;
};

export function createServerReplicaTransport<TState extends JsonValue, TMetadata>(
    controller: ReplicaController<TState, TMetadata>,
    options: ServerReplicaTransportOptions = {},
) {
    let clock = controller.getSnapshot().entry.localIdentity.clock;
    const listeners = new Set<(update: CrdtUpdate) => void>();
    const seen = new Set(updateEvents(controller.getSnapshot()).map(event => event.hlcTimestamp));
    const unsubscribeController = controller.subscribe(() => {
        const snapshot = controller.getSnapshot();
        clock = hlc.recv(clock, snapshot.entry.localIdentity.clock, Date.now());
        for (const event of updateEvents(snapshot)) {
            if (seen.has(event.hlcTimestamp)) continue;
            seen.add(event.hlcTimestamp);
            if (event.recorded) for (const listener of listeners) listener(event.update);
        }
    });

    const transport: SyncedTransport & {receive(update: CrdtUpdate): void} = {
        actor: controller.getSnapshot().entry.localIdentity.actor,
        tick() {
            clock = hlc.inc(clock, Date.now());
            return clock;
        },
        publish(updates) {
            for (const update of updates) {
                const timestamp = latestCrdtUpdateTimestamp(update);
                if (timestamp) seen.add(timestamp);
            }
            controller.applyUpdates(updates);
            options.live?.requestSync();
        },
        subscribe(receive) {
            listeners.add(receive);
            return () => listeners.delete(receive);
        },
        publishEphemeral(messages) {
            options.publishEphemeral?.(messages);
        },
        subscribeEphemeral(receive) {
            return options.subscribeEphemeral?.(receive) ?? (() => {});
        },
        clearEphemeralActor: options.clearEphemeralActor,
        receive(update) {
            for (const listener of listeners) listener(update);
        },
    };

    return {
        transport,
        dispose() {
            unsubscribeController();
        },
    };
}

export function useServerReplica<TState extends JsonValue, TMetadata>(
    controller: ReplicaController<TState, TMetadata>,
    options: ServerReplicaTransportOptions = {},
) {
    const adapter = useMemo(
        () => createServerReplicaTransport(controller, options),
        [controller, options.live, options.publishEphemeral, options.subscribeEphemeral, options.clearEphemeralActor],
    );
    useEffect(() => () => adapter.dispose(), [adapter]);
    const snapshot = useSyncExternalStore(
        controller.subscribe,
        controller.getSnapshot,
        controller.getSnapshot,
    );
    return {
        transport: adapter.transport,
        snapshot,
        requestSync: () => options.live?.requestSync(),
    };
}

function updateEvents<TState extends JsonValue, TMetadata>(snapshot: ReplicaControllerState<TState, TMetadata>) {
    return Object.values(snapshot.entry.replica.branches)
        .flatMap(branch => branch.events)
        .filter(event => event.kind === 'update');
}
