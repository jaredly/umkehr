import {describe, expect, it, vi} from 'vitest';

import {createBlockEditorDragStore} from './blockDragStore.js';

describe('block drag store', () => {
    it('reuses unaffected block snapshots as the drop target moves', () => {
        const store = createBlockEditorDragStore();
        const listener = vi.fn();
        const unsubscribe = store.subscribe(listener);
        const unaffected = store.getSnapshot('unaffected', false);
        const compatibility = store.getSnapshot('columns', true);
        const target = {
            command: {type: 'before' as const, targetBlockId: 'target'},
            indicatorBlockId: 'target',
            indicatorPlacement: 'before' as const,
            indicatorDepth: 0,
        };

        store.update(
            {
                draggingId: 'source',
                draggingSubtreeIds: new Set(['source']),
                dropTarget: target,
            },
            null,
        );

        expect(listener).toHaveBeenCalledTimes(1);
        expect(store.getSnapshot('unaffected', false)).toBe(unaffected);
        expect(store.getSnapshot('source', false)).toMatchObject({
            isDragging: true,
            isDraggingRoot: true,
        });
        expect(store.getSnapshot('target', false)).toMatchObject({dropTarget: target});
        expect(store.getSnapshot('columns', true)).not.toBe(compatibility);

        unsubscribe();
        store.update(
            {draggingId: null, draggingSubtreeIds: new Set(), dropTarget: null},
            null,
        );
        expect(listener).toHaveBeenCalledTimes(1);
    });
});
