import {useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type FormEvent} from 'react';
import {
    errorMessage,
    maxJigsawUploadBytes,
    normalizedFileName,
    processJigsawImageFile,
} from '../jigsaw/jigsawImageProcessing';
import {
    defaultMonotileJigsawBoardOptions,
    defaultVoronoiJigsawBoardOptions,
    type JigsawBoardOptions,
    type JigsawImageArtifact,
} from '../jigsaw/model';
import {JigsawBoardCreator} from '../jigsaw/JigsawBoardCreator';
import {JigsawPresetImagePicker} from '../jigsaw/JigsawPresetImagePicker';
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

export function JigsawStrangersCreate({
    visibility: initialVisibility = 'private',
    setRoute,
}: {
    visibility?: JigsawGameVisibility;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [visibility, setVisibility] = useState<JigsawGameVisibility>(initialVisibility);
    const [settings, setSettings] = useState<JigsawBoardOptions>(() => defaultVoronoiJigsawBoardOptions());
    const [imageMode, setImageMode] = useState<ImageMode>(initialVisibility === 'public' ? 'random-catalog' : 'upload');
    const [catalogImageId, setCatalogImageId] = useState(puzzleCatalogImages[0]?.id ?? '');
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [image, setImage] = useState<JigsawImageArtifact | undefined>();
    const [imageStatus, setImageStatus] = useState<ImageStatus>('idle');
    const [imageError, setImageError] = useState<string | undefined>();
    const [formError, setFormError] = useState<string | undefined>();
    const [saveStatus, setSaveStatus] = useState<'idle' | 'saving'>('idle');
    const [confirmPublicSwitch, setConfirmPublicSwitch] = useState(false);
    const confirmPublicSwitchTitleId = useId();
    const imageRequest = useRef(0);
    const isProcessingImage = imageStatus === 'loading';
    const isSaving = saveStatus === 'saving';
    const isPublic = visibility === 'public';
    const usesUpload = !isPublic && imageMode === 'upload';
    const usesCatalog = imageMode === 'catalog' || imageMode === 'random-catalog';
    const hasUploadState =
        imageMode === 'upload' &&
        (imageFile !== null ||
            image !== undefined ||
            imageStatus !== 'idle' ||
            settings.imageName !== undefined);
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

    useEffect(() => {
        if (!confirmPublicSwitch) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setConfirmPublicSwitch(false);
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [confirmPublicSwitch]);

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

    const changeVisibility = (nextVisibility: JigsawGameVisibility) => {
        if (nextVisibility === visibility || isSaving) return;
        if (nextVisibility === 'public') {
            if (hasUploadState) {
                setConfirmPublicSwitch(true);
                return;
            }
            switchToPublic(false);
            return;
        }
        setVisibility('private');
        setFormError(undefined);
    };

    const switchToPublic = (clearUpload: boolean) => {
        setVisibility('public');
        setFormError(undefined);
        if (imageMode === 'upload') setImageMode('random-catalog');
        if (clearUpload) clearUploadedImage();
    };

    const clearUploadedImage = () => {
        imageRequest.current++;
        setImageFile(null);
        setImage(undefined);
        setImageStatus('idle');
        setImageError(undefined);
        setSettings(clearUploadSettings);
    };

    const confirmSwitchToPublic = () => {
        setConfirmPublicSwitch(false);
        switchToPublic(true);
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
                ...settings,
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
                    <fieldset className="jigsawStrangersVisibilityToggle">
                        <legend>Game visibility</legend>
                        <label>
                            <input
                                type="radio"
                                name="jigsaw-game-visibility"
                                value="private"
                                checked={!isPublic}
                                disabled={isSaving}
                                onChange={() => changeVisibility('private')}
                            />
                            <span>Private</span>
                        </label>
                        <label>
                            <input
                                type="radio"
                                name="jigsaw-game-visibility"
                                value="public"
                                checked={isPublic}
                                disabled={isSaving}
                                onChange={() => changeVisibility('public')}
                            />
                            <span>Public</span>
                        </label>
                    </fieldset>
                    <JigsawBoardCreator
                        value={settings}
                        onChange={(next) => {
                            setSettings(next);
                            setFormError(undefined);
                        }}
                        disabled={isProcessingImage || isSaving}
                        imageControl={
                            <>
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
                                    <option value="stock">Stock colors</option>
                                    <option value="catalog">Preset image</option>
                                    <option value="random-catalog">Random preset</option>
                                </select>
                            </label>
                            {usesCatalog && imageMode === 'catalog' ? (
                                <JigsawPresetImagePicker
                                    value={catalogImageId}
                                    disabled={isProcessingImage || isSaving}
                                    onChange={(nextId) => {
                                        setCatalogImageId(nextId);
                                        setFormError(undefined);
                                    }}
                                />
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
                            </>
                        }
                    />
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
                {confirmPublicSwitch ? (
                    <div className="jigsawPresetModalOverlay" onMouseDown={() => setConfirmPublicSwitch(false)}>
                        <section
                            className="jigsawPresetModal"
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby={confirmPublicSwitchTitleId}
                            onMouseDown={(event) => event.stopPropagation()}
                        >
                            <header className="jigsawPresetModalHeader">
                                <h2 id={confirmPublicSwitchTitleId}>Switch to public game?</h2>
                                <button type="button" onClick={() => setConfirmPublicSwitch(false)}>
                                    Keep private
                                </button>
                            </header>
                            <p>
                                Custom uploaded images are only supported for private games. Switching to public
                                will discard the uploaded image for this setup.
                            </p>
                            <div className="jigsawStrangersActions">
                                <button type="button" onClick={confirmSwitchToPublic}>
                                    Switch to public
                                </button>
                                <button type="button" onClick={() => setConfirmPublicSwitch(false)}>
                                    Cancel
                                </button>
                            </div>
                        </section>
                    </div>
                ) : null}
            </section>
        </main>
    );
}

function clearUploadSettings(options: JigsawBoardOptions): JigsawBoardOptions {
    const {image: _image, imageName: _imageName, ...coreOptions} = options;
    return {
        ...coreOptions,
        imageSize: defaultImageSizeForBoard(options),
    } as JigsawBoardOptions;
}

function defaultImageSizeForBoard(options: JigsawBoardOptions) {
    return options.type === 'monotile'
        ? defaultMonotileJigsawBoardOptions().imageSize
        : defaultVoronoiJigsawBoardOptions().imageSize;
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
