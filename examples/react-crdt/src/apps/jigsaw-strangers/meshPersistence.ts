import {deleteDB, openDB, type DBSchema, type IDBPDatabase} from 'idb';

const DB_NAME = 'umkehr:jigsaw-strangers:mesh';
const DB_VERSION = 1;
const MAX_KNOWN_PEERS = 10;

export type PrivateJigsawMeshMetadata = {
    gameId: string;
    localActor: string;
    lastLocalPeerId?: string;
    knownPeers: Array<{
        peerId: string;
        actor?: string;
        lastSeenAt: string;
        lastConnectedAt?: string;
    }>;
    lastBootstrapPeerId?: string;
    publicLobbyAdmissionToken?: string;
    updatedAt: string;
};

type MeshPersistenceDriver = {
    load(gameId: string): Promise<unknown | null>;
    save(metadata: PrivateJigsawMeshMetadata): Promise<void>;
    delete(gameId: string): Promise<void>;
};

interface JigsawStrangersMeshDb extends DBSchema {
    meshMetadata: {
        key: string;
        value: PrivateJigsawMeshMetadata;
    };
}

export async function loadPrivateJigsawMeshMetadata(
    gameId: string,
): Promise<PrivateJigsawMeshMetadata | null> {
    return validatePrivateJigsawMeshMetadata(await driver().load(gameId));
}

export async function savePrivateJigsawMeshMetadata(
    metadata: PrivateJigsawMeshMetadata,
): Promise<void> {
    await driver().save(normalizePrivateJigsawMeshMetadata(metadata));
}

export async function deletePrivateJigsawMeshMetadata(gameId: string): Promise<void> {
    await driver().delete(gameId);
}

export function createPrivateJigsawMeshMetadata(input: {
    gameId: string;
    localActor?: string;
    lastLocalPeerId?: string;
    knownPeers?: PrivateJigsawMeshMetadata['knownPeers'];
    lastBootstrapPeerId?: string;
    publicLobbyAdmissionToken?: string;
    now?: string;
}): PrivateJigsawMeshMetadata {
    const now = input.now ?? new Date().toISOString();
    return normalizePrivateJigsawMeshMetadata({
        gameId: input.gameId,
        localActor: input.localActor ?? randomActor(),
        ...(input.lastLocalPeerId ? {lastLocalPeerId: input.lastLocalPeerId} : {}),
        knownPeers: input.knownPeers ?? [],
        ...(input.lastBootstrapPeerId ? {lastBootstrapPeerId: input.lastBootstrapPeerId} : {}),
        ...(input.publicLobbyAdmissionToken ? {publicLobbyAdmissionToken: input.publicLobbyAdmissionToken} : {}),
        updatedAt: now,
    });
}

export function mergePrivateJigsawMeshMetadata(
    current: PrivateJigsawMeshMetadata | null,
    input: {
        gameId: string;
        localActor?: string;
        localPeerId?: string | null;
        knownPeers?: Array<{peerId: string; actor?: string; connected?: boolean}>;
        lastBootstrapPeerId?: string;
        publicLobbyAdmissionToken?: string;
        now?: string;
    },
): PrivateJigsawMeshMetadata {
    const now = input.now ?? new Date().toISOString();
    const byPeer = new Map<string, PrivateJigsawMeshMetadata['knownPeers'][number]>();
    for (const peer of current?.knownPeers ?? []) byPeer.set(peer.peerId, {...peer});
    for (const peer of input.knownPeers ?? []) {
        if (!peer.peerId || peer.peerId === input.localPeerId) continue;
        const existing = byPeer.get(peer.peerId);
        byPeer.set(peer.peerId, {
            peerId: peer.peerId,
            actor: peer.actor ?? existing?.actor,
            lastSeenAt: now,
            ...(peer.connected ? {lastConnectedAt: now} : existing?.lastConnectedAt ? {lastConnectedAt: existing.lastConnectedAt} : {}),
        });
    }
    return normalizePrivateJigsawMeshMetadata({
        gameId: input.gameId,
        localActor: current?.localActor ?? input.localActor ?? randomActor(),
        ...(input.localPeerId ? {lastLocalPeerId: input.localPeerId} : current?.lastLocalPeerId ? {lastLocalPeerId: current.lastLocalPeerId} : {}),
        knownPeers: [...byPeer.values()],
        ...(input.lastBootstrapPeerId
            ? {lastBootstrapPeerId: input.lastBootstrapPeerId}
            : current?.lastBootstrapPeerId
              ? {lastBootstrapPeerId: current.lastBootstrapPeerId}
              : {}),
        ...(input.publicLobbyAdmissionToken
            ? {publicLobbyAdmissionToken: input.publicLobbyAdmissionToken}
            : current?.publicLobbyAdmissionToken
              ? {publicLobbyAdmissionToken: current.publicLobbyAdmissionToken}
              : {}),
        updatedAt: now,
    });
}

export function createMemoryPrivateJigsawMeshPersistenceDriver(
    initial: unknown[] = [],
): MeshPersistenceDriver & {records: Map<string, unknown>} {
    const records = new Map<string, unknown>();
    for (const item of initial) {
        if (isRecord(item) && typeof item.gameId === 'string') records.set(item.gameId, structuredClone(item));
    }
    return {
        records,
        async load(gameId) {
            return structuredClone(records.get(gameId) ?? null);
        },
        async save(metadata) {
            records.set(metadata.gameId, structuredClone(metadata));
        },
        async delete(gameId) {
            records.delete(gameId);
        },
    };
}

