import {useId, useMemo, useState, type ReactNode} from 'react';
import {
    defaultMonotileJigsawBoardOptions,
    defaultVoronoiJigsawBoardOptions,
    generateJigsawBoard,
    type JigsawBoardOptions,
    type JigsawMobiusOrientation,
    type JigsawVoronoiFundamentalShape,
} from './model.js';
import {jigsawBoardTabCircles, jigsawBoardToSvg, type JigsawBoard} from '@umkehr/jigsaw';

export function JigsawBoardCreator({
    value,
    onChange,
    imageControl,
    disabled = false,
}: {
    value: JigsawBoardOptions;
    onChange(value: JigsawBoardOptions): void;
    imageControl?: ReactNode;
    disabled?: boolean;
}) {
    const [showDebug, setShowDebug] = useState(false);
    const preview = useMemo(() => {
        try {
            const board = generateJigsawBoard(value);
            const coreBoard = board as unknown as JigsawBoard;
            return {
                board: coreBoard,
                pieceCount: board.pieceCount,
                svg: jigsawBoardToSvg(coreBoard, {
                    layers: 'pieces',
                    stroke: '#0f172a',
                    strokeWidth: 1.25,
                    title: 'Jigsaw board preview',
                    ...(showDebug
                        ? {
                              debug: {
                                  centers: value.type === 'voronoi' ? coreBoard.pieces.map((piece) => piece.center) : [],
                                  tabCircles: jigsawBoardTabCircles(coreBoard),
                              },
                          }
                        : {}),
                }),
            };
        } catch {
            return null;
        }
    }, [showDebug, value]);
    const surface = value.type === 'voronoi' ? value.surface : 'plane';
    const seedInputId = useId();
    const updateCommon = (patch: Partial<JigsawBoardOptions>) =>
        onChange({...value, ...patch} as JigsawBoardOptions);

    return (
        <div className="documentJigsawCreate">
            <div className="documentJigsawControls">
                {imageControl}

                <label className="documentCreateField">
                    <span>Board type</span>
                    <select
                        disabled={disabled}
                        value={value.type}
                        onChange={(event) => onChange(switchJigsawBoardType(value, event.currentTarget.value))}
                    >
                        <option value="voronoi">Voronoi</option>
                        <option value="monotile">Monotile</option>
                    </select>
                </label>

                {value.type === 'voronoi' ? (
                    <>
                        <label className="documentCreateField">
                            <span>Surface</span>
                            <select
                                disabled={disabled}
                                value={value.surface}
                                onChange={(event) => onChange(changeVoronoiSurface(value, event.currentTarget.value))}
                            >
                                <option value="plane">Plane</option>
                                <option value="torus">Torus</option>
                                <option value="mobius">Mobius strip</option>
                            </select>
                        </label>
                        <label className="documentCreateField">
                            <span>Shape</span>
                            <select
                                disabled={disabled}
                                value={value.fundamentalShape}
                                onChange={(event) =>
                                    onChange({
                                        ...value,
                                        fundamentalShape: event.currentTarget.value as JigsawVoronoiFundamentalShape,
                                    })
                                }
                            >
                                <option value="square">Square</option>
                                <option value="hex">Hex</option>
                                <option value="triangle">Triangle</option>
                            </select>
                        </label>
                        {value.surface === 'mobius' ? (
                            <label className="documentCreateField">
                                <span>Mobius axis</span>
                                <select
                                    disabled={disabled}
                                    value={value.mobiusOrientation}
                                    onChange={(event) =>
                                        onChange({
                                            ...value,
                                            mobiusOrientation: event.currentTarget.value as JigsawMobiusOrientation,
                                        })
                                    }
                                >
                                    <option value="vertical">Vertical</option>
                                    <option value="horizontal">Horizontal</option>
                                </select>
                            </label>
                        ) : null}
                    </>
                ) : null}

                <SliderField
                    label="Shapes across"
                    value={value.shapesAcross}
                    min={2}
                    max={54}
                    step={0.25}
                    disabled={disabled}
                    onChange={(shapesAcross) => updateCommon({shapesAcross})}
                />

                {value.type === 'voronoi' ? (
                    <>
                        <SliderField
                            label="Shapes down"
                            value={value.shapesDown ?? value.shapesAcross}
                            min={2}
                            max={54}
                            step={0.25}
                            disabled={disabled}
                            onChange={(shapesDown) => onChange({...value, shapesDown})}
                        />
                        <SliderField
                            label="Jitter"
                            value={value.jitterRatio}
                            min={0}
                            max={1.8}
                            step={0.01}
                            disabled={disabled}
                            onChange={(jitterRatio) => onChange({...value, jitterRatio})}
                        />
                        <SliderField
                            label="Drop small pieces"
                            value={value.dropAreaRatio}
                            min={0}
                            max={1}
                            step={0.001}
                            disabled={disabled}
                            onChange={(dropAreaRatio) => onChange({...value, dropAreaRatio})}
                        />
                        <SliderField
                            label="Suppress small tabs"
                            value={value.suppressTabsBelowEdgeLengthRatio}
                            min={0}
                            max={1}
                            step={0.01}
                            disabled={disabled}
                            onChange={(suppressTabsBelowEdgeLengthRatio) =>
                                onChange({...value, suppressTabsBelowEdgeLengthRatio})
                            }
                        />
                    </>
                ) : (
                    <>
                        <SliderField
                            label="Origin X"
                            value={value.monotileOrigin.x}
                            min={0}
                            max={1}
                            step={0.01}
                            disabled={disabled}
                            onChange={(x) => onChange({...value, monotileOrigin: {...value.monotileOrigin, x}})}
                        />
                        <SliderField
                            label="Origin Y"
                            value={value.monotileOrigin.y}
                            min={0}
                            max={1}
                            step={0.01}
                            disabled={disabled}
                            onChange={(y) => onChange({...value, monotileOrigin: {...value.monotileOrigin, y}})}
                        />
                        <SliderField
                            label="Drop small pieces"
                            value={value.dropAreaRatio}
                            min={0}
                            max={1}
                            step={0.001}
                            disabled={disabled || !value.clipToBoard}
                            onChange={(dropAreaRatio) => onChange({...value, dropAreaRatio})}
                        />
                        <SliderField
                            label="Suppress small tabs"
                            value={value.suppressTabsBelowEdgeLengthRatio}
                            min={0}
                            max={1}
                            step={0.01}
                            disabled={disabled}
                            onChange={(suppressTabsBelowEdgeLengthRatio) =>
                                onChange({...value, suppressTabsBelowEdgeLengthRatio})
                            }
                        />
                    </>
                )}

                <label className="documentCreateField documentCreateFieldInline">
                    <span>Tabs</span>
                    <input
                        type="checkbox"
                        checked={value.tabs}
                        disabled={disabled}
                        onChange={(event) => updateCommon({tabs: event.currentTarget.checked})}
                    />
                </label>

                <SliderField
                    label="Tab offset"
                    value={value.tabOffset}
                    min={0}
                    max={1}
                    step={0.01}
                    disabled={disabled || !value.tabs}
                    onChange={(tabOffset) => updateCommon({tabOffset})}
                />

                {value.type === 'monotile' ? (
                    <label className="documentCreateField documentCreateFieldInline">
                        <span>Clip to board</span>
                        <input
                            type="checkbox"
                            checked={value.clipToBoard}
                            disabled={disabled}
                            onChange={(event) => onChange({...value, clipToBoard: event.currentTarget.checked})}
                        />
                    </label>
                ) : null}

                <div className="documentCreateField">
                    <label htmlFor={seedInputId}>Seed</label>
                    <div className="documentCreateSeedControl">
                        <input
                            id={seedInputId}
                            type="text"
                            value={String(value.seed)}
                            disabled={disabled}
                            onChange={(event) => updateCommon({seed: event.currentTarget.value})}
                        />
                        <button
                            type="button"
                            className="documentCreateSeedRefresh"
                            disabled={disabled}
                            onClick={() => updateCommon({seed: Math.random().toString(36).slice(2)})}
                            aria-label="Randomize seed"
                            title="Randomize seed"
                        >
                            <RefreshIcon />
                        </button>
                    </div>
                </div>

                <SliderField
                    label={surface === 'torus' ? 'Margin disabled' : 'Margin'}
                    value={surface === 'torus' ? 0 : value.margin.width}
                    min={0}
                    max={160}
                    step={1}
                    disabled={disabled || surface === 'torus'}
                    onChange={(width) => updateCommon({margin: {...value.margin, width}})}
                />

                <label className="documentCreateField">
                    <span>Margin color</span>
                    <input
                        type="color"
                        value={normalizeHexColor(value.margin.color)}
                        disabled={disabled || surface === 'torus'}
                        onChange={(event) => updateCommon({margin: {...value.margin, color: event.currentTarget.value}})}
                    />
                </label>
            </div>

            <div className="documentJigsawPreview" aria-label="Jigsaw board outline preview">
                {preview ? (
                    <>
                        <div dangerouslySetInnerHTML={{__html: preview.svg}} />
                        <div className="documentJigsawPreviewFooter">
                            <div className="documentJigsawPreviewMeta">
                                {preview.pieceCount.toLocaleString()} pieces
                            </div>
                            <button
                                type="button"
                                className="documentJigsawPreviewDownload"
                                aria-pressed={showDebug}
                                onClick={() => setShowDebug((visible) => !visible)}
                            >
                                {showDebug ? 'Hide debug' : 'Show debug'}
                            </button>
                            <button
                                type="button"
                                className="documentJigsawPreviewDownload"
                                onClick={() => downloadJigsawConfig(value)}
                            >
                                Download config
                            </button>
                            <button
                                type="button"
                                className="documentJigsawPreviewDownload"
                                onClick={() => downloadJigsawSvgPreview(preview.board, preview.pieceCount)}
                            >
                                Download
                            </button>
                        </div>
                    </>
                ) : (
                    <div className="documentJigsawPreviewFallback">Preview unavailable</div>
                )}
            </div>
        </div>
    );
}

