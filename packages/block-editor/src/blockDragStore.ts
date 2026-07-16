import {useSyncExternalStore} from 'react';

import type {BlockReorderStatus, DropTarget} from './useBlockReorder.js';

export type BlockEditorBlockDragSnapshot = {
    isDragging: boolean;
    isDraggingRoot: boolean;
    dropTarget: DropTarget | null;
};

export type BlockEditorDragStore = {
    subscribe(listener: () => void): () => void;
    getSnapshot(blockId: string, compatibility: boolean): BlockEditorBlockDragSnapshot | number;
    update(status: BlockReorderStatus, cellDropTarget: DropTarget | null): void;
};

const EMPTY_DRAG_SNAPSHOT: BlockEditorBlockDragSnapshot = {
    isDragging: false,
    isDraggingRoot: false,
    dropTarget: null,
};

export const createBlockEditorDragStore = (): BlockEditorDragStore => {
    let status: BlockReorderStatus = {
        draggingId: null,
        draggingSubtreeIds: new Set(),
        dropTarget: null,
    };
    let cellDropTarget: DropTarget | null = null;
    let compatibilityVersion = 0;
    const listeners = new Set<() => void>();
    const snapshots = new Map<string, BlockEditorBlockDragSnapshot>();

    const blockSnapshot = (blockId: string): BlockEditorBlockDragSnapshot => {
        const dropTarget =
            status.dropTarget?.indicatorBlockId === blockId
                ? status.dropTarget
                : cellDropTarget?.indicatorBlockId === blockId
                  ? cellDropTarget
                  : null;
        const next: BlockEditorBlockDragSnapshot = {
            isDragging: status.draggingSubtreeIds.has(blockId),
            isDraggingRoot: status.draggingId === blockId,
            dropTarget,
        };
        const previous = snapshots.get(blockId);
        if (
            previous &&
            previous.isDragging === next.isDragging &&
            previous.isDraggingRoot === next.isDraggingRoot &&
            previous.dropTarget === next.dropTarget
        ) {
            return previous;
        }
        if (!next.isDragging && !next.isDraggingRoot && !next.dropTarget) {
            snapshots.delete(blockId);
            return EMPTY_DRAG_SNAPSHOT;
        }
        snapshots.set(blockId, next);
        return next;
    };

    return {
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        getSnapshot(blockId, compatibility) {
            return compatibility ? compatibilityVersion : blockSnapshot(blockId);
        },
        update(nextStatus, nextCellDropTarget) {
            if (
                status.draggingId === nextStatus.draggingId &&
                status.draggingSubtreeIds === nextStatus.draggingSubtreeIds &&
                status.dropTarget === nextStatus.dropTarget &&
                cellDropTarget === nextCellDropTarget
            ) {
                return;
            }
            status = nextStatus;
            cellDropTarget = nextCellDropTarget;
            compatibilityVersion += 1;
            for (const listener of listeners) listener();
        },
    };
};

export const useBlockEditorDragSnapshot = (
    store: BlockEditorDragStore,
    blockId: string,
    compatibility: boolean,
): BlockEditorBlockDragSnapshot | number =>
    useSyncExternalStore(
        store.subscribe,
        () => store.getSnapshot(blockId, compatibility),
        () => store.getSnapshot(blockId, compatibility),
    );
