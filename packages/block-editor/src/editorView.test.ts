import {describe, expect, it} from 'vitest';

import {
    cachedState,
    initialStateWithMeta,
    lamportToString,
    rootBlockIds,
    type CachedState,
} from '@umkehr/block-crdt';

import {createAnnotation, setAnnotationBodyText} from './annotations.js';
import {insertText, splitBlock, type CommandContext} from './blockCommands.js';
import {paragraphMeta} from './blockMeta.js';
import {defaultBlockEditorPlugins} from './defaultBlockEditorPlugins.js';
import {
    buildBlockDocumentView,
    buildEditorOverlayView,
    type BlockDocumentView,
    type EditorOverlayView,
} from './editorView.js';
import {caret, type EditorSelection} from './selectionModel.js';
import {
    singleRetainedSelectionSet,
    type RetainedSelectionSet,
} from './selectionSet.js';
import {createBlockEditorRegistry} from './plugins/registry.js';

const commandContext = (actor = 'viewtest'): CommandContext => {
    let count = 1;
    return {
        actor,
        nextTs: () => lamportToString([count++, actor]),
    };
};

const range = (blockId: string, startOffset: number, endOffset: number): EditorSelection => ({
    type: 'range',
    anchor: {blockId, offset: startOffset},
    focus: {blockId, offset: endOffset},
});

const registry = createBlockEditorRegistry(defaultBlockEditorPlugins);

const createTwoBlockFixture = () => {
    const context = commandContext();
    let state = cachedState(initialStateWithMeta('viewdoc', paragraphMeta('0:viewdoc')));
    const firstBlockId = rootBlockIds(state)[0];
    let result = insertText(state, caret(firstBlockId, 0), 'alpha', context);
    result = splitBlock(result.state, caret(firstBlockId, 5), context);
    const secondBlockId = rootBlockIds(result.state)[1];
    result = insertText(result.state, caret(secondBlockId, 0), 'beta', context);
    state = result.state;
    return {state, firstBlockId, secondBlockId, context};
};

const documentView = (
    state: CachedState,
    previousView?: BlockDocumentView | null,
): BlockDocumentView => buildBlockDocumentView({state, registry, previousView});

const overlayView = (
    view: BlockDocumentView,
    selection: RetainedSelectionSet,
    previousView?: EditorOverlayView | null,
): EditorOverlayView =>
    buildEditorOverlayView({
        documentView: view,
        selection,
        previousView,
        dragSelection: null,
        activeAnnotationBodySelection: null,
        floatingDestinationEnabled: false,
        pendingInlineMarks: {},
        activeInlineMarkTypes: [],
        hasFocus: false,
        isExtendingSelection: false,
    });

const selectionSet = (
    state: CachedState,
    primary: EditorSelection,
    secondary: EditorSelection,
): RetainedSelectionSet => ({
    primaryId: 'primary',
    entries: [
        singleRetainedSelectionSet(state, primary, 'primary').entries[0],
        singleRetainedSelectionSet(state, secondary, 'secondary').entries[0],
    ],
});

