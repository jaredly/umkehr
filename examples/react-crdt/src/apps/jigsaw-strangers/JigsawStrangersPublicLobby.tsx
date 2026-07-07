import {useEffect, useState} from 'react';
import {createPublicLobbyClient} from './publicLobbyClient';
import type {PublicGameLobbyEntry, PublicLobbyClient} from './publicLobbyTypes';
import type {JigsawStrangersRoute} from './types';

let publicLobbyClientForTests: PublicLobbyClient | null = null;

export function setPublicLobbyClientForTests(client: PublicLobbyClient | null) {
    publicLobbyClientForTests = client;
}

export function JigsawStrangersPublicLobby({
    setRoute,
}: {
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [state, setState] = useState<
        | {kind: 'loading'}
        | {kind: 'empty'}
        | {kind: 'ready'; games: PublicGameLobbyEntry[]}
        | {kind: 'error'; message: string; games?: PublicGameLobbyEntry[]}
    >({kind: 'loading'});

    const load = () => {
        setState({kind: 'loading'});
        publicLobbyClient().listGames()
            .then((games) => setState(games.length ? {kind: 'ready', games} : {kind: 'empty'}))
            .catch((error) => setState({kind: 'error', message: errorMessage(error)}));
    };

    useEffect(() => {
        let cancelled = false;
        publicLobbyClient().listGames()
            .then((games) => {
                if (!cancelled) setState(games.length ? {kind: 'ready', games} : {kind: 'empty'});
            })
            .catch((error) => {
                if (!cancelled) setState({kind: 'error', message: errorMessage(error)});
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const games = state.kind === 'ready' || state.kind === 'error' ? state.games ?? [] : [];

    return (
        <main className="jigsawStrangersScreen">
            <section className="jigsawStrangersPanel" aria-labelledby="jigsaw-strangers-public-lobby-title">
                <div className="jigsawStrangersTitleRow">
                    <button type="button" className="jigsawStrangersTextButton" onClick={() => setRoute({kind: 'home'})}>
                        Back
                    </button>
                    <h1 id="jigsaw-strangers-public-lobby-title">Public Lobby</h1>
                </div>
                {state.kind === 'loading' ? (
                    <div className="jigsawStrangersEmptyState" role="status">
                        Loading public games...
                    </div>
                ) : null}
                {state.kind === 'empty' ? (
                    <div className="jigsawStrangersEmptyState" role="status">
                        No public games are open.
                    </div>
                ) : null}
                {state.kind === 'error' ? (
                    <p className="jigsawStrangersFormError" role="alert">
                        {state.message}
                    </p>
                ) : null}
                {games.length ? (
                    <ul className="jigsawStrangersSavedList" aria-label="Active public games">
                        {games.map((game) => (
                            <li key={game.gameId} className="jigsawStrangersSavedGame">
                                <div className="jigsawStrangersSavedGameMain">
                                    <h2>{boardLabel(game)}</h2>
                                    <dl className="jigsawStrangersSavedFacts">
                                        <div>
                                            <dt>Game</dt>
                                            <dd title={game.gameId}>{shortGameId(game.gameId)}</dd>
                                        </div>
                                        <div>
                                            <dt>Active</dt>
                                            <dd>{game.activePeerCount}</dd>
                                        </div>
                                        <div>
                                            <dt>Slots</dt>
                                            <dd>{game.joinCount}/{game.maxPlayers}</dd>
                                        </div>
                                        <div>
                                            <dt>Surface</dt>
                                            <dd>{surfaceLabel(game.surface)}</dd>
                                        </div>
                                        <div>
                                            <dt>Tabs</dt>
                                            <dd>{game.tabs ? 'On' : 'Off'}</dd>
                                        </div>
                                        <div>
                                            <dt>Time</dt>
                                            <dd>{timeRemaining(game.expiresAt)}</dd>
                                        </div>
                                    </dl>
                                </div>
                                <div className="jigsawStrangersSavedActions">
                                    <button type="button" onClick={() => setRoute({kind: 'joining-public', gameId: game.gameId})}>
                                        Join
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ul>
                ) : null}
                <div className="jigsawStrangersActions">
                    <button type="button" onClick={load}>Refresh</button>
                    <button type="button" onClick={() => setRoute({kind: 'create', visibility: 'public'})}>
                        Create public game
                    </button>
                </div>
            </section>
        </main>
    );
}

export function publicLobbyClient() {
    return publicLobbyClientForTests ?? createPublicLobbyClient();
}

function boardLabel(game: PublicGameLobbyEntry) {
    const shape =
        game.boardType === 'voronoi'
            ? 'Voronoi'
            : game.boardType === 'hat'
              ? 'Hat monotile'
              : game.boardType === 'hex'
                ? 'Hexagons'
                : 'Rectangular';
    return `${game.pieceCount} piece ${shape}`;
}

function surfaceLabel(surface: PublicGameLobbyEntry['surface']) {
    if (surface === 'torus') return 'Torus';
    if (surface === 'mobius') return 'Mobius strip';
    return 'Plane';
}

function timeRemaining(expiresAt: string) {
    const ms = Date.parse(expiresAt) - Date.now();
    if (!Number.isFinite(ms) || ms <= 0) return 'Closing';
    return `${Math.max(1, Math.ceil(ms / 60000))} min`;
}

function shortGameId(gameId: string) {
    return gameId.length > 18 ? `${gameId.slice(0, 8)}...${gameId.slice(-6)}` : gameId;
}

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : 'Public games could not be loaded.';
}
