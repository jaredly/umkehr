import {createPlaceholderGameRoute} from './routes';
import type {JigsawStrangersRoute} from './types';

export function JigsawStrangersCreate({
    setRoute,
}: {
    setRoute(route: JigsawStrangersRoute): void;
}) {
    return (
        <main className="jigsawStrangersScreen">
            <section className="jigsawStrangersPanel" aria-labelledby="jigsaw-strangers-create-title">
                <div className="jigsawStrangersTitleRow">
                    <button type="button" className="jigsawStrangersTextButton" onClick={() => setRoute({kind: 'home'})}>
                        Back
                    </button>
                    <h1 id="jigsaw-strangers-create-title">Create Private Game</h1>
                </div>
                <div className="jigsawStrangersFormGrid" aria-label="Private game settings">
                    <label>
                        <span>Board</span>
                        <select disabled value="rectangular" onChange={() => {}}>
                            <option value="rectangular">Rectangular</option>
                        </select>
                    </label>
                    <label>
                        <span>Surface</span>
                        <select disabled value="plane" onChange={() => {}}>
                            <option value="plane">Plane</option>
                        </select>
                    </label>
                    <label>
                        <span>Pieces</span>
                        <select disabled value="120" onChange={() => {}}>
                            <option value="120">120</option>
                        </select>
                    </label>
                    <label className="jigsawStrangersCheckbox">
                        <input type="checkbox" disabled />
                        <span>Tabs</span>
                    </label>
                    <label className="jigsawStrangersWideField">
                        <span>Image</span>
                        <input type="file" accept="image/*" disabled />
                    </label>
                </div>
                <div className="jigsawStrangersActions">
                    <button type="button" onClick={() => setRoute(createPlaceholderGameRoute())}>
                        Start private game
                    </button>
                </div>
            </section>
        </main>
    );
}
