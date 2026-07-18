import {createContext, useContext, type ReactElement} from 'react';

import type {BlockEditorDragStore} from './blockDragStore.js';
import type {BlockEditorConnectedStore} from './connectedEditorView.js';
import type {
    BlockEditorBlockRenderContext,
    BlockEditorEditableBlockOptions,
} from './plugins/types.js';
import type {DefaultBlockEditorMeta} from './defaultBlockEditorMeta.js';

export type BlockEditorConnectedStructuralRuntime = {
    store: BlockEditorConnectedStore;
    dragStore: BlockEditorDragStore;
    current(): BlockEditorBlockRenderContext<DefaultBlockEditorMeta>;
    renderNode(blockId: string, baseDepth?: number): ReactElement;
    renderEditable(
        blockId: string,
        options?: BlockEditorEditableBlockOptions,
        baseDepth?: number,
    ): ReactElement;
};

export const BlockEditorConnectedStructuralRuntimeContext =
    createContext<BlockEditorConnectedStructuralRuntime | null>(null);

export const useBlockEditorConnectedStructuralRuntime = () =>
    useContext(BlockEditorConnectedStructuralRuntimeContext);
