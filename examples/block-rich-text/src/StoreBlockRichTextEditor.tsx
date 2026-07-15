import {useCallback} from 'react';

import type {EditorId} from './blockEditorRuntime';
import {BlockRichTextEditor} from './editorInternals';
import {useEditorStore, useEditorStoreApi, type EditorStoreState} from './editorStore';

export function StoreBlockRichTextEditor({editorId}: {editorId: EditorId}) {
    const store = useEditorStoreApi();
    const registry = useEditorStore((state) => state.registry);
    const replica = useEditorStore((state) => state.displayDemo[editorId]);
    const attachments = useEditorStore((state) => state.attachments);
    const resetSignal = useEditorStore((state) => state.historyResetSignal);
    const undoState = useEditorStore((state) => state.undoStates[editorId]);
    const undoStatus = useEditorStore((state) => state.undoStatus[editorId] ?? '');
    const rainbowLamportIds = useEditorStore((state) => state.rainbowLamportIds);
    const userId = useEditorStore((state) => state.userIds[editorId]);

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

    return (
        <BlockRichTextEditor
            replica={replica}
            attachments={attachments}
            registry={registry}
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
