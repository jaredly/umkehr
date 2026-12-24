import {deleteDB, openDB, type DBSchema, type IDBPDatabase} from 'idb';
import {cloneSerializableCrdtLocalHistory, hydrateCrdtLocalHistoryForApp} from '@umkehr/crdt-app';
import {
    artifactFingerprintHash,
    loadSerializedArtifacts,
    validateArtifactManifest,
    validateSerializedArtifacts,
    type ArtifactManifestEntry,
    type SerializedArtifact,
} from '@umkehr/crdt-app';
import {schemaFingerprintHash} from '@umkehr/crdt-app';
import {jigsawApp} from '@umkehr/react-jigsaw-app';
import {jigsawArtifactStore} from '@umkehr/react-jigsaw-app';
import {
    JIGSAW_BOARD_ARTIFACT_ID,
    JIGSAW_BOARD_KIND,
    JIGSAW_BOARD_VERSION,
    normalizeJigsawBoardArtifact,
} from '@umkehr/react-jigsaw-app';
import {
    isJigsawPuzzleComplete,
    jigsawCompletionStats,
    jigsawLobbyCompletionPercent,
} from '@umkehr/react-jigsaw-app';
import type {
    JigsawGameSession,
    JigsawGameTransport,
    JigsawGameVisibility,
    PrivateJigsawGameSession,
} from './types';
import {jigsawPerformanceNames, measureJigsawPerformance} from '@umkehr/react-jigsaw-app';

const DB_NAME = 'umkehr:jigsaw-strangers';
const DB_VERSION = 1;
const GAME_KIND = 'umkehr.react-crdt.jigsaw-strangers.game';
const PRIVATE_GAME_KIND = 'umkehr.react-crdt.jigsaw-strangers.private-game';
const GAME_RECORD_VERSION = 1;
const PRIVATE_GAME_RECORD_VERSION = 1;
const currentSchemaFingerprintHash = schemaFingerprintHash(jigsawApp);

export type SavedJigsawGameSummary = {
    gameId: string;
    title: string;
    visibility: JigsawGameVisibility;
    transport: JigsawGameTransport;
    createdAt: string;
    updatedAt: string;
    publicCreatedAt?: string;
    publicExpiresAt?: string;
    artifactCount: number;
    completed: boolean;
    completionPercent: number;
};

export type SavedPrivateJigsawGameSummary = Omit<
    SavedJigsawGameSummary,
    'visibility' | 'publicCreatedAt' | 'publicExpiresAt'
>;

export type PersistedGameRecord = {
    kind: typeof GAME_KIND | typeof PRIVATE_GAME_KIND;
    version: typeof GAME_RECORD_VERSION | typeof PRIVATE_GAME_RECORD_VERSION;
    gameId: string;
    title: string;
    visibility?: JigsawGameVisibility;
    transport?: JigsawGameTransport;
    createdAt: string;
    updatedAt: string;
    publicCreatedAt?: string;
    publicExpiresAt?: string;
    publicLobby?: JigsawGameSession['publicLobby'];
    schemaVersion: number;
    schemaFingerprintHash: string;
    history: JigsawGameSession['history'];
    artifactManifest: ArtifactManifestEntry[];
};

export type PersistedPrivateGameRecord = PersistedGameRecord & {visibility?: 'private'};

export type PersistedGameArtifactRecord = {
    key: string;
    gameId: string;
    artifactId: string;
    artifact: SerializedArtifact;
};

export type PersistedPrivateGameArtifactRecord = PersistedGameArtifactRecord;

export type PrivateGamePersistenceDriver = {
    save(
        game: PersistedGameRecord,
        artifacts: PersistedGameArtifactRecord[],
    ): Promise<PersistenceSaveResult>;
    listGames(): Promise<unknown[]>;
    loadGame(gameId: string): Promise<{game: unknown | null; artifacts: unknown[]}>;
    deleteGame(gameId: string): Promise<void>;
};

type PersistenceSaveResult = {
    artifactWrites: number;
    artifactDeletes: number;
};

interface JigsawStrangersDb extends DBSchema {
    games: {
        key: string;
        value: PersistedGameRecord;
    };
    artifacts: {
        key: string;
        value: PersistedGameArtifactRecord;
        indexes: {
            gameId: string;
        };
    };
}

