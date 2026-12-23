import {useEffect, useState} from 'react';
import {privateJigsawSessionFromRemoteSnapshot} from './meshSession';
import {saveJigsawGameSession} from './privateGamePersistence';
import {PersistedGameClient} from './persistedGameClient';
import {
    clearPersistedCapability,
    savePersistedSnapshot,
    storePersistedCapability,
} from './persistedLocalState';
import type {JigsawStrangersRoute} from './types';

export function JigsawStrangersPersistedJoining({
    gameId,
    inviteToken,
    setRoute,
}: {
    gameId: string;
    inviteToken: string;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        const client = new PersistedGameClient();
        void storePersistedCapability(client.baseUrl, gameId, inviteToken)
            .then(() => scrubInviteFromCurrentUrl(gameId))
            .then(() => client.loadGame(gameId, inviteToken))
            .then(async ({game, document, artifacts}) => {
                if (cancelled) return;
                const session = privateJigsawSessionFromRemoteSnapshot({
                    gameId,
                    document,
                    artifacts,
                    transport: 'persisted',
                });
                session.title = game.title;
                await Promise.all([
                    saveJigsawGameSession(session),
                    savePersistedSnapshot(client.baseUrl, gameId, document),
                ]);
                if (!cancelled)
                    setRoute({
                        kind: 'playing',
                        session,
                        source: 'joined-persisted',
                        persistedInviteToken: inviteToken,
                    });
            })
            .catch(async (cause) => {
                await clearPersistedCapability(client.baseUrl, gameId);
                if (!cancelled) setError(errorMessage(cause));
            });
        return () => {
            cancelled = true;
        };
    }, [gameId, inviteToken, setRoute]);

    return (
        <main className="jigsawStrangersScreen">
            <section className="jigsawStrangersPanel" aria-labelledby="persisted-joining-title">
                <h1 id="persisted-joining-title">Opening Persisted Game</h1>
                {error ? (
                    <>
                        <p className="jigsawStrangersFormError" role="alert">
                            {error}
                        </p>
                        <button type="button" onClick={() => setRoute({kind: 'home'})}>
                            Home
                        </button>
                    </>
                ) : (
                    <p role="status">Loading the latest puzzle...</p>
                )}
            </section>
        </main>
    );
}

function scrubInviteFromCurrentUrl(gameId: string) {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('game', gameId);
    window.history.replaceState(null, '', url);
}

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : 'That persisted game could not be loaded.';
}
