import {useEffect, useState} from 'react';
import {loadJigsawGameSession} from './privateGamePersistence';
import type {JigsawGameSession, JigsawStrangersRoute} from './types';

type ResumeState =
    | {kind: 'loading'}
    | {kind: 'loaded'; session: JigsawGameSession}
    | {kind: 'error'; message: string};

export function JigsawStrangersResuming({
    gameId,
    setRoute,
}: {
    gameId: string;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [state, setState] = useState<ResumeState>({kind: 'loading'});

    useEffect(() => {
        let cancelled = false;
        setState({kind: 'loading'});
        loadJigsawGameSession(gameId)
            .then((session) => {
                if (cancelled) return;
                if (!session) {
                    setState({kind: 'error', message: 'That saved game could not be loaded.'});
                    return;
                }
                setState({kind: 'loaded', session});
                setRoute({
                    kind: 'playing',
                    session,
                    source: session.visibility === 'public' ? 'resumed-public' : 'resumed',
                });
            })
            .catch((error) => {
                if (!cancelled) setState({kind: 'error', message: errorMessage(error)});
            });
        return () => {
            cancelled = true;
        };
    }, [gameId, setRoute]);

    if (state.kind === 'loaded') {
        return (
            <main className="jigsawStrangersScreen">
                <section className="jigsawStrangersPanel">
                    <p>Opening saved game...</p>
                </section>
            </main>
        );
    }

    if (state.kind === 'error') {
        return (
            <main className="jigsawStrangersScreen">
                <section className="jigsawStrangersPanel" aria-labelledby="jigsaw-strangers-resume-error-title">
                    <h1 id="jigsaw-strangers-resume-error-title">Unable To Open Game</h1>
                    <p>{state.message}</p>
                    <div className="jigsawStrangersActions">
                        <button type="button" onClick={() => setRoute({kind: 'saved-games'})}>
                            Saved games
                        </button>
                        <button type="button" onClick={() => setRoute({kind: 'home'})}>
                            Home
                        </button>
                    </div>
                </section>
            </main>
        );
    }

    return (
        <main className="jigsawStrangersScreen">
            <section className="jigsawStrangersPanel" aria-labelledby="jigsaw-strangers-resuming-title">
                <h1 id="jigsaw-strangers-resuming-title">Opening Saved Game</h1>
                <dl className="jigsawStrangersFacts">
                    <div>
                        <dt>Game</dt>
                        <dd>{gameId}</dd>
                    </div>
                    <div>
                        <dt>Status</dt>
                        <dd>Loading saved puzzle data</dd>
                    </div>
                </dl>
            </section>
        </main>
    );
}

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : 'That saved game could not be loaded.';
}
