import {useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent} from 'react';
import {
    errorMessage,
    isPlaneOnlyJigsawGenerationType,
    maxJigsawUploadBytes,
    normalizedFileName,
    processJigsawImageFile,
} from '../jigsaw/jigsawImageProcessing';
import type {JigsawGenerationType, JigsawImageArtifact, JigsawPieceCount, JigsawSurface} from '../jigsaw/model';
import {createPrivateJigsawGameSession, defaultPrivateJigsawGameSettings} from './privateGame';
import {savePrivateJigsawGameSession} from './privateGamePersistence';
import type {JigsawStrangersRoute} from './types';

const pieceCounts: JigsawPieceCount[] = [9, 12, 30, 60, 120, 600, 1000];
const boardTypes: Array<{value: JigsawGenerationType; label: string}> = [
    {value: 'rectangular', label: 'Rectangular'},
    {value: 'voronoi', label: 'Voronoi'},
    {value: 'hat', label: 'Hat monotile'},
];
const surfaces: Array<{value: JigsawSurface; label: string}> = [
    {value: 'plane', label: 'Plane'},
    {value: 'torus', label: 'Torus'},
    {value: 'mobius', label: 'Mobius strip'},
];

type ImageStatus = 'idle' | 'loading' | 'ready' | 'error';

export function JigsawStrangersCreate({
    setRoute,
}: {
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [pieceCount, setPieceCount] = useState(defaultPrivateJigsawGameSettings.pieceCount);
    const [type, setType] = useState(defaultPrivateJigsawGameSettings.type);
    const [surface, setSurface] = useState(defaultPrivateJigsawGameSettings.surface);
    const [tabs, setTabs] = useState(defaultPrivateJigsawGameSettings.tabs);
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

    const startPrivateGame = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (isSaving) return;
        if (imageStatus === 'loading') {
            setFormError('Wait for the image to finish processing.');
            return;
        }
        if (imageStatus === 'error') {
            setFormError(imageError ?? 'Choose a valid image.');
            return;
        }
        setSaveStatus('saving');
        setFormError(undefined);
        try {
            const session = createPrivateJigsawGameSession({
                pieceCount,
                type,
                surface: effectiveSurface,
                tabs,
                ...(image ? {image} : {}),
            });
            await savePrivateJigsawGameSession(session);
            setRoute({kind: 'playing', session, source: 'created'});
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
                    <h1 id="jigsaw-strangers-create-title">Create Private Game</h1>
                </div>
                <form onSubmit={startPrivateGame}>
                    <div className="jigsawStrangersFormGrid" aria-label="Private game settings">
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
                    </div>
                    {formError ? <p className="jigsawStrangersFormError">{formError}</p> : null}
                    {isSaving ? (
                        <p className="jigsawStrangersFormStatus" role="status">
                            Saving private game...
                        </p>
                    ) : null}
                    <div className="jigsawStrangersActions">
                        <button type="submit" disabled={isProcessingImage || isSaving}>
                            {isSaving ? 'Saving...' : 'Start private game'}
                        </button>
                    </div>
                </form>
            </section>
        </main>
    );
}
