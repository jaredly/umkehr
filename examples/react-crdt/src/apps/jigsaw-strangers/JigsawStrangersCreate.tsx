import {useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent} from 'react';
import {
    errorMessage,
    isPlaneOnlyJigsawGenerationType,
    maxJigsawUploadBytes,
    normalizedFileName,
    processJigsawImageFile,
} from '../jigsaw/jigsawImageProcessing';
import type {JigsawGenerationType, JigsawImageArtifact, JigsawPieceCount, JigsawSurface} from '../jigsaw/model';
import {puzzleCatalogImages, randomPuzzleCatalogImage} from './catalogImages';
import {processPuzzleCatalogImage} from './catalogImageProcessing';
import {
    createJigsawGameSession,
    defaultPrivateJigsawGameSettings,
} from './privateGame';
import {saveJigsawGameSession} from './privateGamePersistence';
import type {JigsawGameVisibility, JigsawStrangersRoute} from './types';

const pieceCounts: JigsawPieceCount[] = [9, 12, 30, 60, 120, 600, 1000];
const boardTypes: Array<{value: JigsawGenerationType; label: string}> = [
    {value: 'rectangular', label: 'Rectangular'},
    {value: 'voronoi', label: 'Voronoi'},
    {value: 'hat', label: 'Hat monotile'},
    {value: 'hex', label: 'Hexagons'},
];
const surfaces: Array<{value: JigsawSurface; label: string}> = [
    {value: 'plane', label: 'Plane'},
    {value: 'torus', label: 'Torus'},
    {value: 'mobius', label: 'Mobius strip'},
];

type ImageStatus = 'idle' | 'loading' | 'ready' | 'error';
type ImageMode = 'upload' | 'stock' | 'catalog' | 'random-catalog';

