import {
    Fragment,
    memo,
    useLayoutEffect,
    useState,
    type CSSProperties,
    type ReactElement,
} from 'react';

import type {FormattedBlock} from '@umkehr/block-crdt';
import type {RichBlockMeta} from '../blockMeta.js';
import type {
    BlockEditorBlockRenderContext,
    BlockEditorBlockRenderer,
    BlockEditorRenderedBlockNode,
    BlockEditorTableCellDragState,
    BlockEditorTableCellSelectionDragState,
} from './types.js';
import type {EditorSelection} from '../selectionModel.js';
import {useConnectedBlockSnapshot} from '../connectedEditorStore.js';
import {useBlockEditorDragSnapshot} from '../blockDragStore.js';
import {useBlockEditorConnectedStructuralRuntime} from '../connectedStructuralRuntime.js';

type TableNode = BlockEditorRenderedBlockNode<RichBlockMeta>;
type TableContext = BlockEditorBlockRenderContext<RichBlockMeta>;
type RichFormattedBlock = FormattedBlock<RichBlockMeta>;

export const tableBlockRenderer: BlockEditorBlockRenderer<RichBlockMeta> = {
    id: 'render:table',
    blockType: 'table',
    children: 'renderer',
    render(node, context) {
        if (node.block.block.meta.type !== 'table') return null;
        return <TableRenderer node={node} context={context} />;
    },
};

function TableRenderer({node, context}: {node: TableNode; context: TableContext}) {
    const runtime = useBlockEditorConnectedStructuralRuntime();
    return runtime
        ? <ConnectedTableBlock tableId={node.id} displayDepth={node.block.depth} />
        : <CompatibilityTableBlock node={node} context={context} />;
}

