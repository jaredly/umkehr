import {useEffect, useMemo, useRef, useState} from 'react';
import {
    deleteJigsawGame,
    listSavedJigsawGames,
    loadJigsawGameSession,
    type SavedJigsawGameSummary,
} from './privateGamePersistence';
import {publicLobbyClient} from './publicLobbyClientForApp';
import {PUBLIC_JIGSAW_KIND, type PublicGameLobbyEntry} from './publicLobbyTypes';
import type {JigsawStrangersRoute} from './types';
import {runCachedPeerSelfTest, type PeerSelfTestStatus} from '@umkehr/peerjs';
import {peerSelfTestFailureMessage} from './peerSelfTestUi';
import {
    cachedPrivateGameActivity,
    clearPrivateGameActivityCache,
    probePrivateGameActivities,
    type PrivateGameActivityStatus,
} from './privateGameActivityProbe';
import {JigsawStrangersNewGameModal} from './JigsawStrangersNewGameModal';
import {JigsawStrangersPersistedDirectory} from './JigsawStrangersPersistedDirectory';

type LoadState<T> =
    | {kind: 'loading'; items?: T[]}
    | {kind: 'ready'; items: T[]}
    | {kind: 'error'; message: string; items?: T[]};

type BusyGame = {gameId: string; action: 'resume' | 'delete'} | null;