function SliderField({
    label,
    value,
    min,
    max,
    step,
    disabled,
    onChange,
}: {
    label: string;
    value: number;
    min: number;
    max: number;
    step: number;
    disabled?: boolean;
    onChange(value: number): void;
}) {
    const inputId = useId();
    return (
        <div className="documentCreateField documentCreateSlider">
            <span>
                <label htmlFor={inputId}>{label}</label>
                <output style={{width: '2em'}}>{formatSliderValue(value, step)}</output>
            </span>
            <input
                id={inputId}
                type="range"
                min={min}
                max={max}
                step={step}
                value={value}
                disabled={disabled}
                onChange={(event) => onChange(Number(event.currentTarget.value))}
            />
        </div>
    );
}

function RefreshIcon() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M20 11a8.1 8.1 0 0 0-15.5-2" />
            <path d="M4 4v5h5" />
            <path d="M4 13a8.1 8.1 0 0 0 15.5 2" />
            <path d="M20 20v-5h-5" />
        </svg>
    );
}

function switchJigsawBoardType(value: JigsawBoardOptions, nextType: string): JigsawBoardOptions {
    const common = commonBoardFields(value);
    if (nextType === 'monotile') {
        return {
            ...defaultMonotileJigsawBoardOptions(value.imageSize),
            ...common,
            type: 'monotile',
            monotileOrigin: value.type === 'monotile' ? value.monotileOrigin : {x: 0.5, y: 0.5},
            clipToBoard: value.type === 'monotile' ? value.clipToBoard : true,
        };
    }
    return {
        ...defaultVoronoiJigsawBoardOptions(value.imageSize),
        ...common,
        type: 'voronoi',
        fundamentalShape: value.type === 'voronoi' ? value.fundamentalShape : 'square',
        surface: 'plane',
        mobiusOrientation: null,
    } as JigsawBoardOptions;
}

