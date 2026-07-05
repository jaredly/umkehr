import type {JigsawStrangersRoute} from './types';

export function JigsawStrangersError({
    message,
    recoverTo,
    setRoute,
}: {
    message: string;
    recoverTo?: 'home' | 'saved-games';
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const target = recoverTo === 'saved-games' ? {kind: 'saved-games' as const} : {kind: 'home' as const};
    return (
        <main className="jigsawStrangersScreen">
            <section className="jigsawStrangersPanel" aria-labelledby="jigsaw-strangers-error-title">
                <h1 id="jigsaw-strangers-error-title">Unable To Open Game</h1>
                <p>{message}</p>
                <div className="jigsawStrangersActions">
                    <button type="button" onClick={() => setRoute(target)}>
                        Continue
                    </button>
                </div>
            </section>
        </main>
    );
}
