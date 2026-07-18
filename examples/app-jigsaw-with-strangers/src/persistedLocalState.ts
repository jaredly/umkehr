import {deleteDB, openDB, type DBSchema} from 'idb';
import type {CrdtDocument, CrdtUpdate} from '@umkehr/crdt';
import type {JigsawState} from '@umkehr/react-jigsaw-app/sync-definition';
import {persistedUpdateId, type PersistedUpdateEnvelope} from '@umkehr/persisted-crdt-game';

const DB_NAME = 'umkehr:jigsaw-strangers:persisted';
const DB_VERSION = 1;

type CapabilityRecord = {
    key: string;
    serviceUrl: string;
    gameId: string;
    token: string;
    storedAt: string;
};
type ActorRecord = {key: string; actorId: string};
type SnapshotRecord = {
    key: string;
    serviceUrl: string;
    gameId: string;
    document: CrdtDocument<JigsawState>;
    updatedAt: string;
};
type OutboxRecord = {
    key: string;
    gameKey: string;
    id: string;
    update: CrdtUpdate;
    queuedAt: string;
};
type CreationRecord = {
    key: string;
    serviceUrl: string;
    clientRequestId: string;
    value: unknown;
    updatedAt: string;
};

interface PersistedGameDb extends DBSchema {
    capabilities: {key: string; value: CapabilityRecord};
    actors: {key: string; value: ActorRecord};
    snapshots: {key: string; value: SnapshotRecord};
    outbox: {key: string; value: OutboxRecord; indexes: {gameKey: string}};
    creations: {key: string; value: CreationRecord};
}

export async function storePersistedCapability(serviceUrl: string, gameId: string, token: string) {
    await (
        await database()
    ).put('capabilities', {
        key: gameKey(serviceUrl, gameId),
        serviceUrl,
        gameId,
        token,
        storedAt: new Date().toISOString(),
    });
}

export async function loadPersistedCapability(serviceUrl: string, gameId: string) {
    return (
        (await (await database()).get('capabilities', gameKey(serviceUrl, gameId)))?.token ?? null
    );
}

export async function clearPersistedCapability(serviceUrl: string, gameId: string) {
    await (await database()).delete('capabilities', gameKey(serviceUrl, gameId));
}

export async function persistedActorId(serviceUrl: string, gameId: string) {
    const key = gameKey(serviceUrl, gameId);
    const db = await database();
    const existing = await db.get('actors', key);
    if (existing) return existing.actorId;
    const actorId = `persisted:${crypto.randomUUID()}`;
    await db.add('actors', {key, actorId});
    return actorId;
}

export async function queuePersistedUpdates(
    serviceUrl: string,
    gameId: string,
    document: CrdtDocument<JigsawState>,
    updates: readonly CrdtUpdate[],
) {
    const db = await database();
    const key = gameKey(serviceUrl, gameId);
    const tx = db.transaction(['snapshots', 'outbox'], 'readwrite');
    const now = new Date().toISOString();
    await tx
        .objectStore('snapshots')
        .put({key, serviceUrl, gameId, document: structuredClone(document), updatedAt: now});
    for (const update of updates) {
        const id = persistedUpdateId(update);
        await tx
            .objectStore('outbox')
            .put({
                key: `${key}\0${id}`,
                gameKey: key,
                id,
                update: structuredClone(update),
                queuedAt: now,
            });
    }
    await tx.done;
}

export async function savePersistedSnapshot(
    serviceUrl: string,
    gameId: string,
    document: CrdtDocument<JigsawState>,
) {
    const key = gameKey(serviceUrl, gameId);
    await (
        await database()
    ).put('snapshots', {
        key,
        serviceUrl,
        gameId,
        document: structuredClone(document),
        updatedAt: new Date().toISOString(),
    });
}

export async function loadPersistedSnapshot(serviceUrl: string, gameId: string) {
    return (
        (await (await database()).get('snapshots', gameKey(serviceUrl, gameId)))?.document ?? null
    );
}

export async function listPersistedOutbox(
    serviceUrl: string,
    gameId: string,
): Promise<PersistedUpdateEnvelope[]> {
    const rows = await (
        await database()
    ).getAllFromIndex('outbox', 'gameKey', gameKey(serviceUrl, gameId));
    return rows
        .sort((left, right) => left.queuedAt.localeCompare(right.queuedAt))
        .map(({id, update}) => ({id, update}));
}

export async function acknowledgePersistedUpdates(
    serviceUrl: string,
    gameId: string,
    updateIds: readonly string[],
) {
    if (!updateIds.length) return;
    const db = await database();
    const key = gameKey(serviceUrl, gameId);
    const tx = db.transaction('outbox', 'readwrite');
    for (const id of updateIds) await tx.store.delete(`${key}\0${id}`);
    await tx.done;
}

export async function savePersistedCreation(
    serviceUrl: string,
    clientRequestId: string,
    value: unknown,
) {
    const key = `${serviceUrl}\0${clientRequestId}`;
    await (
        await database()
    ).put('creations', {
        key,
        serviceUrl,
        clientRequestId,
        value,
        updatedAt: new Date().toISOString(),
    });
}

export async function clearPersistedCreation(serviceUrl: string, clientRequestId: string) {
    await (await database()).delete('creations', `${serviceUrl}\0${clientRequestId}`);
}

export async function clearPersistedGameLocalState(serviceUrl: string, gameId: string) {
    const db = await database();
    const key = gameKey(serviceUrl, gameId);
    const tx = db.transaction(['capabilities', 'actors', 'snapshots', 'outbox'], 'readwrite');
    await Promise.all([
        tx.objectStore('capabilities').delete(key),
        tx.objectStore('actors').delete(key),
        tx.objectStore('snapshots').delete(key),
    ]);
    for (const outboxKey of await tx.objectStore('outbox').index('gameKey').getAllKeys(key)) {
        await tx.objectStore('outbox').delete(outboxKey);
    }
    await tx.done;
}

export async function resetPersistedLocalStateForTests() {
    const current = dbPromise ? await dbPromise.catch(() => null) : null;
    current?.close();
    dbPromise = null;
    await deleteDB(DB_NAME);
}

function gameKey(serviceUrl: string, gameId: string) {
    return `${serviceUrl}\0${gameId}`;
}

let dbPromise: ReturnType<typeof openDB<PersistedGameDb>> | null = null;

function database() {
    dbPromise ??= openDB<PersistedGameDb>(DB_NAME, DB_VERSION, {
        upgrade(db) {
            db.createObjectStore('capabilities', {keyPath: 'key'});
            db.createObjectStore('actors', {keyPath: 'key'});
            db.createObjectStore('snapshots', {keyPath: 'key'});
            const outbox = db.createObjectStore('outbox', {keyPath: 'key'});
            outbox.createIndex('gameKey', 'gameKey');
            db.createObjectStore('creations', {keyPath: 'key'});
        },
    });
    return dbPromise;
}
