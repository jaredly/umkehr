import '@umkehr/integration-tests/test-dom';

import {createElement, type PropsWithChildren} from 'react';
import {act, renderHook} from '@testing-library/react';
import {describe, expect, it} from 'vitest';
import {shallow} from 'zustand/shallow';

import {
    coreBlockEditorPlugins,
    createAnnotation,
    insertTextEverywhere,
    moveSelectionsHorizontally,
    setAnnotationBodyText,
    singleRetainedSelectionSet,
    useConnectedAnnotationRootSnapshot,
    useConnectedAnnotationSnapshot,
    useConnectedBlockSnapshot,
} from './editorInternals';
import {makeCommandContext} from './blockEditorRuntime';
import {
    createEditorStore,
    EditorStoreContext,
    useEditorStore,
    type EditorStore,
} from './editorStore';
import {createBlockEditorConnectedStore} from './StoreBlockRichTextEditor';

const insertText = (store: EditorStore, editorId: 'left' | 'right', text: string) =>
    store.getState().runCommand(editorId, (replica) =>
        insertTextEverywhere(
            replica.state,
            replica.selection,
            text,
            makeCommandContext(replica),
        ),
    );

const loadShortBlocks = async (store: EditorStore) => {
    await store.getState().replaceDocumentFromFixture('empty-short-grapheme-blocks');
};

const createSidebarAnnotation = (store: EditorStore) => {
    insertText(store, 'left', 'abcd');
    let bodyBlockId = '';
    store.getState().runCommand('left', (replica) => {
        const blockId = store.getState().documentViews.left.orderedRootIds[0];
        const result = createAnnotation(
            replica.state,
            {
                type: 'range',
                anchor: {blockId, offset: 1},
                focus: {blockId, offset: 3},
            },
            'sidebar',
            makeCommandContext(replica),
        );
        bodyBlockId = result.bodyBlockId ?? '';
        return {
            ...result,
            selection: singleRetainedSelectionSet(result.state, result.selection),
        };
    });
    const annotationId = store.getState().documentViews.left.annotations[0]?.id ?? '';
    if (!annotationId || !bodyBlockId) throw new Error('Expected sidebar annotation.');
    return {annotationId, bodyBlockId};
};

