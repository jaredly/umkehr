import {useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent} from 'react';
import {
    errorMessage,
    maxJigsawUploadBytes,
    normalizedFileName,
    processJigsawImageFile,
} from '../jigsaw/jigsawImageProcessing';
import {
    defaultMonotileJigsawBoardOptions,
    defaultVoronoiJigsawBoardOptions,
    stockJigsawImageSize,
    type JigsawBoardOptions,
    type JigsawImageArtifact,
    type JigsawPieceCount,
    type JigsawSurface,
} from '../jigsaw/model';
import {puzzleCatalogImages, randomPuzzleCatalogImage} from './catalogImages';
import {processPuzzleCatalogImage} from './catalogImageProcessing';
import {
    createJigsawGameSession,
    publicLobbyMetadataForJigsawSettings,
} from './privateGame';
import {saveJigsawGameSession} from './privateGamePersistence';
import type {JigsawGameSettings, JigsawGameVisibility, JigsawStrangersRoute} from './types';

type ImageStatus = 'idle' | 'loading' | 'ready' | 'error';
type ImageMode = 'upload' | 'stock' | 'catalog' | 'random-catalog';
type CompactBoardType = 'rectangular' | 'voronoi' | 'hat' | 'hex';

const pieceCountOptions = [9, 12, 30, 60, 120, 600, 1000] as const satisfies readonly JigsawPieceCount[];