export function JigsawStrangersCreate({
    visibility = 'private',
    setRoute,
}: {
    visibility?: JigsawGameVisibility;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [pieceCount, setPieceCount] = useState(defaultPrivateJigsawGameSettings.pieceCount);
    const [type, setType] = useState(defaultPrivateJigsawGameSettings.type);
    const [surface, setSurface] = useState(defaultPrivateJigsawGameSettings.surface);
    const [tabs, setTabs] = useState(defaultPrivateJigsawGameSettings.tabs);
    const [imageMode, setImageMode] = useState<ImageMode>(visibility === 'public' ? 'random-catalog' : 'upload');
    const [catalogImageId, setCatalogImageId] = useState(puzzleCatalogImages[0]?.id ?? '');
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [image, setImage] = useState<JigsawImageArtifact | undefined>();
    const [imageName, setImageName] = useState<string | undefined>();
    const [imageStatus, setImageStatus] = useState<ImageStatus>('idle');
    const [imageError, setImageError] = useState<string | undefined>();
    const [formError, setFormError] = useState<string | undefined>();
    const [saveStatus, setSaveStatus] = useState<'idle' | 'saving'>('idle');
    const imageRequest = useRef(0);
    const effectiveSurface = isPlaneOnlyJigsawGenerationType(type) ? 'plane' : surface;
    const isProcessingImage = imageStatus === 'loading';
    const isSaving = saveStatus === 'saving';
    const imageStatusText = useMemo(() => {
        if (imageStatus === 'loading') return 'Processing image...';
        if (imageStatus === 'error') return imageError ?? 'Could not use that image.';
        if (imageStatus === 'ready') return `${imageName ?? image?.originalName ?? 'Custom image'} ready`;
        return 'Optional';
    }, [image?.originalName, imageError, imageName, imageStatus]);

    useEffect(() => {
        if (!imageFile) return;
        const request = ++imageRequest.current;
        setImage(undefined);
        setImageStatus('loading');
        setImageError(undefined);
        setFormError(undefined);
        processJigsawImageFile(imageFile, pieceCount, effectiveSurface)
            .then((processed) => {
                if (imageRequest.current !== request) return;
                setImage(processed);
                setImageName(processed.originalName ?? normalizedFileName(imageFile.name));
                setImageStatus('ready');
            })
            .catch((error) => {
                if (imageRequest.current !== request) return;
                setImage(undefined);
                setImageStatus('error');
                setImageError(errorMessage(error));
            });
    }, [effectiveSurface, imageFile, pieceCount]);

    const updateType = (nextType: JigsawGenerationType) => {
        setType(nextType);
        if (isPlaneOnlyJigsawGenerationType(nextType)) setSurface('plane');
    };

    const updateImage = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.currentTarget.files?.[0] ?? null;
        imageRequest.current++;
        setImage(undefined);
        setImageError(undefined);
        setFormError(undefined);
        if (!file) {
            setImageFile(null);
            setImageName(undefined);
            setImageStatus('idle');
            return;
        }
        const nextImageName = normalizedFileName(file.name);
        setImageName(nextImageName);
        if (file.size > maxJigsawUploadBytes) {
            setImageFile(null);
            setImageStatus('error');
            setImageError('Choose an image smaller than 20 MB.');
            return;
        }
        setImageFile(file);
        setImageStatus('loading');
    };

    const isPublic = visibility === 'public';
    const createTitle = isPublic ? 'Create Public Game' : 'Create Private Game';
    const savingText = isPublic ? 'Preparing public game...' : 'Saving private game...';
    const submitText = isPublic ? 'Start public game' : 'Start private game';
    const usesUpload = !isPublic && imageMode === 'upload';
    const usesCatalog = imageMode === 'catalog' || imageMode === 'random-catalog';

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
                      pieceCount,
                      effectiveSurface,
                  )
                : usesUpload
                  ? image
                  : undefined;
            const session = createJigsawGameSession({
                pieceCount,
                type,
                surface: effectiveSurface,
                tabs,
                ...(selectedImage ? {image: selectedImage} : {}),
            }, {
                visibility,
                ...(isPublic
                    ? {
                          publicLobby: {
                              boardType: type,
                              surface: effectiveSurface,
                              tabs,
                              pieceCount,
                          },
                      }
                    : {}),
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
                    <div className="jigsawStrangersFormGrid" aria-label={`${isPublic ? 'Public' : 'Private'} game settings`}>
                        <label>
                            <span>Board</span>
                            <select
                                disabled={isProcessingImage || isSaving}
                                value={type}
                                onChange={(event) => updateType(event.currentTarget.value as JigsawGenerationType)}
                            >
                                {boardTypes.map((option) => (
                                    <option key={option.value} value={option.value}>
                                        {option.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            <span>Surface</span>
                            <select
                                disabled={isProcessingImage || isSaving || isPlaneOnlyJigsawGenerationType(type)}
                                value={effectiveSurface}
                                onChange={(event) => setSurface(event.currentTarget.value as JigsawSurface)}
                            >
                                {surfaces.map((option) => (
                                    <option
                                        key={option.value}
                                        value={option.value}
                                        disabled={isPlaneOnlyJigsawGenerationType(type) && option.value !== 'plane'}
                                    >
                                        {option.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            <span>Pieces</span>
                            <select
                                disabled={isProcessingImage || isSaving}
                                value={pieceCount}
                                onChange={(event) => setPieceCount(Number(event.currentTarget.value) as JigsawPieceCount)}
                            >
                                {pieceCounts.map((count) => (
                                    <option key={count} value={count}>
                                        {count}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="jigsawStrangersCheckbox">
                            <input
                                type="checkbox"
                                checked={tabs}
                                disabled={isProcessingImage || isSaving}
                                onChange={(event) => setTabs(event.currentTarget.checked)}
                            />
                            <span>Tabs</span>
                        </label>
                        <label>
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
                            <label>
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
                            <p className="jigsawStrangersWideField jigsawStrangersFormStatus">
                                {imageMode === 'random-catalog'
                                    ? 'A random preset image will be prepared when the game starts.'
                                    : 'Preset image will be prepared when the game starts.'}
                            </p>
                        ) : null}
                        {usesUpload ? (
                        <label className="jigsawStrangersWideField">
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
