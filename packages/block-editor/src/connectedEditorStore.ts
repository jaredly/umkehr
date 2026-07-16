import {useSyncExternalStore} from 'react';

import type {
    BlockEditorBlockSnapshot,
    BlockEditorConnectedStore,
    BlockEditorRootSnapshot,
} from './connectedEditorView.js';

export const useConnectedRootSnapshot = (
    store: BlockEditorConnectedStore,
): BlockEditorRootSnapshot =>
    useSyncExternalStore(store.subscribe, store.getRootSnapshot, store.getRootSnapshot);

export const useConnectedBlockSnapshot = (
    store: BlockEditorConnectedStore,
    blockId: string,
): BlockEditorBlockSnapshot | null =>
    useSyncExternalStore(
        store.subscribe,
        () => store.getBlockSnapshot(blockId),
        () => store.getBlockSnapshot(blockId),
    );
