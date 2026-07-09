import type {
    SlideDeckFooterMode,
    SlideTransition,
} from './slidesMeta.js';
import type {RichBlockMeta} from '../blockMeta.js';
import type {BlockEditorOptionPanelSpec} from './types.js';

export const slideDeckOptionPanel: BlockEditorOptionPanelSpec<RichBlockMeta> = {
    id: 'options:slide-deck',
    blockType: 'slide_deck',
    label: 'Slide deck options',
    render(block, context) {
        const meta = block.meta;
        if (meta.type !== 'slide_deck') return null;
        return (
            <>
                <div className="blockOptionsNumberRow">
                    <label className="blockOptionsField">
                        <span>Width</span>
                        <input
                            className="blockOptionsNumber"
                            type="number"
                            min={1}
                            value={meta.width}
                            aria-label="Slide deck width"
                            onChange={(event) =>
                                context.dispatch({
                                    id: 'slides:set-deck-size',
                                    payload: {
                                        blockId: context.blockId,
                                        width: Number(event.currentTarget.value),
                                        height: meta.height,
                                    },
                                })
                            }
                        />
                    </label>
                    <label className="blockOptionsField">
                        <span>Height</span>
                        <input
                            className="blockOptionsNumber"
                            type="number"
                            min={1}
                            value={meta.height}
                            aria-label="Slide deck height"
                            onChange={(event) =>
                                context.dispatch({
                                    id: 'slides:set-deck-size',
                                    payload: {
                                        blockId: context.blockId,
                                        width: meta.width,
                                        height: Number(event.currentTarget.value),
                                    },
                                })
                            }
                        />
                    </label>
                </div>
                <label className="blockOptionsField">
                    <span>Footer</span>
                    <select
                        className="blockOptionsSelect"
                        value={meta.footer}
                        aria-label="Slide deck footer"
                        onChange={(event) =>
                            context.dispatch({
                                id: 'slides:set-deck-footer',
                                payload: {
                                    blockId: context.blockId,
                                    footer: event.currentTarget.value as SlideDeckFooterMode,
                                },
                            })
                        }
                    >
                        <option value="none">None</option>
                        <option value="deck-title">Deck title</option>
                        <option value="slide-number">Slide number</option>
                        <option value="deck-title-and-slide-number">Title and number</option>
                    </select>
                </label>
            </>
        );
    },
};

export const slideOptionPanel: BlockEditorOptionPanelSpec<RichBlockMeta> = {
    id: 'options:slide',
    blockType: 'slide',
    label: 'Slide options',
    render(block, context) {
        const meta = block.meta;
        if (meta.type !== 'slide') return null;
        return (
            <SlideSettings
                meta={meta}
                onSetTitleVisibility={(showTitle) =>
                    context.dispatch({
                        id: 'slides:set-title-visibility',
                        payload: {blockId: context.blockId, showTitle},
                    })
                }
                onSetTransition={(transition) =>
                    context.dispatch({
                        id: 'slides:set-transition',
                        payload: {blockId: context.blockId, transition},
                    })
                }
            />
        );
    },
};

export function SlideSettings({
    meta,
    onSetTitleVisibility,
    onSetTransition,
}: {
    meta: Extract<RichBlockMeta, {type: 'slide'}>;
    onSetTitleVisibility(showTitle: boolean): void;
    onSetTransition(transition: SlideTransition): void;
}) {
    return (
        <>
            <label className="blockOptionsToggle">
                <input
                    type="checkbox"
                    checked={meta.showTitle}
                    aria-label="Show slide title"
                    onChange={(event) => onSetTitleVisibility(event.currentTarget.checked)}
                />
                Show title
            </label>
            <label className="blockOptionsField">
                <span>Transition</span>
                <select
                    className="blockOptionsSelect"
                    value={meta.transition}
                    aria-label="Slide transition"
                    onChange={(event) => onSetTransition(event.currentTarget.value as SlideTransition)}
                >
                    <option value="none">None</option>
                    <option value="fade">Fade</option>
                    <option value="slide">Slide</option>
                </select>
            </label>
        </>
    );
}
