import type {AppDefinition, CrdtRuntime, HistoryRuntime} from '../../lib/crdtApp';
import {
    defaultMonotileJigsawBoardOptions,
    defaultVoronoiJigsawBoardOptions,
    generateJigsawBoard,
    initialJigsawState,
    initialJigsawTimestamp,
    initialJigsawArtifacts,
    isJigsawImageArtifact,
    isJigsawMobiusOrientation,
    isJigsawSurface,
    JIGSAW_DOC_ID,
    jigsawArtifactStore,
    jigsawSchema,
    ProvideJigsaw,
    ProvideJigsawHistory,
    useJigsaw,
    useJigsawHistory,
    validateJigsawState,
    type Coord,
    type JigsawBoardOptions,
    type JigsawEphemeralData,
    type JigsawImageArtifact,
    type JigsawMobiusOrientation,
    type JigsawState,
    type JigsawSurface,
    type JigsawVoronoiFundamentalShape,
} from './model';
import {JigsawPanel} from './JigsawPanel';
import {
    isFile,
    maxJigsawUploadBytes,
    normalizedFileName,
    processJigsawImageFile,
} from './jigsawImageProcessing';
import {jigsawBoardToSvg, type JigsawBoard} from '../../../../../src/jigsaw/index';
import {useMemo, type ChangeEvent} from 'react';

type JigsawDocumentInitParams = JigsawBoardOptions & {
    imageArtifact?: JigsawImageArtifact;
    imageFile?: File;
    imageStatus?: JigsawImageStatus;
    imageError?: string;
};

type JigsawImageStatus = 'idle' | 'loading' | 'ready' | 'error';

const defaultCreateParams = (): JigsawDocumentInitParams => ({
    ...defaultVoronoiJigsawBoardOptions(),
    imageStatus: 'idle',
});

export const jigsawApp: AppDefinition<JigsawState, JigsawEphemeralData> = {
    id: 'jigsaw',
    title: 'Jigsaw',
    schemaVersion: 1,
    tagKey: 'type',
    schema: jigsawSchema,
    validateState: validateJigsawState,
    initialState: initialJigsawState,
    initialTimestamp: initialJigsawTimestamp,
    artifacts: jigsawArtifactStore,
    documentInit: {
        required: true,
        defaultParams: defaultCreateParams,
        renderFields(props) {
            return <JigsawCreateFields {...props} />;
        },
        validate(
            input,
        ): {success: true; data: JigsawDocumentInitParams} | {success: false; message: string} {
            if (isRecord(input) && input.imageStatus === 'loading') {
                return {success: false, message: 'Wait for the image to finish processing.'};
            }
            if (isRecord(input) && input.imageStatus === 'error') {
                return {
                    success: false,
                    message:
                        typeof input.imageError === 'string'
                            ? input.imageError
                            : 'Choose a valid image.',
                };
            }
            if (
                isRecord(input) &&
                input.imageArtifact !== undefined &&
                !isJigsawImageArtifact(input.imageArtifact)
            ) {
                return {success: false, message: 'Choose a valid image.'};
            }
            if (isRecord(input) && input.imageFile !== undefined && !isFile(input.imageFile)) {
                return {success: false, message: 'Choose a valid image.'};
            }
            const options = normalizeJigsawBoardOptions(input);
            if (!options) return {success: false, message: 'Choose valid jigsaw board settings.'};
            return {
                success: true,
                data: {
                    ...options,
                    ...(isRecord(input) && isJigsawImageArtifact(input.imageArtifact)
                        ? {imageArtifact: input.imageArtifact}
                        : {}),
                    ...(isRecord(input) && isFile(input.imageFile)
                        ? {imageFile: input.imageFile}
                        : {}),
                    ...(isRecord(input) && typeof input.imageError === 'string'
                        ? {imageError: input.imageError}
                        : {}),
                    imageStatus:
                        isRecord(input) && isJigsawImageStatus(input.imageStatus)
                            ? input.imageStatus
                            : 'idle',
                },
            };
        },
        async prepare(params) {
            if (!params.imageFile) return params;
            const image = await processJigsawImageFile(params.imageFile, params);
            return {
                ...params,
                imageArtifact: image,
                imageFile: undefined,
                imageStatus: 'ready',
            };
        },
        initialState() {
            return initialJigsawState;
        },
        initialArtifacts(params) {
            const {
                imageFile: _imageFile,
                imageStatus: _imageStatus,
                imageError: _imageError,
                ...options
            } = params;
            return initialJigsawArtifacts(options);
        },
    },
    renderPanel({editor, actor, title, gridSlot, readOnly}) {
        return (
            <JigsawPanel
                editor={editor}
                actor={actor}
                title={title}
                gridSlot={gridSlot}
                readOnly={readOnly}
            />
        );
    },
};