function CompatibilityTableBlock({node, context}: {node: TableNode; context: TableContext}) {
    const [cellDrag, setCellDrag] = useState<BlockEditorTableCellDragState | null>(null);
    const [cellSelectionDrag, setCellSelectionDrag] =
        useState<BlockEditorTableCellSelectionDragState | null>(null);
    const rowNodes = node.children;
    const columnCount = Math.max(
        1,
        ...rowNodes.map((row) => (row.block.block.meta.type === 'table' ? 0 : row.children.length)),
    );
    const selectedCellId = context.table.cellIdForSelection(context.table.currentSelection());

    useLayoutEffect(() => {
        if (!cellDrag) return;
        const onPointerMove = (event: globalThis.PointerEvent) => {
            event.preventDefault();
            const nextTarget = context.table.dragTargetFromPoint(
                event.clientX,
                event.clientY,
                node.block.id,
            );
            context.table.setCellDragBlockDropTarget(
                nextTarget?.kind === 'block-slot' ? nextTarget.dropTarget : null,
            );
            setCellDrag((current) => current ? {...current, target: nextTarget} : current);
        };
        const onPointerUp = (event: globalThis.PointerEvent) => {
            event.preventDefault();
            const target =
                context.table.dragTargetFromPoint(event.clientX, event.clientY, node.block.id) ??
                cellDrag.target;
            const sourceCellId = cellDrag.sourceCellId;
            setCellDrag(null);
            context.table.setCellDragBlockDropTarget(null);
            if (!target) return;
            const rectangle = cellDrag.rectangleSelection
                ? context.table.rectangleForSelection(cellDrag.rectangleSelection)
                : null;
            const draggedCellIds = cellDrag.columnCellIds?.length
                ? cellDrag.columnCellIds
                : rectangle?.cellIds.length
                  ? rectangle.cellIds
                  : [sourceCellId];
            if (target.kind === 'row-slot') {
                context.table.moveCellsToNewRow(draggedCellIds, {
                    tableId: target.tableId,
                    beforeRowId: target.beforeRowId,
                    afterRowId: target.afterRowId,
                });
                return;
            }
            if (target.kind === 'block-slot') {
                const command = target.dropTarget.command;
                if (command.type === 'table-cell-slot') return;
                if (cellDrag.rectangleSelection) {
                    context.table.moveRectangleOutToNewTable(cellDrag.rectangleSelection, command);
                    return;
                }
                context.table.moveCellsOutAsBlocks(draggedCellIds, command);
                return;
            }
            if (cellDrag.rectangleSelection) {
                context.table.moveCellRectangleContents(cellDrag.rectangleSelection, target);
                return;
            }
            if (!cellDrag.columnCellIds?.length) {
                context.table.moveCell(sourceCellId, target);
                return;
            }
            context.table.moveColumnCells(cellDrag.columnCellIds, target.index);
        };
        const onPointerCancel = () => {
            setCellDrag(null);
            context.table.setCellDragBlockDropTarget(null);
        };
        window.addEventListener('pointermove', onPointerMove, {passive: false});
        window.addEventListener('pointerup', onPointerUp, {passive: false});
        window.addEventListener('pointercancel', onPointerCancel);
        return () => {
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onPointerCancel);
        };
    }, [cellDrag, context, node.block.id]);

    useLayoutEffect(() => {
        if (!cellSelectionDrag) return;
        const selectCells = (focusCellId: string) => {
            const selection: EditorSelection = {
                type: 'table-cells',
                tableId: cellSelectionDrag.tableId,
                anchorCellId: cellSelectionDrag.anchorCellId,
                focusCellId,
            };
            context.table.selectCells(selection);
        };
        const onPointerMove = (event: globalThis.PointerEvent) => {
            event.preventDefault();
            const target = context.table.cellElementFromPoint(event.clientX, event.clientY);
            const focusCellId = target?.dataset.cellId ?? null;
            if (!focusCellId || target?.closest<HTMLElement>('[data-table-id]')?.dataset.tableId !== cellSelectionDrag.tableId) {
                return;
            }
            setCellSelectionDrag((current) => current ? {...current, focusCellId} : current);
            selectCells(focusCellId);
        };
        const onPointerUp = (event: globalThis.PointerEvent) => {
            event.preventDefault();
            setCellSelectionDrag((current) => {
                if (current) selectCells(current.focusCellId);
                return null;
            });
        };
        const onPointerCancel = () => setCellSelectionDrag(null);
        window.addEventListener('pointermove', onPointerMove, {passive: false});
        window.addEventListener('pointerup', onPointerUp, {passive: false});
        window.addEventListener('pointercancel', onPointerCancel);
        return () => {
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onPointerCancel);
        };
    }, [cellSelectionDrag, context]);

    const blockDropTarget = context.table.dropTarget();

    return (
        <div
            className="tableBlock"
            style={{'--block-depth': node.block.depth} as CSSProperties}
            data-table-id={node.block.id}
        >
            <div
                className="tableGrid"
                role="table"
                aria-label="Table block"
                style={{'--table-columns': columnCount} as CSSProperties}
            >
                <div className="tableTitleRow">{context.blocks.renderEditableBlock(node)}</div>
                <div
                    className="tableColumnInsertControls"
                    aria-label="Column insert controls"
                    style={{'--table-columns': columnCount} as CSSProperties}
                >
                    {Array.from({length: columnCount + 1}, (_, columnIndex) => (
                        <button
                            key={columnIndex}
                            type="button"
                            className="tableColumnInsert"
                            aria-label={`Add column ${columnIndex + 1}`}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => context.table.addColumn(node.block.id, columnIndex)}
                        >
                            +
                        </button>
                    ))}
                </div>
                {rowNodes.map((row, rowIndex) => (
                    <Fragment key={row.block.id}>
                        {row.block.block.meta.type === 'table' ? (
                            <div
                                ref={(element) => context.dragDrop.registerRow(row.block.id, element)}
                                className={tableRowClassNames({
                                    rowId: row.block.id,
                                    context,
                                    blockDropTarget,
                                    cellDrag,
                                    interstitial: true,
                                })}
                                role="row"
                                data-row-id={row.block.id}
                            >
                                <CompatibilityTableBlock node={{...row, block: {...row.block, depth: 0}}} context={context} />
                            </div>
                        ) : (
                            <div
                                ref={(element) => context.dragDrop.registerRow(row.block.id, element)}
                                className={tableRowClassNames({
                                    rowId: row.block.id,
                                    context,
                                    blockDropTarget,
                                    cellDrag,
                                    interstitial: false,
                                })}
                                role="row"
                                data-row-id={row.block.id}
                                style={{'--table-columns': columnCount} as CSSProperties}
                            >
                                <TableRowHeader row={row.block} rowIndex={rowIndex} context={context} />
                                {Array.from({length: columnCount}, (_, columnIndex) => {
                                    const cell = row.children[columnIndex] ?? null;
                                    const canStartCellDrag = !!cell && cell.block.id === selectedCellId;
                                    return (
                                        <TableCell
                                            key={`${row.block.id}:${columnIndex}`}
                                            tableId={node.block.id}
                                            rowId={row.block.id}
                                            columnIndex={columnIndex}
                                            cell={cell}
                                            context={context}
                                            selectedCellId={selectedCellId}
                                            canStartCellDrag={canStartCellDrag}
                                            cellDrag={cellDrag}
                                            blockDropTarget={blockDropTarget}
                                            onStartCellDrag={setCellDrag}
                                            onStartCellSelectionDrag={setCellSelectionDrag}
                                        />
                                    );
                                })}
                            </div>
                        )}
                        <div
                            className="tableRowInsertControl"
                            aria-label={`Row ${rowIndex + 1} insert control`}
                            data-table-id={node.block.id}
                            data-after-row-id={row.block.id}
                            data-before-row-id={rowNodes[rowIndex + 1]?.block.id}
                        >
                            <button
                                type="button"
                                aria-label={`Add row after ${rowIndex + 1}`}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => context.table.addRow(node.block.id, row.block.id)}
                            >
                                +
                            </button>
                        </div>
                    </Fragment>
                ))}
            </div>
        </div>
    );
}

