import type {
    PollChoiceMode,
    PollDisplayMode,
    PollRatingPresentation,
} from './pollsMeta.js';
import type {RichBlockMeta} from '../blockMeta.js';
import type {BlockEditorCommand, BlockEditorOptionPanelSpec} from './types.js';

export const pollOptionPanel: BlockEditorOptionPanelSpec<RichBlockMeta> = {
    id: 'options:poll',
    blockType: 'poll',
    label: 'Poll block options',
    render(block, context) {
        const meta = block.meta;
        if (meta.type !== 'poll') return null;
        return <PollOptions blockId={context.blockId} meta={meta} dispatch={context.dispatch} />;
    },
};

function PollOptions({
    blockId,
    meta,
    dispatch,
}: {
    blockId: string;
    meta: Extract<RichBlockMeta, {type: 'poll'}>;
    dispatch(command: BlockEditorCommand): void;
}) {
    return (
        <>
            {meta.kind === 'rating' ? (
                <>
                    <AllowChangeToggle
                        checked={meta.allowChange}
                        ariaLabel="Allow vote changes"
                        onChange={(allowChange) =>
                            dispatch({
                                id: 'poll:set-allow-change',
                                payload: {blockId, allowChange},
                            })
                        }
                    />
                    <label className="blockOptionsField">
                        <span>Max</span>
                        <input
                            className="blockOptionsNumber"
                            type="number"
                            min={1}
                            max={10}
                            value={meta.max ?? 5}
                            aria-label="Rating maximum"
                            onChange={(event) =>
                                dispatch({
                                    id: 'poll:set-rating-maximum',
                                    payload: {blockId, max: Number(event.currentTarget.value)},
                                })
                            }
                        />
                    </label>
                    <label className="blockOptionsField">
                        <span>Style</span>
                        <select
                            className="blockOptionsSelect"
                            value={meta.ratingPresentation ?? 'numbers'}
                            aria-label="Rating presentation"
                            onChange={(event) =>
                                dispatch({
                                    id: 'poll:set-rating-presentation',
                                    payload: {
                                        blockId,
                                        ratingPresentation: event.currentTarget.value as PollRatingPresentation,
                                    },
                                })
                            }
                        >
                            <option value="numbers">Numbers</option>
                            <option value="stars">Stars</option>
                        </select>
                    </label>
                </>
            ) : null}
            {meta.kind === 'children' ? (
                <>
                    <label className="blockOptionsField">
                        <span>Display</span>
                        <select
                            className="blockOptionsSelect"
                            value={meta.displayMode ?? 'inline'}
                            aria-label="Answer poll display"
                            onChange={(event) =>
                                dispatch({
                                    id: 'poll:set-display-mode',
                                    payload: {
                                        blockId,
                                        displayMode: event.currentTarget.value as PollDisplayMode,
                                    },
                                })
                            }
                        >
                            <option value="inline">Inline</option>
                            <option value="list">List</option>
                        </select>
                    </label>
                    <PollSelectionModeSelect
                        value={meta.choiceMode ?? 'single'}
                        onChange={(choiceMode) =>
                            dispatch({
                                id: 'poll:set-choice-mode',
                                payload: {blockId, choiceMode},
                            })
                        }
                    />
                    <AllowChangeToggle
                        checked={meta.allowChange}
                        ariaLabel="Allow vote changes"
                        onChange={(allowChange) =>
                            dispatch({
                                id: 'poll:set-allow-change',
                                payload: {blockId, allowChange},
                            })
                        }
                    />
                </>
            ) : null}
            {meta.kind === 'matrix' ? (
                <>
                    <PollSelectionModeSelect
                        value={meta.choiceMode ?? 'single'}
                        onChange={(choiceMode) =>
                            dispatch({
                                id: 'poll:set-choice-mode',
                                payload: {blockId, choiceMode},
                            })
                        }
                    />
                    <AllowChangeToggle
                        checked={meta.allowChange}
                        ariaLabel="Allow vote changes"
                        onChange={(allowChange) =>
                            dispatch({
                                id: 'poll:set-allow-change',
                                payload: {blockId, allowChange},
                            })
                        }
                    />
                </>
            ) : null}
            {meta.kind === 'long' ? (
                <AllowChangeToggle
                    checked={meta.allowChange}
                    ariaLabel="Allow answer changes"
                    onChange={(allowChange) =>
                        dispatch({
                            id: 'poll:set-allow-change',
                            payload: {blockId, allowChange},
                        })
                    }
                />
            ) : null}
        </>
    );
}

function PollSelectionModeSelect({
    value,
    onChange,
}: {
    value: PollChoiceMode;
    onChange(value: PollChoiceMode): void;
}) {
    return (
        <label className="blockOptionsField">
            <span>Selection</span>
            <select
                className="blockOptionsSelect"
                value={value}
                aria-label="Poll selection mode"
                onChange={(event) => onChange(event.currentTarget.value as PollChoiceMode)}
            >
                <option value="single">Select one</option>
                <option value="multiple">Select all</option>
            </select>
        </label>
    );
}

function AllowChangeToggle({
    checked,
    ariaLabel,
    onChange,
}: {
    checked: boolean;
    ariaLabel: string;
    onChange(value: boolean): void;
}) {
    return (
        <label className="blockOptionsToggle">
            <input
                type="checkbox"
                checked={checked}
                aria-label={ariaLabel}
                onChange={(event) => onChange(event.currentTarget.checked)}
            />
            Allow changes
        </label>
    );
}