function JigsawCreateFields({
    value,
    onChange,
}: {
    value: JigsawDocumentInitParams;
    onChange(value: JigsawDocumentInitParams): void;
}) {
    const preview = useMemo(() => {
        try {
            const board = generateJigsawBoard(boardOptionsFromParams(value));
            return {
                pieceCount: board.pieceCount,
                svg: jigsawBoardToSvg(board as unknown as JigsawBoard, {
                    stroke: '#0f172a',
                    strokeWidth: 1.25,
                    title: 'Jigsaw board preview',
                }),
            };
        } catch {
            return null;
        }
    }, [value]);

    const updateImage = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.currentTarget.files?.[0];
        if (!file) {
            onChange({
                ...value,
                imageArtifact: undefined,
                imageFile: undefined,
                imageStatus: 'idle',
                imageError: undefined,
            });
            return;
        }
        if (file.size > maxJigsawUploadBytes) {
            onChange({
                ...value,
                imageArtifact: undefined,
                imageFile: undefined,
                imageStatus: 'error',
                imageError: 'Choose an image smaller than 20 MB.',
            });
            return;
        }
        const imageName = normalizedFileName(file.name);
        onChange({
            ...value,
            imageArtifact: undefined,
            imageFile: file,
            imageName,
            imageStatus: 'loading',
            imageError: undefined,
        });
        void imageSizeFromFile(file).then(
            (imageSize) =>
                onChange({
                    ...value,
                    imageArtifact: undefined,
                    imageFile: file,
                    imageName,
                    imageSize,
                    imageStatus: 'ready',
                    imageError: undefined,
                }),
            () =>
                onChange({
                    ...value,
                    imageArtifact: undefined,
                    imageFile: undefined,
                    imageStatus: 'error',
                    imageError: 'Could not decode that image.',
                }),
        );
    };

    const update = (next: JigsawDocumentInitParams) => onChange(next);
    const updateCommon = (patch: Partial<JigsawDocumentInitParams>) =>
        update({...value, ...patch} as JigsawDocumentInitParams);
    const surface = value.type === 'voronoi' ? value.surface : 'plane';

    return (
        <div className="documentJigsawCreate">
            <div className="documentJigsawControls">
                <label className="documentCreateField documentCreateFieldWide">
                    <span>Image</span>
                    <input type="file" accept="image/*" onChange={updateImage} />
                    {value.imageStatus === 'error' ? (
                        <small>{value.imageError ?? 'Could not use that image.'}</small>
                    ) : value.imageFile || value.imageArtifact ? (
                        <small>
                            {value.imageName ??
                                value.imageArtifact?.originalName ??
                                'Custom image ready'}
                        </small>
                    ) : value.imageStatus === 'loading' ? (
                        <small>Reading image</small>
                    ) : (
                        <small>Stock hue image</small>
                    )}
                </label>

                <label className="documentCreateField">
                    <span>Board type</span>
                    <select
                        value={value.type}
                        onChange={(event) =>
                            update(switchBoardType(value, event.currentTarget.value))
                        }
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
                                value={value.surface}
                                onChange={(event) =>
                                    update(changeVoronoiSurface(value, event.currentTarget.value))
                                }
                            >
                                <option value="plane">Plane</option>
                                <option value="torus">Torus</option>
                                <option value="mobius">Mobius strip</option>
                            </select>
                        </label>
                        <label className="documentCreateField">
                            <span>Shape</span>
                            <select
                                value={value.fundamentalShape}
                                onChange={(event) =>
                                    update({
                                        ...value,
                                        fundamentalShape: event.currentTarget
                                            .value as JigsawVoronoiFundamentalShape,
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
                                    value={value.mobiusOrientation}
                                    onChange={(event) =>
                                        update({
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
                    onChange={(shapesAcross) => updateCommon({shapesAcross})}
                />

                {value.type === 'voronoi' ? (
                    <>
                        <SliderField
                            label="Jitter"
                            value={value.jitterRatio}
                            min={0}
                            max={1.8}
                            step={0.01}
                            onChange={(jitterRatio) => update({...value, jitterRatio})}
                        />
                        <SliderField
                            label="Drop small pieces"
                            value={value.dropAreaRatio}
                            min={0}
                            max={1}
                            step={0.001}
                            onChange={(dropAreaRatio) => update({...value, dropAreaRatio})}
                        />
                        <SliderField
                            label="Suppress small tabs"
                            value={value.suppressTabsBelowEdgeLengthRatio}
                            min={0}
                            max={1}
                            step={0.01}
                            onChange={(suppressTabsBelowEdgeLengthRatio) =>
                                update({...value, suppressTabsBelowEdgeLengthRatio})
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
                            onChange={(x) =>
                                update({...value, monotileOrigin: {...value.monotileOrigin, x}})
                            }
                        />
                        <SliderField
                            label="Origin Y"
                            value={value.monotileOrigin.y}
                            min={0}
                            max={1}
                            step={0.01}
                            onChange={(y) =>
                                update({...value, monotileOrigin: {...value.monotileOrigin, y}})
                            }
                        />
                    </>
                )}

                <label className="documentCreateField documentCreateFieldInline">
                    <span>Tabs</span>
                    <input
                        type="checkbox"
                        checked={value.tabs}
                        onChange={(event) => updateCommon({tabs: event.currentTarget.checked})}
                    />
                </label>

                {value.type === 'monotile' ? (
                    <label className="documentCreateField documentCreateFieldInline">
                        <span>Clip to board</span>
                        <input
                            type="checkbox"
                            checked={value.clipToBoard}
                            onChange={(event) =>
                                update({...value, clipToBoard: event.currentTarget.checked})
                            }
                        />
                    </label>
                ) : null}

                <label className="documentCreateField">
                    <span>Seed</span>
                    <input
                        type="text"
                        value={String(value.seed)}
                        onChange={(event) => updateCommon({seed: event.currentTarget.value})}
                    />
                </label>

                <SliderField
                    label={surface === 'torus' ? 'Margin disabled' : 'Margin'}
                    value={surface === 'torus' ? 0 : value.margin.width}
                    min={0}
                    max={160}
                    step={1}
                    disabled={surface === 'torus'}
                    onChange={(width) => updateCommon({margin: {...value.margin, width}})}
                />

                <label className="documentCreateField">
                    <span>Margin color</span>
                    <input
                        type="color"
                        value={normalizeHexColor(value.margin.color)}
                        disabled={surface === 'torus'}
                        onChange={(event) =>
                            updateCommon({
                                margin: {...value.margin, color: event.currentTarget.value},
                            })
                        }
                    />
                </label>
            </div>

            <div className="documentJigsawPreview" aria-label="Jigsaw board outline preview">
                {preview ? (
                    <>
                        <div dangerouslySetInnerHTML={{__html: preview.svg}} />
                        <div className="documentJigsawPreviewMeta">
                            {preview.pieceCount.toLocaleString()} pieces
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
    return (
        <label className="documentCreateField documentCreateSlider">
            <span>
                {label}
                <output style={{width: '2em'}}>{formatSliderValue(value, step)}</output>
            </span>
            <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={value}
                disabled={disabled}
                onChange={(event) => onChange(Number(event.currentTarget.value))}
            />
        </label>
    );
}

function switchBoardType(
    value: JigsawDocumentInitParams,
    nextType: string,
): JigsawDocumentInitParams {
    const common = commonCreateFields(value);
    if (nextType === 'monotile') {
        return {
            ...defaultMonotileJigsawBoardOptions(value.imageSize),
            ...common,
            type: 'monotile',
            monotileOrigin: value.type === 'monotile' ? value.monotileOrigin : {x: 0.5, y: 0.5},
            clipToBoard: value.type === 'monotile' ? value.clipToBoard : true,
        } as JigsawDocumentInitParams;
    }
    return {
        ...defaultVoronoiJigsawBoardOptions(value.imageSize),
        ...common,
        type: 'voronoi',
        fundamentalShape: value.type === 'voronoi' ? value.fundamentalShape : 'square',
        surface: 'plane',
        mobiusOrientation: null,
    } as JigsawDocumentInitParams;
}

function changeVoronoiSurface(
    value: JigsawDocumentInitParams,
    nextSurface: string,
): JigsawDocumentInitParams {
    if (value.type !== 'voronoi') return value;
    if (nextSurface === 'mobius') {
        return {
            ...value,
            surface: 'mobius',
            mobiusOrientation: 'vertical',
        } as JigsawDocumentInitParams;
    }
    if (nextSurface === 'torus') {
        return {...value, surface: 'torus', mobiusOrientation: null} as JigsawDocumentInitParams;
    }
    return {...value, surface: 'plane', mobiusOrientation: null} as JigsawDocumentInitParams;
}

function commonCreateFields(value: JigsawDocumentInitParams) {
    return {
        imageSize: value.imageSize,
        shapesAcross: value.shapesAcross,
        tabs: value.tabs,
        seed: value.seed,
        margin: value.margin,
        ...(value.imageArtifact ? {imageArtifact: value.imageArtifact} : {}),
        ...(value.imageFile ? {imageFile: value.imageFile} : {}),
        ...(value.imageName ? {imageName: value.imageName} : {}),
        ...(value.imageStatus ? {imageStatus: value.imageStatus} : {}),
        ...(value.imageError ? {imageError: value.imageError} : {}),
    };
}

function boardOptionsFromParams(params: JigsawDocumentInitParams): JigsawBoardOptions {
    const {
        imageArtifact: _imageArtifact,
        imageFile: _imageFile,
        imageStatus: _imageStatus,
        imageError: _imageError,
        ...options
    } = params;
    return options;
}

function normalizeJigsawBoardOptions(input: unknown): JigsawBoardOptions | null {
    if (!isRecord(input)) return null;
    const common = normalizeCommonBoardOptions(input);
    if (!common) return null;
    if (input.type === 'monotile') {
        if (!isCoord(input.monotileOrigin) || typeof input.clipToBoard !== 'boolean') return null;
        return {
            ...common,
            type: 'monotile',
            monotileOrigin: input.monotileOrigin,
            clipToBoard: input.clipToBoard,
        };
    }
    if (input.type !== 'voronoi') return null;
    if (!isJigsawVoronoiFundamentalShape(input.fundamentalShape)) return null;
    if (
        !isFiniteNumber(input.jitterRatio) ||
        !isFiniteNumber(input.dropAreaRatio) ||
        !isFiniteNumber(input.suppressTabsBelowEdgeLengthRatio) ||
        !isJigsawSurface(input.surface)
    ) {
        return null;
    }
    if (input.surface === 'mobius') {
        if (!isJigsawMobiusOrientation(input.mobiusOrientation)) return null;
        return {
            ...common,
            type: 'voronoi',
            fundamentalShape: input.fundamentalShape,
            surface: 'mobius',
            mobiusOrientation: input.mobiusOrientation,
            jitterRatio: input.jitterRatio,
            dropAreaRatio: input.dropAreaRatio,
            suppressTabsBelowEdgeLengthRatio: input.suppressTabsBelowEdgeLengthRatio,
        };
    }
    return {
        ...common,
        type: 'voronoi',
        fundamentalShape: input.fundamentalShape,
        surface: input.surface,
        mobiusOrientation: null,
        jitterRatio: input.jitterRatio,
        dropAreaRatio: input.dropAreaRatio,
        suppressTabsBelowEdgeLengthRatio: input.suppressTabsBelowEdgeLengthRatio,
    };
}

function normalizeCommonBoardOptions(input: Record<string, unknown>) {
    if (
        !isImageSize(input.imageSize) ||
        !isFiniteNumber(input.shapesAcross) ||
        input.shapesAcross <= 0 ||
        typeof input.tabs !== 'boolean' ||
        !(typeof input.seed === 'string' || typeof input.seed === 'number') ||
        !isMargin(input.margin)
    ) {
        return null;
    }
    return {
        imageSize: input.imageSize,
        shapesAcross: input.shapesAcross,
        tabs: input.tabs,
        seed: input.seed,
        margin: input.margin,
        ...(typeof input.imageName === 'string' ? {imageName: input.imageName} : {}),
    };
}

function isJigsawVoronoiFundamentalShape(input: unknown): input is JigsawVoronoiFundamentalShape {
    return input === 'square' || input === 'hex' || input === 'triangle';
}

function isJigsawImageStatus(input: unknown): input is JigsawImageStatus {
    return input === 'idle' || input === 'loading' || input === 'ready' || input === 'error';
}

function isImageSize(input: unknown): input is {width: number; height: number} {
    return (
        isRecord(input) &&
        isFiniteNumber(input.width) &&
        input.width > 0 &&
        isFiniteNumber(input.height) &&
        input.height > 0
    );
}

function isMargin(input: unknown): input is {width: number; color: string} {
    return (
        isRecord(input) &&
        isFiniteNumber(input.width) &&
        input.width >= 0 &&
        typeof input.color === 'string' &&
        /^#[0-9a-f]{6}$/i.test(input.color)
    );
}

function isCoord(input: unknown): input is Coord {
    return isRecord(input) && isFiniteNumber(input.x) && isFiniteNumber(input.y);
}

function isFiniteNumber(input: unknown): input is number {
    return typeof input === 'number' && Number.isFinite(input);
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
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

function imageSizeFromFile(file: File): Promise<{width: number; height: number}> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => {
            URL.revokeObjectURL(url);
            const width = image.naturalWidth || image.width;
            const height = image.naturalHeight || image.height;
            if (width > 0 && height > 0) {
                resolve({width, height});
            } else {
                reject(new Error('Could not decode image dimensions.'));
            }
        };
        image.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Could not decode image dimensions.'));
        };
        image.src = url;
    });
}

export const jigsawCrdtRuntime: CrdtRuntime<JigsawState, JigsawEphemeralData> = {
    docId: JIGSAW_DOC_ID,
    Provider: ProvideJigsaw,
    useEditorContext: useJigsaw,
};

export const jigsawHistoryRuntime: HistoryRuntime<JigsawState> = {
    Provider: ProvideJigsawHistory,
    useEditorContext: useJigsawHistory,
};
