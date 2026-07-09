import {convertBlockToColumns, setBlockMeta} from '../blockCommands.js';
import type {RichBlockMeta} from '../blockMeta.js';
import type {ColumnsBlockMeta, ColumnsDisplayMode} from './columnsMeta.js';
import {isColumnsDisplayMode} from './columnsMeta.js';
import type {BlockEditorCommand, BlockEditorCommandSpec, BlockEditorPlugin} from './types.js';
import {blockClipboardHooks, simpleBlockClipboardHook} from './blockPluginUtils.js';
import {
    structuralBlockTypeSpec,
    structuralSlashCommands,
    structuralToolbarItems,
} from './structuralHelpers.js';
import {
    noStructuralChange,
    primitiveCommandContext,
    resolveRetainedEntrySelection,
    runSelectionCommandForPlugin,
} from './structuralCommandHandlers.js';
import {bundledPluginStyle} from './pluginStyles.js';
import {columnsBlockRenderer} from './columnsRenderer.js';
import {columnsOptionPanel} from './columnsOptionPanel.js';

export {
    columnsCardContext,
    columnsCards,
    columnsColumnContext,
    columnsColumns,
    convertBlockToColumns,
    isColumnsCard,
    isColumnsColumn,
} from '../blockCommands.js';
export type {ColumnsCardContext, ColumnsColumnContext} from '../blockCommands.js';
export {columnsMeta, isColumnsBlock, isColumnsDisplayMode} from './columnsMeta.js';
export type {ColumnsBlockMeta, ColumnsDisplayMode} from './columnsMeta.js';

type ColumnsSetDisplayPayload = {
    blockId: string;
    display: ColumnsDisplayMode;
};

const columnsConvertCommand = (
    id: 'block-type:columns' | 'block-type:card-columns' | 'columns:convert',
    display: ColumnsDisplayMode,
): BlockEditorCommandSpec<RichBlockMeta, BlockEditorCommand<typeof id, undefined>> => ({
    id,
    handle: (_command, context) => runSelectionCommandForPlugin(
        context,
        (working, entry, commandContext) =>
            convertBlockToColumns(
                working,
                resolveRetainedEntrySelection(working, entry),
                commandContext,
                display,
            ),
    ),
});

const columnsSetDisplayCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'columns:set-display', ColumnsSetDisplayPayload>
> = {
    id: 'columns:set-display',
    handle: (command, context) => {
        const block = context.state.state.blocks[command.payload.blockId];
        if (!block || block.meta.type !== 'columns') {
            return noStructuralChange(context);
        }
        const result = setBlockMeta(context.state, command.payload.blockId, {
            ...block.meta,
            display: command.payload.display,
            ts: primitiveCommandContext(context).nextTs(),
        });
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

export const columnsPlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'columns',
    blockTypes: [structuralBlockTypeSpec<ColumnsBlockMeta>('columns', (meta) => isColumnsDisplayMode(meta.display))],
    toolbarItems: structuralToolbarItems([
        {value: 'columns', label: 'Columns'},
        {value: 'card-columns', label: 'Card columns'},
    ]),
    slashCommands: structuralSlashCommands([
        {value: 'columns', label: 'Columns', keywords: ['columns', 'layout']},
        {value: 'card-columns', label: 'Card columns', keywords: ['board', 'cards', 'columns']},
    ]),
    commands: [
        columnsConvertCommand('block-type:columns', 'blocks'),
        columnsConvertCommand('block-type:card-columns', 'cards'),
        columnsConvertCommand('columns:convert', 'blocks'),
        columnsSetDisplayCommand,
    ],
    blockRenderers: [columnsBlockRenderer],
    optionPanels: [columnsOptionPanel],
    clipboard: [blockClipboardHooks('clipboard:columns', [simpleBlockClipboardHook('columns')])],
    styles: [bundledPluginStyle('columns', 'columns.css', 160)],
};
