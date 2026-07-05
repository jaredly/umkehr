import {createInviteUrl} from './inviteUrl';
import type {JigsawStrangersRoute} from './types';

export function JigsawStrangersPlaying({
    gameId,
    source,
    setRoute,
}: {
    gameId: string;
    source: 'created' | 'resumed' | 'joined';
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const placeholderInvite = createInviteUrl(
        typeof window === 'undefined' ? 'http://localhost/jigsaw-strangers.html' : window.location.href,
        {gameId, peerId: 'peer-pending'},
    );
    return (
        <main className="jigsawStrangersGameShell">
            <header className="jigsawStrangersHeader">
                <div>
                    <strong>Private puzzle</strong>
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
                    <h1>Game {gameId}</h1>
                    <p>Board loading will land here.</p>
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