function TableCell({
    tableId,
    rowId,
    columnIndex,
    cell,
    context,
    selectedCellId,
    canStartCellDrag,
    cellDrag,
    blockDropTarget,
    onStartCellDrag,
    onStartCellSelectionDrag,
}: {
    tableId: string;
    rowId: string;
    columnIndex: number;
    cell: TableNode | null;
    context: TableContext;
    selectedCellId: string | null;
    canStartCellDrag: boolean;
    cellDrag: BlockEditorTableCellDragState | null;
    blockDropTarget: ReturnType<TableContext['table']['dropTarget']>;
    onStartCellDrag(next: BlockEditorTableCellDragState): void;
    onStartCellSelectionDrag(next: BlockEditorTableCellSelectionDragState): void;
}) {
    return (
        <div
            className={tableCellClassNames({
                cellId: cell?.block.id ?? null,
                rowId,
                columnIndex,
                context,
                selectedCellId,
                canStartCellDrag,
                cellDrag,
                blockDropTarget,
            })}
            role="cell"
            data-cell-id={cell?.block.id}
            tabIndex={cell ? -1 : undefined}
            onCopy={context.table.onCopy}
            onCut={context.table.onCut}
            onPaste={context.table.onPaste}
            onKeyDown={(event) => {
                if (!cell || event.target !== event.currentTarget) return;
                context.table.onKeystroke(cell.block.id, event);
                const modifierPressed = event.metaKey || event.ctrlKey;
                const key = event.key.toLowerCase();
                if (modifierPressed && key === 'z' && event.shiftKey) {
                    event.preventDefault();
                    context.table.onRedo();
                } else if (modifierPressed && key === 'z') {
                    event.preventDefault();
                    context.table.onUndo();
                } else if (modifierPressed && key === 'y') {
                    event.preventDefault();
                    context.table.onRedo();
                }
            }}
            onPointerDown={(event) => {
                if (!cell || !context.table.isCellBorderPointer(event)) return;
                event.preventDefault();
                event.stopPropagation();
                if (cell.block.id !== selectedCellId) {
                    event.currentTarget.setPointerCapture?.(event.pointerId);
                    const next = {
                        tableId,
                        anchorCellId: cell.block.id,
                        focusCellId: cell.block.id,
                    };
                    onStartCellSelectionDrag(next);
                    context.selection.focus({
                        type: 'table-cells',
                        tableId,
                        anchorCellId: cell.block.id,
                        focusCellId: cell.block.id,
                    });
                    const selection = context.table.cellSelectionForCell(cell.block.id);
                    if (selection) context.table.selectCells(selection);
                    return;
                }
                event.currentTarget.setPointerCapture?.(event.pointerId);
                context.selection.focus(context.table.currentSelection());
                const selectedColumnCellIds = context.table.fullColumnSelectionCellIds(
                    context.table.currentSelection(),
                    tableId,
                );
                const selectedRectangle =
                    context.table.selectedRectangleSelection(context.table.currentSelection(), tableId) ??
                    context.table.rectangleSelectionForTextSelection(context.table.currentSelection(), tableId);
                onStartCellDrag({
                    sourceCellId: cell.block.id,
                    ...(selectedColumnCellIds
                        ? {columnCellIds: selectedColumnCellIds}
                        : selectedRectangle
                          ? {rectangleSelection: selectedRectangle}
                          : {}),
                    target: {kind: 'cell-slot', rowId, index: columnIndex},
                });
            }}
        >
            {canStartCellDrag ? (
                <>
                    <span className="tableCellDragEdge tableCellDragEdgeLeft" aria-hidden="true" />
                    <span className="tableCellDragEdge tableCellDragEdgeRight" aria-hidden="true" />
                </>
            ) : null}
            {cell ? (
                renderTableCell(cell, context)
            ) : (
                <button
                    type="button"
                    aria-label="Add cell"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => context.table.createMissingCell(tableId, rowId, columnIndex)}
                >
                    +
                </button>
            )}
        </div>
    );
}

const renderTableCell = (node: TableNode, context: TableContext): ReactElement => {
    if (node.block.block.meta.type === 'table') {
        return <CompatibilityTableBlock node={node} context={context} />;
    }
    return (
        <>
            {context.blocks.renderEditableBlock({...node.block, depth: 0})}
            {node.children.length > 0 ? (
                <div className="tableCellChildren">
                    {node.children.map((child) =>
                        context.blocks.renderNodeAtRelativeDepth(child, node.block.depth + 1),
                    )}
                </div>
            ) : null}
        </>
    );
};

function TableRowHeader({
    row,
    rowIndex,
    context,
}: {
    row: RichFormattedBlock;
    rowIndex: number;
    context: TableContext;
}) {
    return (
        <div className="tableRowHeader" role="rowheader" aria-label={`Row ${rowIndex + 1} header`}>
            <button
                type="button"
                className="tableRowDrag"
                aria-label={`Move row ${rowIndex + 1}`}
                onPointerDown={(event) => {
                    context.dragDrop.startBlockDragFromHandle(row.id, event);
                }}
            >
                ⋮
            </button>
            {context.blocks.renderEditableBlock({...row, depth: 0}, {
                variant: 'table-row-header',
                ariaLabel: `Row header ${rowIndex + 1}`,
                placeholder: `${rowIndex + 1}`,
                surfaceClassName: 'tableRowHeaderText',
                hideBlockAffordance: true,
                hideInlineControls: true,
                registerBlockRow: false,
            })}
        </div>
    );
}