describe('editor view builders', () => {
    it('reuses the document view across selection-only updates', () => {
        const {state, firstBlockId, secondBlockId} = createTwoBlockFixture();
        const firstDocumentView = documentView(state);
        const firstSelection = selectionSet(
            state,
            caret(firstBlockId, 0),
            caret(secondBlockId, 1),
        );
        const firstOverlayView = overlayView(firstDocumentView, firstSelection);

        const secondDocumentView = documentView(state, firstDocumentView);
        const secondSelection = selectionSet(
            state,
            caret(firstBlockId, 1),
            caret(secondBlockId, 1),
        );
        const secondOverlayView = overlayView(
            secondDocumentView,
            secondSelection,
            firstOverlayView,
        );

        expect(secondDocumentView).toBe(firstDocumentView);
        expect(secondOverlayView).not.toBe(firstOverlayView);
        expect(secondOverlayView.resolvedSelectionSet.entries[1]).toBe(
            firstOverlayView.resolvedSelectionSet.entries[1],
        );
        expect(firstOverlayView.decorationsByBlock.get(secondBlockId)).toBeDefined();
        expect(secondOverlayView.decorationsByBlock.get(secondBlockId)).toBe(
            firstOverlayView.decorationsByBlock.get(secondBlockId),
        );
        expect(firstOverlayView.decorationsByBlock.get(firstBlockId)).toBeDefined();
        expect(secondOverlayView.decorationsByBlock.get(firstBlockId)).toBeDefined();
        expect(secondOverlayView.decorationsByBlock.get(firstBlockId)).not.toBe(
            firstOverlayView.decorationsByBlock.get(firstBlockId),
        );
    });

    it('reuses an equivalent overlay built from recreated retained selection input', () => {
        const {state, firstBlockId, secondBlockId} = createTwoBlockFixture();
        const view = documentView(state);
        const first = overlayView(
            view,
            selectionSet(state, caret(firstBlockId, 2), caret(secondBlockId, 1)),
        );
        const second = overlayView(
            view,
            selectionSet(state, caret(firstBlockId, 2), caret(secondBlockId, 1)),
            first,
        );

        expect(second).toBe(first);
        expect(second.retainedResolvedSelectionSet).toBe(first.retainedResolvedSelectionSet);
        expect(second.decorationsByBlock).toBe(first.decorationsByBlock);
    });

    it('reuses unchanged block and topology entries after a text edit', () => {
        const {state, firstBlockId, secondBlockId, context} = createTwoBlockFixture();
        const first = documentView(state);
        const edited = insertText(state, caret(firstBlockId, 1), 'X', context);
        const second = documentView(edited.state, first);

        expect(second).not.toBe(first);
        expect(second.blocksById.get(firstBlockId)).not.toBe(first.blocksById.get(firstBlockId));
        expect(second.blocksById.get(secondBlockId)).toBe(first.blocksById.get(secondBlockId));
        expect(second.orderedRootIds).toBe(first.orderedRootIds);
        expect(second.childIdsByBlockId).toBe(first.childIdsByBlockId);
        expect(second.charIdsByBlock.get(firstBlockId)).not.toBe(first.charIdsByBlock.get(firstBlockId));
        expect(second.charIdsByBlock.get(secondBlockId)).toBe(first.charIdsByBlock.get(secondBlockId));
    });

    it('isolates annotation body edits from unrelated annotations and document blocks', () => {
        const {state, firstBlockId, secondBlockId, context} = createTwoBlockFixture();
        const firstAnnotation = createAnnotation(
            state,
            range(firstBlockId, 0, 2),
            'sidebar',
            context,
        );
        const secondAnnotation = createAnnotation(
            firstAnnotation.state,
            range(firstBlockId, 3, 5),
            'sidebar',
            context,
        );
        if (
            !firstAnnotation.annotationId ||
            !firstAnnotation.bodyBlockId ||
            !secondAnnotation.annotationId
        ) {
            throw new Error('Expected annotation ids and body blocks.');
        }
        const firstAnnotationId = lamportToString(firstAnnotation.annotationId);
        const secondAnnotationId = lamportToString(secondAnnotation.annotationId);
        const before = documentView(secondAnnotation.state);
        const edited = setAnnotationBodyText(
            secondAnnotation.state,
            firstAnnotation.bodyBlockId,
            'note',
            context,
        );
        const after = documentView(edited.state, before);

        expect(after.annotationsById.get(firstAnnotationId)).not.toBe(
            before.annotationsById.get(firstAnnotationId),
        );
        expect(after.annotationsById.get(secondAnnotationId)).toBe(
            before.annotationsById.get(secondAnnotationId),
        );
        expect(after.blocksById.get(firstBlockId)).toBe(before.blocksById.get(firstBlockId));
        expect(after.blocksById.get(secondBlockId)).toBe(before.blocksById.get(secondBlockId));
        expect(after.orderedRootIds).toBe(before.orderedRootIds);
        expect(after.childIdsByBlockId).toBe(before.childIdsByBlockId);
    });

    it('changes affected root topology while reusing unrelated child id arrays', () => {
        const {state, firstBlockId, secondBlockId, context} = createTwoBlockFixture();
        const before = documentView(state);
        const split = splitBlock(state, caret(secondBlockId, 4), context);
        const after = documentView(split.state, before);
        const thirdBlockId = rootBlockIds(split.state)[2];

        expect(after.orderedRootIds).not.toBe(before.orderedRootIds);
        expect(after.orderedRootIds).toEqual([firstBlockId, secondBlockId, thirdBlockId]);
        expect(after.childIdsByBlockId.get(firstBlockId)).toBe(
            before.childIdsByBlockId.get(firstBlockId),
        );
        expect(after.childIdsByBlockId.get(secondBlockId)).toBe(
            before.childIdsByBlockId.get(secondBlockId),
        );
    });
});
