import Peer, {type DataConnection} from 'peerjs';
import {peerOptions} from '../../lib/peerjs/peerOptions';
import {
    createPrivatePresenceProbeMetadata,
    mergePrivatePresenceProbeResponses,
    PRIVATE_PRESENCE_PROBE_CONCURRENCY,
    PRIVATE_PRESENCE_PROBE_LABEL,
    PRIVATE_PRESENCE_PROBE_TIMEOUT_MS,
    PRIVATE_PRESENCE_STALE_MS,
    selectPrivatePresenceProbeCandidates,
    validatePrivatePresenceProbeResponse,
    type PrivatePresenceProbeResponse,
} from '../../lib/peerjs/privatePresenceProbe';
import {loadPrivateJigsawMeshMetadata} from './meshPersistence';
import type {SavedJigsawGameSummary} from './privateGamePersistence';

export type PrivateGameActivityStatus =
    | {kind: 'checking'}
    | {kind: 'active'; activePeerCount: number; checkedAt: number}
    | {kind: 'inactive'; checkedAt: number}
    | {kind: 'unknown'; checkedAt: number; message?: string};

export type PrivateGameActivityResult = Exclude<PrivateGameActivityStatus, {kind: 'checking'}>;

type PrivateGameProbeDriver = (input: {
    games: SavedJigsawGameSummary[];
    force?: boolean;
    signal?: AbortSignal;
    now?: number;
}) => Promise<Map<string, PrivateGameActivityResult>>;

const activityCache = new Map<string, PrivateGameActivityResult>();
let driverOverride: PrivateGameProbeDriver | null = null;

export function cachedPrivateGameActivity(
    gameId: string,
    now = Date.now(),
): PrivateGameActivityResult | null {
    const cached = activityCache.get(gameId) ?? null;
    if (!cached) return null;
    return now - cached.checkedAt < PRIVATE_PRESENCE_STALE_MS ? cached : null;
}

export function clearPrivateGameActivityCache(gameId: string) {
    activityCache.delete(gameId);
}

export function setPrivateGameActivityProbeDriverForTests(driver: PrivateGameProbeDriver | null) {
    driverOverride = driver;
}

export function resetPrivateGameActivityProbeForTests() {
    driverOverride = null;
    activityCache.clear();
}

export async function probePrivateGameActivities(input: {
    games: SavedJigsawGameSummary[];
    force?: boolean;
    signal?: AbortSignal;
    now?: number;
}): Promise<Map<string, PrivateGameActivityResult>> {
    const driver = driverOverride ?? defaultProbePrivateGameActivities;
    return driver(input);
}

async function defaultProbePrivateGameActivities({
    games,
    force = false,
    signal,
    now = Date.now(),
}: {
    games: SavedJigsawGameSummary[];
    force?: boolean;
    signal?: AbortSignal;
    now?: number;
}): Promise<Map<string, PrivateGameActivityResult>> {
    const results = new Map<string, PrivateGameActivityResult>();
    const gamesToProbe: Array<{game: SavedJigsawGameSummary; candidates: string[]}> = [];

    for (const game of games) {
        if (game.visibility !== 'private' || game.completed) continue;
        const cached = force ? null : cachedPrivateGameActivity(game.gameId, now);
        if (cached) {
            results.set(game.gameId, cached);
            continue;
        }
        const metadata = await loadPrivateJigsawMeshMetadata(game.gameId).catch(() => null);
        throwIfAborted(signal);
        if (!metadata) {
            const inactive = cacheActivity(game.gameId, {kind: 'inactive', checkedAt: now});
            results.set(game.gameId, inactive);
            continue;
        }
        const candidates = selectPrivatePresenceProbeCandidates(metadata).map((peer) => peer.peerId);
        if (candidates.length === 0) {
            const inactive = cacheActivity(game.gameId, {kind: 'inactive', checkedAt: now});
            results.set(game.gameId, inactive);
            continue;
        }
        gamesToProbe.push({game, candidates});
    }

    if (gamesToProbe.length === 0) return results;

    let peer: Peer | null = null;
    try {
        peer = new Peer(peerOptions());
        const requesterPeerId = await openPeer(peer, signal);
        const peerErrorListeners: Array<(error: unknown) => void> = [];
        const onPeerError = (error: unknown) => {
            for (const listener of peerErrorListeners) listener(error);
        };
        peer.on('error', onPeerError);
        try {
            const responsesByGameId = new Map<string, PrivatePresenceProbeResponse[]>();
            const probeTasks = gamesToProbe.flatMap(({game, candidates}) =>
                candidates.map((candidatePeerId) => ({gameId: game.gameId, candidatePeerId})),
            );
            await runLimited(
                probeTasks,
                PRIVATE_PRESENCE_PROBE_CONCURRENCY,
                async ({gameId, candidatePeerId}) => {
                    const response = await probeCandidate({
                        peer: peer!,
                        requesterPeerId,
                        candidatePeerId,
                        docId: gameId,
                        signal,
                        onPeerError(listener) {
                            peerErrorListeners.push(listener);
                            return () => {
                                const index = peerErrorListeners.indexOf(listener);
                                if (index >= 0) peerErrorListeners.splice(index, 1);
                            };
                        },
                    });
                    if (!response) return;
                    const responses = responsesByGameId.get(gameId) ?? [];
                    responses.push(response);
                    responsesByGameId.set(gameId, responses);
                },
            );
            throwIfAborted(signal);
            for (const {game} of gamesToProbe) {
                const merged = mergePrivatePresenceProbeResponses(responsesByGameId.get(game.gameId) ?? [], {
                    docId: game.gameId,
                    requesterPeerId,
                });
                const result: PrivateGameActivityResult =
                    merged.activePeerCount > 0
                        ? {
                              kind: 'active',
                              activePeerCount: merged.activePeerCount,
                              checkedAt: now,
                          }
                        : {kind: 'inactive', checkedAt: now};
                results.set(game.gameId, cacheActivity(game.gameId, result));
            }
        } finally {
            peer.off('error', onPeerError);
        }
    } catch (error) {
        if (isAbortError(error)) throw error;
        for (const {game} of gamesToProbe) {
            const unknown = cacheActivity(game.gameId, {
                kind: 'unknown',
                checkedAt: now,
                message: errorMessage(error),
            });
            results.set(game.gameId, unknown);
        }
    } finally {
        if (peer && !peer.destroyed) peer.destroy();
    }

    return results;
}