function changeVoronoiSurface(value: JigsawBoardOptions, nextSurface: string): JigsawBoardOptions {
    if (value.type !== 'voronoi') return value;
    if (nextSurface === 'mobius') return {...value, surface: 'mobius', mobiusOrientation: 'vertical'} as JigsawBoardOptions;
    if (nextSurface === 'torus') return {...value, surface: 'torus', mobiusOrientation: null} as JigsawBoardOptions;
    return {...value, surface: 'plane', mobiusOrientation: null} as JigsawBoardOptions;
}

function commonBoardFields(value: JigsawBoardOptions) {
    return {
        imageSize: value.imageSize,
        shapesAcross: value.shapesAcross,
        tabs: value.tabs,
        tabOffset: value.tabOffset,
        seed: value.seed,
        margin: value.margin,
        ...(value.imageName ? {imageName: value.imageName} : {}),
    };
}

function normalizeHexColor(input: string) {
    return /^#[0-9a-f]{6}$/i.test(input) ? input : '#000000';
}

function formatSliderValue(value: number, step: number) {
    if (step >= 1) return String(Math.round(value));
    if (step >= 0.1) return value.toFixed(1).replace(/\.0$/, '');
    if (step >= 0.01) return value.toFixed(2).replace(/\.?0+$/, '');
    return value.toFixed(3).replace(/\.?0+$/, '');
}

function downloadJigsawSvgPreview(board: JigsawBoard, pieceCount: number) {
    const svg = jigsawBoardToSvg(board, {
        stroke: '#0f172a',
        strokeWidth: 1.25,
        title: 'Jigsaw board preview',
    });
    const blob = new Blob([svg], {type: 'image/svg+xml;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `jigsaw-board-${pieceCount}-pieces.svg`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

function downloadJigsawConfig(value: JigsawBoardOptions) {
    downloadTextFile(
        JSON.stringify(value, null, 2) + '\n',
        'application/json;charset=utf-8',
        'jigsaw-board-config.json',
    );
}

function downloadTextFile(content: string, type: string, filename: string) {
    const blob = new Blob([content], {type});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}
