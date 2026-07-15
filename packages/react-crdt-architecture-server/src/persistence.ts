import {openDB, type DBSchema, type IDBPDatabase} from 'idb';
import type {PersistedServerReplica, PersistedServerUser, ServerBranchEvent, ServerUser} from './types.js';
import {cloneSerializableCrdtLocalHistory} from '@umkehr/crdt-app';

const DB_NAME = 'umkehr-react-crdt-server-sync';
const DB_VERSION = 4;
const IDENTITY_KEY = 'default';

interface ServerSyncDb extends DBSchema {
    identity: {
        key: string;
        value: PersistedServerUser;
    };
    replicas: {
        key: string;
        value: PersistedServerReplica<unknown>;
    };
}

export async function loadServerUser(): Promise<PersistedServerUser | null> {
    const db = await openServerSyncDb();
    return (await db.get('identity', IDENTITY_KEY)) ?? null;
}

export async function saveServerUser(user: ServerUser): Promise<PersistedServerUser> {
    const db = await openServerSyncDb();
    const existing = await db.get('identity', IDENTITY_KEY);
    const now = new Date().toISOString();
    const persisted: PersistedServerUser = {
        storageVersion: 2,
        userId: user.userId,
        nickname: user.nickname,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
    };
    await db.put('identity', persisted, IDENTITY_KEY);
    return persisted;
}

export async function clearServerUser() {
    const db = await openServerSyncDb();
    await db.delete('identity', IDENTITY_KEY);
}

export async function loadServerReplica<TState>(
    docId: string,
): Promise<PersistedServerReplica<TState> | null> {
    const db = await openServerSyncDb();
    return (
        ((await db.get('replicas', docId)) as PersistedServerReplica<TState> | undefined) ?? null
    );
}

export async function saveServerReplica<TState>(replica: PersistedServerReplica<TState>) {
    const db = await openServerSyncDb();
    await db.put('replicas', serializableServerReplica(replica), replica.docId);
}

export async function deleteServerReplica(docId: string) {
    const db = await openServerSyncDb();
    await db.delete('replicas', docId);
}

export async function replaceServerReplica<TState>(replica: PersistedServerReplica<TState>) {
    await saveServerReplica(replica);
}

export async function listServerReplicas<TState = unknown>(): Promise<PersistedServerReplica<TState>[]> {
    const db = await openServerSyncDb();
    return (await db.getAll('replicas')) as PersistedServerReplica<TState>[];
}

export function sortServerEvents(events: ServerBranchEvent[]) {
    return [...events].sort((a, b) => {
        const byBranch = a.branchId.localeCompare(b.branchId);
        if (byBranch !== 0) return byBranch;
        return a.eventIndex - b.eventIndex;
    });
}

let dbPromise: Promise<IDBPDatabase<ServerSyncDb>> | null = null;

function openServerSyncDb() {
    dbPromise ??= withTimeout(
        openDB<ServerSyncDb>(DB_NAME, DB_VERSION, {
            upgrade(db, oldVersion, _newVersion, tx) {
                if (!db.objectStoreNames.contains('identity')) db.createObjectStore('identity');
                if (!db.objectStoreNames.contains('replicas')) db.createObjectStore('replicas');
                if (oldVersion < 2) {
                    tx.objectStore('identity').delete(IDENTITY_KEY);
                }
                if (oldVersion < 3) {
                    tx.objectStore('replicas').clear();
                }
            },
            blocked() {
                dbPromise = Promise.reject(
                    new Error(
                        'Server replica storage is blocked by another open tab. Close other Umkehr example tabs and reload.',
                    ),
                );
            },
            blocking() {
                dbPromise = null;
            },
            terminated() {
                dbPromise = null;
            },
        }),
        5000,
        'Timed out opening server replica storage. Close other Umkehr example tabs and reload.',
    );
    return dbPromise;
}

function serializableServerReplica<TState>(
    replica: PersistedServerReplica<TState>,
): PersistedServerReplica<unknown> {
    return {
        ...replica,
        branches: Object.fromEntries(
            Object.entries(replica.branches).map(([branchId, branch]) => [
                branchId,
                {
                    ...branch,
                    history: cloneSerializableCrdtLocalHistory(branch.history),
                },
            ]),
        ) as PersistedServerReplica<unknown>['branches'],
    };
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
    return new Promise((resolve, reject) => {
        const timer = window.setTimeout(() => {
            dbPromise = null;
            reject(new Error(message));
        }, ms);
        promise.then(
            (value) => {
                window.clearTimeout(timer);
                resolve(value);
            },
            (error) => {
                window.clearTimeout(timer);
                dbPromise = null;
                reject(error);
            },
        );
    });
}