export function JigsawStrangersHome({setRoute}: {setRoute(route: JigsawStrangersRoute): void}) {
    const [publicState, setPublicState] = useState<LoadState<PublicGameLobbyEntry>>({
        kind: 'loading',
    });
    const [savedState, setSavedState] = useState<LoadState<SavedJigsawGameSummary>>({
        kind: 'loading',
    });
    const [peerSelfTest, setPeerSelfTest] = useState<PeerSelfTestStatus | null>(null);
    const [privateActivity, setPrivateActivity] = useState<
        Record<string, PrivateGameActivityStatus>
    >({});
    const [privateActivityRefresh, setPrivateActivityRefresh] = useState(0);
    const [busyGame, setBusyGame] = useState<BusyGame>(null);
    const [createOpen, setCreateOpen] = useState(false);
    const [accountOpen, setAccountOpen] = useState(false);
    const [canPersist, setCanPersist] = useState(false);
    const activityProbeAbortRef = useRef<AbortController | null>(null);
    const lastPrivateActivityRefreshRef = useRef(0);
    const accountTriggerRef = useRef<HTMLButtonElement | null>(null);
    const restoreAccountFocusRef = useRef(false);

    const publicGames = itemsForState(publicState);
    const allSavedGames = itemsForState(savedState);
    const savedGames = useMemo(
        () => allSavedGames.filter((game) => game.transport === 'peer-mesh'),
        [allSavedGames],
    );
    const savedByGameId = useMemo(
        () => new Map(savedGames.map((game) => [game.gameId, game])),
        [savedGames],
    );
    const publicByGameId = useMemo(
        () => new Map(publicGames.map((game) => [game.gameId, game])),
        [publicGames],
    );

    useEffect(() => {
        let cancelled = false;
        publicLobbyClient()
            .listGames({kind: PUBLIC_JIGSAW_KIND})
            .then((games) => {
                if (!cancelled) setPublicState({kind: 'ready', items: games});
            })
            .catch((error) => {
                if (!cancelled) setPublicState({kind: 'error', message: publicErrorMessage(error)});
            });
        listSavedJigsawGames()
            .then((games) => {
                if (!cancelled) setSavedState({kind: 'ready', items: games});
            })
            .catch((error) => {
                if (!cancelled) setSavedState({kind: 'error', message: savedErrorMessage(error)});
            });
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        if (savedState.kind === 'loading') return;
        const privateProbeGames = savedGames.filter(
            (game) => game.visibility === 'private' && !game.completed,
        );
        const savedGameIds = new Set(savedGames.map((game) => game.gameId));
        const now = Date.now();
        const force = privateActivityRefresh !== lastPrivateActivityRefreshRef.current;
        lastPrivateActivityRefreshRef.current = privateActivityRefresh;
        if (privateProbeGames.length === 0) {
            setPrivateActivity((current) => removeMissingActivity(current, savedGameIds));
            return;
        }

        setPrivateActivity((current) => {
            const next = removeMissingActivity(current, savedGameIds);
            for (const game of privateProbeGames) {
                const cached = force ? null : cachedPrivateGameActivity(game.gameId, now);
                next[game.gameId] = cached ?? {kind: 'checking'};
            }
            return next;
        });

        const controller = new AbortController();
        activityProbeAbortRef.current?.abort();
        activityProbeAbortRef.current = controller;
        probePrivateGameActivities({
            games: privateProbeGames,
            force,
            signal: controller.signal,
            now,
        })
            .then((results) => {
                if (controller.signal.aborted) return;
                setPrivateActivity((current) => {
                    const next = removeMissingActivity(current, savedGameIds);
                    for (const game of privateProbeGames) {
                        next[game.gameId] = results.get(game.gameId) ??
                            next[game.gameId] ?? {kind: 'inactive', checkedAt: now};
                    }
                    return next;
                });
            })
            .catch((error) => {
                if (controller.signal.aborted) return;
                setPrivateActivity((current) => {
                    const next = removeMissingActivity(current, savedGameIds);
                    for (const game of privateProbeGames) {
                        next[game.gameId] = {
                            kind: 'unknown',
                            checkedAt: now,
                            message: savedErrorMessage(error),
                        };
                    }
                    return next;
                });
            });

        return () => {
            controller.abort();
            if (activityProbeAbortRef.current === controller) activityProbeAbortRef.current = null;
        };
    }, [privateActivityRefresh, savedGames, savedState.kind]);

    useEffect(() => {
        let cancelled = false;
        runCachedPeerSelfTest().then((result) => {
            if (!cancelled) setPeerSelfTest(result);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        if (accountOpen || !restoreAccountFocusRef.current) return;
        restoreAccountFocusRef.current = false;
        accountTriggerRef.current?.focus();
    }, [accountOpen]);

    const activeRows = publicGames.map((game) => ({
        publicGame: game,
        savedGame: savedByGameId.get(game.gameId),
    }));
    const activePrivateRows = savedGames
        .filter(
            (game) =>
                game.visibility === 'private' &&
                !game.completed &&
                privateActivity[game.gameId]?.kind === 'active',
        )
        .map((game) => ({
            savedGame: game,
            activity: privateActivity[game.gameId] as Extract<
                PrivateGameActivityStatus,
                {kind: 'active'}
            >,
        }));
    const inactiveRows = savedGames.filter(
        (game) =>
            !publicByGameId.has(game.gameId) &&
            !(
                game.visibility === 'private' &&
                !game.completed &&
                privateActivity[game.gameId]?.kind === 'active'
            ),
    );
    const privateChecking = savedGames.some(
        (game) =>
            game.visibility === 'private' && privateActivity[game.gameId]?.kind === 'checking',
    );

    const refreshActiveGames = () => {
        setPublicState({kind: 'loading', items: publicGames});
        setPrivateActivityRefresh((value) => value + 1);
        publicLobbyClient()
            .listGames({kind: PUBLIC_JIGSAW_KIND})
            .then((games) => setPublicState({kind: 'ready', items: games}))
            .catch((error) =>
                setPublicState({
                    kind: 'error',
                    message: publicErrorMessage(error),
                    items: publicGames,
                }),
            );
    };

    const refreshSavedGames = async () => {
        const games = await listSavedJigsawGames();
        setSavedState({kind: 'ready', items: games});
        return games;
    };

    const resumeGame = async (gameId: string) => {
        setBusyGame({gameId, action: 'resume'});
        try {
            const session = await loadJigsawGameSession(gameId);
            if (!session) throw new Error('That saved game could not be loaded.');
            setRoute({
                kind: 'playing',
                session,
                source: session.visibility === 'public' ? 'resumed-public' : 'resumed',
            });
        } catch (error) {
            setSavedState({kind: 'error', message: savedErrorMessage(error), items: savedGames});
            setBusyGame(null);
        }
    };

    const deleteLocalGame = async (gameId: string) => {
        setBusyGame({gameId, action: 'delete'});
        activityProbeAbortRef.current?.abort();
        clearPrivateGameActivityCache(gameId);
        setPrivateActivity((current) => omitActivity(current, gameId));
        try {
            await deleteJigsawGame(gameId);
            await refreshSavedGames();
        } catch (error) {
            setSavedState({kind: 'error', message: savedErrorMessage(error), items: savedGames});
        } finally {
            setBusyGame(null);
        }
    };

    return (
        <main className="jigsawStrangersScreen jigsawStrangersHome">
            <section
                className="jigsawStrangersPanel jigsawStrangersHomePanel"
                aria-labelledby="jigsaw-strangers-title"
            >
                <div className="jigsawStrangersHomeIntro">
                    <div>
                        <h1 id="jigsaw-strangers-title">Puzzles With Strangers</h1>
                        <p>
                            Live peer-to-peer jigsaw games for private invites or public lobby play.
                        </p>
                    </div>
                    <div className="jigsawStrangersActions jigsawStrangersHomeActions">
                        <button type="button" onClick={() => setCreateOpen(true)}>
                            Create new game
                        </button>
                        <button
                            ref={accountTriggerRef}
                            type="button"
                            className="jigsawStrangersAccountButton"
                            aria-label="Account"
                            aria-haspopup="dialog"
                            aria-expanded={accountOpen}
                            title="Account"
                            onClick={() => setAccountOpen(true)}
                        >
                            <AccountCogIcon />
                        </button>
                    </div>
                </div>

                <PeerSelfTestNotice status={peerSelfTest} />

                <JigsawStrangersPersistedDirectory
                    setRoute={setRoute}
                    onOwnerChange={setCanPersist}
                    accountOpen={accountOpen}
                    onAccountClose={() => {
                        restoreAccountFocusRef.current = true;
                        setAccountOpen(false);
                    }}
                />

                <section
                    className="jigsawStrangersHomeSection"
                    aria-labelledby="jigsaw-strangers-active-title"
                >
                    <div className="jigsawStrangersSectionHeader">
                        <h2 id="jigsaw-strangers-active-title">Active games</h2>
                        <button
                            type="button"
                            className="jigsawStrangersTextButton"
                            onClick={refreshActiveGames}
                        >
                            Refresh
                        </button>
                    </div>
                    {publicState.kind === 'loading' && !publicGames.length ? (
                        <div className="jigsawStrangersEmptyState" role="status">
                            Loading active games...
                        </div>
                    ) : null}
                    {publicState.kind === 'error' ? (
                        <p className="jigsawStrangersFormError" role="alert">
                            {publicState.message}
                        </p>
                    ) : null}
                    {publicState.kind === 'ready' &&
                    !activeRows.length &&
                    !activePrivateRows.length &&
                    privateChecking ? (
                        <div className="jigsawStrangersEmptyState" role="status">
                            Checking saved private games...
                        </div>
                    ) : null}
                    {publicState.kind === 'ready' &&
                    !activeRows.length &&
                    !activePrivateRows.length &&
                    !privateChecking ? (
                        <div className="jigsawStrangersEmptyState" role="status">
                            No active games are open.
                        </div>
                    ) : null}
                    {activeRows.length || activePrivateRows.length ? (
                        <ul className="jigsawStrangersSavedList" aria-label="Active games">
                            {activeRows.map((row) => (
                                <ActiveGameRow
                                    key={row.publicGame.gameId}
                                    publicGame={row.publicGame}
                                    savedGame={row.savedGame}
                                    busyGame={busyGame}
                                    onJoin={() =>
                                        setRoute({
                                            kind: 'joining-public',
                                            gameId: row.publicGame.gameId,
                                        })
                                    }
                                    onResume={() =>
                                        row.savedGame && resumeGame(row.savedGame.gameId)
                                    }
                                    onClearLocalData={() =>
                                        row.savedGame && deleteLocalGame(row.savedGame.gameId)
                                    }
                                />
                            ))}
                            {activePrivateRows.map((row) => (
                                <ActivePrivateSavedGameRow
                                    key={`private-${row.savedGame.gameId}`}
                                    game={row.savedGame}
                                    activity={row.activity}
                                    busyGame={busyGame}
                                    onResume={() => resumeGame(row.savedGame.gameId)}
                                    onDelete={() => deleteLocalGame(row.savedGame.gameId)}
                                />
                            ))}
                        </ul>
                    ) : null}
                </section>

                <section
                    className="jigsawStrangersHomeSection"
                    aria-labelledby="jigsaw-strangers-inactive-title"
                >
                    <div className="jigsawStrangersSectionHeader">
                        <h2 id="jigsaw-strangers-inactive-title">Inactive saved games</h2>
                    </div>
                    {savedState.kind === 'loading' && !savedGames.length ? (
                        <div className="jigsawStrangersEmptyState" role="status">
                            Loading saved games...
                        </div>
                    ) : null}
                    {savedState.kind === 'error' ? (
                        <p className="jigsawStrangersFormError" role="alert">
                            {savedState.message}
                        </p>
                    ) : null}
                    {savedState.kind === 'ready' && !inactiveRows.length ? (
                        <div className="jigsawStrangersEmptyState" role="status">
                            No inactive saved games yet.
                        </div>
                    ) : null}
                    {inactiveRows.length ? (
                        <ul className="jigsawStrangersSavedList" aria-label="Inactive saved games">
                            {inactiveRows.map((game) => (
                                <InactiveSavedGameRow
                                    key={game.gameId}
                                    game={game}
                                    activity={privateActivity[game.gameId]}
                                    busyGame={busyGame}
                                    onResume={() => resumeGame(game.gameId)}
                                    onDelete={() => deleteLocalGame(game.gameId)}
                                />
                            ))}
                        </ul>
                    ) : null}
                </section>
            </section>
            {createOpen ? (
                <JigsawStrangersNewGameModal
                    onClose={() => setCreateOpen(false)}
                    setRoute={setRoute}
                    canPersist={canPersist}
                />
            ) : null}
        </main>
    );
}

function AccountCogIcon() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M9.6 3.4 10.2 2h3.6l.6 1.4 1.3.6 1.5-.5 2.5 2.5-.5 1.5.6 1.3 1.4.6V13l-1.4.6-.6 1.3.5 1.5-2.5 2.5-1.5-.5-1.3.6-.6 1.4h-3.6L9.6 19l-1.3-.6-1.5.5-2.5-2.5.5-1.5-.6-1.3-1.4-.6V9.4l1.4-.6.6-1.3L4.3 6l2.5-2.5 1.5.5 1.3-.6Z" />
            <circle cx="12" cy="11.2" r="3.1" />
        </svg>
    );
}

