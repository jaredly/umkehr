import {
    addTableColumn,
    addTableRow,
    convertBlockToTable,
    createMissingTableCell,
    deleteTableCellSelection,
    moveCellRectangleOutToNewTable,
    moveTableCell,
    moveTableCellByTab,
    moveTableCellRectangleContents,
    moveTableCellsOutAsBlocks,
    moveTableCellsToNewRow,
    type MoveTarget,
} from '../blockCommands.js';
import {blockContents, materializedBlockParent} from '../../block-crdt/index.js';
import type {Op} from '../../block-crdt/types.js';
import {lamportToString} from '../../block-crdt/utils.js';
import type {RichBlockMeta} from '../blockMeta.js';
import type {TableBlockMeta} from './tableMeta.js';
import {tableVirtualParentsForBlock} from './tableMeta.js';
import {
    focusPoint,
    tableCellRectangleForSelection,
    tableCellsForSelection,
    tableRowsForSelection,
    type EditorSelection,
} from '../selectionModel.js';
import {tableCellSelectionForCell} from '../tableRenderHelpers.js';
import type {BlockEditorCommand, BlockEditorCommandSpec, BlockEditorPlugin} from './types.js';
import {blockClipboardHooks, simpleBlockClipboardHook} from './blockPluginUtils.js';
import {
    structuralBlockTypeSpec,
    structuralCommands,
    structuralSlashCommands,
    structuralToolbarItems,
} from './structuralHelpers.js';
import {
    noStructuralChange,
    primitiveCommandContext,
    resolveRetainedEntrySelection,
    runSelectionCommandForPlugin,
} from './structuralCommandHandlers.js';
import type {
    BlockEditorTableCellSlotTarget,
    BlockEditorTableRowSlotTarget,
} from './types.js';
import {bundledPluginStyle} from './pluginStyles.js';
import {tableBlockRenderer} from './tableRenderer.js';

export {
    addTableColumn,
    addTableRow,
    advanceFromTableCellEnd,
    convertBlockToTable,
    createMissingTableCell,
    deleteEmptyTableRowBackward,
    deleteTableCellSelection,
    deleteTableRowHeaderBackward,
    exitEmptyLastTableRow,
    moveBlockToTableCellSlot,
    moveCellRectangleOutToNewTable,
    moveTableCell,
    moveTableCellByTab,
    moveTableCellRectangleContents,
    moveTableCellsOutAsBlocks,
    moveTableCellsToNewRow,
    moveTableRow,
    moveTableSelectionByArrow,
    splitTableRowHeader,
    splitTableTitleToParagraph,
} from '../blockCommands.js';
export {
    isTableCellSelection,
    tableSelectionPlugin,
    tableSelectionPluginBundle,
} from '../tableSelectionPlugin.js';
export type {
    RetainedTableCellSelection,
    TableCellPosition,
    TableCellRectangle,
    TableCellSelection,
} from '../tableSelectionPlugin.js';
export {isTableBlock, tableVirtualParentsForBlock} from './tableMeta.js';
export type {TableBlockMeta} from './tableMeta.js';

type TableCreateMissingCellPayload = {
    tableId: string;
    rowId: string;
    columnIndex: number;
};

type TableAddRowPayload = {
    tableId: string;
    afterRowId?: string;
};

type TableAddColumnPayload = {
    tableId: string;
    columnIndex?: number;
};

type TableMoveCellPayload = {
    cellId: string;
    target: BlockEditorTableCellSlotTarget;
};

type TableMoveCellRectanglePayload = {
    selection: EditorSelection;
    target: BlockEditorTableCellSlotTarget;
};

type TableDragDropPayload =
    | {
          type: 'move-cells-to-new-row';
          cellIds: string[];
          target: Pick<BlockEditorTableRowSlotTarget, 'tableId' | 'beforeRowId' | 'afterRowId'>;
      }
    | {type: 'move-cells-out-as-blocks'; cellIds: string[]; dropCommand: MoveTarget}
    | {type: 'move-rectangle-out-to-new-table'; selection: EditorSelection; dropCommand: MoveTarget}
    | {type: 'move-column-cells'; cellIds: string[]; targetColumnIndex: number};

type TableDeleteSelectionPayload = {
    selection?: EditorSelection;
};

type TableKeyboardNavigationPayload = {
    type: 'move-cell-by-tab';
    blockId: string;
    direction: 'forward' | 'backward';
};

