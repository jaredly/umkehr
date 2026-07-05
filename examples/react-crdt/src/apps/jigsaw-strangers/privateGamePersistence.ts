import {deleteDB, openDB, type DBSchema, type IDBPDatabase} from 'idb';
import {cloneSerializableCrdtLocalHistory, hydrateCrdtLocalHistoryForApp} from '../../lib/crdtApp';
import {
    loadSerializedArtifacts,
    validateArtifactManifest,
    validateSerializedArtifacts,
    type ArtifactManifestEntry,
    type SerializedArtifact,
} from '../../lib/artifacts';
import {schemaFingerprintHash} from '../../lib/local-first/schemaFingerprint';
import {jigsawApp} from '../jigsaw/JigsawApp';
import {jigsawArtifactStore} from '../jigsaw/model';
import type {PrivateJigsawGameSession} from './types';

const DB_NAME = 'umkehr:jigsaw-strangers';
const DB_VERSION = 1;
const PRIVATE_GAME_KIND = 'umkehr.react-crdt.jigsaw-strangers.private-game';
const PRIVATE_GAME_RECORD_VERSION = 1;
const currentSchemaFingerprintHash = schemaFingerprintHash(jigsawApp);

export type SavedPrivateJigsawGameSummary = {
    gameId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    settings: PrivateJigsawGameSession['settings'];
    artifactCount: number;
};

export type PersistedPrivateGameRecord = {
    kind: typeof PRIVATE_GAME_KIND;
    version: typeof PRIVATE_GAME_RECORD_VERSION;
    gameId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    schemaVersion: number;
    schemaFingerprintHash: string;
    settings: PrivateJigsawGameSession['settings'];
    history: PrivateJigsawGameSession['history'];
    artifactManifest: ArtifactManifestEntry[];
};

export type PersistedPrivateGameArtifactRecord = {
    key: string;
    gameId: string;
    artifactId: string;
    artifact: SerializedArtifact;
};

type PrivateGamePersistenceDriver = {
    save(
        game: PersistedPrivateGameRecord,
        artifacts: PersistedPrivateGameArtifactRecord[],
    ): Promise<void>;
    listGames(): Promise<unknown[]>;
    loadGame(gameId: string): Promise<{game: unknown | null; artifacts: unknown[]}>;
    deleteGame(gameId: string): Promise<void>;
};

interface JigsawStrangersDb extends DBSchema {
    games: {
        key: string;
        value: PersistedPrivateGameRecord;
    };
    artifacts: {
        key: string;
        value: PersistedPrivateGameArtifactRecord;
        indexes: {
            gameId: string;
        };
    };
}

export async function savePrivateJigsawGameSession(session: PrivateJigsawGameSession): Promise<void> {
    const history = cloneSerializableCrdtLocalHistory(session.history);
    const artifacts = structuredClone(session.artifacts);
    const game: PersistedPrivateGameRecord = {
        kind: PRIVATE_GAME_KIND,
        version: PRIVATE_GAME_RECORD_VERSION,
        gameId: session.gameId,
        title: session.title,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
        schemaVersion: jigsawApp.schemaVersion,
        schemaFingerprintHash: currentSchemaFingerprintHash,
        settings: structuredClone(session.settings),
        history,
        artifactManifest: artifacts.map(manifestEntryForArtifact),
    };
    await driver().save(
        structuredClone(game),
        artifacts.map((artifact) => ({
            key: artifactRecordKey(session.gameId, artifact.id),
            gameId: session.gameId,
            artifactId: artifact.id,
            artifact,
        })),
    );
}