function ActivePrivateSavedGameRow({
    game,
    activity,
    busyGame,
    onResume,
    onDelete,
}: {
    game: SavedJigsawGameSummary;
    activity: Extract<PrivateGameActivityStatus, {kind: 'active'}>;
    busyGame: BusyGame;
    onResume(): void;
    onDelete(): void;
}) {
    const isBusy = busyGame !== null;
    const isThisOpening = busyGame?.gameId === game.gameId && busyGame.action === 'resume';
    const isThisDeleting = busyGame?.gameId === game.gameId && busyGame.action === 'delete';
    return (
        <li className="jigsawStrangersSavedGame">
            <div className="jigsawStrangersSavedGameMain">
                <h2>{game.title}</h2>
                <dl className="jigsawStrangersSavedFacts">
                    <div>
                        <dt>Status</dt>
                        <dd>Private saved game</dd>
                    </div>
                    <div>
                        <dt>Game</dt>
                        <dd title={game.gameId}>{shortGameId(game.gameId)}</dd>
                    </div>
                    <div>
                        <dt>Active</dt>
                        <dd>{activity.activePeerCount}</dd>
                    </div>
                    <div>
                        <dt>Updated</dt>
                        <dd>{formatDateTime(game.updatedAt)}</dd>
                    </div>
                    <div>
                        <dt>Progress</dt>
                        <dd>{game.completionPercent}%</dd>
                    </div>
                    <div>
                        <dt>Artifacts</dt>
                        <dd>{game.artifactCount}</dd>
                    </div>
                </dl>
            </div>
            <div className="jigsawStrangersSavedActions">
                <button type="button" disabled={isBusy} onClick={onResume}>
                    {isThisOpening ? 'Opening...' : 'Resume'}
                </button>
                <button type="button" disabled={isBusy} onClick={onDelete}>
                    {isThisDeleting ? 'Deleting...' : 'Delete'}
                </button>
            </div>
        </li>
    );
}

