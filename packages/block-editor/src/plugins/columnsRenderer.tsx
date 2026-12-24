import {memo, type CSSProperties} from 'react';

import type {RichBlockMeta} from '../blockMeta.js';
import {useConnectedBlockSnapshot} from '../connectedEditorStore.js';
import {useBlockEditorDragSnapshot} from '../blockDragStore.js';
import {useBlockEditorConnectedStructuralRuntime} from '../connectedStructuralRuntime.js';
import type {BlockEditorBlockRenderer, BlockEditorRenderedBlockNode} from './types.js';

type ColumnsNode = BlockEditorRenderedBlockNode<RichBlockMeta>;
type ColumnsContext = Parameters<BlockEditorBlockRenderer<RichBlockMeta>['render']>[1];

export const columnsBlockRenderer: BlockEditorBlockRenderer<RichBlockMeta> = {
    id: 'render:columns',
    blockType: 'columns',
    children: 'renderer',
    render(node, context) {
        const meta = node.block.block.meta;
        if (meta.type !== 'columns') return null;
        return <ColumnsRenderer node={node} context={context} />;
    },
};

function ColumnsRenderer({node, context}: {node: ColumnsNode; context: ColumnsContext}) {
    const runtime = useBlockEditorConnectedStructuralRuntime();
    return runtime
        ? <ConnectedColumnsBoard boardId={node.id} displayDepth={node.block.depth} />
        : <CompatibilityColumnsBoard node={node} context={context} />;
}

function CompatibilityColumnsBoard({node, context}: {node: ColumnsNode; context: ColumnsContext}) {
        const meta = node.block.block.meta;
        if (meta.type !== 'columns') return null;
        const display = meta.display;
        return (
            <section
                className={['columnsBlock', display === 'cards' ? 'columnsBlockCards' : 'columnsBlockBlocks'].join(' ')}
                data-columns-board-id={node.id}
                data-columns-display={display}
                style={{'--block-depth': node.block.depth} as CSSProperties}
            >
                <div className="columnsTitle">
                    {context.blocks.renderEditableBlock(node, {surfaceClassName: 'columnsTitleText'})}
                </div>
                <div className="columnsColumns" data-columns-board-id={node.id} data-columns-display={display}>
                    {display === 'cards'
                        ? node.children.map((column) => <ColumnsCardModeColumn key={column.id} node={column} context={context} />)
                        : node.children.map((column) => (
                              <ColumnsBlockModeColumn
                                  key={column.id}
                                  node={column}
                                  context={context}
                                  baseDepth={node.block.depth + 1}
                              />
                          ))}
                </div>
            </section>
        );
}

function ColumnsBlockModeColumn({
    node,
    context,
    baseDepth,
}: {
    node: ColumnsNode;
    context: ColumnsContext;
    baseDepth: number;
}) {
    const dropTarget = context.dragDrop.dropTargetForBlock(node.id);
    return (
        <div
            ref={(element) => context.dragDrop.registerRow(node.id, element)}
            className={[
                'columnsColumn',
                'columnsColumnBlocks',
                context.dragDrop.isDragging(node.id) ? 'dragging' : '',
                context.dragDrop.isDraggingRoot(node.id) ? 'draggingRoot' : '',
                dropTarget ? `drop${capitalize(dropTarget.indicatorPlacement)}` : '',
            ].filter(Boolean).join(' ')}
            data-columns-column-id={node.id}
            data-columns-column-display="blocks"
        >
            {context.blocks.renderNodeAtRelativeDepth(node, baseDepth)}
        </div>
    );
}

function ColumnsCardModeColumn({node, context}: {node: ColumnsNode; context: ColumnsContext}) {
    const dropTarget = context.dragDrop.dropTargetForBlock(node.id);
    return (
        <section
            ref={(element) => context.dragDrop.registerRow(node.id, element)}
            className={[
                'columnsColumn',
                'columnsColumnCards',
                context.dragDrop.isDragging(node.id) ? 'dragging' : '',
                context.dragDrop.isDraggingRoot(node.id) ? 'draggingRoot' : '',
                dropTarget ? `drop${capitalize(dropTarget.indicatorPlacement)}` : '',
            ].filter(Boolean).join(' ')}
            data-columns-column-id={node.id}
            data-columns-column-display="cards"
        >
            <div className="columnsColumnHeader">
                <button
                    type="button"
                    className="columnsColumnHandle"
                    aria-label="Move column"
                    onPointerDown={(event) => context.dragDrop.startBlockDragFromHandle(node.id, event)}
                >
                    ::
                </button>
                {context.blocks.renderEditableBlock({...node.block, depth: 0}, {
                    surfaceClassName: 'columnsColumnTitle',
                    hideBlockAffordance: true,
                    registerBlockRow: false,
                })}
            </div>
            <div className="columnsCards" data-columns-column-cards={node.id}>
                {node.children.map((card) => (
                    <ColumnsCard key={card.id} node={card} context={context} baseDepth={node.block.depth + 1} />
                ))}
            </div>
        </section>
    );
}