export function JigsawStrangersCreate({
    visibility = 'private',
    setRoute,
}: {
    visibility?: JigsawGameVisibility;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [pieceCount, setPieceCount] = useState<JigsawPieceCount>(120);
    const [boardType, setBoardType] = useState<CompactBoardType>('rectangular');
    const [surface, setSurface] = useState<JigsawSurface>('plane');
    const [tabs, setTabs] = useState(false);
    const [settings, setSettings] = useState<JigsawBoardOptions>(() =>
        boardOptionsForCreateSettings(120, 'rectangular', 'plane', false),
    );
    const [imageMode, setImageMode] = useState<ImageMode>(visibility === 'public' ? 'random-catalog' : 'upload');
    const [catalogImageId, setCatalogImageId] = useState(puzzleCatalogImages[0]?.id ?? '');
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [image, setImage] = useState<JigsawImageArtifact | undefined>();
    const [imageStatus, setImageStatus] = useState<ImageStatus>('idle');
    const [imageError, setImageError] = useState<string | undefined>();
    const [formError, setFormError] = useState<string | undefined>();
    const [saveStatus, setSaveStatus] = useState<'idle' | 'saving'>('idle');
    const imageRequest = useRef(0);
    const isProcessingImage = imageStatus === 'loading';
    const isSaving = saveStatus === 'saving';
    const isPublic = visibility === 'public';
    const usesUpload = !isPublic && imageMode === 'upload';
    const usesCatalog = imageMode === 'catalog' || imageMode === 'random-catalog';
    const effectiveSurface = boardType === 'hat' || boardType === 'hex' ? 'plane' : surface;
    const processingSurface = settings.type === 'voronoi' ? settings.surface : 'plane';
    const processingMobiusOrientation =
        settings.type === 'voronoi' && settings.surface === 'mobius' ? settings.mobiusOrientation : null;
    const imageStatusText = useMemo(() => {
        if (imageStatus === 'loading') return 'Processing image...';
        if (imageStatus === 'error') return imageError ?? 'Could not use that image.';
        if (imageStatus === 'ready') return `${settings.imageName ?? image?.originalName ?? 'Custom image'} ready`;
        return 'Optional';
    }, [image?.originalName, imageError, imageStatus, settings.imageName]);

    useEffect(() => {
        if (!imageFile) return;
        const request = ++imageRequest.current;
        setImage(undefined);
        setImageStatus('loading');
        setImageError(undefined);
        setFormError(undefined);
        processJigsawImageFile(imageFile, settings)
            .then((processed) => {
                if (imageRequest.current !== request) return;
                setImage(processed);
                setSettings((current) => ({
                    ...current,
                    imageName: processed.originalName ?? normalizedFileName(imageFile.name),
                    imageSize: contentSizeForProcessedImage(current, processed),
                }));
                setImageStatus('ready');
            })
            .catch((error) => {
                if (imageRequest.current !== request) return;
                setImage(undefined);
                setImageStatus('error');
                setImageError(errorMessage(error));
            });
    }, [
        imageFile,
        processingSurface,
        processingMobiusOrientation,
        settings.margin.width,
        settings.margin.color,
        settings.type,
    ]);

    const updateCreateSettings = (next: {
        pieceCount?: JigsawPieceCount;
        boardType?: CompactBoardType;
        surface?: JigsawSurface;
        tabs?: boolean;
    }) => {
        const nextPieceCount = next.pieceCount ?? pieceCount;
        const nextBoardType = next.boardType ?? boardType;
        const nextSurface = nextBoardType === 'hat' || nextBoardType === 'hex'
            ? 'plane'
            : next.surface ?? surface;
        const nextTabs = next.tabs ?? tabs;
        setPieceCount(nextPieceCount);
        setBoardType(nextBoardType);
        setSurface(nextSurface);
        setTabs(nextTabs);
        setSettings((current) =>
            boardOptionsForCreateSettings(
                nextPieceCount,
                nextBoardType,
                nextSurface,
                nextTabs,
                current.imageSize,
                current.imageName,
            ),
        );
        setFormError(undefined);
    };

    const updateImage = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.currentTarget.files?.[0] ?? null;
        imageRequest.current++;
        setImage(undefined);
        setImageError(undefined);
        setFormError(undefined);
        if (!file) {
            setImageFile(null);
            setSettings(({imageName: _imageName, ...current}) => current);
            setImageStatus('idle');
            return;
        }
        const imageName = normalizedFileName(file.name);
        setSettings((current) => ({...current, imageName}));
        if (file.size > maxJigsawUploadBytes) {
            setImageFile(null);
            setImageStatus('error');
            setImageError('Choose an image smaller than 20 MB.');
            return;
        }
        setImageFile(file);
        setImageStatus('loading');
    };

    const createTitle = isPublic ? 'Create Public Game' : 'Create Private Game';
    const savingText = isPublic ? 'Preparing public game...' : 'Saving private game...';
    const submitText = isPublic ? 'Start public game' : 'Start private game';

    const startGame = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (isSaving) return;
        if (usesUpload && imageStatus === 'loading') {
            setFormError('Wait for the image to finish processing.');
            return;
        }
        if (usesUpload && imageStatus === 'error') {
            setFormError(imageError ?? 'Choose a valid image.');
            return;
        }
        setSaveStatus('saving');
        setFormError(undefined);
        try {
            const selectedImage = usesCatalog
                ? await processPuzzleCatalogImage(
                      imageMode === 'random-catalog'
                          ? randomPuzzleCatalogImage()
                          : puzzleCatalogImages.find((option) => option.id === catalogImageId) ?? puzzleCatalogImages[0],
                      settings,
                  )
                : usesUpload
                  ? image
                  : undefined;
            const gameSettings: JigsawGameSettings = {
                pieceCount,
                type: boardType,
                surface: effectiveSurface,
                tabs,
                ...(selectedImage ? {imageArtifact: selectedImage} : {}),
            };
            const session = createJigsawGameSession(gameSettings, {
                visibility,
                ...(isPublic ? {publicLobby: publicLobbyMetadataForJigsawSettings(gameSettings)} : {}),
            });
            await saveJigsawGameSession(session);
            setRoute({kind: 'playing', session, source: isPublic ? 'created-public' : 'created'});
        } catch (error) {
            setFormError(errorMessage(error));
            setSaveStatus('idle');
        }
    };

    return (
        <main className="jigsawStrangersScreen">
            <section className="jigsawStrangersPanel" aria-labelledby="jigsaw-strangers-create-title">
                <div className="jigsawStrangersTitleRow">
                    <button type="button" className="jigsawStrangersTextButton" onClick={() => setRoute({kind: 'home'})}>
                        Back
                    </button>
                    <h1 id="jigsaw-strangers-create-title">{createTitle}</h1>
                </div>
                <form onSubmit={startGame}>
                    <div className="documentJigsawCreate">
                        <div className="documentJigsawControls">
                            <label className="documentCreateField">
                                <span>Pieces</span>
                                <select
                                    disabled={isProcessingImage || isSaving}
                                    value={String(pieceCount)}
                                    onChange={(event) =>
                                        updateCreateSettings({pieceCount: Number(event.currentTarget.value) as JigsawPieceCount})
                                    }
                                >
                                    {pieceCountOptions.map((option) => (
                                        <option key={option} value={option}>
                                            {option}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label className="documentCreateField">
                                <span>Board</span>
                                <select
                                    disabled={isProcessingImage || isSaving}
                                    value={boardType}
                                    onChange={(event) =>
                                        updateCreateSettings({boardType: event.currentTarget.value as CompactBoardType})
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
                                    disabled={isProcessingImage || isSaving || boardType === 'hat' || boardType === 'hex'}
                                    value={effectiveSurface}
                                    onChange={(event) => updateCreateSettings({surface: event.currentTarget.value as JigsawSurface})}
                                >
                                    <option value="plane">Plane</option>
                                    <option value="torus">Torus</option>
                                    <option value="mobius">Mobius strip</option>
                                </select>
                            </label>
                            <label className="documentCreateField documentCreateFieldInline">
                                <span>Tabs</span>
                                <input
                                    type="checkbox"
                                    checked={tabs}
                                    disabled={isProcessingImage || isSaving}
                                    onChange={(event) => updateCreateSettings({tabs: event.currentTarget.checked})}
                                />
                            </label>
                            <label className="documentCreateField">
                                <span>Image source</span>
                                <select
                                    disabled={isProcessingImage || isSaving}
                                    value={imageMode}
                                    onChange={(event) => {
                                        setImageMode(event.currentTarget.value as ImageMode);
                                        setFormError(undefined);
                                    }}
                                >
                                    {isPublic ? null : <option value="upload">Upload</option>}
                                    {isPublic ? null : <option value="stock">Stock colors</option>}
                                    <option value="catalog">Preset image</option>
                                    <option value="random-catalog">Random preset</option>
                                </select>
                            </label>
                            {usesCatalog && imageMode === 'catalog' ? (
                                <label className="documentCreateField documentCreateFieldWide">
                                    <span>Preset</span>
                                    <select
                                        disabled={isProcessingImage || isSaving}
                                        value={catalogImageId}
                                        onChange={(event) => setCatalogImageId(event.currentTarget.value)}
                                    >
                                        {puzzleCatalogImages.map((option) => (
                                            <option key={option.id} value={option.id}>
                                                {option.title}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            ) : null}
                            {usesCatalog ? (
                                <p className="documentCreateField documentCreateFieldWide jigsawStrangersFormStatus">
                                    {imageMode === 'random-catalog'
                                        ? 'A random preset image will be prepared when the game starts.'
                                        : 'Preset image will be prepared when the game starts.'}
                                </p>
                            ) : null}
                            {usesUpload ? (
                                <label className="documentCreateField documentCreateFieldWide">
                                    <span>Image</span>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        disabled={isProcessingImage || isSaving}
                                        onChange={updateImage}
                                    />
                                    <small className={imageStatus === 'error' ? 'jigsawStrangersFieldError' : undefined}>
                                        {imageStatusText}
                                    </small>
                                </label>
                            ) : null}
                        </div>
                    </div>
                    {formError ? <p className="jigsawStrangersFormError">{formError}</p> : null}
                    {isSaving ? (
                        <p className="jigsawStrangersFormStatus" role="status">
                            {savingText}
                        </p>
                    ) : null}
                    <div className="jigsawStrangersActions">
                        <button type="submit" disabled={isProcessingImage || isSaving}>
                            {isSaving ? 'Saving...' : submitText}
                        </button>
                    </div>
                </form>
            </section>
        </main>
    );
}

function contentSizeForProcessedImage(
    options: JigsawBoardOptions,
    image: JigsawImageArtifact,
): {width: number; height: number} {
    const surface = options.type === 'voronoi' ? options.surface : 'plane';
    const margin = surface === 'torus' ? 0 : Math.max(0, Math.round(options.margin.width));
    if (options.type === 'voronoi' && options.surface === 'mobius') {
        const surfaceSize =
            options.mobiusOrientation === 'horizontal'
                ? {width: Math.max(1, image.width / 2), height: image.height}
                : {width: image.width, height: Math.max(1, image.height / 2)};
        return {
            width: surfaceSize.width,
            height: Math.max(1, surfaceSize.height - margin * 2),
        };
    }
    return {
        width: Math.max(1, image.width - margin * 2),
        height: Math.max(1, image.height - margin * 2),
    };
}

function boardOptionsForCreateSettings(
    pieceCount: JigsawPieceCount,
    boardType: CompactBoardType,
    surface: JigsawSurface,
    tabs: boolean,
    imageSize = stockJigsawImageSize(pieceCount),
    imageName?: string,
): JigsawBoardOptions {
    const grid = gridForCreatePieceCount(pieceCount);
    const common = {
        imageSize,
        shapesAcross: grid.cols,
        tabs,
        seed: 'jigsaw',
        margin: {width: 0, color: '#000000'},
        ...(imageName ? {imageName} : {}),
    };
    if (boardType === 'hat') {
        return {
            ...defaultMonotileJigsawBoardOptions(imageSize),
            ...common,
            shapesAcross: 4,
            clipToBoard: false,
        };
    }
    const effectiveSurface = boardType === 'hex' ? 'plane' : surface;
    return {
        ...defaultVoronoiJigsawBoardOptions(imageSize),
        ...common,
        grid,
        fundamentalShape: boardType === 'hex' ? 'hex' : 'square',
        jitterRatio: boardType === 'voronoi' ? 0.18 : 0,
        dropAreaRatio: 0,
        surface: effectiveSurface,
        mobiusOrientation: effectiveSurface === 'mobius' ? 'horizontal' : null,
    };
}

function gridForCreatePieceCount(pieceCount: JigsawPieceCount) {
    switch (pieceCount) {
        case 9:
            return {cols: 3, rows: 3};
        case 12:
            return {cols: 4, rows: 3};
        case 30:
            return {cols: 6, rows: 5};
        case 60:
            return {cols: 10, rows: 6};
        case 120:
            return {cols: 15, rows: 8};
        case 600:
            return {cols: 30, rows: 20};
        case 1000:
            return {cols: 40, rows: 25};
    }
}
