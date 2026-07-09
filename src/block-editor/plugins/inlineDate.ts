import type {JsonValue} from '../../block-crdt/types.js';
import type {RichBlockMeta} from '../blockMeta.js';
import {commandApplied, insertInlineEmbed, setInlineEmbedDataByCharId} from '../blockCommands.js';
import {
    INLINE_EMBED_MARK,
    INLINE_EMBED_TEXT,
    inlineEmbedDataForRun,
    inlineEmbedPlugins,
    isInlineEmbedData,
    plainTextForInlineEmbed,
    renderInlineEmbed,
} from '../inlineEmbeds.js';
import {segmentText} from '../selectionModel.js';
import {primarySelection, resolveSelectionSet} from '../selectionSet.js';

import type {BlockEditorClipboardMarkHook, BlockEditorCommand, BlockEditorCommandSpec, BlockEditorPlugin} from './types.js';
import {bundledPluginStyle} from './pluginStyles.js';
import {
    resolveRetainedEntrySelection,
    runSelectionCommandForPlugin,
} from './structuralCommandHandlers.js';

export {
    INLINE_EMBED_MARK,
    INLINE_EMBED_TEXT,
    inlineEmbedDataForRun,
    inlineEmbedPluginForType,
    inlineEmbedPlugins,
    isInlineEmbedData,
    isInlineEmbedText,
    plainTextForInlineEmbed,
    renderInlineEmbed,
    renderUnknownInlineEmbed,
} from '../inlineEmbeds.js';
export type {
    InlineEmbedAmbientMarks,
    InlineEmbedData,
    InlineEmbedPlainTextContext,
    InlineEmbedPlugin,
    InlineEmbedRenderContext,
} from '../inlineEmbeds.js';

const DEFAULT_DATE_EMBED_DATA = {type: 'date', value: '2026-06-23'} as const;

const inlineDateRenderer = {
    id: 'render:inline-date',
    markType: INLINE_EMBED_MARK,
    embedType: 'date',
    order: 20,
    replace(chunk, context) {
        if (chunk.text !== INLINE_EMBED_TEXT || segmentText(chunk.text).length !== 1) return null;
        const data = inlineEmbedDataForRun(chunk.run);
        if (!data || data.type !== 'date') return null;
        const plainText = plainTextForInlineEmbed(data, inlineEmbedPlugins, {
            ambientMarks: chunk.run.marks,
        });
        return renderInlineEmbed(data, inlineEmbedPlugins, {
            blockId: context.blockId,
            charId: context.charIdAt(chunk.blockStartOffset) ?? '',
            startOffset: chunk.blockStartOffset,
            ambientMarks: chunk.run.marks,
            plainText,
        });
    },
} satisfies NonNullable<BlockEditorPlugin<RichBlockMeta>['inlineRenderers']>[number];

const inlineDateClipboardHook: BlockEditorClipboardMarkHook<RichBlockMeta> = {
    id: 'clipboard:inline-embed:date',
    type: 'embed',
    markType: INLINE_EMBED_MARK,
    order: 1,
    matches: (mark) => isInlineEmbedData(mark.data) && mark.data.type === 'date',
    serialize({run, startOffset, endOffset}) {
        const data = inlineEmbedDataForRun(run);
        return data?.type === 'date' ? {type: 'embed', startOffset, endOffset, data} : null;
    },
    validate: (mark) => isInlineEmbedData(mark.data) && mark.data.type === 'date',
    dataForPaste: (mark) => isInlineEmbedData(mark.data) && mark.data.type === 'date' ? mark.data as JsonValue : null,
    plainText({mark}) {
        return plainTextForInlineEmbed(
            isInlineEmbedData(mark.data) ? mark.data : null,
            inlineEmbedPlugins,
            {ambientMarks: {}},
        );
    },
    renderHtml({mark, escapeAttribute, escapeHtml}) {
        if (!isInlineEmbedData(mark.data)) return null;
        const plainText = plainTextForInlineEmbed(mark.data, inlineEmbedPlugins, {ambientMarks: {}});
        return `<span data-umkehr-embed-type="${escapeAttribute(mark.data.type)}">${escapeHtml(plainText)}</span>`;
    },
};

const inlineDateCommand: BlockEditorCommandSpec<RichBlockMeta> = {
    id: 'inline-embed:date',
    handle: (_command, context) => {
        const result = runSelectionCommandForPlugin(
            context,
            (working, entry, commandContext) =>
                insertInlineEmbed(
                    working,
                    resolveRetainedEntrySelection(working, entry),
                    DEFAULT_DATE_EMBED_DATA,
                    commandContext,
                ),
        );
        const selection = result.selection ?? context.selection;
        return {
            state: result.state,
            ops: result.ops,
            selection,
            effects: [
                {type: 'clear-vertical-caret-intent'},
                {
                    type: 'restore-selection',
                    selection: primarySelection(resolveSelectionSet(result.state, selection)),
                },
            ],
        };
    },
};

type InlineEmbedUpdatePayload = {
    charId: string;
    embedType: string;
    value: string;
};

const inlineDateUpdateCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'inline-embed:update', InlineEmbedUpdatePayload>
> = {
    id: 'inline-embed:update',
    handle: (command, context) => {
        if (command.payload.embedType !== 'date') {
            return {state: context.state, ops: [], selection: context.selection};
        }
        const result = setInlineEmbedDataByCharId(
            context.state,
            command.payload.charId,
            {type: command.payload.embedType, value: command.payload.value},
            {actor: context.clock.actor, nextTs: context.clock.nextTs},
        );
        if (!commandApplied(result)) {
            return {state: context.state, ops: [], selection: context.selection};
        }
        return {
            state: result.state,
            ops: result.ops,
            selection: context.selection,
            effects: [{type: 'close-inline-embed-popover'}],
        };
    },
};

export const inlineDatePlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'inline-date',
    marks: [{id: INLINE_EMBED_MARK, label: 'Inline embed'}],
    inlineEmbeds: [{id: 'date', label: 'Date'}],
    commands: [inlineDateCommand, inlineDateUpdateCommand],
    inlineRenderers: [inlineDateRenderer],
    clipboard: [{id: 'clipboard:inline-date', inlineEmbeds: [inlineDateClipboardHook]}],
    toolbarItems: [
        {id: 'inline-embed:date', group: 'Inline marks', label: 'Date', commandId: 'inline-embed:date', order: 10},
    ],
    slashCommands: [
        {
            id: 'inline-embed:date',
            label: 'Date',
            group: 'Inline embed',
            keywords: ['embed', 'calendar'],
            commandId: 'inline-embed:date',
            order: 22,
        },
    ],
    styles: [bundledPluginStyle('inline-date', 'inlineDate.css', 40)],
};
