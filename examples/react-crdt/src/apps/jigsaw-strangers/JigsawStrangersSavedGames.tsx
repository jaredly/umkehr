import {useEffect, useState} from 'react';
import {
    deletePrivateJigsawGame,
    listSavedPrivateJigsawGames,
    loadPrivateJigsawGameSession,
    type SavedPrivateJigsawGameSummary,
} from './privateGamePersistence';
import type {JigsawStrangersRoute} from './types';

export function JigsawStrangersSavedGames({
    setRoute,
}: {
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [state, setState] = useState<
        | {kind: 'loading'}
        | {kind: 'empty'}
        | {kind: 'ready'; games: SavedPrivateJigsawGameSummary[]}
        | {kind: 'error'; message: string; games?: SavedPrivateJigsawGameSummary[]}
    >({kind: 'loading'});
    const [busyGameId, setBusyGameId] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        setState({kind: 'loading'});
        listSavedPrivateJigsawGames()
            .then((games) => {
                if (cancelled) return;
                setState(games.length ? {kind: 'ready', games} : {kind: 'empty'});
            })
            .catch((error) => {
                if (cancelled) return;
                setState({kind: 'error', message: errorMessage(error)});
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const refresh = async () => {
        const games = await listSavedPrivateJigsawGames();
        setState(games.length ? {kind: 'ready', games} : {kind: 'empty'});
        return games;
    };

    const resumeGame = async (gameId: string) => {
        setBusyGameId(gameId);
        try {
            const session = await loadPrivateJigsawGameSession(gameId);
            if (!session) throw new Error('That saved game could not be loaded.');
            setRoute({kind: 'playing', session, source: 'resumed'});
        } catch (error) {
            const games = state.kind === 'ready' || state.kind === 'error' ? state.games : undefined;
            setState({kind: 'error', message: errorMessage(error), games});
            setBusyGameId(null);
        }
    };

    const deleteGame = async (gameId: string) => {
        setBusyGameId(gameId);
        try {
            await deletePrivateJigsawGame(gameId);
            await refresh();
        } catch (error) {
            const games = state.kind === 'ready' || state.kind === 'error' ? state.games : undefined;
            setState({kind: 'error', message: errorMessage(error), games});
        } finally {
            setBusyGameId(null);
        }
    };

    const games = state.kind === 'ready' || state.kind === 'error' ? state.games ?? [] : [];

    return (
        <main className="jigsawStrangersScreen">
            <section className="jigsawStrangersPanel" aria-labelledby="jigsaw-strangers-saved-title">
                <div className="jigsawStrangersTitleRow">
                    <button type="button" className="jigsawStrangersTextButton" onClick={() => setRoute({kind: 'home'})}>
                        Back
                    </button>
                    <h1 id="jigsaw-strangers-saved-title">Saved Games</h1>
                </div>
                {state.kind === 'loading' ? (
                    <div className="jigsawStrangersEmptyState" role="status">
                        Loading saved games...
                    </div>
                ) : null}
                {state.kind === 'empty' ? (
                    <div className="jigsawStrangersEmptyState" role="status">
                        No saved games yet.
                    </div>
                ) : null}
                {state.kind === 'error' ? (
                    <p className="jigsawStrangersFormError" role="alert">
                        {state.message}
                    </p>
                ) : null}
                {games.length ? (
                    <ul className="jigsawStrangersSavedList" aria-label="Saved private games">
                        {games.map((game) => (
                            <li key={game.gameId} className="jigsawStrangersSavedGame">
                                <div className="jigsawStrangersSavedGameMain">
                                    <h2>{game.title}</h2>
                                    <dl className="jigsawStrangersSavedFacts">
                                        <div>
                                            <dt>Game</dt>
                                            <dd title={game.gameId}>{shortGameId(game.gameId)}</dd>
                                        </div>
                                        <div>
                                            <dt>Updated</dt>
                                            <dd>{formatDateTime(game.updatedAt)}</dd>
                                        </div>
                                        <div>
                                            <dt>Pieces</dt>
                                            <dd>{game.settings.pieceCount}</dd>
                                        </div>
                                        <div>
                                            <dt>Board</dt>
                                            <dd>{boardTypeLabel(game.settings.type)}</dd>
                                        </div>
                                        <div>
                                            <dt>Surface</dt>
                                            <dd>{surfaceLabel(game.settings.surface)}</dd>
                                        </div>
                                        <div>
                                            <dt>Tabs</dt>
                                            <dd>{game.settings.tabs ? 'On' : 'Off'}</dd>
                                        </div>
                                        <div>
                                            <dt>Artifacts</dt>
                                            <dd>{game.artifactCount}</dd>
                                        </div>
                                        {game.settings.imageName ? (
                                            <div>
                                                <dt>Image</dt>
                                                <dd>{game.settings.imageName}</dd>
                                            </div>
                                        ) : null}
                                    </dl>
                                </div>
                                <div className="jigsawStrangersSavedActions">
                                    <button
                                        type="button"
                                        disabled={busyGameId !== null}
                                        onClick={() => resumeGame(game.gameId)}
                                    >
                                        {busyGameId === game.gameId ? 'Opening...' : 'Resume'}
                                    </button>
                                    <button
                                        type="button"
                                        disabled={busyGameId !== null}
                                        onClick={() => deleteGame(game.gameId)}
                                    >
                                        Delete
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ul>
                ) : null}
            </section>
        </main>
    );
}

function boardTypeLabel(type: SavedPrivateJigsawGameSummary['settings']['type']) {
    if (type === 'voronoi') return 'Voronoi';
    if (type === 'hat') return 'Hat monotile';
    if (type === 'hex') return 'Hexagons';
    return 'Rectangular';
}

function surfaceLabel(surface: SavedPrivateJigsawGameSummary['settings']['surface']) {
    if (surface === 'torus') return 'Torus';
    if (surface === 'mobius') return 'Mobius strip';
    return 'Plane';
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

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : 'Saved games could not be loaded.';
}