export async function listSavedPrivateJigsawGames(): Promise<SavedPrivateJigsawGameSummary[]> {
    const games = await driver().listGames();
    return games
        .map((game) => gameRecordToSummary(game))
        .filter((summary): summary is SavedPrivateJigsawGameSummary => summary !== null)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function loadPrivateJigsawGameSession(
    gameId: string,
): Promise<PrivateJigsawGameSession | null> {
    const {game, artifacts} = await driver().loadGame(gameId);
    const record = validatePersistedGameRecord(game);
    if (!record) return null;
    const serializedArtifacts = validateArtifactRecords(record, artifacts);
    if (!serializedArtifacts) return null;
    const session: PrivateJigsawGameSession = {
        gameId: record.gameId,
        title: record.title,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        settings: structuredClone(record.settings),
        history: hydrateCrdtLocalHistoryForApp(record.history, jigsawApp),
        artifacts: serializedArtifacts,
    };
    loadSerializedArtifacts(jigsawArtifactStore, session.artifacts);
    return session;
}

export async function deletePrivateJigsawGame(gameId: string): Promise<void> {
    await driver().deleteGame(gameId);
}

export function createMemoryPrivateGamePersistenceDriver(
    initialGames: unknown[] = [],
    initialArtifacts: unknown[] = [],
): PrivateGamePersistenceDriver & {
    games: Map<string, unknown>;
    artifacts: Map<string, unknown>;
} {
    const games = new Map<string, unknown>();
    const artifacts = new Map<string, unknown>();
    for (const game of initialGames) {
        if (isRecord(game) && typeof game.gameId === 'string') games.set(game.gameId, structuredClone(game));
    }
    for (const artifact of initialArtifacts) {
        if (isRecord(artifact) && typeof artifact.key === 'string') {
            artifacts.set(artifact.key, structuredClone(artifact));
        }
    }
    return {
        games,
        artifacts,
        async save(game, nextArtifacts) {
            games.set(game.gameId, structuredClone(game));
            for (const [key, artifact] of artifacts) {
                if (isRecord(artifact) && artifact.gameId === game.gameId) artifacts.delete(key);
            }
            for (const artifact of nextArtifacts) artifacts.set(artifact.key, structuredClone(artifact));
        },
        async listGames() {
            return Array.from(games.values()).map((game) => structuredClone(game));
        },
        async loadGame(gameId) {
            return {
                game: structuredClone(games.get(gameId) ?? null),
                artifacts: Array.from(artifacts.values())
                    .filter((artifact) => isRecord(artifact) && artifact.gameId === gameId)
                    .map((artifact) => structuredClone(artifact)),
            };
        },
        async deleteGame(gameId) {
            games.delete(gameId);
            for (const [key, artifact] of artifacts) {
                if (isRecord(artifact) && artifact.gameId === gameId) artifacts.delete(key);
            }
        },
    };
}

export function setPrivateGamePersistenceDriverForTests(
    driverOverride: PrivateGamePersistenceDriver | null,
) {
    activeDriver = driverOverride;
}

export async function resetPrivateGamePersistenceForTests() {
    activeDriver = null;
    const db = await dbPromise?.catch(() => null);
    db?.close();
    dbPromise = null;
    await deleteDB(DB_NAME);
}

function gameRecordToSummary(input: unknown): SavedPrivateJigsawGameSummary | null {
    const record = validatePersistedGameRecord(input);
    if (!record) return null;
    return {
        gameId: record.gameId,
        title: record.title,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        settings: structuredClone(record.settings),
        artifactCount: record.artifactManifest.length,
    };
}

function validatePersistedGameRecord(input: unknown): PersistedPrivateGameRecord | null {
    if (!isRecord(input)) return null;
    if (input.kind !== PRIVATE_GAME_KIND) return null;
    if (input.version !== PRIVATE_GAME_RECORD_VERSION) return null;
    if (typeof input.gameId !== 'string' || input.gameId.length === 0) return null;
    if (typeof input.title !== 'string' || input.title.length === 0) return null;
    if (!isIsoishString(input.createdAt) || !isIsoishString(input.updatedAt)) return null;
    if (input.schemaVersion !== jigsawApp.schemaVersion) return null;
    if (input.schemaFingerprintHash !== currentSchemaFingerprintHash) return null;
    const settings = validateSavedSettings(input.settings);
    if (!settings) return null;
    const history = validateHistory(input.history);
    if (!history) return null;
    const artifactManifest = validateArtifactManifest(input.artifactManifest);
    if (!artifactManifest) return null;
    return {
        kind: PRIVATE_GAME_KIND,
        version: PRIVATE_GAME_RECORD_VERSION,
        gameId: input.gameId,
        title: input.title,
        createdAt: input.createdAt,
        updatedAt: input.updatedAt,
        schemaVersion: input.schemaVersion,
        schemaFingerprintHash: input.schemaFingerprintHash,
        settings,
        history,
        artifactManifest,
    };
}

function validateSavedSettings(input: unknown): PrivateJigsawGameSession['settings'] | null {
    if (!isRecord(input)) return null;
    const result = jigsawApp.documentInit?.validate({
        pieceCount: input.pieceCount,
        type: input.type,
        surface: input.surface,
        tabs: input.tabs,
    });
    if (!result?.success) return null;
    return {
        pieceCount: result.data.pieceCount,
        type: result.data.type,
        surface: result.data.surface ?? 'plane',
        tabs: result.data.tabs === true,
        ...(typeof input.imageName === 'string' && input.imageName.length > 0
            ? {imageName: input.imageName}
            : {}),
    };
}

function validateHistory(input: unknown): PrivateJigsawGameSession['history'] | null {
    if (!isRecord(input)) return null;
    if (!isRecord(input.base) || !isRecord(input.doc) || !Array.isArray(input.updates)) return null;
    const history = input as PrivateJigsawGameSession['history'];
    const baseValidation = jigsawApp.validateState(history.base.state);
    const docValidation = jigsawApp.validateState(history.doc.state);
    if (!baseValidation.success || !docValidation.success) return null;
    try {
        return hydrateCrdtLocalHistoryForApp(cloneSerializableCrdtLocalHistory(history), jigsawApp);
    } catch {
        return null;
    }
}

function validateArtifactRecords(
    game: PersistedPrivateGameRecord,
    input: unknown[],
): SerializedArtifact[] | null {
    const records: PersistedPrivateGameArtifactRecord[] = [];
    const artifactsById = new Map<string, SerializedArtifact>();
    for (const item of input) {
        const record = validateArtifactRecord(game.gameId, item);
        if (!record) return null;
        if (artifactsById.has(record.artifactId)) return null;
        records.push(record);
        artifactsById.set(record.artifactId, record.artifact);
    }
    if (records.length !== game.artifactManifest.length) return null;
    const artifacts: SerializedArtifact[] = [];
    for (const manifestEntry of game.artifactManifest) {
        const artifact = artifactsById.get(manifestEntry.id);
        if (!artifact) return null;
        if (
            artifact.kind !== manifestEntry.kind ||
            artifact.version !== manifestEntry.version ||
            artifact.fingerprintHash !== manifestEntry.fingerprintHash
        ) {
            return null;
        }
        artifacts.push(artifact);
    }
    return artifacts;
}

function validateArtifactRecord(
    gameId: string,
    input: unknown,
): PersistedPrivateGameArtifactRecord | null {
    if (!isRecord(input)) return null;
    if (input.gameId !== gameId) return null;
    if (typeof input.key !== 'string' || input.key.length === 0) return null;
    if (typeof input.artifactId !== 'string' || input.artifactId.length === 0) return null;
    if (input.key !== artifactRecordKey(gameId, input.artifactId)) return null;
    const artifacts = validateSerializedArtifacts([input.artifact]);
    if (!artifacts || artifacts.length !== 1) return null;
    if (artifacts[0].id !== input.artifactId) return null;
    return {
        key: input.key,
        gameId,
        artifactId: input.artifactId,
        artifact: artifacts[0],
    };
}

function manifestEntryForArtifact(artifact: SerializedArtifact): ArtifactManifestEntry {
    return {
        id: artifact.id,
        kind: artifact.kind,
        version: artifact.version,
        fingerprintHash: artifact.fingerprintHash,
    };
}

function artifactRecordKey(gameId: string, artifactId: string) {
    return `${gameId}:${artifactId}`;
}

let activeDriver: PrivateGamePersistenceDriver | null = null;
let dbPromise: Promise<IDBPDatabase<JigsawStrangersDb>> | null = null;

function driver() {
    activeDriver ??= indexedDbPrivateGamePersistenceDriver();
    return activeDriver;
}

function indexedDbPrivateGamePersistenceDriver(): PrivateGamePersistenceDriver {
    return {
        async save(game, artifacts) {
            const db = await openJigsawStrangersDb();
            const tx = db.transaction(['games', 'artifacts'], 'readwrite');
            await tx.objectStore('games').put(game);
            const artifactStore = tx.objectStore('artifacts');
            const artifactIndex = artifactStore.index('gameId');
            for (const existing of await artifactIndex.getAllKeys(game.gameId)) {
                await artifactStore.delete(existing);
            }
            for (const artifact of artifacts) await artifactStore.put(artifact);
            await tx.done;
        },
        async listGames() {
            const db = await openJigsawStrangersDb();
            return db.getAll('games');
        },
        async loadGame(gameId) {
            const db = await openJigsawStrangersDb();
            const tx = db.transaction(['games', 'artifacts'], 'readonly');
            const [game, artifacts] = await Promise.all([
                tx.objectStore('games').get(gameId),
                tx.objectStore('artifacts').index('gameId').getAll(gameId),
            ]);
            await tx.done;
            return {game: game ?? null, artifacts};
        },
        async deleteGame(gameId) {
            const db = await openJigsawStrangersDb();
            const tx = db.transaction(['games', 'artifacts'], 'readwrite');
            await tx.objectStore('games').delete(gameId);
            const artifactStore = tx.objectStore('artifacts');
            const artifactIndex = artifactStore.index('gameId');
            for (const key of await artifactIndex.getAllKeys(gameId)) await artifactStore.delete(key);
            await tx.done;
        },
    };
}

function openJigsawStrangersDb() {
    dbPromise ??= openDB<JigsawStrangersDb>(DB_NAME, DB_VERSION, {
        upgrade(db) {
            if (!db.objectStoreNames.contains('games')) {
                db.createObjectStore('games', {keyPath: 'gameId'});
            }
            if (!db.objectStoreNames.contains('artifacts')) {
                const artifacts = db.createObjectStore('artifacts', {keyPath: 'key'});
                artifacts.createIndex('gameId', 'gameId');
            }
        },
    });
    return dbPromise;
}

function isIsoishString(input: unknown): input is string {
    return typeof input === 'string' && input.length > 0 && !Number.isNaN(Date.parse(input));
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}
