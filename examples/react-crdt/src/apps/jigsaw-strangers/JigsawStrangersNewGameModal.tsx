import {
    useEffect,
    useId,
    useMemo,
    useState,
    type ChangeEvent,
    type FormEvent,
    type ReactNode,
} from 'react';
import {
    errorMessage,
    maxJigsawUploadBytes,
    processJigsawImageFile,
} from '../jigsaw/jigsawImageProcessing';
import {
    findPuzzleCatalogImage,
    puzzleCatalogImages,
    puzzleCatalogImagesByDifficulty,
    randomPuzzleCatalogImage,
    type PuzzleCatalogImage,
} from './catalogImages';
import {boardOptionsForCatalogImage, processPuzzleCatalogImage} from './catalogImageProcessing';
import {createJigsawGameSession, publicLobbyMetadataForJigsawSettings} from './privateGame';
import {saveJigsawGameSession} from './privateGamePersistence';
import type {JigsawGameSettings, JigsawGameVisibility, JigsawStrangersRoute} from './types';
import {
    simplifiedJigsawBoardOptions,
    stockJigsawImageSize,
    type JigsawStrangersImageSource,
    type JigsawStrangersPuzzleSize,
    type JigsawStrangersTileShape,
} from './newGameSettings';

type SaveStatus = 'idle' | 'saving';

const customImagePrivacyMessage = 'Custom images are only available for private games.';

