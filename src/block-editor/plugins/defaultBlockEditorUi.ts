import type {RichBlockMeta} from '../blockMeta.js';
import type {
    BlockEditorPlugin,
    BlockEditorSlashCommandSpec,
    BlockEditorToolbarItemSpec,
} from './types.js';
import {
    blockSlashCommand,
    blockTypeMenuItemsFromToolbarSpecs,
    toolbarItem,
    withOrder,
    type BlockTypeMenuItem,
} from './blockTypeMenu.js';
import {bundledPluginStyle} from './pluginStyles.js';

export const defaultBlockTypeMenuItems: readonly BlockTypeMenuItem[] = [
    {value: 'paragraph', label: 'Paragraph'},
];

export const defaultBlockEditorSlashCommandSpecs: readonly BlockEditorSlashCommandSpec[] = withOrder([
    blockSlashCommand('paragraph', 'Paragraph', ['text']),
]);

export const defaultBlockEditorToolbarItemSpecs: readonly BlockEditorToolbarItemSpec[] = withOrder([
    toolbarItem('history:undo', 'History', 'Undo'),
    toolbarItem('history:redo', 'History', 'Redo'),
    ...defaultBlockTypeMenuItems.map((item) =>
        toolbarItem(`block-type:${item.value}`, 'Block type', item.label, `block-type:${item.value}`),
    ),
]);

export const defaultBlockEditorUiPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'default-block-editor-ui',
    toolbarItems: defaultBlockEditorToolbarItemSpecs,
    slashCommands: defaultBlockEditorSlashCommandSpecs,
    styles: [bundledPluginStyle('default-block-editor-ui', 'defaultBlockEditorUi.css', 190)],
};

export const defaultBlockTypeMenuItemsFromToolbarSpecs = (): BlockTypeMenuItem[] =>
    blockTypeMenuItemsFromToolbarSpecs(defaultBlockEditorToolbarItemSpecs);