function ColumnsCard({
    node,
    context,
    baseDepth,
}: {
    node: ColumnsNode;
    context: ColumnsContext;
    baseDepth: number;
}) {
    const decoration = context.decorations.blockLevel(node.id);
    return (
        <article
            ref={(element) => context.dragDrop.registerRow(node.id, element)}
            className={[
                'columnsCard',
                decoration?.selected ? 'blockSelected' : '',
                decoration?.focus ? 'blockSelectionFocus' : '',
                context.dragDrop.isDragging(node.id) ? 'dragging' : '',
                context.dragDrop.isDraggingRoot(node.id) ? 'draggingRoot' : '',
            ].filter(Boolean).join(' ')}
            data-columns-card-id={node.id}
        >
            <button
                type="button"
                className="columnsCardHandle"
                aria-label="Move card"
                onPointerDown={(event) => context.dragDrop.startBlockDragFromHandle(node.id, event)}
            >
                ::
            </button>
            <div className="columnsCardBody">
                {context.blocks.renderEditableBlock({...node.block, depth: 0}, {
                    surfaceClassName: 'columnsCardTitle',
                    hideBlockAffordance: true,
                    registerBlockRow: false,
                })}
                {node.children.length > 0 ? (
                    <div className="columnsCardChildren">
                        {node.children.map((child) => context.blocks.renderNodeAtRelativeDepth(child, baseDepth + 1))}
                    </div>
                ) : null}
            </div>
        </article>
    );
}

const capitalize = (value: string): string => (value ? value[0].toUpperCase() + value.slice(1) : value);

const ConnectedColumnsBoard = memo(function ConnectedColumnsBoardComponent({
    boardId,
    displayDepth,
}: {
    boardId: string;
    displayDepth: number;
}) {
    const runtime = useBlockEditorConnectedStructuralRuntime();
    const snapshot = useConnectedBlockSnapshot(runtime!.store, boardId);
    if (!runtime || !snapshot || snapshot.kind !== 'document') return null;
    const meta = snapshot.block.block.meta;
    if (meta.type !== 'columns') return null;
    const display = meta.display;
    return (
        <section
            className={['columnsBlock', display === 'cards' ? 'columnsBlockCards' : 'columnsBlockBlocks'].join(' ')}
            data-columns-board-id={boardId}
            data-columns-display={display}
            style={{'--block-depth': displayDepth} as CSSProperties}
        >
            <div className="columnsTitle">
                {runtime.renderEditable(
                    boardId,
                    {surfaceClassName: 'columnsTitleText'},
                    snapshot.block.depth - displayDepth,
                )}
            </div>
            <div className="columnsColumns" data-columns-board-id={boardId} data-columns-display={display}>
                {snapshot.childIds.map((columnId) =>
                    display === 'cards' ? (
                        <ConnectedColumnsCardModeColumn key={columnId} columnId={columnId} />
                    ) : (
                        <ConnectedColumnsBlockModeColumn
                            key={columnId}
                            columnId={columnId}
                            baseDepth={snapshot.block.depth + 1}
                        />
                    ),
                )}
            </div>
        </section>
    );
});

