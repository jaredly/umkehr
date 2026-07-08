import type {AppDefinition, CrdtRuntime, HistoryRuntime} from '../../lib/crdtApp';
import {
    defaultVoronoiJigsawBoardOptions,
    initialJigsawState,
    initialJigsawTimestamp,
    initialJigsawArtifacts,
    isJigsawImageArtifact,
    isJigsawPieceCount,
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
    type JigsawGenerationType,
    type JigsawEphemeralData,
    type JigsawImageArtifact,
    type JigsawPieceCount,
    type JigsawState,
    type JigsawVoronoiFundamentalShape,
} from './model';
import {JigsawPanel} from './JigsawPanel';
import {JigsawBoardCreator} from './JigsawBoardCreator';
import {
    isFile,
    maxJigsawUploadBytes,
    normalizedFileName,
    processJigsawImageFile,
} from './jigsawImageProcessing';
import type {ChangeEvent} from 'react';

type JigsawDocumentInitParams = JigsawBoardOptions & {
    imageArtifact?: JigsawImageArtifact;
    imageFile?: File;
    imageStatus?: JigsawImageStatus;
    imageError?: string;
};

type CompactJigsawDocumentInitParams = {
    pieceCount: JigsawPieceCount;
    type: Exclude<JigsawGenerationType, 'monotile'>;
    surface: JigsawSurface;
    tabs: boolean;
    image?: JigsawImageArtifact;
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
            if (isRecord(input) && input.pieceCount !== undefined) {
                const compact = normalizeCompactJigsawBoardOptions(input);
                if (!compact.success) return compact;
                return {
                    success: true,
                    data: {
                        ...compact.data,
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
                    } as JigsawDocumentInitParams,
                };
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
            const image = isCompactJigsawDocumentInitParams(params)
                ? await processJigsawImageFile(params.imageFile, params.pieceCount, params.surface)
                : await processJigsawImageFile(params.imageFile, params);
            return {
                ...params,
                imageArtifact: image,
                ...(isCompactJigsawDocumentInitParams(params) ? {image} : {}),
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
            if (isCompactJigsawDocumentInitParams(options)) {
                return initialJigsawArtifacts(options.pieceCount, {
                    type: options.type,
                    surface: options.surface,
                    tabs: options.tabs,
                    imageArtifact: options.imageArtifact ?? options.image,
                });
            }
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

    return (
        <JigsawBoardCreator
            value={boardOptionsFromParams(value)}
            onChange={(next) => onChange({...value, ...next})}
            imageControl={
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
            }
        />
    );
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

function normalizeCompactJigsawBoardOptions(
    input: Record<string, unknown>,
): {success: true; data: CompactJigsawDocumentInitParams} | {success: false; message: string} {
    if (!isJigsawPieceCount(input.pieceCount)) {
        return {success: false, message: 'Choose a valid jigsaw board type and piece count.'};
    }
    const type = compactJigsawType(input.type);
    if (!type) return {success: false, message: 'Choose a valid jigsaw board type and piece count.'};
    const surface = input.surface === undefined ? 'plane' : isJigsawSurface(input.surface) ? input.surface : null;
    if (!surface) return {success: false, message: 'Choose valid jigsaw board settings.'};
    if ((type === 'hat' || type === 'hex') && surface !== 'plane') {
        return {success: false, message: 'That board type only supports the plane surface.'};
    }
    const image = input.image === undefined ? undefined : input.image;
    if (image !== undefined && !isJigsawImageArtifact(image)) {
        return {success: false, message: 'Choose a valid image.'};
    }
    const imageArtifact = input.imageArtifact === undefined ? undefined : input.imageArtifact;
    if (imageArtifact !== undefined && !isJigsawImageArtifact(imageArtifact)) {
        return {success: false, message: 'Choose a valid image.'};
    }
    return {
        success: true,
        data: {
            pieceCount: input.pieceCount,
            type,
            surface,
            tabs: input.tabs === true,
            ...(image ? {image} : {}),
            ...(imageArtifact ? {imageArtifact} : {}),
        },
    };
}

function compactJigsawType(input: unknown): CompactJigsawDocumentInitParams['type'] | null {
    if (input === undefined || input === 'rectangular') return 'rectangular';
    if (input === 'voronoi' || input === 'hat' || input === 'hex') return input;
    return null;
}

function isCompactJigsawDocumentInitParams(input: unknown): input is CompactJigsawDocumentInitParams {
    return isRecord(input) && isJigsawPieceCount(input.pieceCount) && compactJigsawType(input.type) !== null;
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
