import {useEffect, useId, useMemo, useRef, useState, type ReactNode} from 'react';
import {
    TessellationsStudio,
    type TessellationsStudioPaths,
    type TileShape,
} from 'tessellations-studio';
import {
    defaultMonotileJigsawBoardOptions,
    defaultTessellatedJigsawBoardOptions,
    defaultVoronoiJigsawBoardOptions,
    generateJigsawBoard,
    type JigsawBoardOptions,
    type JigsawMobiusOrientation,
    type JigsawTessellatedShape,
    type JigsawVoronoiFundamentalShape,
} from './model.js';
import {jigsawBoardTabCircles, jigsawBoardToSvg, type JigsawBoard} from '@umkehr/jigsaw';
import {
    copyJigsawTessellationPaths,
    defaultJigsawTessellationPreset,
    jigsawTessellationPreset,
    jigsawTessellationPresetsForShape,
} from './tessellationPresets.js';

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
    const [studioDraft, setStudioDraft] = useState<TessellationStudioDraft | null>(null);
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
                                  centers:
                                      value.type === 'voronoi'
                                          ? coreBoard.pieces.map((piece) => piece.center)
                                          : [],
                                  tabCircles: jigsawBoardTabCircles(coreBoard),
                              },
                          }
                        : {}),
                }),
                error: null,
            };
        } catch (error) {
            return {
                board: null,
                pieceCount: 0,
                svg: '',
                error: error instanceof Error ? error.message : 'Preview unavailable.',
            };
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

                <ButtonSet
                    label="Board type"
                    value={creatorBoardTypeValue(value)}
                    options={[
                        {value: 'voronoi', label: 'Voronoi'},
                        {value: 'monotile', label: 'Monotile'},
                        {value: 'tessellated-hex', label: 'Tessellated hex'},
                        {value: 'tessellated-square', label: 'Tessellated square'},
                        {value: 'tessellated-rhombus', label: 'Tessellated rhombus'},
                    ]}
                    disabled={disabled}
                    onChange={(nextType) => onChange(switchJigsawBoardType(value, nextType))}
                    wide
                />

                {value.type === 'voronoi' ? (
                    <>
                        <ButtonSet
                            label="Surface"
                            value={value.surface}
                            options={[
                                {value: 'plane', label: 'Plane'},
                                {value: 'torus', label: 'Torus'},
                                {value: 'mobius', label: 'Mobius strip'},
                            ]}
                            disabled={disabled}
                            onChange={(nextSurface) =>
                                onChange(changeVoronoiSurface(value, nextSurface))
                            }
                        />
                        <ButtonSet
                            label="Shape"
                            value={value.fundamentalShape}
                            options={[
                                {value: 'square', label: 'Square'},
                                {value: 'hex', label: 'Hex'},
                                {value: 'triangle', label: 'Triangle'},
                            ]}
                            disabled={disabled}
                            onChange={(fundamentalShape) =>
                                onChange({
                                    ...value,
                                    fundamentalShape:
                                        fundamentalShape as JigsawVoronoiFundamentalShape,
                                })
                            }
                        />
                        {value.surface === 'mobius' ? (
                            <label className="documentCreateField">
                                <span>Mobius axis</span>
                                <select
                                    disabled={disabled}
                                    value={value.mobiusOrientation}
                                    onChange={(event) =>
                                        onChange({
                                            ...value,
                                            mobiusOrientation: event.currentTarget
                                                .value as JigsawMobiusOrientation,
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
                ) : value.type === 'monotile' ? (
                    <>
                        <SliderField
                            label="Origin X"
                            value={value.monotileOrigin.x}
                            min={0}
                            max={1}
                            step={0.01}
                            disabled={disabled}
                            onChange={(x) =>
                                onChange({...value, monotileOrigin: {...value.monotileOrigin, x}})
                            }
                        />
                        <SliderField
                            label="Origin Y"
                            value={value.monotileOrigin.y}
                            min={0}
                            max={1}
                            step={0.01}
                            disabled={disabled}
                            onChange={(y) =>
                                onChange({...value, monotileOrigin: {...value.monotileOrigin, y}})
                            }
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
                    </>
                ) : (
                    <>
                        <SliderField
                            label="Initial X (%)"
                            value={value.initialPosition.x * 100}
                            min={0}
                            max={100}
                            step={1}
                            disabled={disabled}
                            onChange={(x) =>
                                onChange({
                                    ...value,
                                    initialPosition: {...value.initialPosition, x: x / 100},
                                })
                            }
                        />
                        <SliderField
                            label="Initial Y (%)"
                            value={value.initialPosition.y * 100}
                            min={0}
                            max={100}
                            step={1}
                            disabled={disabled}
                            onChange={(y) =>
                                onChange({
                                    ...value,
                                    initialPosition: {...value.initialPosition, y: y / 100},
                                })
                            }
                        />
                        <SliderField
                            label="Rotation angle"
                            value={value.rotationDegrees}
                            min={-180}
                            max={180}
                            step={1}
                            disabled={disabled}
                            onChange={(rotationDegrees) => onChange({...value, rotationDegrees})}
                        />
                        {value.tileShape === 'rhombus' ? (
                            <SliderField
                                label="Rhombus angle"
                                value={value.rhombusAngleDegrees}
                                min={1}
                                max={179}
                                step={1}
                                disabled={disabled}
                                onChange={(rhombusAngleDegrees) =>
                                    onChange({...value, rhombusAngleDegrees})
                                }
                            />
                        ) : null}
                        <TessellationPresetControl
                            value={value}
                            disabled={disabled}
                            onChange={onChange}
                            onEdit={() =>
                                setStudioDraft({
                                    paths: copyJigsawTessellationPaths(value.paths),
                                    shape: value.tileShape,
                                    rhombusAngleDegrees: value.rhombusAngleDegrees,
                                })
                            }
                        />
                    </>
                )}

                {value.type === 'voronoi' ? (
                    <>
                        <label className="documentCreateField documentCreateFieldInline">
                            <span>Tabs</span>
                            <input
                                type="checkbox"
                                checked={value.tabs}
                                disabled={disabled}
                                onChange={(event) =>
                                    updateCommon({tabs: event.currentTarget.checked})
                                }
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
                    </>
                ) : null}

                {value.type === 'monotile' ? (
                    <label className="documentCreateField documentCreateFieldInline">
                        <span>Clip to board</span>
                        <input
                            type="checkbox"
                            checked={value.clipToBoard}
                            disabled={disabled}
                            onChange={(event) =>
                                onChange({...value, clipToBoard: event.currentTarget.checked})
                            }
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
                            onClick={() =>
                                updateCommon({seed: Math.random().toString(36).slice(2)})
                            }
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
                        onChange={(event) =>
                            updateCommon({
                                margin: {...value.margin, color: event.currentTarget.value},
                            })
                        }
                    />
                </label>
            </div>

            <div className="documentJigsawPreview" aria-label="Jigsaw board outline preview">
                {!preview.error && preview.board ? (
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
                                onClick={() =>
                                    downloadJigsawSvgPreview(preview.board!, preview.pieceCount)
                                }
                            >
                                Download
                            </button>
                        </div>
                    </>
                ) : (
                    <div className="documentJigsawPreviewFallback" role="alert">
                        {preview.error}
                    </div>
                )}
            </div>
            <TessellationStudioDialog
                draft={studioDraft}
                onChange={setStudioDraft}
                onCancel={() => setStudioDraft(null)}
                onApply={() => {
                    if (value.type !== 'tessellated' || !studioDraft) return;
                    onChange({
                        ...value,
                        tileShape: studioDraft.shape,
                        rhombusAngleDegrees: studioDraft.rhombusAngleDegrees,
                        paths: copyJigsawTessellationPaths(studioDraft.paths),
                        preset: 'custom',
                    });
                    setStudioDraft(null);
                }}
            />
        </div>
    );
}

type TessellatedOptions = Extract<JigsawBoardOptions, {type: 'tessellated'}>;

type TessellationStudioDraft = {
    paths: TessellationsStudioPaths;
    shape: TileShape;
    rhombusAngleDegrees: number;
};

function TessellationPresetControl({
    value,
    disabled,
    onChange,
    onEdit,
}: {
    value: TessellatedOptions;
    disabled: boolean;
    onChange(value: JigsawBoardOptions): void;
    onEdit(): void;
}) {
    return (
        <fieldset className="documentCreateField documentCreateFieldWide documentTessellationPresets">
            <legend>Tile preset</legend>
            <div className="documentTessellationPresetOptions">
                {jigsawTessellationPresetsForShape(value.tileShape).map((preset) => (
                    <button
                        key={preset.id}
                        type="button"
                        className="documentTessellationPreset"
                        aria-pressed={value.preset === preset.id}
                        disabled={disabled}
                        onClick={() =>
                            onChange({
                                ...value,
                                preset: preset.id,
                                paths: copyJigsawTessellationPaths(preset.paths),
                            })
                        }
                    >
                        <svg viewBox="0 -0.5 1 1" aria-hidden="true" focusable="false">
                            <path d={preset.paths.red} />
                        </svg>
                        <span>{preset.label}</span>
                    </button>
                ))}
            </div>
            <button
                type="button"
                className="documentTessellationEdit"
                disabled={disabled}
                onClick={onEdit}
            >
                Edit custom tile
            </button>
        </fieldset>
    );
}

function TessellationStudioDialog({
    draft,
    onChange,
    onCancel,
    onApply,
}: {
    draft: TessellationStudioDraft | null;
    onChange(value: TessellationStudioDraft): void;
    onCancel(): void;
    onApply(): void;
}) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const isOpen = draft !== null;

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog || !isOpen) return;
        const opener =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        if (typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal();
        return () => opener?.focus();
    }, [isOpen]);

    if (!draft) return null;
    return (
        <dialog
            ref={dialogRef}
            className="documentTessellationStudioDialog"
            aria-labelledby="tessellation-studio-title"
            onCancel={(event) => {
                event.preventDefault();
                onCancel();
            }}
            onClose={onCancel}
            onClick={(event) => {
                if (event.target === event.currentTarget) onCancel();
            }}
        >
            <div className="documentTessellationStudioFrame">
                <header className="documentTessellationStudioHeader">
                    <h2 id="tessellation-studio-title">Custom tessellated tile</h2>
                    <button type="button" aria-label="Close custom tile editor" onClick={onCancel}>
                        <CloseIcon />
                    </button>
                </header>
                <TessellationsStudio
                    value={draft.paths}
                    onChange={(paths) => onChange({...draft, paths})}
                    shape={draft.shape}
                    onShapeChange={(shape) => onChange({...draft, shape})}
                    rhombusAngleDegrees={draft.rhombusAngleDegrees}
                    onRhombusAngleDegreesChange={(rhombusAngleDegrees) =>
                        onChange({...draft, rhombusAngleDegrees})
                    }
                />
                <footer className="documentTessellationStudioActions">
                    <button type="button" onClick={onCancel}>
                        Cancel
                    </button>
                    <button
                        type="button"
                        className="documentTessellationStudioApply"
                        onClick={onApply}
                    >
                        Apply
                    </button>
                </footer>
            </div>
        </dialog>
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

function ButtonSet({
    label,
    value,
    options,
    disabled,
    onChange,
    wide = false,
}: {
    label: string;
    value: string;
    options: readonly {value: string; label: string}[];
    disabled?: boolean;
    onChange(value: string): void;
    wide?: boolean;
}) {
    return (
        <fieldset
            className={`documentCreateField documentCreateButtonField${wide ? ' documentCreateFieldWide' : ''}`}
        >
            <legend>{label}</legend>
            <div className="documentCreateButtonSet">
                {options.map((option) => (
                    <button
                        key={option.value}
                        type="button"
                        aria-pressed={value === option.value}
                        disabled={disabled}
                        onClick={() => onChange(option.value)}
                    >
                        {option.label}
                    </button>
                ))}
            </div>
        </fieldset>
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

function CloseIcon() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M6 6l12 12M18 6 6 18" />
        </svg>
    );
}

function switchJigsawBoardType(value: JigsawBoardOptions, nextType: string): JigsawBoardOptions {
    const common = commonBoardFields(value);
    if (nextType.startsWith('tessellated-')) {
        const tileShape = nextType.slice('tessellated-'.length) as JigsawTessellatedShape;
        if (value.type === 'tessellated') {
            if (tileShape === value.tileShape || value.preset === 'custom') {
                return {...value, tileShape};
            }
            const preset =
                jigsawTessellationPreset(tileShape, value.preset) ??
                defaultJigsawTessellationPreset(tileShape);
            return {
                ...value,
                tileShape,
                preset: preset.id,
                paths: copyJigsawTessellationPaths(preset.paths),
            };
        }
        return {
            ...defaultTessellatedJigsawBoardOptions(tileShape, value.imageSize),
            ...common,
            type: 'tessellated',
            tileShape,
        };
    }
    if (nextType === 'monotile') {
        return {
            ...defaultMonotileJigsawBoardOptions(value.imageSize),
            ...common,
            type: 'monotile',
            monotileOrigin: value.type === 'monotile' ? value.monotileOrigin : {x: 0.5, y: 0.5},
            clipToBoard: value.type === 'monotile' ? value.clipToBoard : true,
            tabs: false
        };
    }
    return {
        ...defaultVoronoiJigsawBoardOptions(value.imageSize),
        ...common,
        ...(value.type === 'voronoi' ? commonTabbedBoardFields(value) : {}),
        type: 'voronoi',
        fundamentalShape: value.type === 'voronoi' ? value.fundamentalShape : 'square',
        surface: 'plane',
        mobiusOrientation: null,
    } as JigsawBoardOptions;
}

function changeVoronoiSurface(value: JigsawBoardOptions, nextSurface: string): JigsawBoardOptions {
    if (value.type !== 'voronoi') return value;
    if (nextSurface === 'mobius')
        return {...value, surface: 'mobius', mobiusOrientation: 'vertical'} as JigsawBoardOptions;
    if (nextSurface === 'torus')
        return {...value, surface: 'torus', mobiusOrientation: null} as JigsawBoardOptions;
    return {...value, surface: 'plane', mobiusOrientation: null} as JigsawBoardOptions;
}

function commonBoardFields(value: JigsawBoardOptions) {
    return {
        imageSize: value.imageSize,
        shapesAcross: value.shapesAcross,
        seed: value.seed,
        margin: value.margin,
        ...(value.imageName ? {imageName: value.imageName} : {}),
    };
}

function commonTabbedBoardFields(value: JigsawBoardOptions) {
    return value.type === 'tessellated' ? {} : {tabs: value.tabs, tabOffset: value.tabOffset};
}

function creatorBoardTypeValue(value: JigsawBoardOptions) {
    return value.type === 'tessellated' ? `tessellated-${value.tileShape}` : value.type;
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
