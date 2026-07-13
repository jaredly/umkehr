import type {RichBlockMeta} from '../blockMeta.js';
import type {QuoteBlockMeta} from './quoteMeta.js';
import type {BlockEditorPlugin, BlockEditorToolbarItemSpec} from './types.js';
import {blockClipboardHooks, groupedBlockRenderer, simpleRichBlockTypeSpec, simpleBlockClipboardHook} from './blockPluginUtils.js';
import {blockSlashCommand, toolbarItem, withOrder} from './blockTypeMenu.js';
import {bundledPluginStyle} from './pluginStyles.js';

export type {QuoteBlockMeta} from './quoteMeta.js';

export const quoteBlockTypeSpec = simpleRichBlockTypeSpec<QuoteBlockMeta>('blockquote', () => true);

export const quoteToolbarItems: readonly BlockEditorToolbarItemSpec[] = withOrder([
    toolbarItem('block-type:blockquote', 'Block type', 'Quote'),
]);

export const quotePlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'quote',
    blockTypes: [quoteBlockTypeSpec],
    toolbarItems: quoteToolbarItems,
    slashCommands: withOrder([blockSlashCommand('blockquote', 'Blockquote', ['quote'])]),
    blockRenderers: [groupedBlockRenderer('render:blockquote', 'blockquote', 'groupedSubtree blockquoteGroup')],
    clipboard: [
        blockClipboardHooks('clipboard:quote', [
            simpleBlockClipboardHook('blockquote', {htmlTag: () => 'blockquote'}),
        ]),
    ],
    styles: [bundledPluginStyle('quote', 'quote.css', 80)],
};
