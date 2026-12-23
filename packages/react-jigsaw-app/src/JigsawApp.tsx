import type {CrdtRuntime, HistoryRuntime} from '@umkehr/react-crdt-app';
import type {AppDefinition} from '@umkehr/react-crdt-app';
import {
    defaultVoronoiJigsawBoardOptions,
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
    type JigsawState,
    type JigsawTessellatedShape,
    type JigsawTessellationPaths,
    type JigsawVoronoiFundamentalShape,
} from './model.js';
import {JigsawPanel} from './JigsawPanel.js';
import {JigsawBoardCreator} from './JigsawBoardCreator.js';
import {JigsawPresetImagePicker} from './JigsawPresetImagePicker.js';
import {findPuzzleCatalogImage, puzzleCatalogImages} from './catalogImages.js';
import {
    boardOptionsForCatalogImage,
    boardOptionsForStockImage,
    processPuzzleCatalogImage,
} from './catalogImageProcessing.js';
import {isJigsawTessellationPreset} from './tessellationPresets.js';
import {
    isFile,
    maxJigsawUploadBytes,
    normalizedFileName,
    processJigsawImageFile,
} from './jigsawImageProcessing.js';
import type {ChangeEvent} from 'react';
import {JIGSAW_APP_ID, JIGSAW_SCHEMA_VERSION, JIGSAW_TAG_KEY} from './syncDefinition.js';

type JigsawDocumentInitParams = JigsawBoardOptions & {
    imageMode?: JigsawCreateImageMode;
    catalogImageId?: string;
    imageArtifact?: JigsawImageArtifact;
    imageFile?: File;
    imageStatus?: JigsawImageStatus;
    imageError?: string;
};

type JigsawImageStatus = 'idle' | 'loading' | 'ready' | 'error';
type JigsawCreateImageMode = 'stock' | 'upload' | 'catalog';

const defaultCreateParams = (): JigsawDocumentInitParams => ({
    ...defaultVoronoiJigsawBoardOptions(),
    imageMode: 'stock',
    catalogImageId: puzzleCatalogImages[0]?.id ?? '',
    imageStatus: 'idle',
});

