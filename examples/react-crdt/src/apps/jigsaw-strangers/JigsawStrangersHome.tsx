import {useEffect, useMemo, useState} from 'react';
import {
    deleteJigsawGame,
    listSavedJigsawGames,
    loadJigsawGameSession,
    type SavedJigsawGameSummary,
} from './privateGamePersistence';
import {publicLobbyClient} from './publicLobbyClientForApp';
import {PUBLIC_JIGSAW_KIND, type PublicGameLobbyEntry} from './publicLobbyTypes';
import type {JigsawStrangersRoute} from './types';
import {runCachedPeerSelfTest, type PeerSelfTestStatus} from '../../lib/peerjs/peerSelfTest';
import {peerSelfTestFailureMessage} from './peerSelfTestUi';

type LoadState<T> =
    | {kind: 'loading'; items?: T[]}
    | {kind: 'ready'; items: T[]}
    | {kind: 'error'; message: string; items?: T[]};

type BusyGame = {gameId: string; action: 'resume' | 'delete'} | null;

export function JigsawStrangersHome({
    setRoute,
}: {
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [publicState, setPublicState] = useState<LoadState<PublicGameLobbyEntry>>({kind: 'loading'});
    const [savedState, setSavedState] = useState<LoadState<SavedJigsawGameSummary>>({kind: 'loading'});
    const [peerSelfTest, setPeerSelfTest] = useState<PeerSelfTestStatus | null>(null);
    const [busyGame, setBusyGame] = useState<BusyGame>(null);

    useEffect(() => {
        let cancelled = false;
        publicLobbyClient().listGames({kind: PUBLIC_JIGSAW_KIND})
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
        let cancelled = false;
        runCachedPeerSelfTest().then((result) => {
            if (!cancelled) setPeerSelfTest(result);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    const publicGames = itemsForState(publicState);
    const savedGames = itemsForState(savedState);
    const savedByGameId = useMemo(
        () => new Map(savedGames.map((game) => [game.gameId, game])),
        [savedGames],
    );
    const publicByGameId = useMemo(
        () => new Map(publicGames.map((game) => [game.gameId, game])),
        [publicGames],
    );
    const activeRows = publicGames.map((game) => ({
        publicGame: game,
        savedGame: savedByGameId.get(game.gameId),
    }));
    const inactiveRows = savedGames.filter((game) => !publicByGameId.has(game.gameId));

    const refreshPublicGames = () => {
        setPublicState({kind: 'loading', items: publicGames});
        publicLobbyClient().listGames({kind: PUBLIC_JIGSAW_KIND})
            .then((games) => setPublicState({kind: 'ready', items: games}))
            .catch((error) =>
                setPublicState({kind: 'error', message: publicErrorMessage(error), items: publicGames}),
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
            <section className="jigsawStrangersPanel jigsawStrangersHomePanel" aria-labelledby="jigsaw-strangers-title">
                <div className="jigsawStrangersHomeIntro">
                    <div>
                        <h1 id="jigsaw-strangers-title">Puzzles With Strangers</h1>
                        <p>Live peer-to-peer jigsaw games for private invites or public lobby play.</p>
                    </div>
                    <div className="jigsawStrangersActions jigsawStrangersHomeActions">
                        <button type="button" onClick={() => setRoute({kind: 'create', visibility: 'private'})}>
                            Create private game
                        </button>
                        <button type="button" onClick={() => setRoute({kind: 'create', visibility: 'public'})}>
                            Create public game
                        </button>
                    </div>
                </div>

                <PeerSelfTestNotice status={peerSelfTest} />

                <section className="jigsawStrangersHomeSection" aria-labelledby="jigsaw-strangers-active-title">
                    <div className="jigsawStrangersSectionHeader">
                        <h2 id="jigsaw-strangers-active-title">Active games</h2>
                        <button type="button" className="jigsawStrangersTextButton" onClick={refreshPublicGames}>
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
                    {publicState.kind === 'ready' && !activeRows.length ? (
                        <div className="jigsawStrangersEmptyState" role="status">
                            No active games are open.
                        </div>
                    ) : null}
                    {activeRows.length ? (
                        <ul className="jigsawStrangersSavedList" aria-label="Active public games">
                            {activeRows.map((row) => (
                                <ActiveGameRow
                                    key={row.publicGame.gameId}
                                    publicGame={row.publicGame}
                                    savedGame={row.savedGame}
                                    busyGame={busyGame}
                                    onJoin={() => setRoute({kind: 'joining-public', gameId: row.publicGame.gameId})}
                                    onResume={() => row.savedGame && resumeGame(row.savedGame.gameId)}
                                    onClearLocalData={() =>
                                        row.savedGame && deleteLocalGame(row.savedGame.gameId)
                                    }
                                />
                            ))}
                        </ul>
                    ) : null}
                </section>

                <section className="jigsawStrangersHomeSection" aria-labelledby="jigsaw-strangers-inactive-title">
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
                                    busyGame={busyGame}
                                    onResume={() => resumeGame(game.gameId)}
                                    onDelete={() => deleteLocalGame(game.gameId)}
                                />
                            ))}
                        </ul>
                    ) : null}
                </section>
            </section>
        </main>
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
            <span>
                {peerSelfTestFailureMessage(status)}
            </span>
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
                        <dd>{publicGame.activePeerCount}/{publicGame.maxPlayers}</dd>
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
    busyGame,
    onResume,
    onDelete,
}: {
    game: SavedJigsawGameSummary;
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
                    {game.completed ? <span className="jigsawCompletedBadge">Completed</span> : null}
                </div>
                <dl className="jigsawStrangersSavedFacts">
                    <div>
                        <dt>Visibility</dt>
                        <dd>{game.visibility === 'public' ? 'Saved public game' : 'Private game'}</dd>
                    </div>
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
