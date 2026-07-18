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
import {
    addTableColumn,
    createTable,
    insertText,
    splitBlock,
    type CommandContext,
} from './blockCommands.js';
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
import {caret, tableCellSelection, type EditorSelection} from './selectionModel.js';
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

const tableFixture = () => {
    const context = commandContext();
    const state = cachedState(initialStateWithMeta('connectedtable', paragraphMeta('0:connectedtable')));
    const initialBlockId = rootBlockIds(state)[0];
    const converted = createTable(
        state,
        caret(initialBlockId, 0),
        context,
        {rows: 2, columns: 2},
    );
    const tableId = rootBlockIds(converted.state)[1];
    return {state: converted.state, tableId, context};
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

    it('reuses table topology for cell edits and replaces it when column count changes', () => {
        const {state, tableId, context} = tableFixture();
        const beforeDocument = documentView(state);
        const rowIds = beforeDocument.childIdsByBlockId.get(tableId) ?? [];
        const firstCellId = beforeDocument.childIdsByBlockId.get(rowIds[0])?.[0];
        if (!firstCellId) throw new Error('Expected a table cell.');
        const beforeOverlay = overlayView(beforeDocument, caret(firstCellId, 0));
        const before = connectedView(beforeDocument, beforeOverlay);
        const beforeTable = before.blocksById.get(tableId);
        const beforeTopology = beforeTable?.kind === 'document'
            ? beforeTable.tableTopology
            : null;

        const edited = insertText(state, caret(firstCellId, 0), 'cell', context);
        const editedDocument = documentView(edited.state, beforeDocument);
        const editedOverlay = overlayView(editedDocument, caret(firstCellId, 4), beforeOverlay);
        const afterEdit = connectedView(editedDocument, editedOverlay, before);
        const editedTable = afterEdit.blocksById.get(tableId);

        expect(editedTable?.kind).toBe('document');
        expect(editedTable?.kind === 'document' ? editedTable.tableTopology : null).toBe(
            beforeTopology,
        );
        expect(afterEdit.blocksById.get(rowIds[1])).toBe(before.blocksById.get(rowIds[1]));

        const added = addTableColumn(edited.state, tableId, context);
        const addedDocument = documentView(added.state, editedDocument);
        const addedOverlay = overlayView(addedDocument, added.selection, editedOverlay);
        const afterColumn = connectedView(addedDocument, addedOverlay, afterEdit);
        const addedTable = afterColumn.blocksById.get(tableId);

        expect(addedTable?.kind).toBe('document');
        expect(addedTable?.kind === 'document' ? addedTable.tableTopology?.columnCount : null).toBe(3);
        expect(addedTable?.kind === 'document' ? addedTable.tableTopology : null).not.toBe(
            beforeTopology,
        );
    });

    it('keeps the table owner stable when table-cell selection changes', () => {
        const {state, tableId} = tableFixture();
        const document = documentView(state);
        const rowIds = document.childIdsByBlockId.get(tableId) ?? [];
        const firstCellId = document.childIdsByBlockId.get(rowIds[0])?.[0];
        const secondCellId = document.childIdsByBlockId.get(rowIds[0])?.[1];
        if (!firstCellId || !secondCellId) throw new Error('Expected table cells.');
        const firstOverlay = overlayView(
            document,
            tableCellSelection(tableId, firstCellId),
        );
        const before = connectedView(document, firstOverlay);
        const secondOverlay = overlayView(
            document,
            tableCellSelection(tableId, secondCellId),
            firstOverlay,
        );
        const after = connectedView(document, secondOverlay, before);

        const beforeTable = before.blocksById.get(tableId);
        const afterTable = after.blocksById.get(tableId);
        expect(afterTable?.kind === 'document' ? afterTable.tableTopology : null).toBe(
            beforeTable?.kind === 'document' ? beforeTable.tableTopology : null,
        );
        expect(after.blocksById.get(firstCellId)).not.toBe(before.blocksById.get(firstCellId));
        expect(after.blocksById.get(secondCellId)).not.toBe(before.blocksById.get(secondCellId));
        expect(
            after.blocksById.get(secondCellId)?.kind === 'document'
                ? after.blocksById.get(secondCellId).blockLevelDecoration?.focus
                : false,
        ).toBe(true);
    });
});