export function JigsawStrangersNewGameModal({
    onClose,
    setRoute,
}: {
    onClose(): void;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const titleId = useId();
    const [imageSource, setImageSource] = useState<JigsawStrangersImageSource>('preset');
    const [catalogImageId, setCatalogImageId] = useState('');
    const [visibility, setVisibility] = useState<JigsawGameVisibility>('public');
    const [puzzleSize, setPuzzleSize] = useState<JigsawStrangersPuzzleSize>('medium');
    const [tileShape, setTileShape] = useState<JigsawStrangersTileShape>('irregular');
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
    const [imageError, setImageError] = useState<string | undefined>();
    const [formError, setFormError] = useState<string | undefined>();
    const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
    const isSaving = saveStatus === 'saving';
    const usesCustomImage = imageSource === 'custom';
    const effectiveVisibility: JigsawGameVisibility = usesCustomImage ? 'private' : visibility;
    const selectedCatalogImage = catalogImageId ? findPuzzleCatalogImage(catalogImageId) : null;
    const customImageInvalid = usesCustomImage && (imageFile === null || imageError !== undefined);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !isSaving) onClose();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [isSaving, onClose]);

    useEffect(() => {
        if (usesCustomImage) setVisibility('private');
    }, [usesCustomImage]);

    useEffect(() => {
        if (!imageFile || typeof URL.createObjectURL !== 'function') {
            setImagePreviewUrl(null);
            return;
        }
        const url = URL.createObjectURL(imageFile);
        setImagePreviewUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [imageFile]);

    const updateImageSource = (next: JigsawStrangersImageSource) => {
        setImageSource(next);
        setFormError(undefined);
    };

    const updateImageFile = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.currentTarget.files?.[0] ?? null;
        setFormError(undefined);
        if (!file) {
            setImageFile(null);
            setImageError(undefined);
            return;
        }
        if (file.size > maxJigsawUploadBytes) {
            setImageFile(null);
            setImageError('Choose an image smaller than 20 MB.');
            return;
        }
        setImageFile(file);
        setImageError(undefined);
    };

    const openAdvancedCreation = () => {
        setRoute({kind: 'create', visibility: effectiveVisibility});
    };

    const startGame = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (isSaving) return;
        if (customImageInvalid) {
            setFormError(imageError ?? 'Choose a custom image before creating the game.');
            return;
        }

        setSaveStatus('saving');
        setFormError(undefined);
        try {
            const resolvedImage = resolveImageSource(imageSource, catalogImageId, imageFile);
            const imageSize = await imageSizeForResolvedSource(resolvedImage);
            const baseBoardOptions = simplifiedJigsawBoardOptions({
                imageSize,
                size: puzzleSize,
                tileShape,
            });
            const boardOptions =
                resolvedImage.kind === 'catalog'
                    ? boardOptionsForCatalogImage(resolvedImage.image, baseBoardOptions)
                    : baseBoardOptions;
            const imageArtifact =
                resolvedImage.kind === 'catalog'
                    ? await processPuzzleCatalogImage(resolvedImage.image, boardOptions)
                    : resolvedImage.kind === 'custom'
                      ? await processJigsawImageFile(resolvedImage.file, boardOptions)
                      : undefined;
            const gameSettings: JigsawGameSettings = {
                ...boardOptions,
                ...(imageArtifact ? {imageArtifact} : {}),
            };
            const session = createJigsawGameSession(gameSettings, {
                visibility: effectiveVisibility,
                ...(effectiveVisibility === 'public'
                    ? {publicLobby: publicLobbyMetadataForJigsawSettings(gameSettings)}
                    : {}),
            });
            await saveJigsawGameSession(session);
            setRoute({
                kind: 'playing',
                session,
                source: effectiveVisibility === 'public' ? 'created-public' : 'created',
            });
        } catch (error) {
            setFormError(errorMessage(error));
            setSaveStatus('idle');
        }
    };

    return (
        <div className="jigsawStrangersModalOverlay" onMouseDown={() => !isSaving && onClose()}>
            <section
                className="jigsawStrangersNewGameModal"
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                onMouseDown={(event) => event.stopPropagation()}
            >
                <header className="jigsawStrangersModalHeader">
                    <h2 id={titleId}>Create New Game</h2>
                    <button type="button" className="jigsawStrangersTextButton" disabled={isSaving} onClick={onClose}>
                        Close
                    </button>
                </header>
                <form className="jigsawStrangersNewGameForm" onSubmit={startGame}>
                    <fieldset className="jigsawStrangersOptionGroup">
                        <legend>Image source</legend>
                        <RadioOption
                            name="jigsaw-new-image-source"
                            value="preset"
                            checked={imageSource === 'preset'}
                            disabled={isSaving}
                            onChange={() => updateImageSource('preset')}
                            label="Preset image"
                        />
                        <RadioOption
                            name="jigsaw-new-image-source"
                            value="stock"
                            checked={imageSource === 'stock'}
                            disabled={isSaving}
                            onChange={() => updateImageSource('stock')}
                            label="Swirling colors"
                        />
                        <RadioOption
                            name="jigsaw-new-image-source"
                            value="custom"
                            checked={imageSource === 'custom'}
                            disabled={isSaving}
                            onChange={() => updateImageSource('custom')}
                            label="Custom image"
                        />
                    </fieldset>

                    {imageSource === 'preset' ? (
                        <PresetImageField
                            selected={selectedCatalogImage}
                            disabled={isSaving}
                            onChange={setCatalogImageId}
                        />
                    ) : null}

                    {usesCustomImage ? (
                        <label className="jigsawStrangersNewGameField">
                            <span>Image</span>
                            <input type="file" accept="image/*" disabled={isSaving} onChange={updateImageFile} />
                            {imagePreviewUrl ? (
                                <img
                                    className="jigsawStrangersCustomImagePreview"
                                    src={imagePreviewUrl}
                                    alt=""
                                />
                            ) : null}
                            <small className={imageError ? 'jigsawStrangersFieldError' : undefined}>
                                {imageError ?? (imageFile ? imageFile.name : 'Choose an image for a private game.')}
                            </small>
                        </label>
                    ) : null}

                    <fieldset className="jigsawStrangersOptionGroup">
                        <legend>
                            Visibility
                            {usesCustomImage ? (
                                <span
                                    className="jigsawStrangersInfoIcon"
                                    tabIndex={0}
                                    role="img"
                                    aria-label={customImagePrivacyMessage}
                                    title={customImagePrivacyMessage}
                                >
                                    i
                                </span>
                            ) : null}
                        </legend>
                        <RadioOption
                            name="jigsaw-new-visibility"
                            value="public"
                            checked={effectiveVisibility === 'public'}
                            disabled={isSaving || usesCustomImage}
                            onChange={() => setVisibility('public')}
                            label="Public"
                        />
                        <RadioOption
                            name="jigsaw-new-visibility"
                            value="private"
                            checked={effectiveVisibility === 'private'}
                            disabled={isSaving || usesCustomImage}
                            onChange={() => setVisibility('private')}
                            label="Private"
                        />
                    </fieldset>

                    <fieldset className="jigsawStrangersOptionGroup">
                        <legend>Puzzle size</legend>
                        <RadioOption
                            name="jigsaw-new-size"
                            value="small"
                            checked={puzzleSize === 'small'}
                            disabled={isSaving}
                            onChange={() => setPuzzleSize('small')}
                            label="Small"
                        />
                        <RadioOption
                            name="jigsaw-new-size"
                            value="medium"
                            checked={puzzleSize === 'medium'}
                            disabled={isSaving}
                            onChange={() => setPuzzleSize('medium')}
                            label="Medium"
                        />
                        <RadioOption
                            name="jigsaw-new-size"
                            value="large"
                            checked={puzzleSize === 'large'}
                            disabled={isSaving}
                            onChange={() => setPuzzleSize('large')}
                            label="Large"
                        />
                        <RadioOption
                            name="jigsaw-new-size"
                            value="huge"
                            checked={puzzleSize === 'huge'}
                            disabled={isSaving}
                            onChange={() => setPuzzleSize('huge')}
                            label="Huge"
                        />
                    </fieldset>

                    <fieldset className="jigsawStrangersOptionGroup jigsawStrangersTileShapeGroup">
                        <legend>Tile shape</legend>
                        <RadioOption
                            name="jigsaw-new-tile-shape"
                            value="square"
                            checked={tileShape === 'square'}
                            disabled={isSaving}
                            onChange={() => setTileShape('square')}
                            label="Square"
                            icon={<SquareTileIcon />}
                        />
                        <RadioOption
                            name="jigsaw-new-tile-shape"
                            value="irregular"
                            checked={tileShape === 'irregular'}
                            disabled={isSaving}
                            onChange={() => setTileShape('irregular')}
                            label="Irregular"
                            icon={<IrregularTileIcon />}
                        />
                    </fieldset>

                    {formError ? (
                        <p className="jigsawStrangersFormError" role="alert">
                            {formError}
                        </p>
                    ) : null}
                    {isSaving ? (
                        <p className="jigsawStrangersFormStatus" role="status">
                            Creating game...
                        </p>
                    ) : null}

                    <div className="jigsawStrangersModalActions">
                        <button type="submit" disabled={isSaving || customImageInvalid}>
                            {isSaving ? 'Creating...' : 'Create game'}
                        </button>
                        <button type="button" disabled={isSaving} onClick={openAdvancedCreation}>
                            Advanced board creation
                        </button>
                    </div>
                </form>
            </section>
        </div>
    );
}