export async function saveJigsawGameSession(session: JigsawGameSession): Promise<void> {
    const startedAt = performance.now();
    const history = cloneSerializableCrdtLocalHistory(session.history);
    const artifacts = session.artifacts;
    const game: PersistedGameRecord = {
        kind: GAME_KIND,
        version: GAME_RECORD_VERSION,
        gameId: session.gameId,
        title: session.title,
        visibility: session.visibility,
        transport: session.transport,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
        ...(session.publicCreatedAt ? {publicCreatedAt: session.publicCreatedAt} : {}),
        ...(session.publicExpiresAt ? {publicExpiresAt: session.publicExpiresAt} : {}),
        ...(session.publicLobby ? {publicLobby: session.publicLobby} : {}),
        schemaVersion: jigsawApp.schemaVersion,
        schemaFingerprintHash: currentSchemaFingerprintHash,
        history,
        artifactManifest: artifacts.map(manifestEntryForArtifact),
    };
    const result = await enqueueGameSave(session.gameId, () =>
        driver().save(
            game,
            artifacts.map((artifact) => ({
                key: artifactRecordKey(session.gameId, artifact.id),
                gameId: session.gameId,
                artifactId: artifact.id,
                artifact,
            })),
        ),
    );
    measureJigsawPerformance(jigsawPerformanceNames.persistenceSave, startedAt, {
        gameId: session.gameId,
        artifactCount: artifacts.length,
        artifactWrites: result.artifactWrites,
        artifactDeletes: result.artifactDeletes,
    });
}

export async function savePrivateJigsawGameSession(
    session: PrivateJigsawGameSession,
): Promise<void> {
    await saveJigsawGameSession({...session, visibility: 'private'});
}