function PeerSelfTestNotice({status}: {status: PeerSelfTestStatus | null}) {
    if (!status || status.kind === 'passed') return null;
    if (status.kind === 'skipped') {
        return (
            <aside className="jigsawStrangersConnectivityNotice" role="status">
                <strong>Peer-to-peer test skipped</strong>
                <span>{status.message}</span>
            </aside>
        );
    }
    return (
        <aside className="jigsawStrangersConnectivityNotice error" role="alert">
            <strong>Peer-to-peer connection test failed</strong>
            <span>{peerSelfTestFailureMessage(status)}</span>
        </aside>
    );
}

function ActiveGameRow({
    publicGame,
    savedGame,
    busyGame,
    onJoin,
    onResume,
    onClearLocalData,
}: {
    publicGame: PublicGameLobbyEntry;
    savedGame?: SavedJigsawGameSummary;
    busyGame: BusyGame;
    onJoin(): void;
    onResume(): void;
    onClearLocalData(): void;
}) {
    const isBusy = busyGame !== null;
    const isThisOpening =
        busyGame !== null &&
        savedGame !== undefined &&
        busyGame.gameId === savedGame.gameId &&
        busyGame.action === 'resume';
    const isThisDeleting =
        busyGame !== null &&
        savedGame !== undefined &&
        busyGame.gameId === savedGame.gameId &&
        busyGame.action === 'delete';
    return (
        <li className="jigsawStrangersSavedGame">
            <div className="jigsawStrangersSavedGameMain">
                <h2>{boardLabel(publicGame)}</h2>
                <dl className="jigsawStrangersSavedFacts">
                    <div>
                        <dt>Status</dt>
                        <dd>{savedGame ? 'Saved locally' : 'Public lobby'}</dd>
                    </div>
                    <div>
                        <dt>Game</dt>
                        <dd title={publicGame.gameId}>{shortGameId(publicGame.gameId)}</dd>
                    </div>
                    <div>
                        <dt>Active</dt>
                        <dd>{publicGame.activePeerCount}</dd>
                    </div>
                    <div>
                        <dt>Slots</dt>
                        <dd>
                            {publicGame.activePeerCount}/{publicGame.maxPlayers}
                        </dd>
                    </div>
                    <div>
                        <dt>Progress</dt>
                        <dd>{savedGame?.completionPercent ?? publicGame.completionPercent}%</dd>
                    </div>
                    <div>
                        <dt>Surface</dt>
                        <dd>{metadataValue(publicGame, 'surface', 'Plane')}</dd>
                    </div>
                    <div>
                        <dt>Tabs</dt>
                        <dd>{metadataValue(publicGame, 'tabs', 'Off')}</dd>
                    </div>
                    <div>
                        <dt>Time</dt>
                        <dd>{timeRemaining(publicGame.expiresAt)}</dd>
                    </div>
                    {savedGame ? (
                        <div>
                            <dt>Updated</dt>
                            <dd>{formatDateTime(savedGame.updatedAt)}</dd>
                        </div>
                    ) : null}
                </dl>
            </div>
            <div className="jigsawStrangersSavedActions">
                {savedGame ? (
                    <>
                        <button type="button" disabled={isBusy} onClick={onResume}>
                            {isThisOpening ? 'Opening...' : 'Resume'}
                        </button>
                        <button type="button" disabled={isBusy} onClick={onClearLocalData}>
                            {isThisDeleting ? 'Clearing...' : 'Clear local data'}
                        </button>
                    </>
                ) : (
                    <button type="button" disabled={isBusy} onClick={onJoin}>
                        Join
                    </button>
                )}
            </div>
        </li>
    );
}

