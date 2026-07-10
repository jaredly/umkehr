import type {JigsawStrangersRoute} from './types';

export function JigsawStrangersError({
    message,
    setRoute,
}: {
    message: string;
    recoverTo?: 'home';
    setRoute(route: JigsawStrangersRoute): void;
}) {
    return (
        <main className="jigsawStrangersScreen">
            <section className="jigsawStrangersPanel" aria-labelledby="jigsaw-strangers-error-title">
                <h1 id="jigsaw-strangers-error-title">Unable To Open Game</h1>
                <p>{message}</p>
                <div className="jigsawStrangersActions">
                    <button type="button" onClick={() => setRoute({kind: 'home'})}>
                        Continue
                    </button>
                </div>
            </section>
        </main>
    );
}
