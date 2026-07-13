import {materializeFormattedBlocks} from '../../block-crdt/index.js';
import type {CachedState} from '../../block-crdt/types.js';
import {LINK_MARK} from '../inlineMarks.js';
import {
    isLinkLikeText,
    linkHrefForSelectionSegments,
    linkRangeAroundOffsetInRuns,
    textForSelectionSegments,
    type LinkTargetRange,
} from '../inlineMarks.js';
import type {RichBlockMeta} from '../blockMeta.js';
import {annotationMarkBehavior} from '../annotations.js';
import {blockIdFromBlockLinkHref} from '../clipboard.js';
import {removeLinkMarkEverywhere, setLinkMarkEverywhere} from '../multiSelectionCommands.js';
import {normalizeSelectionSegments, type EditorSelection} from '../selectionModel.js';
import {resolveSelectionSet, retainSelectionSet, type RetainedSelectionSet} from '../selectionSet.js';

import type {
    BlockEditorClipboardMarkHook,
    BlockEditorCommand,
    BlockEditorCommandContext,
    BlockEditorCommandSpec,
    BlockEditorPlugin,
} from './types.js';
import {bundledPluginStyle} from './pluginStyles.js';

export {
    LINK_MARK,
    isLinkLikeText,
    linkHrefForSelectionSegments,
    linkRangeAroundOffset,
    linkRangeAroundOffsetInRuns,
    textForSelectionSegments,
} from '../inlineMarks.js';
export type {LinkTargetRange} from '../inlineMarks.js';

type LinkApplyPayload = {
    ranges: readonly LinkTargetRange[];
    href: string;
};

type LinkRemovePayload = {
    ranges: readonly LinkTargetRange[];
};

const linkInlineRenderer = {
    id: 'render:link',
    markType: LINK_MARK,
    order: 40,
    decorate(chunk, context) {
        const href = chunk.run.marks[LINK_MARK];
        if (typeof href !== 'string') return;
        const targetBlockId = blockIdFromBlockLinkHref(href);
        return {
            classNames: ['markLink', ...(targetBlockId && !context.visibleBlockIds.has(targetBlockId) ? ['markLinkDead'] : [])],
            dataset: {
                linkHref: href,
                linkStartOffset: String(chunk.blockStartOffset),
                linkEndOffset: String(chunk.blockEndOffset),
            },
        };
    },
} satisfies NonNullable<BlockEditorPlugin<RichBlockMeta>['inlineRenderers']>[number];

const linkClipboardMarkHook: BlockEditorClipboardMarkHook<RichBlockMeta> = {
    id: 'clipboard:mark:link',
    type: 'link',
    markType: LINK_MARK,
    order: 2,
    serialize({run, startOffset, endOffset}) {
        const href = run.marks[LINK_MARK];
        return typeof href === 'string' ? {type: 'link', startOffset, endOffset, data: href} : null;
    },
    validate: (mark) => typeof mark.data === 'string',
    dataForPaste: (mark) => typeof mark.data === 'string' ? mark.data : null,
    wrapHtml({html, mark, escapeAttribute}) {
        return typeof mark.data === 'string' ? `<a href="${escapeAttribute(mark.data)}">${html}</a>` : html;
    },
};

const primitiveCommandContext = (context: BlockEditorCommandContext<RichBlockMeta>) => ({
    actor: context.clock.actor,
    nextTs: context.clock.nextTs,
});

