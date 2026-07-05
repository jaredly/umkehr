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
                    <p>Private jigsaw games for live peer-to-peer play.</p>
                </div>
                <div className="jigsawStrangersActions">
                    <button type="button" onClick={() => setRoute({kind: 'create-private'})}>
                        Create private game
                    </button>
                    <button type="button" onClick={() => setRoute({kind: 'saved-games'})}>
                        Saved games
                    </button>
                </div>
            </section>
        </main>
    );
}
