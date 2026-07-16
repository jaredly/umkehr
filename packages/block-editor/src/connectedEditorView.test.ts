import {describe, expect, it} from 'vitest';
import {
    cachedState,
    initialStateWithMeta,
    lamportToString,
    rootBlockIds,
} from '@umkehr/block-crdt';

import {createAnnotation, setAnnotationBodyText} from './annotations.js';
import {insertText, splitBlock, type CommandContext} from './blockCommands.js';
import {paragraphMeta} from './blockMeta.js';
import {defaultBlockEditorPlugins} from './defaultBlockEditorPlugins.js';
import {
    buildBlockEditorConnectedView,
    type BlockEditorConnectedView,
} from './connectedEditorView.js';
import {
    buildBlockDocumentView,
    buildEditorOverlayView,
    type BlockDocumentView,
    type EditorOverlayView,
} from './editorView.js';
import {createBlockEditorRegistry} from './plugins/registry.js';
import {caret, type EditorSelection} from './selectionModel.js';
import {singleRetainedSelectionSet} from './selectionSet.js';

const registry = createBlockEditorRegistry(defaultBlockEditorPlugins);

const commandContext = (): CommandContext => {
    let count = 1;
    return {actor: 'connected', nextTs: () => lamportToString([count++, 'connected'])};
};

const fixture = () => {
    const context = commandContext();
    let state = cachedState(initialStateWithMeta('connectedview', paragraphMeta('0:connected')));
    const firstBlockId = rootBlockIds(state)[0];
    let result = insertText(state, caret(firstBlockId, 0), 'alpha', context);
    result = splitBlock(result.state, caret(firstBlockId, 5), context);
    const secondBlockId = rootBlockIds(result.state)[1];
    result = insertText(result.state, caret(secondBlockId, 0), 'beta', context);
    state = result.state;
    return {state, firstBlockId, secondBlockId, context};
};

const documentView = (
    state: ReturnType<typeof fixture>['state'],
    previousView?: BlockDocumentView,
) => buildBlockDocumentView({state, registry, previousView});

const overlayView = (
    view: BlockDocumentView,
    selection: EditorSelection,
    previousView?: EditorOverlayView,
) =>
    buildEditorOverlayView({
        documentView: view,
        selection: singleRetainedSelectionSet(view.state, selection),
        previousView,
        dragSelection: null,
        activeAnnotationBodySelection: null,
        floatingDestinationEnabled: false,
        pendingInlineMarks: {},
        activeInlineMarkTypes: [],
        hasFocus: true,
        isExtendingSelection: false,
    });

const connectedView = (
    document: BlockDocumentView,
    overlay: EditorOverlayView,
    previousView?: BlockEditorConnectedView,
) =>
    buildBlockEditorConnectedView({
        documentView: document,
        overlayView: overlay,
        attachments: new Map(),
        perBlockUi: {
            pollModesByBlockId: {},
            slideDeckUiByBlockId: {},
            orphanSlideModesByBlockId: {},
        },
        previousView,
    });

describe('connected editor view', () => {
    it('changes only the selected row when a caret moves within one block', () => {
        const {state, firstBlockId, secondBlockId} = fixture();
        const document = documentView(state);
        const firstOverlay = overlayView(document, caret(firstBlockId, 0));
        const first = connectedView(document, firstOverlay);
        const secondOverlay = overlayView(document, caret(firstBlockId, 1), firstOverlay);
        const second = connectedView(document, secondOverlay, first);

        expect(second.root).toBe(first.root);
        expect(second.blocksById.get(firstBlockId)).not.toBe(first.blocksById.get(firstBlockId));
        expect(second.blocksById.get(secondBlockId)).toBe(first.blocksById.get(secondBlockId));
    });

    it('changes the old and new rows when a caret moves between blocks', () => {
        const {state, firstBlockId, secondBlockId} = fixture();
        const document = documentView(state);
        const firstOverlay = overlayView(document, caret(firstBlockId, 1));
        const first = connectedView(document, firstOverlay);
        const secondOverlay = overlayView(document, caret(secondBlockId, 1), firstOverlay);
        const second = connectedView(document, secondOverlay, first);

        expect(second.blocksById.get(firstBlockId)).not.toBe(first.blocksById.get(firstBlockId));
        expect(second.blocksById.get(secondBlockId)).not.toBe(first.blocksById.get(secondBlockId));
    });

    it('reuses root placement and invalidates the edited row plus its navigation neighbor', () => {
        const {state, firstBlockId, secondBlockId, context} = fixture();
        const beforeDocument = documentView(state);
        const beforeOverlay = overlayView(beforeDocument, caret(firstBlockId, 1));
        const before = connectedView(beforeDocument, beforeOverlay);
        const edited = insertText(state, caret(firstBlockId, 1), 'X', context);
        const afterDocument = documentView(edited.state, beforeDocument);
        const afterOverlay = overlayView(afterDocument, caret(firstBlockId, 2), beforeOverlay);
        const after = connectedView(afterDocument, afterOverlay, before);

        expect(after.root).toBe(before.root);
        expect(after.blocksById.get(firstBlockId)).not.toBe(before.blocksById.get(firstBlockId));
        expect(after.blocksById.get(secondBlockId)).not.toBe(before.blocksById.get(secondBlockId));
        expect(after.blocksById.get(secondBlockId)?.previousEditableBlockLength).toBe(6);
    });

    it('changes only rows that reference edited inline annotation data', () => {
        const {state, firstBlockId, secondBlockId, context} = fixture();
        const annotation = createAnnotation(
            state,
            {
                type: 'range',
                anchor: {blockId: firstBlockId, offset: 0},
                focus: {blockId: firstBlockId, offset: 2},
            },
            'popover',
            context,
        );
        if (!annotation.bodyBlockId) throw new Error('Expected annotation body block.');
        const beforeDocument = documentView(annotation.state);
        const beforeOverlay = overlayView(beforeDocument, caret(firstBlockId, 0));
        const before = connectedView(beforeDocument, beforeOverlay);
        const edited = setAnnotationBodyText(
            annotation.state,
            annotation.bodyBlockId,
            'updated popover',
            context,
        );
        const afterDocument = documentView(edited.state, beforeDocument);
        const afterOverlay = overlayView(afterDocument, caret(firstBlockId, 0), beforeOverlay);
        const after = connectedView(afterDocument, afterOverlay, before);

        expect(after.blocksById.get(firstBlockId)).not.toBe(before.blocksById.get(firstBlockId));
        expect(after.blocksById.get(secondBlockId)).toBe(before.blocksById.get(secondBlockId));
    });
});
