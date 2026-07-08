import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {JigsawBoardCreator} from './apps/jigsaw/JigsawBoardCreator';
import {defaultVoronoiJigsawBoardOptions, type JigsawBoardOptions} from './apps/jigsaw/model';
import './style.css';

createRoot(document.getElementById('root')!).render(<StandaloneJigsawBoardCreator />);

function StandaloneJigsawBoardCreator() {
    const [settings, setSettings] = useState<JigsawBoardOptions>(() =>
        defaultVoronoiJigsawBoardOptions(),
    );

    return (
        <main className="jigsawBoardCreatorPage">
            <section className="jigsawBoardCreatorTool" aria-labelledby="jigsaw-board-creator-title">
                <header className="jigsawBoardCreatorHeader">
                    <h1 id="jigsaw-board-creator-title">Jigsaw Board Creator</h1>
                </header>
                <JigsawBoardCreator
                    value={settings}
                    onChange={setSettings}
                    imageControl={<StockImageControls value={settings} onChange={setSettings} />}
                />
            </section>
        </main>
    );
}

function StockImageControls({
    value,
    onChange,
}: {
    value: JigsawBoardOptions;
    onChange(value: JigsawBoardOptions): void;
}) {
    return (
        <>
            <label className="documentCreateField">
                <span>Image source</span>
                <select value="stock" onChange={() => {}}>
                    <option value="stock">Stock colors</option>
                </select>
            </label>
            <label className="documentCreateField">
                <span>Width</span>
                <input
                    type="number"
                    min={1}
                    max={4096}
                    step={1}
                    value={value.imageSize.width}
                    onChange={(event) => onChange(updateImageSize(value, 'width', event.currentTarget.value))}
                />
            </label>
            <label className="documentCreateField">
                <span>Height</span>
                <input
                    type="number"
                    min={1}
                    max={4096}
                    step={1}
                    value={value.imageSize.height}
                    onChange={(event) => onChange(updateImageSize(value, 'height', event.currentTarget.value))}
                />
            </label>
        </>
    );
}

function updateImageSize(
    value: JigsawBoardOptions,
    dimension: 'width' | 'height',
    rawValue: string,
): JigsawBoardOptions {
    const parsed = Number(rawValue);
    const next = Number.isFinite(parsed) ? Math.max(1, Math.min(4096, Math.round(parsed))) : value.imageSize[dimension];
    return {
        ...value,
        imageSize: {
            ...value.imageSize,
            [dimension]: next,
        },
    };
}