function InactiveSavedGameRow({
    game,
    activity,
    busyGame,
    onResume,
    onDelete,
}: {
    game: SavedJigsawGameSummary;
    activity?: PrivateGameActivityStatus;
    busyGame: BusyGame;
    onResume(): void;
    onDelete(): void;
}) {
    const isBusy = busyGame !== null;
    const isThisOpening = busyGame?.gameId === game.gameId && busyGame.action === 'resume';
    const isThisDeleting = busyGame?.gameId === game.gameId && busyGame.action === 'delete';
    return (
        <li className="jigsawStrangersSavedGame">
            <div className="jigsawStrangersSavedGameMain">
                <div className="jigsawStrangersSavedTitleRow">
                    <h2>{game.title}</h2>
                    {game.completed ? (
                        <span className="jigsawCompletedBadge">Completed</span>
                    ) : null}
                </div>
                <dl className="jigsawStrangersSavedFacts">
                    <div>
                        <dt>Visibility</dt>
                        <dd>
                            {game.visibility === 'public' ? 'Saved public game' : 'Private game'}
                        </dd>
                    </div>
                    {game.visibility === 'private' && !game.completed && activity ? (
                        <div>
                            <dt>Activity</dt>
                            <dd>{privateActivityLabel(activity)}</dd>
                        </div>
                    ) : null}
                    <div>
                        <dt>Game</dt>
                        <dd title={game.gameId}>{shortGameId(game.gameId)}</dd>
                    </div>
                    <div>
                        <dt>Updated</dt>
                        <dd>{formatDateTime(game.updatedAt)}</dd>
                    </div>
                    <div>
                        <dt>Progress</dt>
                        <dd>{game.completionPercent}%</dd>
                    </div>
                    <div>
                        <dt>Artifacts</dt>
                        <dd>{game.artifactCount}</dd>
                    </div>
                </dl>
            </div>
            <div className="jigsawStrangersSavedActions">
                <button type="button" disabled={isBusy} onClick={onResume}>
                    {isThisOpening ? 'Opening...' : 'Resume'}
                </button>
                <button type="button" disabled={isBusy} onClick={onDelete}>
                    {isThisDeleting ? 'Deleting...' : 'Delete'}
                </button>
            </div>
        </li>
    );
}