describe('editor store derived views', () => {
    it('aligns initial views and isolates a selection-only update', () => {
        const store = createEditorStore();
        const initial = store.getState();

        expect(initial.documentViews.left.state).toBe(initial.displayDemo.left.state);
        expect(initial.documentViews.right.state).toBe(initial.displayDemo.right.state);
        expect(initial.documentViews.left.registry).toBe(initial.registry);
        expect(initial.documentViews.right.registry).toBe(initial.registry);
        expect(initial.overlayViews.left.documentView).toBe(initial.documentViews.left);
        expect(initial.overlayViews.right.documentView).toBe(initial.documentViews.right);

        insertText(store, 'left', 'a');
        const beforeSelection = store.getState();
        const selectedBlockId = beforeSelection.documentViews.left.orderedRootIds[0];
        beforeSelection.runCommand('left', (replica) =>
            moveSelectionsHorizontally(replica.state, replica.selection, 'left'),
        );
        const afterSelection = store.getState();

        expect(afterSelection.documentViews.left).toBe(beforeSelection.documentViews.left);
        expect(afterSelection.documentViews.right).toBe(beforeSelection.documentViews.right);
        expect(afterSelection.overlayViews.left).not.toBe(beforeSelection.overlayViews.left);
        expect(afterSelection.overlayViews.right).toBe(beforeSelection.overlayViews.right);
        expect(afterSelection.overlayViews.left.documentView).toBe(
            afterSelection.documentViews.left,
        );
        expect(afterSelection.connectedRenderViews.left.root).toBe(
            beforeSelection.connectedRenderViews.left.root,
        );
        expect(afterSelection.connectedRenderViews.left.blocksById.get(selectedBlockId)).not.toBe(
            beforeSelection.connectedRenderViews.left.blocksById.get(selectedBlockId),
        );
        expect(afterSelection.connectedRenderViews.right).toBe(
            beforeSelection.connectedRenderViews.right,
        );
    });

    it('uses equality-aware composite selectors', () => {
        const store = createEditorStore();
        let renders = 0;
        const wrapper = ({children}: PropsWithChildren) =>
            createElement(EditorStoreContext.Provider, {value: store}, children);

        const view = renderHook(
            () => {
                renders += 1;
                return useEditorStore(
                    (state) => ({
                        documentView: state.documentViews.left,
                        registry: state.registry,
                    }),
                    shallow,
                );
            },
            {wrapper},
        );

        expect(renders).toBe(1);
        act(() => store.getState().setRainbowLamportIds(true));
        expect(renders).toBe(1);
        expect(view.result.current.documentView).toBe(store.getState().documentViews.left);
        view.unmount();
    });

    it('exposes stable connected snapshots through the external-store adapter', () => {
        const store = createEditorStore();
        insertText(store, 'left', 'a');
        const blockId = store.getState().documentViews.left.orderedRootIds[0];
        const adapter = createBlockEditorConnectedStore(store, 'left');
        let renders = 0;
        const view = renderHook(() => {
            renders += 1;
            return useConnectedBlockSnapshot(adapter, blockId);
        });

        expect(renders).toBe(1);
        const initial = view.result.current;
        act(() => store.getState().recordKeyPerfSample({
            editorId: 'left',
            label: 'adapter',
            ms: 1,
        }));
        expect(renders).toBe(1);
        expect(view.result.current).toBe(initial);

        act(() => {
            store.getState().runCommand('left', (replica) =>
                moveSelectionsHorizontally(replica.state, replica.selection, 'left'),
            );
        });
        expect(renders).toBe(2);
        expect(view.result.current).not.toBe(initial);
        view.unmount();
    });

    it('exposes isolated annotation snapshots through the external-store adapter', () => {
        const store = createEditorStore();
        const {annotationId, bodyBlockId} = createSidebarAnnotation(store);
        const adapter = createBlockEditorConnectedStore(store, 'left');
        const view = renderHook(() => ({
            root: useConnectedAnnotationRootSnapshot(adapter),
            annotation: useConnectedAnnotationSnapshot(adapter, annotationId),
            body: useConnectedBlockSnapshot(adapter, bodyBlockId),
        }));
        const initial = view.result.current;

        act(() => store.getState().recordKeyPerfSample({
            editorId: 'left',
            label: 'annotation-adapter',
            ms: 1,
        }));
        expect(view.result.current).toBe(initial);

        act(() => {
            store.getState().runCommand('left', (replica) => {
                const result = setAnnotationBodyText(
                    replica.state,
                    bodyBlockId,
                    'note',
                    makeCommandContext(replica),
                );
                return {
                    ...result,
                    selection: singleRetainedSelectionSet(result.state, result.selection),
                };
            });
        });

        expect(view.result.current.root).toBe(initial.root);
        expect(view.result.current.annotation).toBe(initial.annotation);
        expect(view.result.current.body).not.toBe(initial.body);
        expect(view.result.current.body?.kind).toBe('annotation-body');
        view.unmount();
    });

    it('reuses unchanged entries for an online mirrored text edit', async () => {
        const store = createEditorStore();
        await loadShortBlocks(store);
        const before = store.getState();
        const [editedBlockId, unchangedBlockId, unaffectedBlockId] =
            before.documentViews.left.orderedRootIds;

        insertText(store, 'left', 'z');
        const after = store.getState();

        expect(after.documentViews.left.state).toBe(after.displayDemo.left.state);
        expect(after.documentViews.right.state).toBe(after.displayDemo.right.state);
        expect(after.documentViews.left.blocksById.get(editedBlockId)).not.toBe(
            before.documentViews.left.blocksById.get(editedBlockId),
        );
        expect(after.documentViews.right.blocksById.get(editedBlockId)).not.toBe(
            before.documentViews.right.blocksById.get(editedBlockId),
        );
        expect(after.documentViews.left.blocksById.get(unchangedBlockId)).toBe(
            before.documentViews.left.blocksById.get(unchangedBlockId),
        );
        expect(after.documentViews.right.blocksById.get(unchangedBlockId)).toBe(
            before.documentViews.right.blocksById.get(unchangedBlockId),
        );
        expect(after.documentViews.left.orderedRootIds).toBe(
            before.documentViews.left.orderedRootIds,
        );
        expect(after.documentViews.right.orderedRootIds).toBe(
            before.documentViews.right.orderedRootIds,
        );
        expect(after.connectedRenderViews.left.root).toBe(before.connectedRenderViews.left.root);
        expect(after.connectedRenderViews.right.root).toBe(before.connectedRenderViews.right.root);
        expect(after.connectedRenderViews.left.blocksById.get(editedBlockId)).not.toBe(
            before.connectedRenderViews.left.blocksById.get(editedBlockId),
        );
        expect(after.connectedRenderViews.right.blocksById.get(editedBlockId)).not.toBe(
            before.connectedRenderViews.right.blocksById.get(editedBlockId),
        );
        expect(after.connectedRenderViews.left.blocksById.get(unaffectedBlockId)).toBe(
            before.connectedRenderViews.left.blocksById.get(unaffectedBlockId),
        );
        expect(after.connectedRenderViews.right.blocksById.get(unaffectedBlockId)).toBe(
            before.connectedRenderViews.right.blocksById.get(unaffectedBlockId),
        );
    });

    it('isolates an offline peer and aligns its view after queue flush', async () => {
        const store = createEditorStore();
        await loadShortBlocks(store);
        store.getState().toggleEditorOnline('right');
        const beforeEdit = store.getState();

        insertText(store, 'left', 'q');
        const afterEdit = store.getState();

        expect(afterEdit.documentViews.right).toBe(beforeEdit.documentViews.right);
        expect(afterEdit.overlayViews.right).toBe(beforeEdit.overlayViews.right);
        expect(afterEdit.displayDemo.left.queue).toHaveLength(1);

        afterEdit.toggleEditorOnline('right');
        const afterFlush = store.getState();
        expect(afterFlush.documentViews.right).not.toBe(afterEdit.documentViews.right);
        expect(afterFlush.documentViews.right.state).toBe(afterFlush.displayDemo.right.state);
        expect(afterFlush.displayDemo.left.queue).toHaveLength(0);
    });

    it('preserves derived views across unrelated store updates', () => {
        const store = createEditorStore();
        const before = store.getState();

        before.updateUserId('left', 'updated-user');
        store.getState().recordKeyPerfSample({
            editorId: 'left',
            label: 'test',
            ms: 1,
        });
        const after = store.getState();

        expect(after.documentViews.left).toBe(before.documentViews.left);
        expect(after.documentViews.right).toBe(before.documentViews.right);
        expect(after.connectedRenderViews.left).toBe(before.connectedRenderViews.left);
        expect(after.connectedRenderViews.right).toBe(before.connectedRenderViews.right);
        expect(after.overlayViews.left).toBe(before.overlayViews.left);
        expect(after.overlayViews.right).toBe(before.overlayViews.right);
    });

    it('uses a stable custom plugin registry as document view provenance', () => {
        const store = createEditorStore({plugins: coreBlockEditorPlugins});
        const state = store.getState();

        expect(state.registry.plugins).toEqual(coreBlockEditorPlugins);
        expect(state.documentViews.left.registry).toBe(state.registry);
        expect(state.documentViews.right.registry).toBe(state.registry);
    });

    it('rebuilds only the affected live overlay for focus and pending marks', () => {
        const store = createEditorStore();
        const before = store.getState();

        before.updateLiveOverlayInputs('left', (current) => ({...current, hasFocus: true}));
        const focused = store.getState();

        expect(focused.documentViews).toBe(before.documentViews);
        expect(focused.overlayViews.left).not.toBe(before.overlayViews.left);
        expect(focused.overlayViews.right).toBe(before.overlayViews.right);
        expect(focused.liveOverlayInputs.right).toBe(before.liveOverlayInputs.right);

        focused.updateLiveOverlayInputs('left', (current) => ({
            ...current,
            pendingInlineMarks: {bold: true},
        }));
        const marked = store.getState();
        expect(marked.documentViews.left).toBe(before.documentViews.left);
        expect(marked.liveOverlayInputs.left.pendingInlineMarks).toEqual({bold: true});
    });

    it('preserves unrelated per-block UI identities and normalizes slide state', () => {
        const store = createEditorStore();
        const before = store.getState();

        before.setPollMode('left', 'poll-a', 'edit');
        const poll = store.getState();
        expect(poll.perBlockUi.right).toBe(before.perBlockUi.right);
        expect(poll.perBlockUi.left.pollModesByBlockId['poll-a']).toBe('edit');
        expect(poll.documentViews).toBe(before.documentViews);
        expect(poll.overlayViews).toBe(before.overlayViews);

        poll.updateSlideDeckUi('left', 'missing-deck', (current) => ({
            ...current,
            mode: 'presentation',
            currentSlideId: 'missing-slide',
        }));
        const slide = store.getState();
        expect(slide.perBlockUi.left.slideDeckUiByBlockId['missing-deck']).toEqual({
            mode: 'presentation',
            currentSlideId: null,
            fullScreen: false,
        });
        expect(slide.perBlockUi.left.pollModesByBlockId).toBe(
            poll.perBlockUi.left.pollModesByBlockId,
        );

        slide.setOrphanSlideMode('left', 'slide-a', 'edit');
        const orphan = store.getState();
        expect(orphan.perBlockUi.left.slideDeckUiByBlockId).toBe(
            slide.perBlockUi.left.slideDeckUiByBlockId,
        );
        expect(orphan.perBlockUi.left.orphanSlideModesByBlockId['slide-a']).toBe('edit');
    });

    it('resets transient connected UI without rebuilding document views', () => {
        const store = createEditorStore();
        store.getState().updateLiveOverlayInputs('left', (current) => ({
            ...current,
            hasFocus: true,
            isExtendingSelection: true,
            pendingInlineMarks: {italic: true},
        }));
        store.getState().setPollMode('left', 'poll-a', 'edit');
        const beforeReset = store.getState();

        beforeReset.resetEditorUi('left');
        const afterReset = store.getState();

        expect(afterReset.documentViews).toBe(beforeReset.documentViews);
        expect(afterReset.liveOverlayInputs.left).toMatchObject({
            dragSelection: null,
            activeAnnotationBodySelection: null,
            hasFocus: false,
            isExtendingSelection: false,
            pendingInlineMarks: {},
        });
        expect(afterReset.perBlockUi.left.pollModesByBlockId).toEqual({});
        expect(afterReset.perBlockUi.right).toBe(beforeReset.perBlockUi.right);
    });
});
