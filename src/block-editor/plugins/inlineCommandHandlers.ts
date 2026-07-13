import type {RichBlockMeta} from '../blockMeta.js';
import {
    closeRetainedInlineMarkSessionsEverywhere,
    toggleCodeMarkEverywhere,
    toggleDisplayMathMarkEverywhere,
    toggleMarkEverywhere,
    toggleMathMarkEverywhere,
    type RetainedInlineMarkSessionMap,
} from '../multiSelectionCommands.js';
import {CODE_MARK, type BareInlineMark, type BooleanInlineMark} from '../inlineMarks.js';
import {primarySelection, resolveSelectionSet} from '../selectionSet.js';
import type {
    BlockEditorCommand,
    BlockEditorCommandContext,
    BlockEditorCommandHostEffect,
    BlockEditorCommandResult,
    BlockEditorCommandSpec,
} from './types.js';

type InlineCommandId = `mark:${string}`;

const primitiveCommandContext = (context: BlockEditorCommandContext<RichBlockMeta>) => ({
    actor: context.clock.actor,
    nextTs: context.clock.nextTs,
});

const retainedInlineMarks = (
    context: BlockEditorCommandContext<RichBlockMeta>,
): RetainedInlineMarkSessionMap => {
    const retained: RetainedInlineMarkSessionMap = {};
    for (const [markType, sessions] of Object.entries(context.inlineMarks.retained)) {
        retained[markType] = [...sessions];
    }
    return retained;
};

const restorePrimaryEffect = (
    result: Pick<BlockEditorCommandResult<RichBlockMeta>, 'state' | 'selection'>,
    fallbackSelection = result.selection,
): BlockEditorCommandHostEffect | null => {
    if (!fallbackSelection) return null;
    return {
        type: 'restore-selection',
        selection: primarySelection(resolveSelectionSet(result.state, fallbackSelection)),
    };
};

export const booleanMarkToggleCommand = (
    commandId: `mark:${BooleanInlineMark}`,
    markType: BooleanInlineMark,
): BlockEditorCommandSpec<RichBlockMeta, BlockEditorCommand<typeof commandId, undefined>> => ({
    id: commandId,
    handle: (_command, context) => runBareInlineMarkToggle(context, markType, (state, selection) =>
        toggleMarkEverywhere(state, selection, markType, primitiveCommandContext(context)),
    ),
});

export const codeMarkToggleCommand = (): BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'mark:code', undefined>
> => ({
    id: 'mark:code',
    handle: (_command, context) => runBareInlineMarkToggle(context, CODE_MARK, (state, selection) =>
        toggleCodeMarkEverywhere(state, selection, primitiveCommandContext(context)),
    ),
});

export const mathMarkToggleCommand = (
    commandId: 'mark:math' | 'mark:display-math',
    mode: 'inline' | 'display',
): BlockEditorCommandSpec<RichBlockMeta, BlockEditorCommand<typeof commandId, undefined>> => ({
    id: commandId,
    handle: (_command, context) => {
        const selection = context.selection;
        const resolved = context.selectionServices.resolve(selection);
        const effects: BlockEditorCommandHostEffect[] = [{type: 'clear-vertical-caret-intent'}];
        if (resolved.entries.every((entry) => entry.selection.type === 'caret')) {
            effects.push({type: 'restore-selection', selection: primarySelection(resolved)});
            return {state: context.state, ops: [], selection, effects};
        }

        effects.push({type: 'clear-pending-inline-marks'});
        const result =
            mode === 'display'
                ? toggleDisplayMathMarkEverywhere(context.state, selection, primitiveCommandContext(context))
                : toggleMathMarkEverywhere(context.state, selection, primitiveCommandContext(context));
        const restore = restorePrimaryEffect(result);
        if (restore) effects.push(restore);
        return {...result, effects};
    },
});

const runBareInlineMarkToggle = (
    context: BlockEditorCommandContext<RichBlockMeta>,
    markType: BareInlineMark,
    toggle: (
        state: BlockEditorCommandContext<RichBlockMeta>['state'],
        selection: BlockEditorCommandContext<RichBlockMeta>['selection'],
    ) => BlockEditorCommandResult<RichBlockMeta>,
): BlockEditorCommandResult<RichBlockMeta> => {
    const selection = context.selection;
    const resolved = context.selectionServices.resolve(selection);
    const effects: BlockEditorCommandHostEffect[] = [{type: 'clear-vertical-caret-intent'}];

    if (resolved.entries.every((entry) => entry.selection.type === 'caret')) {
        effects.push({type: 'restore-selection', selection: primarySelection(resolved)});
        if (context.inlineMarks.pending[markType]) {
            const result = closeRetainedInlineMarkSessionsEverywhere(
                context.state,
                selection,
                retainedInlineMarks(context),
                markType,
                primitiveCommandContext(context),
            );
            effects.push(
                {type: 'set-retained-inline-marks', retained: result.retainedMarks},
                {type: 'set-pending-inline-mark', markType, active: false},
            );
            return {...result, effects};
        }

        effects.push({type: 'set-pending-inline-mark', markType, active: true});
        return {state: context.state, ops: [], selection, effects};
    }

    effects.push({type: 'clear-pending-inline-marks'});
    const result = toggle(context.state, selection);
    const restore = restorePrimaryEffect(result);
    if (restore) effects.push(restore);
    return {...result, effects};
};
