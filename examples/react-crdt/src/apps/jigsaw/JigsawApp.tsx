import type {AppDefinition, CrdtRuntime, HistoryRuntime} from '../../lib/crdtApp';
import {
    initialJigsawState,
    initialJigsawTimestamp,
    initialJigsawArtifacts,
    isJigsawImageArtifact,
    isJigsawPieceCount,
    isJigsawSurface,
    JIGSAW_DOC_ID,
    jigsawArtifactStore,
    jigsawSchema,
    ProvideJigsaw,
    ProvideJigsawHistory,
    useJigsaw,
    useJigsawHistory,
    validateJigsawState,
    type JigsawEphemeralData,
    type JigsawGenerationType,
    type JigsawImageArtifact,
    type JigsawPieceCount,
    type JigsawSurface,
    type JigsawState,
} from './model';
import {JigsawPanel} from './JigsawPanel';
import {
    isFile,
    isJigsawGenerationType,
    isPlaneOnlyJigsawGenerationType,
    maxJigsawUploadBytes,
    normalizedFileName,
    processJigsawImageFile,
} from './jigsawImageProcessing';
import type {ChangeEvent} from 'react';

type JigsawDocumentInitParams = {
    pieceCount: JigsawPieceCount;
    type: JigsawGenerationType;
    surface?: JigsawSurface;
    tabs?: boolean;
    image?: JigsawImageArtifact;
    imageFile?: File;
    imageName?: string;
    imageStatus?: JigsawImageStatus;
    imageError?: string;
};