function itemsForState<T>(state: LoadState<T>): T[] {
    return state.items ?? [];
}

function removeMissingActivity(
    current: Record<string, PrivateGameActivityStatus>,
    savedGameIds: Set<string>,
) {
    const next: Record<string, PrivateGameActivityStatus> = {};
    for (const [gameId, status] of Object.entries(current)) {
        if (savedGameIds.has(gameId)) next[gameId] = status;
    }
    return next;
}

function omitActivity(current: Record<string, PrivateGameActivityStatus>, gameId: string) {
    const {[gameId]: _removed, ...next} = current;
    return next;
}

function privateActivityLabel(activity: PrivateGameActivityStatus) {
    if (activity.kind === 'checking') return 'Checking...';
    if (activity.kind === 'active') return `${activity.activePeerCount} active`;
    if (activity.kind === 'unknown') return 'Unknown';
    return 'Inactive';
}

function boardLabel(game: PublicGameLobbyEntry) {
    return `${metadataValue(game, 'pieces', '?')} piece ${metadataValue(game, 'board', game.kindTitle)}`;
}

function metadataValue(game: PublicGameLobbyEntry, key: string, fallback: string) {
    const value = game.metadata[key]?.trim();
    return value || fallback;
}

function timeRemaining(expiresAt: string) {
    const ms = Date.parse(expiresAt) - Date.now();
    if (!Number.isFinite(ms) || ms <= 0) return 'Closing';
    return `${Math.max(1, Math.ceil(ms / 60000))} min`;
}

function shortGameId(gameId: string) {
    return gameId.length > 18 ? `${gameId.slice(0, 8)}...${gameId.slice(-6)}` : gameId;
}

function formatDateTime(value: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
}

function publicErrorMessage(error: unknown) {
    return error instanceof Error ? error.message : 'Active games could not be loaded.';
}

function savedErrorMessage(error: unknown) {
    return error instanceof Error ? error.message : 'Saved games could not be loaded.';
}