const ConnectedColumnsBlockModeColumn = memo(function ConnectedColumnsBlockModeColumnComponent({
    columnId,
    baseDepth,
}: {
    columnId: string;
    baseDepth: number;
}) {
    const runtime = useBlockEditorConnectedStructuralRuntime();
    const snapshot = useConnectedBlockSnapshot(runtime!.store, columnId);
    const drag = useBlockEditorDragSnapshot(runtime!.dragStore, columnId, false);
    if (!runtime || !snapshot || snapshot.kind !== 'document' || typeof drag === 'number') return null;
    return (
        <div
            ref={(element) => runtime.current().dragDrop.registerRow(columnId, element)}
            className={[
                'columnsColumn',
                'columnsColumnBlocks',
                drag.isDragging ? 'dragging' : '',
                drag.isDraggingRoot ? 'draggingRoot' : '',
                drag.dropTarget ? `drop${capitalize(drag.dropTarget.indicatorPlacement)}` : '',
            ].filter(Boolean).join(' ')}
            data-columns-column-id={columnId}
            data-columns-column-display="blocks"
        >
            {runtime.renderNode(columnId, baseDepth)}
        </div>
    );
});

const ConnectedColumnsCardModeColumn = memo(function ConnectedColumnsCardModeColumnComponent({
    columnId,
}: {
    columnId: string;
}) {
    const runtime = useBlockEditorConnectedStructuralRuntime();
    const snapshot = useConnectedBlockSnapshot(runtime!.store, columnId);
    const drag = useBlockEditorDragSnapshot(runtime!.dragStore, columnId, false);
    if (!runtime || !snapshot || snapshot.kind !== 'document' || typeof drag === 'number') return null;
    return (
        <section
            ref={(element) => runtime.current().dragDrop.registerRow(columnId, element)}
            className={[
                'columnsColumn',
                'columnsColumnCards',
                drag.isDragging ? 'dragging' : '',
                drag.isDraggingRoot ? 'draggingRoot' : '',
                drag.dropTarget ? `drop${capitalize(drag.dropTarget.indicatorPlacement)}` : '',
            ].filter(Boolean).join(' ')}
            data-columns-column-id={columnId}
            data-columns-column-display="cards"
        >
            <div className="columnsColumnHeader">
                <button
                    type="button"
                    className="columnsColumnHandle"
                    aria-label="Move column"
                    onPointerDown={(event) =>
                        runtime.current().dragDrop.startBlockDragFromHandle(columnId, event)
                    }
                >
                    ::
                </button>
                {runtime.renderEditable(columnId, {
                    surfaceClassName: 'columnsColumnTitle',
                    hideBlockAffordance: true,
                    registerBlockRow: false,
                }, snapshot.block.depth)}
            </div>
            <div className="columnsCards" data-columns-column-cards={columnId}>
                {snapshot.childIds.map((cardId) => (
                    <ConnectedColumnsCard key={cardId} cardId={cardId} />
                ))}
            </div>
        </section>
    );
});

const ConnectedColumnsCard = memo(function ConnectedColumnsCardComponent({cardId}: {cardId: string}) {
    const runtime = useBlockEditorConnectedStructuralRuntime();
    const snapshot = useConnectedBlockSnapshot(runtime!.store, cardId);
    const drag = useBlockEditorDragSnapshot(runtime!.dragStore, cardId, false);
    if (!runtime || !snapshot || snapshot.kind !== 'document' || typeof drag === 'number') return null;
    return (
        <article
            ref={(element) => runtime.current().dragDrop.registerRow(cardId, element)}
            className={[
                'columnsCard',
                snapshot.blockLevelDecoration?.selected ? 'blockSelected' : '',
                snapshot.blockLevelDecoration?.focus ? 'blockSelectionFocus' : '',
                drag.isDragging ? 'dragging' : '',
                drag.isDraggingRoot ? 'draggingRoot' : '',
            ].filter(Boolean).join(' ')}
            data-columns-card-id={cardId}
        >
            <button
                type="button"
                className="columnsCardHandle"
                aria-label="Move card"
                onPointerDown={(event) =>
                    runtime.current().dragDrop.startBlockDragFromHandle(cardId, event)
                }
            >
                ::
            </button>
            <div className="columnsCardBody">
                {runtime.renderEditable(cardId, {
                    surfaceClassName: 'columnsCardTitle',
                    hideBlockAffordance: true,
                    registerBlockRow: false,
                }, snapshot.block.depth)}
                {snapshot.childIds.length ? (
                    <div className="columnsCardChildren">
                        {snapshot.childIds.map((childId) =>
                            runtime.renderNode(childId, snapshot.block.depth + 1),
                        )}
                    </div>
                ) : null}
            </div>
        </article>
    );
});