function cacheActivity<T extends PrivateGameActivityResult>(gameId: string, status: T): T {
    activityCache.set(gameId, status);
    return status;
}

function openPeer(peer: Peer, signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) return Promise.reject(abortError());
    return new Promise((resolve, reject) => {
        let timeout: ReturnType<typeof setTimeout> | null = null;
        const finish = (complete: () => void) => {
            if (timeout) clearTimeout(timeout);
            peer.off('open', onOpen);
            peer.off('error', onError);
            signal?.removeEventListener('abort', onAbort);
            complete();
        };
        const onOpen = (peerId: string) => finish(() => resolve(peerId));
        const onError = (error: unknown) => finish(() => reject(error));
        const onAbort = () => finish(() => reject(abortError()));
        timeout = setTimeout(() => finish(() => reject(new Error('Timed out opening PeerJS probe peer.'))), PRIVATE_PRESENCE_PROBE_TIMEOUT_MS);
        peer.once('open', onOpen);
        peer.once('error', onError);
        signal?.addEventListener('abort', onAbort, {once: true});
    });
}

function probeCandidate({
    peer,
    requesterPeerId,
    candidatePeerId,
    docId,
    signal,
    onPeerError,
}: {
    peer: Peer;
    requesterPeerId: string;
    candidatePeerId: string;
    docId: string;
    signal?: AbortSignal;
    onPeerError(listener: (error: unknown) => void): () => void;
}): Promise<PrivatePresenceProbeResponse | null> {
    if (signal?.aborted) return Promise.reject(abortError());
    return new Promise((resolve, reject) => {
        let conn: DataConnection | null = null;
        let timeout: ReturnType<typeof setTimeout> | null = null;
        let disposePeerError = () => {};
        const finish = (complete: () => void) => {
            if (timeout) clearTimeout(timeout);
            disposePeerError();
            conn?.off('data', onData);
            conn?.off('error', onError);
            conn?.off('close', onClose);
            signal?.removeEventListener('abort', onAbort);
            conn?.close();
            complete();
        };
        const onData = (input: unknown) => {
            const response = validatePrivatePresenceProbeResponse(input, docId);
            finish(() => resolve(response));
        };
        const onError = () => finish(() => resolve(null));
        const onClose = () => finish(() => resolve(null));
        const onAbort = () => finish(() => reject(abortError()));
        timeout = setTimeout(() => finish(() => resolve(null)), PRIVATE_PRESENCE_PROBE_TIMEOUT_MS);
        disposePeerError = onPeerError((error) => {
            const unavailablePeerId = peerUnavailableErrorPeerId(error);
            if (unavailablePeerId === candidatePeerId) finish(() => resolve(null));
        });
        try {
            conn = peer.connect(candidatePeerId, {
                label: PRIVATE_PRESENCE_PROBE_LABEL,
                serialization: 'binary',
                reliable: false,
                metadata: createPrivatePresenceProbeMetadata({
                    docId,
                    requesterActor: requesterPeerId,
                }),
            });
            conn.on('data', onData);
            conn.on('error', onError);
            conn.on('close', onClose);
            signal?.addEventListener('abort', onAbort, {once: true});
        } catch (error) {
            finish(() => reject(error));
        }
    });
}

async function runLimited<T>(
    items: readonly T[],
    limit: number,
    task: (item: T) => Promise<void>,
) {
    let nextIndex = 0;
    const workers = Array.from({length: Math.min(limit, items.length)}, async () => {
        while (nextIndex < items.length) {
            const item = items[nextIndex++]!;
            await task(item);
        }
    });
    await Promise.all(workers);
}

function throwIfAborted(signal: AbortSignal | undefined) {
    if (signal?.aborted) throw abortError();
}

function abortError() {
    return new DOMException('Private game activity probe cancelled.', 'AbortError');
}

function isAbortError(error: unknown) {
    return error instanceof DOMException && error.name === 'AbortError';
}

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
}

function peerUnavailableErrorPeerId(error: unknown): string | null {
    const message = errorMessage(error);
    const match = /^Could not connect to peer ([^\s.]+)\.?$/.exec(message);
    if (!match) return null;
    if (isRecord(error) && 'type' in error && error.type !== 'peer-unavailable') return null;
    return match[1];
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
