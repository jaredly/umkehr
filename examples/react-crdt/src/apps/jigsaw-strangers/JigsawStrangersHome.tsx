import type {JigsawStrangersRoute} from './types';

export function JigsawStrangersHome({
    setRoute,
}: {
    setRoute(route: JigsawStrangersRoute): void;
}) {
    return (
        <main className="jigsawStrangersScreen jigsawStrangersHome">
            <section className="jigsawStrangersPanel" aria-labelledby="jigsaw-strangers-title">
                <div>
                    <h1 id="jigsaw-strangers-title">Puzzles With Strangers</h1>
                    <p>Live peer-to-peer jigsaw games for private invites or public lobby play.</p>
                </div>
                <div className="jigsawStrangersActions">
                    <button type="button" onClick={() => setRoute({kind: 'create', visibility: 'private'})}>
                        Create private game
                    </button>
                    <button type="button" onClick={() => setRoute({kind: 'create', visibility: 'public'})}>
                        Create public game
                    </button>
                    <button type="button" onClick={() => setRoute({kind: 'public-lobby'})}>
                        Public lobby
                    </button>
                    <button type="button" onClick={() => setRoute({kind: 'saved-games'})}>
                        Saved games
                    </button>
                </div>
            </section>
        </main>
    );
}
