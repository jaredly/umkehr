import type {RichBlockMeta} from '../blockMeta.js';
import type {TodoBlockMeta} from './todosMeta.js';
import type {BlockEditorMarkdownShortcutSpec, BlockEditorPlugin, BlockEditorToolbarItemSpec} from './types.js';
import {blockClipboardHooks, editableBlockRenderer, simpleRichBlockTypeSpec, simpleBlockClipboardHook} from './blockPluginUtils.js';
import {blockSlashCommand, toolbarItem, withOrder} from './blockTypeMenu.js';
import {bundledPluginStyle} from './pluginStyles.js';

export type {TodoBlockMeta} from './todosMeta.js';

export const todoBlockTypeSpec = simpleRichBlockTypeSpec<TodoBlockMeta>(
    'todo',
    (meta) => typeof meta.checked === 'boolean',
);

export const todoToolbarItems: readonly BlockEditorToolbarItemSpec[] = withOrder([
    toolbarItem('block-type:todo', 'Block type', 'Todo'),
]);

export const todoMarkdownShortcuts: readonly BlockEditorMarkdownShortcutSpec<RichBlockMeta>[] = [
    {
        id: 'markdown:todo-open',
        match({text, currentMeta, nextTs}) {
            if (!canConvertMarkdownTodoShortcut(currentMeta) || !text.startsWith('[ ] ')) return null;
            return {
                length: 4,
                meta: {type: 'todo', checked: false, ts: nextTs()},
                kind: 'todo',
            };
        },
    },
    {
        id: 'markdown:todo-checked',
        match({text, currentMeta, nextTs}) {
            if (
                !canConvertMarkdownTodoShortcut(currentMeta) ||
                (!text.startsWith('[x] ') && !text.startsWith('[X] '))
            ) {
                return null;
            }
            return {
                length: 4,
                meta: {type: 'todo', checked: true, ts: nextTs()},
                kind: 'todo',
            };
        },
    },
];

export const todosPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'todos',
    blockTypes: [todoBlockTypeSpec],
    toolbarItems: todoToolbarItems,
    slashCommands: withOrder([blockSlashCommand('todo', 'Todo', ['task', 'checkbox'])]),
    markdownShortcuts: todoMarkdownShortcuts,
    commands: [{id: 'todo:toggle', handle: () => undefined}],
    blockRenderers: [editableBlockRenderer('render:todo', 'todo')],
    clipboard: [blockClipboardHooks('clipboard:todos', [simpleBlockClipboardHook('todo')])],
    styles: [bundledPluginStyle('todos', 'todos.css', 70)],
};

const canConvertMarkdownTodoShortcut = (meta: RichBlockMeta): boolean =>
    meta.type === 'paragraph' || (meta.type === 'list_item' && meta.kind === 'unordered');
