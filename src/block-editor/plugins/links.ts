import {LINK_MARK} from '../inlineMarks.js';
import type {RichBlockMeta} from '../blockMeta.js';
import {blockIdFromBlockLinkHref} from '../clipboard.js';

import type {BlockEditorPlugin} from './types.js';
import {bundledPluginStyle} from './pluginStyles.js';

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

export const linksPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'links',
    marks: [{id: LINK_MARK, label: 'Link'}],
    toolbarItems: [{id: 'link:edit', group: 'Inline marks', label: 'Link', commandId: 'link:edit', order: 9}],
    inlineRenderers: [linkInlineRenderer],
    styles: [bundledPluginStyle('links', 'links.css', 20)],
};
