import {useCallback, useMemo} from 'react';

import type {EditorId} from './blockEditorRuntime';
import {
    BlockRichTextEditor,
    type BlockEditorConnectedStore,
    type BlockEditorHostActions,
    type BlockEditorHostRuntime,
} from './editorInternals';
import {
    useEditorStore,
    useEditorStoreApi,
    type EditorStore,
    type EditorStoreState,
} from './editorStore';

export const createBlockEditorConnectedStore = (
    store: EditorStore,
    editorId: EditorId,
): BlockEditorConnectedStore => ({
    subscribe: (listener) => store.subscribe(listener),
    getRootSnapshot: () => store.getState().connectedRenderViews[editorId].root,
    getBlockSnapshot: (blockId) =>
        store.getState().connectedRenderViews[editorId].blocksById.get(blockId) ?? null,
    getAnnotationRootSnapshot: () =>
        store.getState().connectedRenderViews[editorId].annotationRoot,
    getAnnotationSnapshot: (annotationId) =>
        store.getState().connectedRenderViews[editorId].annotationsById.get(annotationId) ?? null,
});

export function StoreBlockRichTextEditor({editorId}: {editorId: EditorId}) {
    const store = useEditorStoreApi();
    const registry = useEditorStore((state) => state.registry);
    const replica = useEditorStore((state) => state.displayDemo[editorId]);
    const documentView = useEditorStore((state) => state.documentViews[editorId]);
    const overlayView = useEditorStore((state) => state.overlayViews[editorId]);
    const liveOverlayInputs = useEditorStore((state) => state.liveOverlayInputs[editorId]);
    const perBlockUi = useEditorStore((state) => state.perBlockUi[editorId]);
    const attachments = useEditorStore((state) => state.attachments);
    const resetSignal = useEditorStore((state) => state.historyResetSignal);
    const undoState = useEditorStore((state) => state.undoStates[editorId]);
    const undoStatus = useEditorStore((state) => state.undoStatus[editorId] ?? '');
    const rainbowLamportIds = useEditorStore((state) => state.rainbowLamportIds);
    const userId = useEditorStore((state) => state.userIds[editorId]);
    const connectedStore = useMemo(
        () => createBlockEditorConnectedStore(store, editorId),
        [editorId, store],
    );

    const updateUserId = useCallback(
        (value: string) => store.getState().updateUserId(editorId, value),
        [editorId, store],
    );
    const runCommand = useCallback(
        (command: Parameters<EditorStoreState['runCommand']>[1]) =>
            store.getState().runCommand(editorId, command),
        [editorId, store],
    );
    const runUndo = useCallback(
        () => store.getState().runUndoCommand(editorId, 'undo'),
        [editorId, store],
    );
    const runRedo = useCallback(
        () => store.getState().runUndoCommand(editorId, 'redo'),
        [editorId, store],
    );
    const toggleOnline = useCallback(
        () => store.getState().toggleEditorOnline(editorId),
        [editorId, store],
    );
    const createImageAttachment = useCallback(
        (file: File) => store.getState().createImageAttachment(file),
        [store],
    );
    const mergeSerializedAttachments = useCallback(
        (serialized: Parameters<EditorStoreState['mergeSerializedAttachments']>[0]) =>
            store.getState().mergeSerializedAttachments(serialized),
        [store],
    );
    const recordKeystroke = useCallback(
        (
            blockId: string,
            event: Parameters<EditorStoreState['recordKeystroke']>[2],
        ) => store.getState().recordKeystroke(editorId, blockId, event),
        [editorId, store],
    );
    const recordKeyPerfSample = useCallback(
        (sample: Parameters<EditorStoreState['recordKeyPerfSample']>[0]) =>
            store.getState().recordKeyPerfSample({...sample, editorId}),
        [editorId, store],
    );
    const updateLiveOverlayInputs = useCallback<BlockEditorHostActions['updateLiveOverlayInputs']>(
        (update) => store.getState().updateLiveOverlayInputs(editorId, update),
        [editorId, store],
    );
    const updatePollModesByBlockId = useCallback<BlockEditorHostActions['updatePollModesByBlockId']>(
        (update) => store.getState().updatePollModesByBlockId(editorId, update),
        [editorId, store],
    );
    const updateSlideDeckUiByBlockId = useCallback<
        BlockEditorHostActions['updateSlideDeckUiByBlockId']
    >(
        (update) => store.getState().updateSlideDeckUiByBlockId(editorId, update),
        [editorId, store],
    );
    const updateOrphanSlideModesByBlockId = useCallback<
        BlockEditorHostActions['updateOrphanSlideModesByBlockId']
    >(
        (update) => store.getState().updateOrphanSlideModesByBlockId(editorId, update),
        [editorId, store],
    );
    const resetEditorUi = useCallback(
        () => store.getState().resetEditorUi(editorId),
        [editorId, store],
    );
    const hostActions = useMemo<BlockEditorHostActions>(() => ({
        updateLiveOverlayInputs,
        updatePollModesByBlockId,
        updateSlideDeckUiByBlockId,
        updateOrphanSlideModesByBlockId,
        resetEditorUi,
    }), [
        resetEditorUi,
        updateLiveOverlayInputs,
        updateOrphanSlideModesByBlockId,
        updatePollModesByBlockId,
        updateSlideDeckUiByBlockId,
    ]);
    const hostRuntime = useMemo<BlockEditorHostRuntime>(() => ({
        documentView,
        overlayView,
        liveOverlayInputs,
        perBlockUi,
        actions: hostActions,
        connectedStore,
    }), [connectedStore, documentView, hostActions, liveOverlayInputs, overlayView, perBlockUi]);

    return (
        <BlockRichTextEditor
            replica={replica}
            attachments={attachments}
            registry={registry}
            hostRuntime={hostRuntime}
            resetSignal={resetSignal}
            undoState={undoState}
            undoStatus={undoStatus}
            rainbowLamportIds={rainbowLamportIds}
            userId={userId}
            onUserIdChange={updateUserId}
            onCommand={runCommand}
            onUndo={runUndo}
            onRedo={runRedo}
            onToggleOnline={toggleOnline}
            onCreateImageAttachment={createImageAttachment}
            onMergeSerializedAttachments={mergeSerializedAttachments}
            onKeystroke={recordKeystroke}
            onKeyPerfSample={recordKeyPerfSample}
        />
    );
}
