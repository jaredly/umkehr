import {useEffect} from 'react';
import {createInviteUrl} from './inviteUrl';
import {ensurePrivateJigsawSessionArtifactsLoaded} from './privateGame';
import type {JigsawStrangersRoute, PrivateJigsawGameSession} from './types';

export function JigsawStrangersPlaying({
    session,
    source,
    setRoute,
}: {
    session: PrivateJigsawGameSession;
    source: 'created' | 'resumed' | 'joined';
    setRoute(route: JigsawStrangersRoute): void;
}) {
    useEffect(() => {
        ensurePrivateJigsawSessionArtifactsLoaded(session);
    }, [session]);

    const placeholderInvite = createInviteUrl(
        typeof window === 'undefined' ? 'http://localhost/jigsaw-strangers.html' : window.location.href,
        {gameId: session.gameId, peerId: 'peer-pending'},
    );
    return (
        <main className="jigsawStrangersGameShell">
            <header className="jigsawStrangersHeader">
                <div>
                    <strong>{session.title}</strong>
                    <span>{sourceLabel(source)}</span>
                </div>
                <div className="jigsawStrangersHeaderActions">
                    <button type="button" disabled title={placeholderInvite}>
                        Copy invite
                    </button>
                    <button type="button" onClick={() => setRoute({kind: 'home'})}>
                        Home
                    </button>
                </div>
            </header>
            <section className="jigsawStrangersBoardPlaceholder" aria-label="Puzzle board placeholder">
                <div>
                    <h1>{session.title}</h1>
                    <p>Board rendering will land here.</p>
                    <dl className="jigsawStrangersFacts">
                        <div>
                            <dt>Game</dt>
                            <dd>{session.gameId}</dd>
                        </div>
                        <div>
                            <dt>Pieces</dt>
                            <dd>{session.settings.pieceCount}</dd>
                        </div>
                        <div>
                            <dt>Board</dt>
                            <dd>{boardTypeLabel(session.settings.type)}</dd>
                        </div>
                        <div>
                            <dt>Surface</dt>
                            <dd>{surfaceLabel(session.settings.surface)}</dd>
                        </div>
                        <div>
                            <dt>Tabs</dt>
                            <dd>{session.settings.tabs ? 'On' : 'Off'}</dd>
                        </div>
                        <div>
                            <dt>Artifacts</dt>
                            <dd>{artifactSummary(session)}</dd>
                        </div>
                        {session.settings.imageName ? (
                            <div>
                                <dt>Image</dt>
                                <dd>{session.settings.imageName}</dd>
                            </div>
                        ) : null}
                    </dl>
                </div>
            </section>
        </main>
    );
}

function sourceLabel(source: 'created' | 'resumed' | 'joined') {
    if (source === 'created') return 'Created locally';
    if (source === 'resumed') return 'Resumed locally';
    return 'Joined by invite';
}

function boardTypeLabel(type: PrivateJigsawGameSession['settings']['type']) {
    if (type === 'voronoi') return 'Voronoi';
    if (type === 'hat') return 'Hat monotile';
    if (type === 'hex') return 'Hexagons';
    return 'Rectangular';
}

function surfaceLabel(surface: PrivateJigsawGameSession['settings']['surface']) {
    if (surface === 'torus') return 'Torus';
    if (surface === 'mobius') return 'Mobius strip';
    return 'Plane';
}

function artifactSummary(session: PrivateJigsawGameSession) {
    const ids = session.artifacts.map((artifact) => artifact.id).join(', ');
    return `${session.artifacts.length} (${ids})`;
}
