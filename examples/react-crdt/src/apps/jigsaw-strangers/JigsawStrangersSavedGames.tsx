import type {JigsawStrangersRoute} from './types';

export function JigsawStrangersSavedGames({
    setRoute,
}: {
    setRoute(route: JigsawStrangersRoute): void;
}) {
    return (
        <main className="jigsawStrangersScreen">
            <section className="jigsawStrangersPanel" aria-labelledby="jigsaw-strangers-saved-title">
                <div className="jigsawStrangersTitleRow">
                    <button type="button" className="jigsawStrangersTextButton" onClick={() => setRoute({kind: 'home'})}>
                        Back
                    </button>
                    <h1 id="jigsaw-strangers-saved-title">Saved Games</h1>
                </div>
                <div className="jigsawStrangersEmptyState" role="status">
                    No saved games yet.
                </div>
            </section>
        </main>
    );
}