export const jigsawApp: AppDefinition<JigsawState, JigsawEphemeralData> = {
    id: JIGSAW_APP_ID,
    title: 'Jigsaw',
    schemaVersion: JIGSAW_SCHEMA_VERSION,
    tagKey: JIGSAW_TAG_KEY,
    schema: jigsawSchema,
    validateState: validateJigsawState,
    initialState: initialJigsawState,
    initialTimestamp: initialJigsawTimestamp,
    artifacts: jigsawArtifactStore,
    documentInit: {
        required: true,
        defaultParams: defaultCreateParams,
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
            const imageMode =
                isRecord(input) && isJigsawCreateImageMode(input.imageMode)
                    ? input.imageMode
                    : isRecord(input) &&
                        (isFile(input.imageFile) || isJigsawImageArtifact(input.imageArtifact))
                      ? 'upload'
                      : 'stock';
            const catalogImageId =
                isRecord(input) && typeof input.catalogImageId === 'string'
                    ? input.catalogImageId
                    : (puzzleCatalogImages[0]?.id ?? '');
            if (imageMode === 'catalog' && !findPuzzleCatalogImage(catalogImageId)) {
                return {success: false, message: 'Choose a preset image.'};
            }
            const options = normalizeJigsawBoardOptions(input);
            if (!options) return {success: false, message: 'Choose valid jigsaw board settings.'};
            return {
                success: true,
                data: {
                    ...options,
                    imageMode,
                    ...(imageMode === 'catalog' ? {catalogImageId} : {}),
                    ...(imageMode === 'upload' &&
                    isRecord(input) &&
                    isJigsawImageArtifact(input.imageArtifact)
                        ? {imageArtifact: input.imageArtifact}
                        : {}),
                    ...(imageMode === 'upload' && isRecord(input) && isFile(input.imageFile)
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
            if (params.imageMode === 'catalog') {
                const image = findPuzzleCatalogImage(params.catalogImageId ?? '');
                if (!image) throw new Error('Choose a preset image.');
                const imageArtifact = await processPuzzleCatalogImage(image, params);
                return {
                    ...params,
                    imageArtifact,
                    imageFile: undefined,
                    imageStatus: 'ready',
                };
            }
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
                imageMode: _imageMode,
                catalogImageId: _catalogImageId,
                imageFile: _imageFile,
                imageStatus: _imageStatus,
                imageError: _imageError,
                ...options
            } = params;
            return initialJigsawArtifacts(options);
        },
    },
    renderDocumentInitFields(props) {
        return <JigsawCreateFields {...props} />;
    },
    renderPanel({editor, actor, title, gridSlot, readOnly, localUiStorageKey}) {
        return (
            <JigsawPanel
                editor={editor}
                actor={actor}
                title={title}
                gridSlot={gridSlot}
                readOnly={readOnly}
                localUiStorageKey={localUiStorageKey}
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
            const stockOptions = boardOptionsForStockImage(value);
            onChange({
                ...value,
                ...stockOptions,
                imageMode: 'stock',
                imageName: undefined,
                imageArtifact: undefined,
                imageFile: undefined,
                imageStatus: 'idle',
                imageError: undefined,
            });
            return;
        }
        if (file.size > maxJigsawUploadBytes) {
            const stockOptions = boardOptionsForStockImage(value);
            onChange({
                ...value,
                ...stockOptions,
                imageMode: 'upload',
                imageName: undefined,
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
            imageMode: 'upload',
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
                    imageMode: 'upload',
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
                    imageMode: 'upload',
                    imageArtifact: undefined,
                    imageFile: undefined,
                    imageStatus: 'error',
                    imageError: 'Could not decode that image.',
                }),
        );
    };
    const imageMode = value.imageMode ?? 'stock';
    const catalogImageId = value.catalogImageId ?? puzzleCatalogImages[0]?.id ?? '';
    const changeImageMode = (nextMode: JigsawCreateImageMode) => {
        if (nextMode === 'stock') {
            const stockOptions = boardOptionsForStockImage(value);
            onChange({
                ...value,
                ...stockOptions,
                imageMode: 'stock',
                imageName: undefined,
                imageArtifact: undefined,
                imageFile: undefined,
                imageStatus: 'idle',
                imageError: undefined,
            });
            return;
        }
        if (nextMode === 'catalog') {
            updateCatalogImage(catalogImageId);
            return;
        }
        const stockOptions = boardOptionsForStockImage(value);
        onChange({
            ...value,
            ...stockOptions,
            imageMode: 'upload',
            imageName: undefined,
            imageArtifact: undefined,
            imageFile: undefined,
            imageStatus: 'idle',
            imageError: undefined,
        });
    };
    const updateCatalogImage = (nextId: string) => {
        const image = findPuzzleCatalogImage(nextId) ?? puzzleCatalogImages[0];
        if (!image) return;
        onChange({
            ...value,
            ...boardOptionsForCatalogImage(image, value),
            imageMode: 'catalog',
            catalogImageId: image.id,
            imageArtifact: undefined,
            imageFile: undefined,
            imageStatus: 'idle',
            imageError: undefined,
        });
    };
    const updateBoardOptions = (next: JigsawBoardOptions) => {
        if (imageMode === 'catalog') {
            const image = findPuzzleCatalogImage(catalogImageId) ?? puzzleCatalogImages[0];
            if (image) {
                onChange({
                    ...value,
                    ...boardOptionsForCatalogImage(image, next),
                    imageMode: 'catalog',
                    catalogImageId: image.id,
                    imageArtifact: undefined,
                    imageFile: undefined,
                    imageStatus: 'idle',
                    imageError: undefined,
                });
                return;
            }
        }
        onChange({...value, ...next});
    };

    return (
        <JigsawBoardCreator
            value={boardOptionsFromParams(value)}
            onChange={updateBoardOptions}
            imageControl={
                <>
                    <label className="documentCreateField">
                        <span>Image source</span>
                        <select
                            value={imageMode}
                            onChange={(event) =>
                                changeImageMode(event.currentTarget.value as JigsawCreateImageMode)
                            }
                        >
                            <option value="stock">Stock hue</option>
                            <option value="upload">Upload</option>
                            <option value="catalog">Preset image</option>
                        </select>
                    </label>
                    {imageMode === 'catalog' ? (
                        <JigsawPresetImagePicker
                            value={catalogImageId}
                            onChange={updateCatalogImage}
                        />
                    ) : null}
                    {imageMode === 'upload' ? (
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
                                <small>Optional</small>
                            )}
                        </label>
                    ) : null}
                </>
            }
        />
    );
}

