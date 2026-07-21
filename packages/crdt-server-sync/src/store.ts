import {openDB, type DBSchema, type IDBPDatabase} from 'idb';
import {cloneSerializableCrdtLocalHistory} from '@umkehr/crdt-app';
import type {LocalReplicaKey, MetadataCodec, PersistedReplicaEntry} from './types.js';

const ENTRIES_STORE = 'entries';

interface ReplicaDb extends DBSchema {
    entries: {key: string; value: unknown};
}

export type ServerReplicaStore<TState, TMetadata> = {
    load(key: LocalReplicaKey): Promise<PersistedReplicaEntry<TState, TMetadata> | null>;
    list(partition?: string): Promise<PersistedReplicaEntry<TState, TMetadata>[]>;
    save(entry: PersistedReplicaEntry<TState, TMetadata>): Promise<void>;
    move(previousKey: LocalReplicaKey, entry: PersistedReplicaEntry<TState, TMetadata>): Promise<void>;
    delete(key: LocalReplicaKey): Promise<void>;
    deletePartition(partition: string): Promise<void>;
    subscribe(listener: () => void): () => void;
};

export function createIndexedDbReplicaStore<TState, TMetadata>({
    databaseName,
    metadata,
    hydrateEntry = entry => entry,
}: {
    databaseName: string;
    metadata: MetadataCodec<TMetadata>;
    hydrateEntry?(entry: PersistedReplicaEntry<TState, TMetadata>): PersistedReplicaEntry<TState, TMetadata>;
}): ServerReplicaStore<TState, TMetadata> {
    let dbPromise: Promise<IDBPDatabase<ReplicaDb>> | null = null;
    const listeners = new Set<() => void>();
    const writes = new Map<string, Promise<void>>();

    const database = () => {
        dbPromise ??= openDB<ReplicaDb>(databaseName, 1, {
            upgrade(db) {
                if (!db.objectStoreNames.contains(ENTRIES_STORE)) db.createObjectStore(ENTRIES_STORE);
            },
            blocking() {
                dbPromise = null;
            },
            terminated() {
                dbPromise = null;
            },
        });
        return dbPromise;
    };

    const enqueue = (key: string, operation: () => Promise<void>) => {
        const previous = writes.get(key) ?? Promise.resolve();
        const next = previous.catch(() => {}).then(operation);
        writes.set(key, next);
        return next.finally(() => {
            if (writes.get(key) === next) writes.delete(key);
        });
    };

    const notify = () => {
        for (const listener of listeners) listener();
    };

    return {
        async load(key) {
            await writes.get(storageKey(key));
            const raw = await (await database()).get(ENTRIES_STORE, storageKey(key));
            const parsed = parseEntry<TState, TMetadata>(raw, metadata);
            return parsed ? hydrateEntry(parsed) : null;
        },
        async list(partition) {
            await Promise.all(writes.values());
            const all = await (await database()).getAll(ENTRIES_STORE);
            return all
                .map(value => parseEntry<TState, TMetadata>(value, metadata))
                .filter((entry): entry is PersistedReplicaEntry<TState, TMetadata> => Boolean(entry))
                .map(hydrateEntry)
                .filter(entry => partition === undefined || entry.key.partition === partition)
                .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
        },
        save(entry) {
            const key = storageKey(entry.key);
            const snapshot = serializeEntry(entry, metadata);
            return enqueue(key, async () => {
                await (await database()).put(ENTRIES_STORE, snapshot, key);
                notify();
            });
        },
        async move(previousKey, entry) {
            const previous = storageKey(previousKey);
            const next = storageKey(entry.key);
            if (previous === next) {
                await enqueue(next, async () => {
                    await (await database()).put(ENTRIES_STORE, serializeEntry(entry, metadata), next);
                    notify();
                });
                return;
            }
            await Promise.all([writes.get(previous), writes.get(next)]);
            const tx = (await database()).transaction(ENTRIES_STORE, 'readwrite');
            await tx.store.put(serializeEntry(entry, metadata), next);
            await tx.store.delete(previous);
            await tx.done;
            notify();
        },
        delete(key) {
            const serialized = storageKey(key);
            return enqueue(serialized, async () => {
                await (await database()).delete(ENTRIES_STORE, serialized);
                notify();
            });
        },
        async deletePartition(partition) {
            await Promise.all(writes.values());
            const db = await database();
            const tx = db.transaction(ENTRIES_STORE, 'readwrite');
            let cursor = await tx.store.openCursor();
            while (cursor) {
                if (partitionFromStorageKey(String(cursor.key)) === partition) await cursor.delete();
                cursor = await cursor.continue();
            }
            await tx.done;
            notify();
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
}

export function storageKey(key: LocalReplicaKey) {
    return `${encodeURIComponent(key.partition)}\u0000${encodeURIComponent(key.docId)}`;
}

function partitionFromStorageKey(key: string) {
    return decodeURIComponent(key.split('\u0000', 1)[0] ?? '');
}

function serializeEntry<TState, TMetadata>(entry: PersistedReplicaEntry<TState, TMetadata>, codec: MetadataCodec<TMetadata>) {
    return {
        ...entry,
        metadata: codec.serialize(entry.metadata),
        replica: {
            ...entry.replica,
            branches: Object.fromEntries(Object.entries(entry.replica.branches).map(([branchId, branch]) => [
                branchId,
                {...branch, history: cloneSerializableCrdtLocalHistory(branch.history)},
            ])),
        },
    };
}

function parseEntry<TState, TMetadata>(input: unknown, codec: MetadataCodec<TMetadata>): PersistedReplicaEntry<TState, TMetadata> | null {
    if (!isRecord(input) || input.storageVersion !== 1 || !isRecord(input.key) ||
        typeof input.key.partition !== 'string' || typeof input.key.docId !== 'string' ||
        !isRecord(input.replica) || input.replica.protocolVersion !== 4 ||
        !isRecord(input.localIdentity) || typeof input.localIdentity.actor !== 'string' ||
        !isRecord(input.localIdentity.clock) || !isRecord(input.remote) ||
        typeof input.createdAt !== 'string' || typeof input.updatedAt !== 'string') return null;
    const parsedMetadata = codec.parse(input.metadata);
    if (parsedMetadata === null) return null;
    return {...input, metadata: parsedMetadata} as unknown as PersistedReplicaEntry<TState, TMetadata>;
}

function isRecord(value: unknown): value is Record<string, any> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
