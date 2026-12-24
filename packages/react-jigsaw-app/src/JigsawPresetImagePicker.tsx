import {useEffect, useId, useMemo, useState} from 'react';
import {
    puzzleCatalogImages,
    puzzleCatalogImagesByDifficulty,
    type PuzzleCatalogImage,
} from './catalogImages.js';

export function JigsawPresetImagePicker({
    value,
    onChange,
    disabled = false,
    images = puzzleCatalogImages,
}: {
    value: string;
    onChange(value: string): void;
    disabled?: boolean;
    images?: readonly PuzzleCatalogImage[];
}) {
    const [open, setOpen] = useState(false);
    const titleId = useId();
    const groupTitlePrefix = useId();
    const selected = useMemo(
        () => images.find((image) => image.id === value) ?? images[0] ?? null,
        [images, value],
    );
    const groups = useMemo(() => puzzleCatalogImagesByDifficulty(images), [images]);

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [open]);

    return (
        <div className="documentCreateField documentCreateFieldWide jigsawPresetPickerField">
            <span>Preset</span>
            {selected ? (
                <button
                    type="button"
                    className="jigsawPresetPickerButton"
                    disabled={disabled}
                    onClick={() => setOpen(true)}
                    aria-haspopup="dialog"
                    aria-expanded={open}
                >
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
                </button>
            ) : (
                <button type="button" className="jigsawPresetPickerButton" disabled>
                    No presets available
                </button>
            )}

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
