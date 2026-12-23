import {
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
    type ChangeEvent,
    type FormEvent,
    type ReactNode,
} from 'react';
import {errorMessage, maxJigsawUploadBytes, processJigsawImageFile} from '@umkehr/react-jigsaw-app';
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
import {createPersistedJigsawGame} from './persistedCreation';

type SaveStatus = 'idle' | 'saving';

const customImagePrivacyMessage = 'Custom images are only available for private games.';

export function JigsawStrangersNewGameModal({
    onClose,
    setRoute,
    canPersist = false,
}: {
    onClose(): void;
    setRoute(route: JigsawStrangersRoute): void;
    canPersist?: boolean;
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
    const [persisted, setPersisted] = useState(false);
    const persistedRequestId = useRef(crypto.randomUUID());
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
        if (usesCustomImage) setPersisted(false);
    }, [usesCustomImage]);

    useEffect(() => {
        if (visibility === 'public') setPersisted(false);
    }, [visibility]);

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
        setRoute({
            kind: 'create',
            visibility: effectiveVisibility,
            ...(persisted ? {persisted: true} : {}),
        });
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
            if (persisted) {
                const created = await createPersistedJigsawGame({
                    settings: gameSettings,
                    imageSource: resolvedImage.kind === 'catalog' ? 'catalog' : 'stock',
                    ...(resolvedImage.kind === 'catalog'
                        ? {catalogImageId: resolvedImage.image.id}
                        : {}),
                    clientRequestId: persistedRequestId.current,
                });
                setRoute({
                    kind: 'playing',
                    session: created.session,
                    source: 'created-persisted',
                    persistedInviteToken: created.inviteToken,
                });
                return;
            }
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
                    <button
                        type="button"
                        className="jigsawStrangersTextButton"
                        disabled={isSaving}
                        onClick={onClose}
                    >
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

                    {canPersist && effectiveVisibility === 'private' && !usesCustomImage ? (
                        <label className="jigsawStrangersCheckboxOption">
                            <input
                                type="checkbox"
                                checked={persisted}
                                disabled={isSaving}
                                onChange={(event) => setPersisted(event.currentTarget.checked)}
                            />
                            <span>Persist game</span>
                        </label>
                    ) : null}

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
                            <input
                                type="file"
                                accept="image/*"
                                disabled={isSaving}
                                onChange={updateImageFile}
                            />
                            {imagePreviewUrl ? (
                                <img
                                    className="jigsawStrangersCustomImagePreview"
                                    src={imagePreviewUrl}
                                    alt=""
                                />
                            ) : null}
                            <small className={imageError ? 'jigsawStrangersFieldError' : undefined}>
                                {imageError ??
                                    (imageFile
                                        ? imageFile.name
                                        : 'Choose an image for a private game.')}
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
                        <RadioOption
                            name="jigsaw-new-tile-shape"
                            value="beetles"
                            checked={tileShape === 'beetles'}
                            disabled={isSaving}
                            onChange={() => setTileShape('beetles')}
                            label="Beetles"
                            icon={<BeetlesTileIcon />}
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
                            {isSaving
                                ? 'Creating...'
                                : persisted
                                  ? 'Create persisted game'
                                  : 'Create game'}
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
                            <small>
                                {selected.credit} - {selected.license}
                            </small>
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
                            <section
                                className="jigsawPresetGroup"
                                aria-labelledby={`${groupTitlePrefix}-random`}
                            >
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
                                    <section
                                        className="jigsawPresetGroup"
                                        aria-labelledby={headingId}
                                        key={group.difficulty}
                                    >
                                        <h3 id={headingId}>{group.label}</h3>
                                        <div className="jigsawPresetGrid">
                                            {group.images.map((image) => {
                                                const isSelected = selected?.id === image.id;
                                                return (
                                                    <button
                                                        key={image.id}
                                                        type="button"
                                                        className={
                                                            isSelected ? 'selected' : undefined
                                                        }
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
                                                            <small>
                                                                {image.credit} - {image.license}
                                                            </small>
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
    const image = catalogImageId
        ? findPuzzleCatalogImage(catalogImageId)
        : randomPuzzleCatalogImage();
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
        <svg
            className="jigsawStrangersTileIcon"
            viewBox="0 0 40 40"
            aria-hidden="true"
            focusable="false"
        >
            <g id="layer1" transform="translate(69.837274,-836.98315)">
                <path
                    data-piece="83"
                    d="m -67.726056,839.09438 c 2.063226,0 7.5319,-1.87552 9.594921,-1.87552 2.063229,0 5.345476,-0.93796 2.250739,2.81325 -3.094738,3.75126 0.09377,6.75224 3.188492,6.75224 3.094742,0 6.283234,-3.00098 3.188497,-6.75224 -3.094742,-3.75121 0.187502,-2.81325 2.250735,-2.81325 2.063021,0 7.531695,1.87552 9.594924,1.87552 0,2.0632 -1.875508,7.53188 -1.875508,9.59489 0,2.06325 -0.937965,5.3455 2.813265,2.25075 3.751231,-3.09472 6.752213,0.0937 6.752213,3.18852 0,3.09472 -3.000982,6.2832 -6.752213,3.18849 -3.75123,-3.09476 -2.813265,0.18746 -2.813265,2.25074 0,2.06302 1.875508,7.5317 1.875508,9.5949 -1.777788,0 -8.569259,-1.61616 -10.347046,-1.61616 -1.777792,0 -4.6063,-0.80829 -1.939408,2.42426 2.666683,3.23256 -0.08081,5.81843 -2.747702,5.81843 -2.666891,0 -5.414381,-2.58587 -2.747697,-5.81843 2.666891,-3.23255 -0.161613,-2.42426 -1.939408,-2.42426 -1.777788,0 -8.569259,1.61616 -10.347047,1.61616 0,-2.0632 -1.875515,-7.53188 -1.875515,-9.5949 0,-2.06324 -0.937961,-5.3455 2.813269,-2.25074 3.75123,3.09471 6.752213,-0.0937 6.752213,-3.18849 0,-3.09475 -3.000983,-6.28324 -6.752213,-3.18852 -3.75123,3.09475 -2.813269,-0.18747 -2.813269,-2.25075 0,-2.06301 1.875515,-7.53169 1.875515,-9.59489 z"
                    fill="none"
                    stroke="#0f172a"
                    stroke-width="1"
                    stroke-linejoin="round"
                    stroke-linecap="round"
                    vector-effect="non-scaling-stroke"
                    id="path304"
                />
            </g>
        </svg>
    );
}

function IrregularTileIcon() {
    return (
        <svg
            className="jigsawStrangersTileIcon"
            viewBox="0 0 40 40"
            aria-hidden="true"
            focusable="false"
        >
            <g id="layer1" transform="translate(7.9778269,-833.8157)">
                <path
                    data-piece="46"
                    d="m 27.989754,869.10124 c -1.690908,0.29302 -6.213955,2.65979 -7.904872,2.95281 -1.690916,0.29279 -4.247855,1.52749 -2.244039,-1.98622 2.003592,-3.51394 -1.035624,-5.52072 -3.571995,-5.0812 -2.53637,0.4393 -4.7234979,3.35143 -1.654574,5.98654 3.068925,2.63511 0.245709,2.33249 -1.445207,2.62528 -1.6909168,0.29303 -6.7467439,-0.41438 -8.4376603,-0.12159 -0.410499,-1.82897 -0.4845493,-9.93955 -0.8950482,-11.76852 -0.4105076,-1.82896 -0.2322236,-4.92509 -2.941617,-1.43538 -2.7096267,3.48972 -6.0043735,1.2603 -6.6201176,-1.48314 -0.6157525,-2.74323 1.4102388,-6.16688 5.351129,-4.16992 3.9411236,1.99695 2.45683457,-0.72592 2.0463355,-2.55489 -0.4105076,-1.82897 -3.8099287,-9.19328 -4.2204363,-11.02225 1.0454554,-0.64273 1.2502514,-2.07833 2.2959228,-2.72083 1.0454554,-0.64272 2.41683766,-2.14049 2.0170764,0.72455 -0.39998575,2.86505 2.1507852,3.39257 3.7191886,2.42849 1.5684033,-0.96408 2.2493,-3.47806 -0.487521,-4.41493 -2.7368296,-0.93711 -0.781459,-1.4843 0.2642124,-2.12702 1.0454554,-0.64272 2.4188936,-0.17714 3.4643401,-0.81986 1.2031625,0.24228 3.9886716,-0.33462 5.1918256,-0.0921 1.203162,0.24228 3.227322,0.0811 0.981909,1.90508 -2.245404,1.82394 -0.738715,3.94844 1.066024,4.31208 1.804739,0.36365 4.016781,-1.01162 2.652707,-3.56285 -1.363832,-2.55123 0.439991,-1.61869 1.643145,-1.37618 1.203162,0.24251 3.547772,1.85296 4.750926,2.09547 0.739864,0.98077 0.367763,2.34209 1.107619,3.32286 0.739863,0.981 1.47127,2.87762 2.144617,0.0613 0.673579,-2.81659 3.243779,-2.37707 4.353454,-0.9058 1.109899,1.47127 0.826716,4.06317 -2.066447,3.93724 -2.893163,-0.12594 -1.270128,1.09825 -0.530265,2.07902 0.739856,0.98076 2.15101,0.99699 2.891099,1.97776 -0.191078,1.3876 0.494838,5.74495 0.303993,7.13255 -0.191078,1.38762 0.135989,3.68194 -2.1005,1.25345 -2.236497,-2.42849 -4.549792,-0.56181 -4.83618,1.51949 -0.286396,2.0813 1.436751,4.50362 4.246024,2.76928 2.809282,-1.73435 1.87491,0.3865 1.683833,1.77411 -0.190854,1.38761 -2.027823,5.39776 -2.218901,6.78537 z"
                    fill="none"
                    stroke="#0f172a"
                    stroke-width="1"
                    stroke-linejoin="round"
                    stroke-linecap="round"
                    vector-effect="non-scaling-stroke"
                    id="path348"
                />
            </g>
        </svg>
    );
}

function BeetlesTileIcon() {
    return (
        <svg
            className="jigsawStrangersTileIcon"
            viewBox="0 0 40 40"
            aria-hidden="true"
            focusable="false"
        >
            <path d="M20 9c-4.5 0-8 4.8-8 10.8V25c0 4 3.6 7 8 7s8-3 8-7v-5.2C28 13.8 24.5 9 20 9Z" />
            <path
                d="M20 9V32M12 18 7 15M28 18l5-3M12 24l-5 3M28 24l5 3M16 9l-3-4M24 9l3-4"
                fill="none"
            />
        </svg>
    );
}
