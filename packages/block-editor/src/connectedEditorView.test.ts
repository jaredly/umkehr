import {describe, expect, it} from 'vitest';
import {
    cachedState,
    initialStateWithMeta,
    lamportToString,
    rootBlockIds,
} from '@umkehr/block-crdt';

import {
    createAnnotation,
    resolveAnnotation,
    setAnnotationBodyText,
    splitAnnotationBodyBlock,
} from './annotations.js';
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

    it('isolates sidebar body snapshots from annotation metadata and document rows', () => {
        const {state, firstBlockId, secondBlockId, context} = fixture();
        const firstAnnotation = createAnnotation(
            state,
            {
                type: 'range',
                anchor: {blockId: firstBlockId, offset: 0},
                focus: {blockId: firstBlockId, offset: 2},
            },
            'sidebar',
            context,
        );
        const secondAnnotation = createAnnotation(
            firstAnnotation.state,
            {
                type: 'range',
                anchor: {blockId: secondBlockId, offset: 0},
                focus: {blockId: secondBlockId, offset: 2},
            },
            'sidebar',
            context,
        );
        if (
            !firstAnnotation.annotationId ||
            !firstAnnotation.bodyBlockId ||
            !secondAnnotation.annotationId ||
            !secondAnnotation.bodyBlockId
        ) {
            throw new Error('Expected annotation ids and body blocks.');
        }
        const firstAnnotationId = lamportToString(firstAnnotation.annotationId);
        const secondAnnotationId = lamportToString(secondAnnotation.annotationId);
        const beforeDocument = documentView(secondAnnotation.state);
        const beforeOverlay = overlayView(beforeDocument, caret(firstBlockId, 0));
        const before = connectedView(beforeDocument, beforeOverlay);
        const edited = setAnnotationBodyText(
            secondAnnotation.state,
            firstAnnotation.bodyBlockId,
            'note',
            context,
        );
        const afterDocument = documentView(edited.state, beforeDocument);
        const afterOverlay = overlayView(afterDocument, caret(firstBlockId, 0), beforeOverlay);
        const after = connectedView(afterDocument, afterOverlay, before);

        expect(after.annotationRoot).toBe(before.annotationRoot);
        expect(after.annotationsById.get(firstAnnotationId)).toBe(
            before.annotationsById.get(firstAnnotationId),
        );
        expect(after.annotationsById.get(secondAnnotationId)).toBe(
            before.annotationsById.get(secondAnnotationId),
        );
        expect(after.blocksById.get(firstAnnotation.bodyBlockId)).not.toBe(
            before.blocksById.get(firstAnnotation.bodyBlockId),
        );
        expect(after.blocksById.get(secondAnnotation.bodyBlockId)).toBe(
            before.blocksById.get(secondAnnotation.bodyBlockId),
        );
        expect(after.blocksById.get(firstBlockId)).toBe(before.blocksById.get(firstBlockId));
        expect(after.blocksById.get(secondBlockId)).toBe(before.blocksById.get(secondBlockId));
        expect(after.blocksById.get(firstAnnotation.bodyBlockId)?.kind).toBe('annotation-body');
    });

    it('updates only owning annotation topology when a body is split and removes it on resolve', () => {
        const {state, firstBlockId, context} = fixture();
        const annotation = createAnnotation(
            state,
            {
                type: 'range',
                anchor: {blockId: firstBlockId, offset: 0},
                focus: {blockId: firstBlockId, offset: 2},
            },
            'sidebar',
            context,
        );
        if (!annotation.annotationId || !annotation.bodyBlockId) {
            throw new Error('Expected annotation id and body block.');
        }
        const annotationId = lamportToString(annotation.annotationId);
        const withText = setAnnotationBodyText(annotation.state, annotation.bodyBlockId, 'note', context);
        const beforeDocument = documentView(withText.state);
        const beforeOverlay = overlayView(beforeDocument, caret(firstBlockId, 0));
        const before = connectedView(beforeDocument, beforeOverlay);
        const split = splitAnnotationBodyBlock(
            withText.state,
            caret(annotation.bodyBlockId, 2),
            context,
        );
        const splitDocument = documentView(split.state, beforeDocument);
        const splitOverlay = overlayView(splitDocument, caret(firstBlockId, 0), beforeOverlay);
        const afterSplit = connectedView(splitDocument, splitOverlay, before);
        const splitIds = afterSplit.annotationsById.get(annotationId)?.bodyBlockIds ?? [];

        expect(splitIds).toHaveLength(2);
        expect(afterSplit.annotationsById.get(annotationId)).not.toBe(
            before.annotationsById.get(annotationId),
        );
        expect(splitIds.every((id) => afterSplit.blocksById.get(id)?.kind === 'annotation-body')).toBe(true);

        const resolved = resolveAnnotation(split.state, annotationId, context);
        const resolvedDocument = documentView(resolved.state, splitDocument);
        const resolvedOverlay = overlayView(resolvedDocument, caret(firstBlockId, 0), splitOverlay);
        const afterResolve = connectedView(resolvedDocument, resolvedOverlay, afterSplit);

        expect(afterResolve.annotationsById.get(annotationId)).toBeUndefined();
        expect(afterResolve.annotationRoot.sidebarIds).not.toContain(annotationId);
        expect(splitIds.every((id) => !afterResolve.blocksById.has(id))).toBe(true);
    });
});