const linkEditCommand: BlockEditorCommandSpec<RichBlockMeta, BlockEditorCommand<'link:edit', undefined>> = {
    id: 'link:edit',
    handle: (_command, context) => {
        const selection = context.selection;
        const ranges = linkRangesForSelection(context.state, selection);
        const formatted = materializeFormattedBlocks(context.state, annotationMarkBehavior);
        const position = context.host.linkPopoverPosition;

        if (ranges.length) {
            const selectedText = textForSelectionSegments(formatted, ranges).trim();
            if (isLinkLikeText(selectedText)) {
                const result = setLinkMarkEverywhere(
                    context.state,
                    selection,
                    selectedText,
                    primitiveCommandContext(context),
                );
                return {...result, effects: [{type: 'close-link-popover'}]};
            }
            if (!position) return {state: context.state, ops: [], selection};
            return {
                state: context.state,
                ops: [],
                selection,
                effects: [
                    {
                        type: 'open-link-popover',
                        ranges,
                        href: linkHrefForSelectionSegments(formatted, ranges) ?? '',
                        position,
                    },
                ],
            };
        }

        const primary = context.selectionServices.primary(selection);
        if (primary.type !== 'caret' || !position) {
            return {state: context.state, ops: [], selection};
        }
        const block = formatted.find((candidate) => candidate.id === primary.point.blockId);
        const linkRange = block
            ? linkRangeAroundOffsetInRuns(block.id, block.runs, primary.point.offset)
            : null;
        if (!linkRange) return {state: context.state, ops: [], selection};
        return {
            state: context.state,
            ops: [],
            selection,
            effects: [
                {
                    type: 'open-link-popover',
                    ranges: [linkRange],
                    href: linkRange.href,
                    position,
                },
            ],
        };
    },
};

const linkApplyCommand: BlockEditorCommandSpec<RichBlockMeta, BlockEditorCommand<'link:apply', LinkApplyPayload>> = {
    id: 'link:apply',
    handle: (command, context) => {
        const ranges = [...command.payload.ranges];
        if (!ranges.length) return {state: context.state, ops: [], selection: context.selection};
        const result = setLinkMarkEverywhere(
            context.state,
            retainedSelectionSetForRanges(context.state, ranges, 'link'),
            command.payload.href,
            primitiveCommandContext(context),
        );
        return {
            state: result.state,
            ops: result.ops,
            selection: context.selection,
            effects: [{type: 'close-link-popover'}],
        };
    },
};

const linkRemoveCommand: BlockEditorCommandSpec<RichBlockMeta, BlockEditorCommand<'link:remove', LinkRemovePayload>> = {
    id: 'link:remove',
    handle: (command, context) => {
        const ranges = [...command.payload.ranges];
        if (!ranges.length) return {state: context.state, ops: [], selection: context.selection};
        const result = removeLinkMarkEverywhere(
            context.state,
            retainedSelectionSetForRanges(context.state, ranges, 'link'),
            primitiveCommandContext(context),
        );
        return {
            state: result.state,
            ops: result.ops,
            selection: context.selection,
            effects: [{type: 'close-link-popover'}],
        };
    },
};

export const linksPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'links',
    marks: [{id: LINK_MARK, label: 'Link'}],
    toolbarItems: [{id: 'link:edit', group: 'Inline marks', label: 'Link', commandId: 'link:edit', order: 9}],
    commands: [linkEditCommand, linkApplyCommand, linkRemoveCommand],
    inlineRenderers: [linkInlineRenderer],
    clipboard: [{id: 'clipboard:links', marks: [linkClipboardMarkHook]}],
    styles: [bundledPluginStyle('links', 'links.css', 20)],
};

const linkRangesForSelection = (
    state: CachedState<RichBlockMeta>,
    selection: RetainedSelectionSet,
): LinkTargetRange[] =>
    resolveSelectionSet(state, selection).entries.flatMap((entry) =>
        normalizeSelectionSegments(state, entry.selection),
    );

const retainedSelectionSetForRanges = (
    state: CachedState<RichBlockMeta>,
    ranges: readonly LinkTargetRange[],
    prefix: string,
): RetainedSelectionSet => {
    const entries = ranges.map((range, index) => ({
        id: `${prefix}-${index}`,
        selection: rangeSelectionFromRange(range),
    }));
    return retainSelectionSet(state, {primaryId: entries[0]?.id ?? `${prefix}-0`, entries});
};

const rangeSelectionFromRange = (range: LinkTargetRange): EditorSelection => ({
    type: 'range',
    anchor: {blockId: range.blockId, offset: range.startOffset},
    focus: {blockId: range.blockId, offset: range.endOffset},
});