const ConnectedTableBlock = memo(function ConnectedTableBlockComponent({
    tableId,
    displayDepth,
}: {
    tableId: string;
    displayDepth: number;
}) {
    const runtime = useBlockEditorConnectedStructuralRuntime();
    const snapshot = useConnectedBlockSnapshot(runtime!.store, tableId);
    const [cellDrag, setCellDrag] = useState<BlockEditorTableCellDragState | null>(null);
    const [cellSelectionDrag, setCellSelectionDrag] =
        useState<BlockEditorTableCellSelectionDragState | null>(null);

    useLayoutEffect(() => {
        if (!runtime || !cellDrag) return;
        const onPointerMove = (event: globalThis.PointerEvent) => {
            event.preventDefault();
            const context = runtime.current();
            const nextTarget = context.table.dragTargetFromPoint(
                event.clientX,
                event.clientY,
                tableId,
            );
            context.table.setCellDragBlockDropTarget(
                nextTarget?.kind === 'block-slot' ? nextTarget.dropTarget : null,
            );
            setCellDrag((current) => current ? {...current, target: nextTarget} : current);
        };
        const onPointerUp = (event: globalThis.PointerEvent) => {
            event.preventDefault();
            const context = runtime.current();
            const target =
                context.table.dragTargetFromPoint(event.clientX, event.clientY, tableId) ??
                cellDrag.target;
            const sourceCellId = cellDrag.sourceCellId;
            setCellDrag(null);
            context.table.setCellDragBlockDropTarget(null);
            if (!target) return;
            const rectangle = cellDrag.rectangleSelection
                ? context.table.rectangleForSelection(cellDrag.rectangleSelection)
                : null;
            const draggedCellIds = cellDrag.columnCellIds?.length
                ? cellDrag.columnCellIds
                : rectangle?.cellIds.length
                  ? rectangle.cellIds
                  : [sourceCellId];
            if (target.kind === 'row-slot') {
                context.table.moveCellsToNewRow(draggedCellIds, {
                    tableId: target.tableId,
                    beforeRowId: target.beforeRowId,
                    afterRowId: target.afterRowId,
                });
            } else if (target.kind === 'block-slot') {
                const command = target.dropTarget.command;
                if (command.type === 'table-cell-slot') return;
                if (cellDrag.rectangleSelection) {
                    context.table.moveRectangleOutToNewTable(cellDrag.rectangleSelection, command);
                } else {
                    context.table.moveCellsOutAsBlocks(draggedCellIds, command);
                }
            } else if (cellDrag.rectangleSelection) {
                context.table.moveCellRectangleContents(cellDrag.rectangleSelection, target);
            } else if (cellDrag.columnCellIds?.length) {
                context.table.moveColumnCells(cellDrag.columnCellIds, target.index);
            } else {
                context.table.moveCell(sourceCellId, target);
            }
        };
        const onPointerCancel = () => {
            setCellDrag(null);
            runtime.current().table.setCellDragBlockDropTarget(null);
        };
        window.addEventListener('pointermove', onPointerMove, {passive: false});
        window.addEventListener('pointerup', onPointerUp, {passive: false});
        window.addEventListener('pointercancel', onPointerCancel);
        return () => {
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onPointerCancel);
        };
    }, [cellDrag, runtime, tableId]);

    useLayoutEffect(() => {
        if (!runtime || !cellSelectionDrag) return;
        const selectCells = (focusCellId: string) => {
            runtime.current().table.selectCells({
                type: 'table-cells',
                tableId: cellSelectionDrag.tableId,
                anchorCellId: cellSelectionDrag.anchorCellId,
                focusCellId,
            });
        };
        const onPointerMove = (event: globalThis.PointerEvent) => {
            event.preventDefault();
            const target = runtime.current().table.cellElementFromPoint(event.clientX, event.clientY);
            const focusCellId = target?.dataset.cellId ?? null;
            if (
                !focusCellId ||
                target?.closest<HTMLElement>('[data-table-id]')?.dataset.tableId !==
                    cellSelectionDrag.tableId
            ) {
                return;
            }
            setCellSelectionDrag((current) => current ? {...current, focusCellId} : current);
            selectCells(focusCellId);
        };
        const onPointerUp = (event: globalThis.PointerEvent) => {
            event.preventDefault();
            setCellSelectionDrag((current) => {
                if (current) selectCells(current.focusCellId);
                return null;
            });
        };
        const onPointerCancel = () => setCellSelectionDrag(null);
        window.addEventListener('pointermove', onPointerMove, {passive: false});
        window.addEventListener('pointerup', onPointerUp, {passive: false});
        window.addEventListener('pointercancel', onPointerCancel);
        return () => {
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onPointerCancel);
        };
    }, [cellSelectionDrag, runtime]);

    if (!runtime || !snapshot || snapshot.kind !== 'document' || !snapshot.tableTopology) return null;
    const {rowIds, columnCount} = snapshot.tableTopology;
    const draggedCellIds = connectedDraggedCellIds(cellDrag, runtime.current());
    return (
        <div
            className="tableBlock"
            style={{'--block-depth': displayDepth} as CSSProperties}
            data-table-id={tableId}
        >
            <div
                className="tableGrid"
                role="table"
                aria-label="Table block"
                style={{'--table-columns': columnCount} as CSSProperties}
            >
                <div className="tableTitleRow">{runtime.renderEditable(tableId)}</div>
                <div
                    className="tableColumnInsertControls"
                    aria-label="Column insert controls"
                    style={{'--table-columns': columnCount} as CSSProperties}
                >
                    {Array.from({length: columnCount + 1}, (_, columnIndex) => (
                        <button
                            key={columnIndex}
                            type="button"
                            className="tableColumnInsert"
                            aria-label={`Add column ${columnIndex + 1}`}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => runtime.current().table.addColumn(tableId, columnIndex)}
                        >
                            +
                        </button>
                    ))}
                </div>
                {rowIds.map((rowId, rowIndex) => (
                    <Fragment key={rowId}>
                        <ConnectedTableRow
                            tableId={tableId}
                            rowId={rowId}
                            rowIndex={rowIndex}
                            columnCount={columnCount}
                            cellDrag={connectedCellDragForRow(
                                runtime.store,
                                rowId,
                                cellDrag,
                                draggedCellIds,
                            )}
                            onStartCellDrag={setCellDrag}
                            onStartCellSelectionDrag={setCellSelectionDrag}
                        />
                        <div
                            className="tableRowInsertControl"
                            aria-label={`Row ${rowIndex + 1} insert control`}
                            data-table-id={tableId}
                            data-after-row-id={rowId}
                            data-before-row-id={rowIds[rowIndex + 1]}
                        >
                            <button
                                type="button"
                                aria-label={`Add row after ${rowIndex + 1}`}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => runtime.current().table.addRow(tableId, rowId)}
                            >
                                +
                            </button>
                        </div>
                    </Fragment>
                ))}
            </div>
        </div>
    );
});

