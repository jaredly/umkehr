import {setBlockMeta} from '../blockCommands.js';
import type {RichBlockMeta} from '../blockMeta.js';
import type {
    PollChoiceMode,
    PollDisplayMode,
    PollMeta,
    PollRatingPresentation,
    PollVote,
} from './pollsMeta.js';
import {
    deletedPollVote,
    mergeRichBlockMeta,
    isPollMeta,
    nextMatrixPollAnswers,
    normalizedRatingMax,
    pollMetaWithChoiceMode,
    togglePollOptionId,
} from '../pollBlocks.js';
import type {
    BlockEditorCommand,
    BlockEditorCommandContext,
    BlockEditorCommandResult,
    BlockEditorCommandSpec,
    BlockEditorPlugin,
} from './types.js';
import {blockClipboardHooks, simpleBlockClipboardHook} from './blockPluginUtils.js';
import {
    structuralBlockTypeSpec,
    structuralToolbarItems,
} from './structuralHelpers.js';
import {bundledPluginStyle} from './pluginStyles.js';
import {pollBlockRenderer} from './pollRenderer.js';
import {pollOptionPanel} from './pollOptionPanel.js';

export {
    activePollVotes,
    choiceResults,
    currentUserVote,
    deletedPollVote,
    isPollMeta,
    isPollVote,
    matrixPollResults,
    mergePollMeta,
    mergeRichBlockMeta,
    nextMatrixPollAnswers,
    normalizeUserId,
    normalizedRatingMax,
    pollMetaWithChoiceMode,
    ratingOptionIds,
    singleChoiceMatrixPollVotes,
    singleChoicePollVotes,
    singleChoiceResults,
    togglePollOptionId,
    votedOptionIds,
} from '../pollBlocks.js';
export type {PollResult, PollVoteCommandData} from '../pollBlocks.js';
export {defaultRatingPollMeta} from './pollsMeta.js';
export type {
    PollChoiceMode,
    PollDisplayMode,
    PollKind,
    PollMeta,
    PollRatingPresentation,
    PollVote,
} from './pollsMeta.js';

type PollVotePayload = {
    blockId: string;
    optionId: string;
    rowId?: string;
};

type PollAnswerLongPayload = {
    blockId: string;
    text: string;
};

type PollClearVotePayload = {
    blockId: string;
};

type PollSetChoiceModePayload = {
    blockId: string;
    choiceMode: PollChoiceMode;
};

type PollSetDisplayModePayload = {
    blockId: string;
    displayMode: PollDisplayMode;
};

type PollSetAllowChangePayload = {
    blockId: string;
    allowChange: boolean;
};

type PollSetRatingMaximumPayload = {
    blockId: string;
    max: number;
};

type PollSetRatingPresentationPayload = {
    blockId: string;
    ratingPresentation: PollRatingPresentation;
};

const noPollChange = (
    context: BlockEditorCommandContext<RichBlockMeta>,
): BlockEditorCommandResult<RichBlockMeta> => ({
    state: context.state,
    ops: [],
    selection: context.selection,
});

const pollMetaForCommand = (
    context: BlockEditorCommandContext<RichBlockMeta>,
    blockId: string,
) => {
    const block = context.state.state.blocks[blockId];
    if (!block || block.meta.type !== 'poll') return null;
    return block.meta;
};

const pollVoteCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'poll:vote', PollVotePayload>
> = {
    id: 'poll:vote',
    handle: (command, context) => {
        const userId = context.user.id;
        const meta = pollMetaForCommand(context, command.payload.blockId);
        if (
            !userId ||
            !meta ||
            (
                meta.kind !== 'rating' &&
                meta.kind !== 'children' &&
                meta.kind !== 'matrix'
            )
        ) {
            return noPollChange(context);
        }
        if (meta.kind === 'matrix' && !command.payload.rowId) {
            return noPollChange(context);
        }
        const previous = meta.votes[userId];
        if (previous && !previous.deleted && !meta.allowChange) {
            return noPollChange(context);
        }

        const voteTs = context.clock.nextTs();
        const after: PollVote =
            meta.kind === 'children' && meta.choiceMode === 'multiple'
                ? {
                      type: 'multiple',
                      optionIds: togglePollOptionId(
                          previous?.type === 'multiple' && !previous.deleted
                              ? previous.optionIds
                              : [],
                          command.payload.optionId,
                      ),
                      ts: voteTs,
                  }
                : meta.kind === 'matrix'
                  ? {
                        type: 'matrix',
                        answers: nextMatrixPollAnswers(
                            previous?.type === 'matrix' && !previous.deleted
                                ? previous.answers
                                : {},
                            command.payload.rowId ?? '',
                            command.payload.optionId,
                            meta.choiceMode === 'multiple',
                        ),
                        ts: voteTs,
                    }
                  : {type: 'single', optionId: command.payload.optionId, ts: voteTs};
        const result = setBlockMeta(context.state, command.payload.blockId, {
            ...meta,
            votes: {...meta.votes, [userId]: after},
            ts: context.clock.nextTs(),
        });

        return {
            state: result.state,
            ops: result.ops,
            selection: context.selection,
            history: {
                label: 'Vote in poll',
                metadata: {
                    type: 'poll-vote',
                    pollVote: {
                        blockId: command.payload.blockId,
                        userId,
                        ...(previous ? {before: previous} : {}),
                        after,
                    },
                },
            },
        };
    },
};

const pollAnswerLongCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'poll:answer-long', PollAnswerLongPayload>
> = {
    id: 'poll:answer-long',
    handle: (command, context) => {
        const userId = context.user.id;
        const meta = pollMetaForCommand(context, command.payload.blockId);
        if (!userId || !meta || meta.kind !== 'long' || !command.payload.text.trim()) {
            return noPollChange(context);
        }
        const previous = meta.votes[userId];
        if (previous && !previous.deleted && !meta.allowChange) {
            return noPollChange(context);
        }

        const after: PollVote = {type: 'long', text: command.payload.text, ts: context.clock.nextTs()};
        const result = setBlockMeta(context.state, command.payload.blockId, {
            ...meta,
            votes: {...meta.votes, [userId]: after},
            ts: context.clock.nextTs(),
        });

        return {
            state: result.state,
            ops: result.ops,
            selection: context.selection,
            history: {
                label: 'Answer poll',
                metadata: {
                    type: 'poll-vote',
                    pollVote: {
                        blockId: command.payload.blockId,
                        userId,
                        ...(previous ? {before: previous} : {}),
                        after,
                    },
                },
            },
        };
    },
};

const pollClearVoteCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'poll:clear-vote', PollClearVotePayload>
> = {
    id: 'poll:clear-vote',
    handle: (command, context) => {
        const userId = context.user.id;
        const meta = pollMetaForCommand(context, command.payload.blockId);
        const previous = userId && meta ? meta.votes[userId] : undefined;
        if (!userId || !meta || !previous || previous.deleted || !meta.allowChange) {
            return noPollChange(context);
        }

        const after = deletedPollVote(previous, context.clock.nextTs());
        const result = setBlockMeta(context.state, command.payload.blockId, {
            ...meta,
            votes: {...meta.votes, [userId]: after},
            ts: context.clock.nextTs(),
        });

        return {
            state: result.state,
            ops: result.ops,
            selection: context.selection,
            history: {
                label: 'Clear poll vote',
                metadata: {
                    type: 'poll-vote',
                    pollVote: {
                        blockId: command.payload.blockId,
                        userId,
                        before: previous,
                        after,
                    },
                },
            },
        };
    },
};

const pollSetChoiceModeCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'poll:set-choice-mode', PollSetChoiceModePayload>
> = {
    id: 'poll:set-choice-mode',
    handle: (command, context) => {
        const meta = pollMetaForCommand(context, command.payload.blockId);
        if (!meta || (meta.kind !== 'children' && meta.kind !== 'matrix')) {
            return noPollChange(context);
        }
        const result = setBlockMeta(
            context.state,
            command.payload.blockId,
            pollMetaWithChoiceMode(meta, command.payload.choiceMode, context.clock.nextTs()),
        );
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

const pollSetDisplayModeCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'poll:set-display-mode', PollSetDisplayModePayload>
> = {
    id: 'poll:set-display-mode',
    handle: (command, context) => {
        const meta = pollMetaForCommand(context, command.payload.blockId);
        if (!meta || meta.kind !== 'children') {
            return noPollChange(context);
        }
        const result = setBlockMeta(context.state, command.payload.blockId, {
            ...meta,
            displayMode: command.payload.displayMode,
            ts: context.clock.nextTs(),
        });
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

const pollSetAllowChangeCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'poll:set-allow-change', PollSetAllowChangePayload>
> = {
    id: 'poll:set-allow-change',
    handle: (command, context) => {
        const meta = pollMetaForCommand(context, command.payload.blockId);
        if (!meta) {
            return noPollChange(context);
        }
        const result = setBlockMeta(context.state, command.payload.blockId, {
            ...meta,
            allowChange: command.payload.allowChange,
            ts: context.clock.nextTs(),
        });
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

const pollSetRatingMaximumCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'poll:set-rating-maximum', PollSetRatingMaximumPayload>
> = {
    id: 'poll:set-rating-maximum',
    handle: (command, context) => {
        const meta = pollMetaForCommand(context, command.payload.blockId);
        if (!meta || meta.kind !== 'rating') {
            return noPollChange(context);
        }
        const result = setBlockMeta(context.state, command.payload.blockId, {
            ...meta,
            max: normalizedRatingMax(command.payload.max),
            ts: context.clock.nextTs(),
        });
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

const pollSetRatingPresentationCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'poll:set-rating-presentation', PollSetRatingPresentationPayload>
> = {
    id: 'poll:set-rating-presentation',
    handle: (command, context) => {
        const meta = pollMetaForCommand(context, command.payload.blockId);
        if (!meta || meta.kind !== 'rating') {
            return noPollChange(context);
        }
        const result = setBlockMeta(context.state, command.payload.blockId, {
            ...meta,
            ratingPresentation: command.payload.ratingPresentation,
            ts: context.clock.nextTs(),
        });
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

export const pollsPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'polls',
    blockTypes: [structuralBlockTypeSpec<PollMeta>('poll', isPollMeta)],
    toolbarItems: structuralToolbarItems([
        {value: 'poll-rating', label: 'Rating poll'},
        {value: 'poll-children', label: 'Answer poll'},
        {value: 'poll-matrix', label: 'Matrix poll'},
        {value: 'poll-long', label: 'Long-answer poll'},
    ]),
    commands: [
        pollVoteCommand,
        pollAnswerLongCommand,
        pollClearVoteCommand,
        pollSetChoiceModeCommand,
        pollSetDisplayModeCommand,
        pollSetAllowChangeCommand,
        pollSetRatingMaximumCommand,
        pollSetRatingPresentationCommand,
    ],
    blockRenderers: [pollBlockRenderer],
    optionPanels: [pollOptionPanel],
    clipboard: [blockClipboardHooks('clipboard:polls', [simpleBlockClipboardHook('poll')])],
    crdt: {
        mergeBlockMetaTypes: ['poll'],
        mergeBlockMeta: mergeRichBlockMeta,
    },
    styles: [bundledPluginStyle('polls', 'polls.css', 150)],
};
