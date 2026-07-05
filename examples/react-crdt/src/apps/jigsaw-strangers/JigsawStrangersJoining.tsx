import type {JigsawStrangersRoute} from './types';

export function JigsawStrangersJoining({
    gameId,
    peerId,
    setRoute,
}: {
    gameId: string;
    peerId: string;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    return (
        <main className="jigsawStrangersScreen">
            <section className="jigsawStrangersPanel" aria-labelledby="jigsaw-strangers-joining-title">
                <div className="jigsawStrangersTitleRow">
                    <button type="button" className="jigsawStrangersTextButton" onClick={() => setRoute({kind: 'home'})}>
                        Cancel
                    </button>
                    <h1 id="jigsaw-strangers-joining-title">Joining Game</h1>
                </div>
                <dl className="jigsawStrangersFacts">
                    <div>
                        <dt>Game</dt>
                        <dd>{gameId}</dd>
                    </div>
                    <div>
                        <dt>Peer</dt>
                        <dd>{peerId}</dd>
                    </div>
                    <div>
                        <dt>Status</dt>
                        <dd>Waiting for peer</dd>
                    </div>
                </dl>
            </section>
        </main>
    );
}