const tableCreateCommand = (
    id: 'block-type:table' | 'table:create',
): BlockEditorCommandSpec<RichBlockMeta, BlockEditorCommand<typeof id, undefined>> => ({
    id,
    handle: (_command, context) => runSelectionCommandForPlugin(
        context,
        (working, entry, commandContext) =>
            convertBlockToTable(
                working,
                resolveRetainedEntrySelection(working, entry),
                commandContext,
            ),
    ),
});

const tableCreateMissingCellCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'table:create-missing-cell', TableCreateMissingCellPayload>
> = {
    id: 'table:create-missing-cell',
    handle: (command, context) => {
        if (!context.state.state.blocks[command.payload.tableId]) {
            return noStructuralChange(context);
        }
        const result = createMissingTableCell(
            context.state,
            command.payload.rowId,
            command.payload.columnIndex,
            primitiveCommandContext(context),
        );
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

const tableAddRowCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'table:add-row', TableAddRowPayload>
> = {
    id: 'table:add-row',
    handle: (command, context) => {
        const result = addTableRow(
            context.state,
            command.payload.tableId,
            primitiveCommandContext(context),
            command.payload.afterRowId,
        );
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

const tableAddColumnCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'table:add-column', TableAddColumnPayload>
> = {
    id: 'table:add-column',
    handle: (command, context) => {
        const result = addTableColumn(
            context.state,
            command.payload.tableId,
            primitiveCommandContext(context),
            command.payload.columnIndex,
        );
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

const tableMoveCellCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'table:move-cell', TableMoveCellPayload>
> = {
    id: 'table:move-cell',
    handle: (command, context) => {
        const result = moveTableCell(
            context.state,
            command.payload.cellId,
            command.payload.target,
            primitiveCommandContext(context),
        );
        return {state: result.state, ops: result.ops, selection: context.selection};
    },
};

const tableMoveCellRectangleCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'table:move-cell-rectangle', TableMoveCellRectanglePayload>
> = {
    id: 'table:move-cell-rectangle',
    handle: (command, context) => {
        const result = moveTableCellRectangleContents(
            context.state,
            command.payload.selection,
            command.payload.target,
            primitiveCommandContext(context),
        );
        if (!result) return noStructuralChange(context);
        return {
            state: result.state,
            ops: result.ops,
            selection: context.selectionServices.replacePrimary(context.selection, result.selection),
        };
    },
};

const tableDragDropCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'table:drag-drop', TableDragDropPayload>
> = {
    id: 'table:drag-drop',
    handle: (command, context) => {
        switch (command.payload.type) {
            case 'move-cells-to-new-row': {
                const result = moveTableCellsToNewRow(
                    context.state,
                    command.payload.cellIds,
                    command.payload.target,
                    primitiveCommandContext(context),
                );
                return {
                    state: result.state,
                    ops: result.ops,
                    selection: context.selectionServices.replacePrimary(context.selection, result.selection),
                };
            }
            case 'move-cells-out-as-blocks': {
                const result = moveTableCellsOutAsBlocks(
                    context.state,
                    command.payload.cellIds,
                    command.payload.dropCommand,
                    primitiveCommandContext(context),
                );
                return {
                    state: result.state,
                    ops: result.ops,
                    selection: context.selectionServices.replacePrimary(context.selection, result.selection),
                };
            }
            case 'move-rectangle-out-to-new-table': {
                const result = moveCellRectangleOutToNewTable(
                    context.state,
                    command.payload.selection,
                    command.payload.dropCommand,
                    primitiveCommandContext(context),
                );
                if (!result) return noStructuralChange(context);
                return {
                    state: result.state,
                    ops: result.ops,
                    selection: context.selectionServices.replacePrimary(context.selection, result.selection),
                };
            }
            case 'move-column-cells': {
                let working = context.state;
                const ops: Array<Op<RichBlockMeta>> = [];
                const commandContext = primitiveCommandContext(context);
                for (const cellId of command.payload.cellIds) {
                    const rowId = lamportToString(
                        materializedBlockParent(working, cellId, context.registry.crdtConfig()),
                    );
                    const result = moveTableCell(
                        working,
                        cellId,
                        {rowId, index: command.payload.targetColumnIndex},
                        commandContext,
                    );
                    working = result.state;
                    ops.push(...result.ops);
                }
                return {state: working, ops, selection: context.selection};
            }
        }
    },
};

const tableDeleteSelectionCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'table:delete-selection', TableDeleteSelectionPayload | undefined>
> = {
    id: 'table:delete-selection',
    handle: (command, context) => {
        const selection = command.payload?.selection ?? context.selectionServices.primary();
        const result = deleteTableCellSelection(
            context.state,
            selection,
            primitiveCommandContext(context),
        );
        if (!result) return noStructuralChange(context);
        return {
            state: result.state,
            ops: result.ops,
            selection: context.selectionServices.replacePrimary(context.selection, result.selection),
            effects: [context.selectionServices.restoreEffect(result.selection)],
        };
    },
};

const tableKeyboardNavigationCommand: BlockEditorCommandSpec<
    RichBlockMeta,
    BlockEditorCommand<'table:keyboard-navigation', TableKeyboardNavigationPayload>
> = {
    id: 'table:keyboard-navigation',
    handle: (command, context) => {
        if (command.payload.type !== 'move-cell-by-tab') return noStructuralChange(context);
        const result = moveTableCellByTab(
            context.state,
            command.payload.blockId,
            command.payload.direction,
            primitiveCommandContext(context),
        );
        const targetCellId = focusPoint(result.selection).blockId;
        const targetCellSelection = tableCellSelectionForCell(result.state, targetCellId);
        const selection = targetCellSelection ?? result.selection;
        return {
            state: result.state,
            ops: result.ops,
            selection: context.selectionServices.replacePrimary(context.selection, selection),
            effects: [{type: 'focus-selection-target', selection}],
        };
    },
};

const tableClipboardHooks = blockClipboardHooks('clipboard:table', [
    simpleBlockClipboardHook('table'),
]);

tableClipboardHooks.selections = [
    {
        id: 'clipboard:selection:table-cells',
        selectionType: 'table-cells',
        sourceSelectionType: 'table-cells',
        selectedBlockIds({state, selection}) {
            return tableCellRectangleForSelection(state, selection)?.cellIds ?? [];
        },
        serialize({state, selection}) {
            const tsv = tableSelectionToTsv(state, selection);
            return tsv ? {tsv} : null;
        },
    },
];

export const tablePlugin: BlockEditorPlugin<RichBlockMeta> = {
    id: 'table',
    requires: ['table-selection'],
    blockTypes: [structuralBlockTypeSpec<TableBlockMeta>('table', () => true)],
    toolbarItems: structuralToolbarItems([{value: 'table', label: 'Table'}]),
    slashCommands: structuralSlashCommands([{value: 'table', label: 'Table', keywords: ['grid']}]),
    commands: [
        tableCreateCommand('block-type:table'),
        tableCreateCommand('table:create'),
        tableCreateMissingCellCommand,
        tableAddRowCommand,
        tableAddColumnCommand,
        tableMoveCellCommand,
        tableMoveCellRectangleCommand,
        tableDragDropCommand,
        tableDeleteSelectionCommand,
        tableKeyboardNavigationCommand,
        ...structuralCommands([
            'table:move-row',
            'table:clear-cells',
            'table:split-row-header',
            'table:delete-row-header',
        ]),
    ],
    blockRenderers: [tableBlockRenderer],
    clipboard: [tableClipboardHooks],
    crdt: {
        virtualParents: tableVirtualParentsForBlock,
    },
    styles: [bundledPluginStyle('table', 'table.css', 180)],
};

const tableSelectionToTsv = (
    state: Parameters<typeof tableCellRectangleForSelection>[0],
    selection: EditorSelection,
): string | null => {
    const rectangle = tableCellRectangleForSelection(state, selection);
    if (!rectangle) return null;
    const rows = tableRowsForSelection(state, rectangle.tableId);
    const lines: string[] = [];
    for (let rowIndex = rectangle.startRowIndex; rowIndex <= rectangle.endRowIndex; rowIndex++) {
        const rowId = rows[rowIndex];
        if (!rowId) continue;
        const cells = tableCellsForSelection(state, rowId);
        const values: string[] = [];
        for (
            let columnIndex = rectangle.startColumnIndex;
            columnIndex <= rectangle.endColumnIndex;
            columnIndex++
        ) {
            const cellId = cells[columnIndex];
            values.push(tsvCell(cellId ? blockContents(state, cellId) : ''));
        }
        lines.push(values.join('\t'));
    }
    return lines.length ? lines.join('\n') : null;
};

const tsvCell = (value: string): string => {
    if (!/[\t\n"]/.test(value)) return value;
    return `"${value.replace(/"/g, '""')}"`;
};