function RadioOption({
    name,
    value,
    checked,
    disabled,
    onChange,
    label,
    icon,
}: {
    name: string;
    value: string;
    checked: boolean;
    disabled?: boolean;
    onChange(): void;
    label: string;
    icon?: ReactNode;
}) {
    return (
        <label className="jigsawStrangersOption">
            <input
                type="radio"
                name={name}
                value={value}
                checked={checked}
                disabled={disabled}
                onChange={onChange}
            />
            {icon}
            <span>{label}</span>
        </label>
    );
}

function PresetImageField({
    selected,
    disabled,
    onChange,
}: {
    selected: PuzzleCatalogImage | null;
    disabled?: boolean;
    onChange(value: string): void;
}) {
    const [open, setOpen] = useState(false);
    const titleId = useId();
    const groupTitlePrefix = useId();
    const groups = useMemo(() => puzzleCatalogImagesByDifficulty(puzzleCatalogImages), []);

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [open]);

    return (
        <div className="jigsawStrangersNewGameField">
            <span>Preset</span>
            <button
                type="button"
                className="jigsawPresetPickerButton"
                disabled={disabled}
                onClick={() => setOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={open}
            >
                {selected ? (
                    <>
                        <img
                            src={selected.thumbnailUrl}
                            width={selected.thumbnailWidth}
                            height={selected.thumbnailHeight}
                            alt=""
                            loading="lazy"
                        />
                        <span>
                            <strong>{selected.title}</strong>
                            <small>{selected.credit} - {selected.license}</small>
                        </span>
                    </>
                ) : (
                    <span className="jigsawStrangersRandomPresetSummary">
                        <strong>Random preset</strong>
                        <small>A preset image will be chosen when the game starts.</small>
                    </span>
                )}
            </button>

            {open ? (
                <div className="jigsawPresetModalOverlay" onMouseDown={() => setOpen(false)}>
                    <section
                        className="jigsawPresetModal"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby={titleId}
                        onMouseDown={(event) => event.stopPropagation()}
                    >
                        <header className="jigsawPresetModalHeader">
                            <h2 id={titleId}>Choose preset</h2>
                            <button type="button" onClick={() => setOpen(false)}>
                                Close
                            </button>
                        </header>
                        <div className="jigsawPresetGroups">
                            <section className="jigsawPresetGroup" aria-labelledby={`${groupTitlePrefix}-random`}>
                                <h3 id={`${groupTitlePrefix}-random`}>Random</h3>
                                <div className="jigsawPresetGrid">
                                    <button
                                        type="button"
                                        className={
                                            !selected
                                                ? 'selected jigsawStrangersRandomPresetOption'
                                                : 'jigsawStrangersRandomPresetOption'
                                        }
                                        aria-pressed={!selected}
                                        onClick={() => {
                                            onChange('');
                                            setOpen(false);
                                        }}
                                    >
                                        <span>
                                            <strong>Random preset</strong>
                                            <small>Choose when the game starts.</small>
                                        </span>
                                    </button>
                                </div>
                            </section>
                            {groups.map((group) => {
                                const headingId = `${groupTitlePrefix}-${group.difficulty}`;
                                return (
                                    <section className="jigsawPresetGroup" aria-labelledby={headingId} key={group.difficulty}>
                                        <h3 id={headingId}>{group.label}</h3>
                                        <div className="jigsawPresetGrid">
                                            {group.images.map((image) => {
                                                const isSelected = selected?.id === image.id;
                                                return (
                                                    <button
                                                        key={image.id}
                                                        type="button"
                                                        className={isSelected ? 'selected' : undefined}
                                                        aria-pressed={isSelected}
                                                        onClick={() => {
                                                            onChange(image.id);
                                                            setOpen(false);
                                                        }}
                                                    >
                                                        <img
                                                            src={image.thumbnailUrl}
                                                            width={image.thumbnailWidth}
                                                            height={image.thumbnailHeight}
                                                            alt=""
                                                            loading="lazy"
                                                        />
                                                        <span>
                                                            <strong>{image.title}</strong>
                                                            <small>{image.credit} - {image.license}</small>
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </section>
                                );
                            })}
                        </div>
                    </section>
                </div>
            ) : null}
        </div>
    );
}

type ResolvedImageSource =
    | {kind: 'stock'}
    | {kind: 'catalog'; image: PuzzleCatalogImage}
    | {kind: 'custom'; file: File};

function resolveImageSource(
    source: JigsawStrangersImageSource,
    catalogImageId: string,
    imageFile: File | null,
): ResolvedImageSource {
    if (source === 'stock') return {kind: 'stock'};
    if (source === 'custom') {
        if (!imageFile) throw new Error('Choose a custom image before creating the game.');
        return {kind: 'custom', file: imageFile};
    }
    const image = catalogImageId ? findPuzzleCatalogImage(catalogImageId) : randomPuzzleCatalogImage();
    if (!image) throw new Error('No preset images are available.');
    return {kind: 'catalog', image};
}

async function imageSizeForResolvedSource(source: ResolvedImageSource) {
    if (source.kind === 'stock') return stockJigsawImageSize();
    if (source.kind === 'catalog') {
        return {
            width: source.image.originalWidth,
            height: source.image.originalHeight,
        };
    }
    return imageSizeFromFile(source.file);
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
                return;
            }
            reject(new Error('Could not decode image dimensions.'));
        };
        image.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Could not decode that image.'));
        };
        image.src = url;
    });
}

function SquareTileIcon() {
    return (
        <svg className="jigsawStrangersTileIcon" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
            <rect x="8" y="8" width="24" height="24" rx="1" />
            <path d="M20 8v24M8 20h24" />
        </svg>
    );
}

function IrregularTileIcon() {
    return (
        <svg className="jigsawStrangersTileIcon" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
            <path d="M8 10c5-4 10 2 15-1 5-2 8 3 9 8 1 6-4 7-2 13-6 2-10-3-15 1-5 3-9-1-8-8 1-5-3-8 1-13Z" />
            <path d="M20 8c-2 8 3 16-1 24M8 21c8-2 16 3 24-1" />
        </svg>
    );
}