export async function listSavedJigsawGames(): Promise<SavedJigsawGameSummary[]> {
    const games = await driver().listGames();
    const summaries = await Promise.all(games.map((game) => gameRecordToSummary(game)));
    return summaries
        .filter((summary): summary is SavedJigsawGameSummary => summary !== null)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function listSavedPrivateJigsawGames(): Promise<SavedPrivateJigsawGameSummary[]> {
    return (await listSavedJigsawGames())
        .filter((summary) => summary.visibility === 'private')
        .map(
            ({
                visibility: _visibility,
                publicCreatedAt: _publicCreatedAt,
                publicExpiresAt: _publicExpiresAt,
                ...summary
            }) => summary,
        );
}

export async function loadJigsawGameSession(gameId: string): Promise<JigsawGameSession | null> {
    const startedAt = performance.now();
    const {game, artifacts} = await driver().loadGame(gameId);
    const record = validatePersistedGameRecord(game);
    if (!record) return null;
    const serializedArtifacts = validateArtifactRecords(record, artifacts);
    if (!serializedArtifacts) return null;
    const session: JigsawGameSession = {
        gameId: record.gameId,
        title: record.title,
        visibility: record.visibility ?? 'private',
        transport: record.transport ?? 'peer-mesh',
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        ...(record.publicCreatedAt ? {publicCreatedAt: record.publicCreatedAt} : {}),
        ...(record.publicExpiresAt ? {publicExpiresAt: record.publicExpiresAt} : {}),
        ...(record.publicLobby ? {publicLobby: record.publicLobby} : {}),
        history: hydrateCrdtLocalHistoryForApp(record.history, jigsawApp),
        artifacts: serializedArtifacts,
    };
    loadSerializedArtifacts(jigsawArtifactStore, session.artifacts);
    measureJigsawPerformance(jigsawPerformanceNames.persistenceLoad, startedAt, {
        gameId,
        artifactCount: serializedArtifacts.length,
    });
    return session;
}

export async function loadPrivateJigsawGameSession(
    gameId: string,
): Promise<PrivateJigsawGameSession | null> {
    const session = await loadJigsawGameSession(gameId);
    return session?.visibility === 'private' ? (session as PrivateJigsawGameSession) : null;
}

export async function deleteJigsawGame(gameId: string): Promise<void> {
    await driver().deleteGame(gameId);
}

export async function deletePrivateJigsawGame(gameId: string): Promise<void> {
    await deleteJigsawGame(gameId);
}

export function createMemoryPrivateGamePersistenceDriver(
    initialGames: unknown[] = [],
    initialArtifacts: unknown[] = [],
): PrivateGamePersistenceDriver & {
    games: Map<string, unknown>;
    artifacts: Map<string, unknown>;
    stats: {gameWrites: number; artifactWrites: number; artifactDeletes: number};
} {
    const games = new Map<string, unknown>();
    const artifacts = new Map<string, unknown>();
    for (const game of initialGames) {
        if (isRecord(game) && typeof game.gameId === 'string')
            games.set(game.gameId, structuredClone(game));
    }
    for (const artifact of initialArtifacts) {
        if (isRecord(artifact) && typeof artifact.key === 'string') {
            artifacts.set(artifact.key, structuredClone(artifact));
        }
    }
    const stats = {gameWrites: 0, artifactWrites: 0, artifactDeletes: 0};
    return {
        games,
        artifacts,
        stats,
        async save(game, nextArtifacts) {
            const existing = games.get(game.gameId);
            const rewriteArtifacts =
                !isRecord(existing) ||
                !sameArtifactManifest(existing.artifactManifest, game.artifactManifest);
            games.set(game.gameId, structuredClone(game));
            stats.gameWrites += 1;
            let artifactDeletes = 0;
            let artifactWrites = 0;
            if (rewriteArtifacts) {
                for (const [key, artifact] of artifacts) {
                    if (isRecord(artifact) && artifact.gameId === game.gameId) {
                        artifacts.delete(key);
                        artifactDeletes += 1;
                    }
                }
                for (const artifact of nextArtifacts) {
                    artifacts.set(artifact.key, structuredClone(artifact));
                    artifactWrites += 1;
                }
            }
            stats.artifactDeletes += artifactDeletes;
            stats.artifactWrites += artifactWrites;
            return {artifactDeletes, artifactWrites};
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
    saveQueues.clear();
    await deleteDB(DB_NAME);
}

async function gameRecordToSummary(input: unknown): Promise<SavedJigsawGameSummary | null> {
    const record = validatePersistedGameRecord(input);
    if (!record) return null;
    const {artifacts} = await driver().loadGame(record.gameId);
    const serializedArtifacts = validateArtifactRecords(record, artifacts);
    if (!serializedArtifacts) return null;
    const progress = persistedGameProgress(record, serializedArtifacts);
    return {
        gameId: record.gameId,
        title: record.title,
        visibility: record.visibility ?? 'private',
        transport: record.transport ?? 'peer-mesh',
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        ...(record.publicCreatedAt ? {publicCreatedAt: record.publicCreatedAt} : {}),
        ...(record.publicExpiresAt ? {publicExpiresAt: record.publicExpiresAt} : {}),
        artifactCount: record.artifactManifest.length,
        completed: progress.completed,
        completionPercent: progress.completionPercent,
    };
}

function persistedGameProgress(record: PersistedGameRecord, artifacts: SerializedArtifact[]) {
    const boardArtifact = artifacts.find((artifact) => artifact.id === JIGSAW_BOARD_ARTIFACT_ID);
    const emptyProgress = {completed: false, completionPercent: 0};
    if (
        !boardArtifact ||
        boardArtifact.kind !== JIGSAW_BOARD_KIND ||
        boardArtifact.version !== JIGSAW_BOARD_VERSION
    ) {
        return emptyProgress;
    }
    const board = normalizeJigsawBoardArtifact(boardArtifact.data);
    if (!board) return emptyProgress;
    if (
        boardArtifact.fingerprintHash !== artifactFingerprintHash(boardArtifact.data) &&
        boardArtifact.fingerprintHash !== artifactFingerprintHash(board)
    ) {
        return emptyProgress;
    }
    const completed = isJigsawPuzzleComplete(board, record.history.doc.state);
    const {completionRatio} = jigsawCompletionStats(board, record.history.doc.state);
    return {
        completed,
        completionPercent: jigsawLobbyCompletionPercent(completionRatio, completed),
    };
}

function validatePersistedGameRecord(input: unknown): PersistedGameRecord | null {
    if (!isRecord(input)) return null;
    if (input.kind !== GAME_KIND && input.kind !== PRIVATE_GAME_KIND) return null;
    if (input.version !== GAME_RECORD_VERSION && input.version !== PRIVATE_GAME_RECORD_VERSION)
        return null;
    if (typeof input.gameId !== 'string' || input.gameId.length === 0) return null;
    if (typeof input.title !== 'string' || input.title.length === 0) return null;
    const visibility = visibilityForPersistedRecord(input);
    if (!visibility) return null;
    const transport = transportForPersistedRecord(input);
    if (!transport) return null;
    if (!isIsoishString(input.createdAt) || !isIsoishString(input.updatedAt)) return null;
    if (input.publicCreatedAt !== undefined && !isIsoishString(input.publicCreatedAt)) return null;
    if (input.publicExpiresAt !== undefined && !isIsoishString(input.publicExpiresAt)) return null;
    const publicLobby =
        input.publicLobby === undefined
            ? undefined
            : validatePublicLobbyMetadata(input.publicLobby);
    if (input.publicLobby !== undefined && !publicLobby) return null;
    if (input.schemaVersion !== jigsawApp.schemaVersion) return null;
    if (input.schemaFingerprintHash !== currentSchemaFingerprintHash) return null;
    const history = validateHistory(input.history);
    if (!history) return null;
    const artifactManifest = validateArtifactManifest(input.artifactManifest);
    if (!artifactManifest) return null;
    return {
        kind: input.kind,
        version: input.version,
        gameId: input.gameId,
        title: input.title,
        visibility,
        transport,
        createdAt: input.createdAt,
        updatedAt: input.updatedAt,
        ...(input.publicCreatedAt ? {publicCreatedAt: input.publicCreatedAt} : {}),
        ...(input.publicExpiresAt ? {publicExpiresAt: input.publicExpiresAt} : {}),
        ...(publicLobby ? {publicLobby} : {}),
        schemaVersion: input.schemaVersion,
        schemaFingerprintHash: input.schemaFingerprintHash,
        history,
        artifactManifest,
    };
}

function transportForPersistedRecord(input: Record<string, unknown>): JigsawGameTransport | null {
    if (input.transport === undefined) return 'peer-mesh';
    return input.transport === 'peer-mesh' || input.transport === 'persisted'
        ? input.transport
        : null;
}

function validatePublicLobbyMetadata(input: unknown): JigsawGameSession['publicLobby'] | null {
    if (!isRecord(input)) return null;
    if (input.kind !== 'jigsaw' || !isRecord(input.metadata)) return null;
    const metadata: Record<string, string> = {};
    const entries = Object.entries(input.metadata);
    if (entries.length > 10) return null;
    for (const [key, value] of entries) {
        if (typeof value !== 'string' || key.length === 0 || key.length > 40 || value.length > 160)
            return null;
        metadata[key] = value;
    }
    return {
        kind: 'jigsaw',
        metadata,
    };
}

function validateHistory(input: unknown): JigsawGameSession['history'] | null {
    if (!isRecord(input)) return null;
    if (!isRecord(input.base) || !isRecord(input.doc) || !Array.isArray(input.updates)) return null;
    const history = input as JigsawGameSession['history'];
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
    game: PersistedGameRecord,
    input: unknown[],
): SerializedArtifact[] | null {
    const records: PersistedGameArtifactRecord[] = [];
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
): PersistedGameArtifactRecord | null {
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

function visibilityForPersistedRecord(input: Record<string, unknown>): JigsawGameVisibility | null {
    if (input.kind === PRIVATE_GAME_KIND) return 'private';
    if (input.visibility === 'private' || input.visibility === 'public') return input.visibility;
    return null;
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
const saveQueues = new Map<string, Promise<unknown>>();

async function enqueueGameSave<T>(gameId: string, save: () => Promise<T>): Promise<T> {
    const previous = saveQueues.get(gameId) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(save);
    saveQueues.set(gameId, next);
    try {
        return await next;
    } finally {
        if (saveQueues.get(gameId) === next) saveQueues.delete(gameId);
    }
}

function driver() {
    activeDriver ??= indexedDbPrivateGamePersistenceDriver();
    return activeDriver;
}

function indexedDbPrivateGamePersistenceDriver(): PrivateGamePersistenceDriver {
    return {
        async save(game, artifacts) {
            const db = await openJigsawStrangersDb();
            const tx = db.transaction(['games', 'artifacts'], 'readwrite');
            const gameStore = tx.objectStore('games');
            const existing = await gameStore.get(game.gameId);
            const rewriteArtifacts =
                !existing ||
                !sameArtifactManifest(existing.artifactManifest, game.artifactManifest);
            await gameStore.put(game);
            const artifactStore = tx.objectStore('artifacts');
            const artifactIndex = artifactStore.index('gameId');
            let artifactDeletes = 0;
            let artifactWrites = 0;
            if (rewriteArtifacts) {
                for (const existingKey of await artifactIndex.getAllKeys(game.gameId)) {
                    await artifactStore.delete(existingKey);
                    artifactDeletes += 1;
                }
                for (const artifact of artifacts) {
                    await artifactStore.put(artifact);
                    artifactWrites += 1;
                }
            }
            await tx.done;
            return {artifactDeletes, artifactWrites};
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
            for (const key of await artifactIndex.getAllKeys(gameId))
                await artifactStore.delete(key);
            await tx.done;
        },
    };
}

function sameArtifactManifest(left: unknown, right: readonly ArtifactManifestEntry[]) {
    const parsed = validateArtifactManifest(left);
    return (
        parsed !== null &&
        parsed.length === right.length &&
        parsed.every((entry, index) => {
            const other = right[index];
            return (
                entry.id === other?.id &&
                entry.kind === other.kind &&
                entry.version === other.version &&
                entry.fingerprintHash === other.fingerprintHash
            );
        })
    );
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