type JigsawImageStatus = 'idle' | 'loading' | 'ready' | 'error';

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
        defaultParams() {
            return {pieceCount: 12, type: 'rectangular', surface: 'plane', tabs: false, imageStatus: 'idle'};
        },
        renderFields({value, onChange}) {
            const updateImage = (event: ChangeEvent<HTMLInputElement>) => {
                const file = event.currentTarget.files?.[0];
                if (!file) {
                    onChange({
                        ...value,
                        image: undefined,
                        imageFile: undefined,
                        imageName: undefined,
                        imageStatus: 'idle',
                        imageError: undefined,
                    });
                    return;
                }
                if (file.size > maxJigsawUploadBytes) {
                    onChange({
                        ...value,
                        image: undefined,
                        imageFile: undefined,
                        imageName: undefined,
                        imageStatus: 'error',
                        imageError: 'Choose an image smaller than 20 MB.',
                    });
                    return;
                }
                onChange({
                    ...value,
                    image: undefined,
                    imageFile: file,
                    imageName: normalizedFileName(file.name),
                    imageStatus: 'ready',
                    imageError: undefined,
                });
            };
            return (
                <>
                    <label className="documentCreateField">
                        <span>Number of pieces</span>
                        <select
                            value={value.pieceCount}
                            onChange={(event) =>
                                onChange({
                                    ...value,
                                    pieceCount: Number(event.currentTarget.value) as JigsawPieceCount,
                                })
                            }
                        >
                            <option value={9}>9</option>
                            <option value={12}>12</option>
                            <option value={30}>30</option>
                            <option value={60}>60</option>
                            <option value={120}>120</option>
                            <option value={600}>600</option>
                            <option value={1000}>1000</option>
                        </select>
                    </label>
                    <label className="documentCreateField">
                        <span>Board type</span>
                        <select
                            value={value.type}
                            onChange={(event) =>
                                onChange({
                                    ...value,
                                    type: event.currentTarget.value as JigsawGenerationType,
                                    surface:
                                        isPlaneOnlyJigsawGenerationType(event.currentTarget.value)
                                            ? 'plane'
                                            : value.surface,
                                })
                            }
                        >
                            <option value="rectangular">Rectangular</option>
                            <option value="voronoi">Voronoi</option>
                            <option value="hat">Hat monotile</option>
                            <option value="hex">Hexagons</option>
                        </select>
                    </label>
                    <label className="documentCreateField">
                        <span>Surface</span>
                        <select
                            value={isPlaneOnlyJigsawGenerationType(value.type) ? 'plane' : value.surface ?? 'plane'}
                            disabled={isPlaneOnlyJigsawGenerationType(value.type)}
                            onChange={(event) =>
                                onChange({
                                    ...value,
                                    surface: event.currentTarget.value as JigsawSurface,
                                })
                            }
                        >
                            <option value="plane">Plane</option>
                            {!isPlaneOnlyJigsawGenerationType(value.type) ? <option value="torus">Torus</option> : null}
                            {!isPlaneOnlyJigsawGenerationType(value.type) ? <option value="mobius">Mobius strip</option> : null}
                        </select>
                    </label>
                    <label className="documentCreateField">
                        <span>Tabs</span>
                        <input
                            type="checkbox"
                            checked={value.tabs === true}
                            onChange={(event) =>
                                onChange({
                                    ...value,
                                    tabs: event.currentTarget.checked,
                                })
                            }
                        />
                    </label>
                    <label className="documentCreateField documentCreateFieldWide">
                        <span>Image</span>
                        <input type="file" accept="image/*" onChange={updateImage} />
                        {value.imageStatus === 'error' ? (
                            <small>{value.imageError ?? 'Could not use that image.'}</small>
                        ) : value.imageFile || value.image ? (
                            <small>{value.imageName ?? value.image?.originalName ?? 'Custom image ready'}</small>
                        ) : (
                            <small>Optional</small>
                        )}
                    </label>
                </>
            );
        },
        validate(input): {success: true; data: JigsawDocumentInitParams} | {success: false; message: string} {
            if (
                typeof input === 'object' &&
                input !== null &&
                (input as {imageStatus?: unknown}).imageStatus === 'loading'
            ) {
                return {success: false, message: 'Wait for the image to finish processing.'};
            }
            if (
                typeof input === 'object' &&
                input !== null &&
                (input as {imageStatus?: unknown}).imageStatus === 'error'
            ) {
                return {
                    success: false,
                    message:
                        typeof (input as {imageError?: unknown}).imageError === 'string'
                            ? (input as {imageError: string}).imageError
                            : 'Choose a valid image.',
                };
            }
            if (
                typeof input === 'object' &&
                input !== null &&
                (input as {image?: unknown}).image !== undefined &&
                !isJigsawImageArtifact((input as {image?: unknown}).image)
            ) {
                return {success: false, message: 'Choose a valid image.'};
            }
            if (
                typeof input === 'object' &&
                input !== null &&
                (input as {imageFile?: unknown}).imageFile !== undefined &&
                !isFile((input as {imageFile?: unknown}).imageFile)
            ) {
                return {success: false, message: 'Choose a valid image.'};
            }
            if (
                typeof input === 'object' &&
                input !== null &&
                isJigsawPieceCount((input as {pieceCount?: unknown}).pieceCount) &&
                ((input as {type?: unknown}).type === undefined ||
                    isJigsawGenerationType((input as {type?: unknown}).type)) &&
                ((input as {surface?: unknown}).surface === undefined ||
                    isJigsawSurface((input as {surface?: unknown}).surface)) &&
                ((input as {imageStatus?: unknown}).imageStatus === undefined ||
                    isJigsawImageStatus((input as {imageStatus?: unknown}).imageStatus))
            ) {
                if (
                    isPlaneOnlyJigsawGenerationType((input as {type?: unknown}).type) &&
                    (input as {surface?: unknown}).surface !== undefined &&
                    (input as {surface?: unknown}).surface !== 'plane'
                ) {
                    return {success: false, message: 'That board type only supports the plane surface.'};
                }
                return {
                    success: true,
                    data: {
                        pieceCount: (input as JigsawDocumentInitParams).pieceCount,
                        type: ((input as {type?: JigsawGenerationType}).type ?? 'rectangular'),
                        surface: ((input as {surface?: JigsawSurface}).surface ?? 'plane'),
                        tabs: (input as {tabs?: unknown}).tabs === true,
                        ...(((input as {image?: unknown}).image !== undefined &&
                        isJigsawImageArtifact((input as {image?: unknown}).image))
                            ? {image: (input as {image: JigsawImageArtifact}).image}
                            : {}),
                        ...(((input as {imageFile?: unknown}).imageFile !== undefined &&
                        isFile((input as {imageFile?: unknown}).imageFile))
                            ? {imageFile: (input as {imageFile: File}).imageFile}
                            : {}),
                        ...(typeof (input as {imageName?: unknown}).imageName === 'string'
                            ? {imageName: (input as {imageName: string}).imageName}
                            : {}),
                        imageStatus: ((input as {imageStatus?: JigsawImageStatus}).imageStatus ?? 'idle'),
                    },
                };
            }
            return {success: false, message: 'Choose a valid jigsaw board type and piece count.'};
        },
        async prepare(params) {
            if (!params.imageFile) return params;
            const image = await processJigsawImageFile(
                params.imageFile,
                params.pieceCount,
                params.surface,
            );
            return {
                ...params,
                image,
                imageFile: undefined,
                imageName: image.originalName,
                imageStatus: 'ready',
            };
        },
        initialState() {
            return initialJigsawState;
        },
        initialArtifacts(params) {
            return initialJigsawArtifacts(params.pieceCount, {
                type: params.type,
                surface: params.surface,
                tabs: params.tabs,
                imageArtifact: params.image,
            });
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

function isJigsawImageStatus(input: unknown): input is JigsawImageStatus {
    return input === 'idle' || input === 'ready' || input === 'error';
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