function boardOptionsFromParams(params: JigsawDocumentInitParams): JigsawBoardOptions {
    const {
        imageMode: _imageMode,
        catalogImageId: _catalogImageId,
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
    const base = normalizeBaseBoardOptions(input);
    if (!base) return null;
    if (input.type === 'tessellated') {
        if (
            !isJigsawTessellatedShape(input.tileShape) ||
            !isNormalizedCoord(input.initialPosition) ||
            !isFiniteNumber(input.rotationDegrees) ||
            !isFiniteNumber(input.rhombusAngleDegrees) ||
            input.rhombusAngleDegrees < 1 ||
            input.rhombusAngleDegrees > 179 ||
            !isJigsawTessellationPaths(input.paths) ||
            !isJigsawTessellationPreset(input.tileShape, input.preset)
        ) {
            return null;
        }
        return {
            ...base,
            type: 'tessellated',
            tileShape: input.tileShape,
            initialPosition: input.initialPosition,
            rotationDegrees: input.rotationDegrees,
            rhombusAngleDegrees: input.rhombusAngleDegrees,
            paths: input.paths,
            preset: input.preset,
        };
    }
    const common = normalizeTabbedBoardOptions(input, base);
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
        input.shapesDown !== undefined &&
        (!isFiniteNumber(input.shapesDown) || input.shapesDown <= 0)
    ) {
        return null;
    }
    const shapesDown = isFiniteNumber(input.shapesDown) ? input.shapesDown : undefined;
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
            ...(shapesDown === undefined ? {} : {shapesDown}),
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
        ...(shapesDown === undefined ? {} : {shapesDown}),
        dropAreaRatio: input.dropAreaRatio,
        suppressTabsBelowEdgeLengthRatio: input.suppressTabsBelowEdgeLengthRatio,
    };
}

function normalizeBaseBoardOptions(input: Record<string, unknown>) {
    if (
        !isImageSize(input.imageSize) ||
        !isFiniteNumber(input.shapesAcross) ||
        input.shapesAcross <= 0 ||
        !(typeof input.seed === 'string' || typeof input.seed === 'number') ||
        !isMargin(input.margin)
    ) {
        return null;
    }
    return {
        imageSize: input.imageSize,
        shapesAcross: input.shapesAcross,
        seed: input.seed,
        margin: input.margin,
        ...(typeof input.imageName === 'string' ? {imageName: input.imageName} : {}),
    };
}

function normalizeTabbedBoardOptions(
    input: Record<string, unknown>,
    base: NonNullable<ReturnType<typeof normalizeBaseBoardOptions>>,
) {
    const tabOffset =
        input.tabOffset === undefined
            ? 0
            : isFiniteNumber(input.tabOffset) && input.tabOffset >= 0 && input.tabOffset <= 1
              ? input.tabOffset
              : null;
    const dropAreaRatio = isFiniteNumber(input.dropAreaRatio)
        ? input.dropAreaRatio
        : input.type === 'monotile'
          ? 0
          : null;
    const suppressTabsBelowEdgeLengthRatio = isFiniteNumber(input.suppressTabsBelowEdgeLengthRatio)
        ? input.suppressTabsBelowEdgeLengthRatio
        : input.type === 'monotile'
          ? 0.08
          : null;
    if (
        typeof input.tabs !== 'boolean' ||
        tabOffset === null ||
        dropAreaRatio === null ||
        suppressTabsBelowEdgeLengthRatio === null
    ) {
        return null;
    }
    return {
        ...base,
        dropAreaRatio,
        suppressTabsBelowEdgeLengthRatio,
        tabs: input.tabs,
        tabOffset,
    };
}

function isJigsawVoronoiFundamentalShape(input: unknown): input is JigsawVoronoiFundamentalShape {
    return input === 'square' || input === 'hex' || input === 'triangle';
}

function isJigsawTessellatedShape(input: unknown): input is JigsawTessellatedShape {
    return input === 'hex' || input === 'square' || input === 'rhombus';
}

function isJigsawTessellationPaths(input: unknown): input is JigsawTessellationPaths {
    return (
        isRecord(input) &&
        typeof input.red === 'string' &&
        input.red.trim().length > 0 &&
        (input.blue === undefined ||
            (typeof input.blue === 'string' && input.blue.trim().length > 0))
    );
}

function isJigsawImageStatus(input: unknown): input is JigsawImageStatus {
    return input === 'idle' || input === 'loading' || input === 'ready' || input === 'error';
}

function isJigsawCreateImageMode(input: unknown): input is JigsawCreateImageMode {
    return input === 'stock' || input === 'upload' || input === 'catalog';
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

function isNormalizedCoord(input: unknown): input is Coord {
    return isCoord(input) && input.x >= 0 && input.x <= 1 && input.y >= 0 && input.y <= 1;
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