const ConnectedTableRow = memo(function ConnectedTableRowComponent({
    tableId,
    rowId,
    rowIndex,
    columnCount,
    cellDrag,
    onStartCellDrag,
    onStartCellSelectionDrag,
}: {
    tableId: string;
    rowId: string;
    rowIndex: number;
    columnCount: number;
    cellDrag: BlockEditorTableCellDragState | null;
    onStartCellDrag(next: BlockEditorTableCellDragState): void;
    onStartCellSelectionDrag(next: BlockEditorTableCellSelectionDragState): void;
}) {
    const runtime = useBlockEditorConnectedStructuralRuntime();
    const snapshot = useConnectedBlockSnapshot(runtime!.store, rowId);
    const drag = useBlockEditorDragSnapshot(runtime!.dragStore, rowId, false);
    if (!runtime || !snapshot || snapshot.kind !== 'document' || typeof drag === 'number') return null;
    const interstitial = snapshot.block.block.meta.type === 'table';
    const rowSlotTarget = cellDrag?.target?.kind === 'row-slot' &&
        cellDrag.target.indicatorRowId === rowId
        ? cellDrag.target
        : null;
    const draggedCellIds = connectedDraggedCellIds(cellDrag, runtime.current());
    return (
        <div
            ref={(element) => runtime.current().dragDrop.registerRow(rowId, element)}
            className={[
                interstitial ? 'tableInterstitialRow' : 'tableRow',
                snapshot.blockLevelDecoration?.selected ? 'blockSelected' : '',
                snapshot.blockLevelDecoration?.focus ? 'blockSelectionFocus' : '',
                drag.isDragging ? 'dragging' : '',
                drag.isDraggingRoot ? 'draggingRoot' : '',
                drag.dropTarget ? `drop${capitalize(drag.dropTarget.indicatorPlacement)}` : '',
                rowSlotTarget ? `drop${capitalize(rowSlotTarget.indicatorPlacement)}` : '',
            ].filter(Boolean).join(' ')}
            role="row"
            data-row-id={rowId}
            style={interstitial ? undefined : {'--table-columns': columnCount} as CSSProperties}
        >
            {interstitial ? (
                runtime.renderNode(rowId, snapshot.block.depth)
            ) : (
                <>
                    <ConnectedTableRowHeader rowId={rowId} rowIndex={rowIndex} />
                    {Array.from({length: columnCount}, (_, columnIndex) => {
                        const cellId = snapshot.childIds[columnIndex] ?? null;
                        return cellId ? (
                            <ConnectedTableCell
                                key={`${rowId}:${columnIndex}`}
                                tableId={tableId}
                                rowId={rowId}
                                columnIndex={columnIndex}
                                cellId={cellId}
                                cellDrag={connectedCellDragForCell(
                                    cellDrag,
                                    draggedCellIds,
                                    rowId,
                                    columnIndex,
                                    cellId,
                                )}
                                onStartCellDrag={onStartCellDrag}
                                onStartCellSelectionDrag={onStartCellSelectionDrag}
                            />
                        ) : (
                            <ConnectedMissingTableCell
                                key={`${rowId}:${columnIndex}`}
                                tableId={tableId}
                                rowId={rowId}
                                columnIndex={columnIndex}
                                cellDrag={connectedCellDragForCell(
                                    cellDrag,
                                    draggedCellIds,
                                    rowId,
                                    columnIndex,
                                    null,
                                )}
                            />
                        );
                    })}
                </>
            )}
        </div>
    );
});

