import '@umkehr/integration-tests/test-dom';

import {createElement, type PropsWithChildren} from 'react';
import {act, renderHook} from '@testing-library/react';
import {describe, expect, it} from 'vitest';
import {shallow} from 'zustand/shallow';

import {
    coreBlockEditorPlugins,
    insertTextEverywhere,
    moveSelectionsHorizontally,
} from './editorInternals';
import {makeCommandContext} from './blockEditorRuntime';
import {
    createEditorStore,
    EditorStoreContext,
    useEditorStore,
    type EditorStore,
} from './editorStore';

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

describe('editor store derived views', () => {
    it('aligns initial views and isolates a selection-only update', () => {
        const store = createEditorStore();
        const initial = store.getState();

        expect(initial.documentViews.left.state).toBe(initial.displayDemo.left.state);
        expect(initial.documentViews.right.state).toBe(initial.displayDemo.right.state);
        expect(initial.documentViews.left.registry).toBe(initial.registry);
        expect(initial.documentViews.right.registry).toBe(initial.registry);
        expect(initial.baselineOverlayViews.left.documentView).toBe(initial.documentViews.left);
        expect(initial.baselineOverlayViews.right.documentView).toBe(initial.documentViews.right);

        insertText(store, 'left', 'a');
        const beforeSelection = store.getState();
        beforeSelection.runCommand('left', (replica) =>
            moveSelectionsHorizontally(replica.state, replica.selection, 'left'),
        );
        const afterSelection = store.getState();

        expect(afterSelection.documentViews.left).toBe(beforeSelection.documentViews.left);
        expect(afterSelection.documentViews.right).toBe(beforeSelection.documentViews.right);
        expect(afterSelection.baselineOverlayViews.left).not.toBe(
            beforeSelection.baselineOverlayViews.left,
        );
        expect(afterSelection.baselineOverlayViews.right).toBe(
            beforeSelection.baselineOverlayViews.right,
        );
        expect(afterSelection.baselineOverlayViews.left.documentView).toBe(
            afterSelection.documentViews.left,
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

    it('reuses unchanged entries for an online mirrored text edit', async () => {
        const store = createEditorStore();
        await loadShortBlocks(store);
        const before = store.getState();
        const [editedBlockId, unchangedBlockId] = before.documentViews.left.orderedRootIds;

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
    });

    it('isolates an offline peer and aligns its view after queue flush', async () => {
        const store = createEditorStore();
        await loadShortBlocks(store);
        store.getState().toggleEditorOnline('right');
        const beforeEdit = store.getState();

        insertText(store, 'left', 'q');
        const afterEdit = store.getState();

        expect(afterEdit.documentViews.right).toBe(beforeEdit.documentViews.right);
        expect(afterEdit.baselineOverlayViews.right).toBe(
            beforeEdit.baselineOverlayViews.right,
        );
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
        store.getState().setRainbowLamportIds(true);
        store.getState().recordKeyPerfSample({
            editorId: 'left',
            label: 'test',
            ms: 1,
        });
        const after = store.getState();

        expect(after.documentViews.left).toBe(before.documentViews.left);
        expect(after.documentViews.right).toBe(before.documentViews.right);
        expect(after.baselineOverlayViews.left).toBe(before.baselineOverlayViews.left);
        expect(after.baselineOverlayViews.right).toBe(before.baselineOverlayViews.right);
    });

    it('uses a stable custom plugin registry as document view provenance', () => {
        const store = createEditorStore({plugins: coreBlockEditorPlugins});
        const state = store.getState();

        expect(state.registry.plugins).toEqual(coreBlockEditorPlugins);
        expect(state.documentViews.left.registry).toBe(state.registry);
        expect(state.documentViews.right.registry).toBe(state.registry);
    });
});
