import type {CrdtUpdate, JsonValue} from '@umkehr/crdt';
import {applyLocalUpdates, acknowledgeUpdate, createRootSetUpdate, receiveServerEvents} from './replica.js';
import type {ServerReplicaStore} from './store.js';
import type {PersistedReplicaEntry, ServerBranchEvent} from './types.js';

export type ReplicaControllerState<TState, TMetadata> = {
    entry: PersistedReplicaEntry<TState, TMetadata>;
    durability: 'durable' | 'saving' | 'error';
    error?: string;
};

export function createReplicaController<TState extends JsonValue, TMetadata>({
    entry: initialEntry,
    store,
}: {
    entry: PersistedReplicaEntry<TState, TMetadata>;
    store: ServerReplicaStore<TState, TMetadata>;
}) {
    let state: ReplicaControllerState<TState, TMetadata> = {entry: initialEntry, durability: 'durable'};
    let persistence = Promise.resolve();
    const listeners = new Set<() => void>();

    const publish = () => {
        for (const listener of listeners) listener();
    };

    const persist = (entry: PersistedReplicaEntry<TState, TMetadata>) => {
        state = {entry, durability: 'saving'};
        publish();
        persistence = persistence
            .catch(() => {})
            .then(() => store.save(entry))
            .then(() => {
                if (state.entry === entry) state = {entry, durability: 'durable'};
                publish();
            })
            .catch(error => {
                state = {entry: state.entry, durability: 'error', error: error instanceof Error ? error.message : String(error)};
                publish();
                throw error;
            });
        return persistence;
    };

    return {
        getSnapshot: () => state,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        applyUpdates(updates: CrdtUpdate[]) {
            const next = applyLocalUpdates(state.entry, updates);
            if (next !== state.entry) void persist(next).catch(() => {});
            return next;
        },
        setRootValue(value: TState, nowMs = Date.now()) {
            const {clock, update} = createRootSetUpdate(state.entry, value, nowMs);
            const prepared = {...state.entry, localIdentity: {...state.entry.localIdentity, clock}};
            const next = applyLocalUpdates(prepared, [update]);
            void persist(next).catch(() => {});
            return next;
        },
        receiveEvents(branchId: string, events: ServerBranchEvent[]) {
            const next = receiveServerEvents(state.entry, branchId, events);
            if (next !== state.entry) void persist(next).catch(() => {});
            return next;
        },
        acknowledge(branchId: string, timestamp: string, eventIndex: number) {
            const next = acknowledgeUpdate(state.entry, branchId, timestamp, eventIndex);
            if (next !== state.entry) void persist(next).catch(() => {});
            return next;
        },
        update(transform: (entry: PersistedReplicaEntry<TState, TMetadata>) => PersistedReplicaEntry<TState, TMetadata>) {
            const next = transform(state.entry);
            if (next !== state.entry) void persist(next).catch(() => {});
            return next;
        },
        whenDurable() {
            return persistence;
        },
    };
}

export type ReplicaController<TState extends JsonValue, TMetadata> = ReturnType<typeof createReplicaController<TState, TMetadata>>;
