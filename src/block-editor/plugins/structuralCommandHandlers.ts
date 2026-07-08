import type {CachedState, Op} from '../../block-crdt/types.js';
import type {CommandContext, CommandResult} from '../blockCommands.js';
import type {RichBlockMeta} from '../blockMeta.js';
import {resolveSelection, retainSelection} from '../retainedSelection.js';
import {
    dedupeSelectionSet,
    mergeOverlappingRanges,
    reverseSortedRetainedEntries,
    type RetainedSelectionEntry,
    type RetainedSelectionSet,
} from '../selectionSet.js';
import type {BlockEditorCommandContext, BlockEditorCommandResult} from './types.js';

export const primitiveCommandContext = (
    context: Pick<BlockEditorCommandContext<RichBlockMeta>, 'clock'>,
): CommandContext => ({
    actor: context.clock.actor,
    nextTs: context.clock.nextTs,
});

export const noStructuralChange = (
    context: BlockEditorCommandContext<RichBlockMeta>,
): BlockEditorCommandResult<RichBlockMeta> => ({
    state: context.state,
    ops: [],
    selection: context.selection,
});

export const runSelectionCommandForPlugin = (
    context: BlockEditorCommandContext<RichBlockMeta>,
    command: (
        working: CachedState<RichBlockMeta>,
        entry: RetainedSelectionEntry,
        commandContext: CommandContext,
    ) => CommandResult,
): BlockEditorCommandResult<RichBlockMeta> => {
    const deduped = dedupeSelectionSet(context.state, context.selection);
    const commandEntries = reverseSortedRetainedEntries(
        context.state,
        mergeOverlappingRanges(context.state, deduped),
    );
    if (!commandEntries.length) {
        return {state: context.state, ops: [], selection: deduped};
    }

    let working = context.state;
    const ops: Array<Op<RichBlockMeta>> = [];
    const nextEntries: RetainedSelectionEntry[] = [];
    const commandContext = primitiveCommandContext(context);

    for (const entry of commandEntries) {
        const result = command(working, entry, commandContext);
        working = result.state;
        ops.push(...result.ops);
        nextEntries.push({id: entry.id, selection: retainSelection(working, result.selection)});
    }

    return {
        state: working,
        ops,
        selection: dedupeSelectionSet(working, {
            primaryId: context.selection.primaryId,
            entries: nextEntries,
        }),
    };
};

export const resolveRetainedEntrySelection = (
    state: CachedState<RichBlockMeta>,
    entry: RetainedSelectionEntry,
) => resolveSelection(state, entry.selection);

export const handledStructuralResult = (
    result: Pick<CommandResult, 'state' | 'ops'>,
    selection: RetainedSelectionSet,
): BlockEditorCommandResult<RichBlockMeta> => ({
    state: result.state,
    ops: result.ops,
    selection,
});