export function setPrivateJigsawMeshPersistenceDriverForTests(
    driverOverride: MeshPersistenceDriver | null,
) {
    activeDriver = driverOverride;
}

export async function resetPrivateJigsawMeshPersistenceForTests() {
    activeDriver = null;
    const db = await dbPromise?.catch(() => null);
    db?.close();
    dbPromise = null;
    await deleteDB(DB_NAME);
}

function normalizePrivateJigsawMeshMetadata(
    metadata: PrivateJigsawMeshMetadata,
): PrivateJigsawMeshMetadata {
    const knownPeers = [...metadata.knownPeers]
        .filter((peer) => peer.peerId.length > 0)
        .sort((a, b) => {
            const aTime = a.lastConnectedAt ?? a.lastSeenAt;
            const bTime = b.lastConnectedAt ?? b.lastSeenAt;
            return bTime.localeCompare(aTime);
        })
        .slice(0, MAX_KNOWN_PEERS);
    return {
        gameId: metadata.gameId,
        localActor: metadata.localActor,
        ...(metadata.lastLocalPeerId ? {lastLocalPeerId: metadata.lastLocalPeerId} : {}),
        knownPeers,
        ...(metadata.lastBootstrapPeerId ? {lastBootstrapPeerId: metadata.lastBootstrapPeerId} : {}),
        ...(metadata.publicLobbyAdmissionToken ? {publicLobbyAdmissionToken: metadata.publicLobbyAdmissionToken} : {}),
        updatedAt: metadata.updatedAt,
    };
}

function validatePrivateJigsawMeshMetadata(input: unknown): PrivateJigsawMeshMetadata | null {
    if (!isRecord(input)) return null;
    if (typeof input.gameId !== 'string' || input.gameId.length === 0) return null;
    if (typeof input.localActor !== 'string' || input.localActor.length === 0) return null;
    if (typeof input.updatedAt !== 'string' || input.updatedAt.length === 0) return null;
    if ('lastLocalPeerId' in input && typeof input.lastLocalPeerId !== 'string') return null;
    if ('lastBootstrapPeerId' in input && typeof input.lastBootstrapPeerId !== 'string') return null;
    if ('publicLobbyAdmissionToken' in input && typeof input.publicLobbyAdmissionToken !== 'string') return null;
    if (!Array.isArray(input.knownPeers)) return null;
    const knownPeers: PrivateJigsawMeshMetadata['knownPeers'] = [];
    for (const peer of input.knownPeers) {
        if (!isRecord(peer)) return null;
        if (typeof peer.peerId !== 'string' || peer.peerId.length === 0) return null;
        if ('actor' in peer && typeof peer.actor !== 'string') return null;
        if (typeof peer.lastSeenAt !== 'string' || peer.lastSeenAt.length === 0) return null;
        if ('lastConnectedAt' in peer && typeof peer.lastConnectedAt !== 'string') return null;
        knownPeers.push({
            peerId: peer.peerId,
            ...(typeof peer.actor === 'string' && peer.actor.length > 0 ? {actor: peer.actor} : {}),
            lastSeenAt: peer.lastSeenAt,
            ...(typeof peer.lastConnectedAt === 'string' ? {lastConnectedAt: peer.lastConnectedAt} : {}),
        });
    }
    return normalizePrivateJigsawMeshMetadata({
        gameId: input.gameId,
        localActor: input.localActor,
        ...(typeof input.lastLocalPeerId === 'string' ? {lastLocalPeerId: input.lastLocalPeerId} : {}),
        knownPeers,
        ...(typeof input.lastBootstrapPeerId === 'string'
            ? {lastBootstrapPeerId: input.lastBootstrapPeerId}
            : {}),
        ...(typeof input.publicLobbyAdmissionToken === 'string' && input.publicLobbyAdmissionToken.length > 0
            ? {publicLobbyAdmissionToken: input.publicLobbyAdmissionToken}
            : {}),
        updatedAt: input.updatedAt,
    });
}

let activeDriver: MeshPersistenceDriver | null = null;
let dbPromise: Promise<IDBPDatabase<JigsawStrangersMeshDb>> | null = null;

function driver() {
    activeDriver ??= indexedDbMeshPersistenceDriver();
    return activeDriver;
}

function indexedDbMeshPersistenceDriver(): MeshPersistenceDriver {
    return {
        async load(gameId) {
            const db = await openJigsawStrangersMeshDb();
            return (await db.get('meshMetadata', gameId)) ?? null;
        },
        async save(metadata) {
            const db = await openJigsawStrangersMeshDb();
            await db.put('meshMetadata', metadata);
        },
        async delete(gameId) {
            const db = await openJigsawStrangersMeshDb();
            await db.delete('meshMetadata', gameId);
        },
    };
}

function openJigsawStrangersMeshDb() {
    dbPromise ??= openDB<JigsawStrangersMeshDb>(DB_NAME, DB_VERSION, {
        upgrade(db) {
            if (!db.objectStoreNames.contains('meshMetadata')) {
                db.createObjectStore('meshMetadata', {keyPath: 'gameId'});
            }
        },
    });
    return dbPromise;
}

function randomActor() {
    return globalThis.crypto?.randomUUID?.() ?? `actor-${Date.now().toString(36)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
