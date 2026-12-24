import {useSyncExternalStore} from 'react';

import type {
    BlockEditorAnnotationRootSnapshot,
    BlockEditorAnnotationSnapshot,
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

export const useConnectedAnnotationRootSnapshot = (
    store: BlockEditorConnectedStore,
): BlockEditorAnnotationRootSnapshot =>
    useSyncExternalStore(
        store.subscribe,
        store.getAnnotationRootSnapshot,
        store.getAnnotationRootSnapshot,
    );

export const useConnectedAnnotationSnapshot = (
    store: BlockEditorConnectedStore,
    annotationId: string,
): BlockEditorAnnotationSnapshot | null =>
    useSyncExternalStore(
        store.subscribe,
        () => store.getAnnotationSnapshot(annotationId),
        () => store.getAnnotationSnapshot(annotationId),
    );
