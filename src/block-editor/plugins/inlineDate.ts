import type {RichBlockMeta} from '../blockMeta.js';
import {
    INLINE_EMBED_MARK,
    INLINE_EMBED_TEXT,
    inlineEmbedDataForRun,
    inlineEmbedPlugins,
    plainTextForInlineEmbed,
    renderInlineEmbed,
} from '../inlineEmbeds.js';
import {segmentText} from '../selectionModel.js';

import type {BlockEditorPlugin} from './types.js';
import {bundledPluginStyle} from './pluginStyles.js';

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

export const inlineDatePlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'inline-date',
    marks: [{id: INLINE_EMBED_MARK, label: 'Inline embed'}],
    inlineEmbeds: [{id: 'date', label: 'Date'}],
    inlineRenderers: [inlineDateRenderer],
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