const ConnectedTableRowHeader = memo(function ConnectedTableRowHeaderComponent({
    rowId,
    rowIndex,
}: {
    rowId: string;
    rowIndex: number;
}) {
    const runtime = useBlockEditorConnectedStructuralRuntime();
    const snapshot = useConnectedBlockSnapshot(runtime!.store, rowId);
    if (!runtime || !snapshot || snapshot.kind !== 'document') return null;
    return (
        <div className="tableRowHeader" role="rowheader" aria-label={`Row ${rowIndex + 1} header`}>
            <button
                type="button"
                className="tableRowDrag"
                aria-label={`Move row ${rowIndex + 1}`}
                onPointerDown={(event) =>
                    runtime.current().dragDrop.startBlockDragFromHandle(rowId, event)
                }
            >
                ⋮
            </button>
            {runtime.renderEditable(rowId, {
                variant: 'table-row-header',
                ariaLabel: `Row header ${rowIndex + 1}`,
                placeholder: `${rowIndex + 1}`,
                surfaceClassName: 'tableRowHeaderText',
                hideBlockAffordance: true,
                hideInlineControls: true,
                registerBlockRow: false,
            }, snapshot.block.depth)}
        </div>
    );
});

const ConnectedTableCell = memo(function ConnectedTableCellComponent({
    tableId,
    rowId,
    columnIndex,
    cellId,
    cellDrag,
    onStartCellDrag,
    onStartCellSelectionDrag,
}: {
    tableId: string;
    rowId: string;
    columnIndex: number;
    cellId: string;
    cellDrag: BlockEditorTableCellDragState | null;
    onStartCellDrag(next: BlockEditorTableCellDragState): void;
    onStartCellSelectionDrag(next: BlockEditorTableCellSelectionDragState): void;
}) {
    const runtime = useBlockEditorConnectedStructuralRuntime();
    const snapshot = useConnectedBlockSnapshot(runtime!.store, cellId);
    const drag = useBlockEditorDragSnapshot(runtime!.dragStore, cellId, false);
    if (!runtime || !snapshot || snapshot.kind !== 'document' || typeof drag === 'number') return null;
    const canStartCellDrag = snapshot.activeTableCell;
    const context = () => runtime.current();
    return (
        <div
            className={connectedTableCellClassNames({
                cellId,
                rowId,
                columnIndex,
                selected: snapshot.blockLevelDecoration?.selected ?? false,
                focus: snapshot.blockLevelDecoration?.focus ?? false,
                active: snapshot.activeTableCell,
                canStartCellDrag,
                cellDrag,
                blockDropTarget: drag.dropTarget,
            })}
            role="cell"
            data-cell-id={cellId}
            tabIndex={-1}
            onCopy={(event) => context().table.onCopy(event)}
            onCut={(event) => context().table.onCut(event)}
            onPaste={(event) => context().table.onPaste(event)}
            onKeyDown={(event) => {
                if (event.target !== event.currentTarget) return;
                context().table.onKeystroke(cellId, event);
                const modifierPressed = event.metaKey || event.ctrlKey;
                const key = event.key.toLowerCase();
                if (modifierPressed && key === 'z' && event.shiftKey) {
                    event.preventDefault();
                    context().table.onRedo();
                } else if (modifierPressed && key === 'z') {
                    event.preventDefault();
                    context().table.onUndo();
                } else if (modifierPressed && key === 'y') {
                    event.preventDefault();
                    context().table.onRedo();
                }
            }}
            onPointerDown={(event) => {
                if (!context().table.isCellBorderPointer(event)) return;
                event.preventDefault();
                event.stopPropagation();
                event.currentTarget.setPointerCapture?.(event.pointerId);
                if (!snapshot.activeTableCell) {
                    const next = {tableId, anchorCellId: cellId, focusCellId: cellId};
                    onStartCellSelectionDrag(next);
                    context().selection.focus({type: 'table-cells', ...next});
                    const selection = context().table.cellSelectionForCell(cellId);
                    if (selection) context().table.selectCells(selection);
                    return;
                }
                const currentSelection = context().table.currentSelection();
                context().selection.focus(currentSelection);
                const selectedColumnCellIds = context().table.fullColumnSelectionCellIds(
                    currentSelection,
                    tableId,
                );
                const selectedRectangle =
                    context().table.selectedRectangleSelection(currentSelection, tableId) ??
                    context().table.rectangleSelectionForTextSelection(currentSelection, tableId);
                onStartCellDrag({
                    sourceCellId: cellId,
                    ...(selectedColumnCellIds
                        ? {columnCellIds: selectedColumnCellIds}
                        : selectedRectangle
                          ? {rectangleSelection: selectedRectangle}
                          : {}),
                    target: {kind: 'cell-slot', rowId, index: columnIndex},
                });
            }}
        >
            {canStartCellDrag ? (
                <>
                    <span className="tableCellDragEdge tableCellDragEdgeLeft" aria-hidden="true" />
                    <span className="tableCellDragEdge tableCellDragEdgeRight" aria-hidden="true" />
                </>
            ) : null}
            {snapshot.block.block.meta.type === 'table' ? (
                runtime.renderNode(cellId, snapshot.block.depth)
            ) : (
                <>
                    {runtime.renderEditable(cellId, undefined, snapshot.block.depth)}
                    {snapshot.childIds.length ? (
                        <div className="tableCellChildren">
                            {snapshot.childIds.map((childId) =>
                                runtime.renderNode(childId, snapshot.block.depth + 1),
                            )}
                        </div>
                    ) : null}
                </>
            )}
        </div>
    );
});

const ConnectedMissingTableCell = memo(function ConnectedMissingTableCellComponent({
    tableId,
    rowId,
    columnIndex,
    cellDrag,
}: {
    tableId: string;
    rowId: string;
    columnIndex: number;
    cellDrag: BlockEditorTableCellDragState | null;
}) {
    const runtime = useBlockEditorConnectedStructuralRuntime();
    if (!runtime) return null;
    return (
        <div
            className={connectedTableCellClassNames({
                cellId: null,
                rowId,
                columnIndex,
                selected: false,
                focus: false,
                active: false,
                canStartCellDrag: false,
                cellDrag,
                blockDropTarget: runtime.current().table.dropTarget(),
            })}
            role="cell"
        >
            <button
                type="button"
                aria-label="Add cell"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => runtime.current().table.createMissingCell(tableId, rowId, columnIndex)}
            >
                +
            </button>
        </div>
    );
});

const connectedTableCellClassNames = ({
    cellId,
    rowId,
    columnIndex,
    selected,
    focus,
    active,
    canStartCellDrag,
    cellDrag,
    blockDropTarget,
}: {
    cellId: string | null;
    rowId: string;
    columnIndex: number;
    selected: boolean;
    focus: boolean;
    active: boolean;
    canStartCellDrag: boolean;
    cellDrag: BlockEditorTableCellDragState | null;
    blockDropTarget: ReturnType<TableContext['table']['dropTarget']>;
}): string =>
    [
        cellId ? 'tableCell' : 'tableCell missingTableCell',
        selected ? 'cellSelected' : '',
        focus ? 'cellSelectionFocus' : '',
        active ? 'activeTableCell' : '',
        cellDrag?.sourceCellId === cellId ? 'draggingCell' : '',
        canStartCellDrag ? 'cellDragCandidate' : '',
        cellDrag?.target?.kind === 'cell-slot' &&
        cellDrag.target.rowId === rowId &&
        cellDrag.target.index === columnIndex
            ? 'cellDropBefore'
            : '',
        cellDrag?.target?.kind === 'cell-slot' &&
        cellDrag.target.rowId === rowId &&
        cellDrag.target.index === columnIndex + 1
            ? 'cellDropAfter'
            : '',
        blockDropTarget?.indicatorBlockId === cellId &&
        blockDropTarget.indicatorPlacement === 'before'
            ? 'cellDropBefore'
            : '',
        blockDropTarget?.indicatorBlockId === cellId &&
        blockDropTarget.indicatorPlacement === 'after'
            ? 'cellDropAfter'
            : '',
        blockDropTarget?.command.type === 'table-cell-slot' &&
        blockDropTarget.command.target.rowId === rowId &&
        blockDropTarget.command.target.index === columnIndex
            ? 'cellDropBefore'
            : '',
        blockDropTarget?.command.type === 'table-cell-slot' &&
        blockDropTarget.command.target.rowId === rowId &&
        blockDropTarget.command.target.index === columnIndex + 1
            ? 'cellDropAfter'
            : '',
    ].filter(Boolean).join(' ');

const connectedDraggedCellIds = (
    cellDrag: BlockEditorTableCellDragState | null,
    context: TableContext,
): ReadonlySet<string> => {
    if (!cellDrag) return EMPTY_CONNECTED_CELL_IDS;
    const ids = new Set<string>([cellDrag.sourceCellId, ...(cellDrag.columnCellIds ?? [])]);
    if (cellDrag.rectangleSelection) {
        for (const cellId of context.table.rectangleForSelection(cellDrag.rectangleSelection)?.cellIds ?? []) {
            ids.add(cellId);
        }
    }
    return ids;
};

const connectedCellDragForRow = (
    store: NonNullable<ReturnType<typeof useBlockEditorConnectedStructuralRuntime>>['store'],
    rowId: string,
    cellDrag: BlockEditorTableCellDragState | null,
    draggedCellIds: ReadonlySet<string>,
): BlockEditorTableCellDragState | null => {
    if (!cellDrag) return null;
    if (
        cellDrag.target?.kind === 'row-slot' && cellDrag.target.indicatorRowId === rowId ||
        cellDrag.target?.kind === 'cell-slot' && cellDrag.target.rowId === rowId
    ) {
        return cellDrag;
    }
    const snapshot = store.getBlockSnapshot(rowId);
    return snapshot?.kind === 'document' && snapshot.childIds.some((id) => draggedCellIds.has(id))
        ? cellDrag
        : null;
};

const connectedCellDragForCell = (
    cellDrag: BlockEditorTableCellDragState | null,
    draggedCellIds: ReadonlySet<string>,
    rowId: string,
    columnIndex: number,
    cellId: string | null,
): BlockEditorTableCellDragState | null => {
    if (!cellDrag) return null;
    if (cellId && draggedCellIds.has(cellId)) return cellDrag;
    return cellDrag.target?.kind === 'cell-slot' &&
        cellDrag.target.rowId === rowId &&
        (cellDrag.target.index === columnIndex || cellDrag.target.index === columnIndex + 1)
        ? cellDrag
        : null;
};

const EMPTY_CONNECTED_CELL_IDS: ReadonlySet<string> = new Set();

const tableRowClassNames = ({
    rowId,
    context,
    blockDropTarget,
    cellDrag,
    interstitial,
}: {
    rowId: string;
    context: TableContext;
    blockDropTarget: ReturnType<TableContext['table']['dropTarget']>;
    cellDrag: BlockEditorTableCellDragState | null;
    interstitial: boolean;
}): string =>
    [
        interstitial ? 'tableInterstitialRow' : 'tableRow',
        context.table.blockLevelDecoration(rowId)?.selected ? 'blockSelected' : '',
        context.table.blockLevelDecoration(rowId)?.focus ? 'blockSelectionFocus' : '',
        context.dragDrop.isDragging(rowId) ? 'dragging' : '',
        context.dragDrop.isDraggingRoot(rowId) ? 'draggingRoot' : '',
        blockDropTarget?.indicatorBlockId === rowId
            ? `drop${capitalize(blockDropTarget.indicatorPlacement)}`
            : '',
        cellDrag?.target?.kind === 'row-slot' && cellDrag.target.indicatorRowId === rowId
            ? `drop${capitalize(cellDrag.target.indicatorPlacement)}`
            : '',
    ].filter(Boolean).join(' ');

const tableCellClassNames = ({
    cellId,
    rowId,
    columnIndex,
    context,
    selectedCellId,
    canStartCellDrag,
    cellDrag,
    blockDropTarget,
}: {
    cellId: string | null;
    rowId: string;
    columnIndex: number;
    context: TableContext;
    selectedCellId: string | null;
    canStartCellDrag: boolean;
    cellDrag: BlockEditorTableCellDragState | null;
    blockDropTarget: ReturnType<TableContext['table']['dropTarget']>;
}): string =>
    [
        cellId ? 'tableCell' : 'tableCell missingTableCell',
        cellId && context.table.blockLevelDecoration(cellId)?.selected ? 'cellSelected' : '',
        cellId && context.table.blockLevelDecoration(cellId)?.focus ? 'cellSelectionFocus' : '',
        cellId === selectedCellId ? 'activeTableCell' : '',
        cellDrag?.sourceCellId === cellId ? 'draggingCell' : '',
        canStartCellDrag ? 'cellDragCandidate' : '',
        cellDrag?.target?.kind === 'cell-slot' &&
        cellDrag.target.rowId === rowId &&
        cellDrag.target.index === columnIndex
            ? 'cellDropBefore'
            : '',
        cellDrag?.target?.kind === 'cell-slot' &&
        cellDrag.target.rowId === rowId &&
        cellDrag.target.index === columnIndex + 1
            ? 'cellDropAfter'
            : '',
        blockDropTarget?.indicatorBlockId === cellId &&
        blockDropTarget?.indicatorPlacement === 'before'
            ? 'cellDropBefore'
            : '',
        blockDropTarget?.indicatorBlockId === cellId &&
        blockDropTarget?.indicatorPlacement === 'after'
            ? 'cellDropAfter'
            : '',
        blockDropTarget?.command.type === 'table-cell-slot' &&
        blockDropTarget.command.target.rowId === rowId &&
        blockDropTarget.command.target.index === columnIndex
            ? 'cellDropBefore'
            : '',
        blockDropTarget?.command.type === 'table-cell-slot' &&
        blockDropTarget.command.target.rowId === rowId &&
        blockDropTarget.command.target.index === columnIndex + 1
            ? 'cellDropAfter'
            : '',
    ].filter(Boolean).join(' ');

const capitalize = (value: string): string => (value ? value[0].toUpperCase() + value.slice(1) : value);
