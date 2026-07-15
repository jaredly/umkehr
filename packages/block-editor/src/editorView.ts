import {
    formattedMarkValues,
    materializeFormattedBlocks,
    orderedCharIdsForBlock,
    type CachedState,
    type FormattedBlock,
} from '@umkehr/block-crdt';
import {lamportToString} from '@umkehr/block-crdt';

import {
    ANNOTATION_MARK,
    annotationBodyBlockIds,
    footnoteNumberByAnnotationId,
    isActiveAnnotationData,
    isAnnotationData,
    popoverTextByAnnotationId,
    renderedAnnotationMapById,
    renderedAnnotations,
    renderedAnnotationsByPresentation,
    type AnnotationMarkData,
    type RenderedAnnotation,
} from './annotations.js';
import {deriveOrderedListNumbers, blockTypeMenuValueFromRegistry} from './blockTypeHelpers.js';
import type {PendingInlineMarks} from './blockEditorTypes.js';
import type {DefaultBlockEditorMeta} from './defaultBlockEditorMeta.js';
import {richTextVirtualParentsFromRegistry} from './editorCrdtConfig.js';
import type {BareInlineMark} from './inlineMarks.js';
import {deriveActiveInlineMarks} from './inlineRunRendering.js';
import {
    focusPoint,
    segmentText,
    type EditorSelection,
} from './selectionModel.js';
import {
    blockLevelDecorationsForSelectionSetFromRegistry,
    decorationsForSelectionSet,
    primarySelection,
    resolveSelectionSetFromRegistry,
    type BlockLevelSelectionDecorations,
    type BlockSelectionDecorations,
    type EditorSelectionSet,
    type RetainedSelectionSet,
} from './selectionSet.js';
import {focusPointFromRegistry} from './selectionPlugins.js';
import type {BlockEditorRegistry, BlockEditorRenderedBlockNode} from './plugins/index.js';

export type RichFormattedBlock = FormattedBlock<DefaultBlockEditorMeta>;
export type RenderTreeNode = BlockEditorRenderedBlockNode<DefaultBlockEditorMeta>;

export type BlockEditorViewInput = {
    state: CachedState<DefaultBlockEditorMeta>;
    selection: RetainedSelectionSet;
    registry: BlockEditorRegistry<DefaultBlockEditorMeta>;
    previousView?: BlockEditorView | null;
    dragSelection: EditorSelection | null;
    activeAnnotationBodySelection: EditorSelection | null;
    floatingDestinationEnabled: boolean;
    pendingInlineMarks: PendingInlineMarks;
    activeInlineMarkTypes: readonly BareInlineMark[];
    hasFocus: boolean;
    isExtendingSelection: boolean;
};

export type BlockEditorView = {
    virtualParents: ReturnType<typeof richTextVirtualParentsFromRegistry>;
    blocksWithAnnotationBodies: RichFormattedBlock[];
    annotationBodyIds: Set<string>;
    blocks: RichFormattedBlock[];
    annotations: RenderedAnnotation[];
    sidebarAnnotations: readonly RenderedAnnotation[];
    sidebarAnnotationKey: string;
    annotationsById: Map<string, RenderedAnnotation>;
    popoverAnnotationsById: Map<string, RenderedAnnotation>;
    popoverTextById: Map<string, string>;
    footnoteNumberById: Map<string, number>;
    blocksById: Map<string, RichFormattedBlock>;
    childIdsByBlockId: Map<string, string[]>;
    orderedRootIds: string[];
    renderTree: RenderTreeNode[];
    charIdsByBlock: Map<string, string[]>;
    visibleBlockIdSet: Set<string>;
    orderedListNumbers: Map<string, number>;
    retainedResolvedSelectionSet: EditorSelectionSet;
    resolvedSelectionSet: EditorSelectionSet;
    primaryResolvedSelection: EditorSelection;
    selectedPopoverSelection: EditorSelection;
    selectedPopoverIds: string[];
    selectedPopoverIdsKey: string;
    selectedBlockType: ReturnType<typeof blockTypeMenuValueFromRegistry>;
    activeInlineMarks: PendingInlineMarks;
    decorationsByBlock: Map<string, BlockSelectionDecorations>;
    blockLevelDecorationsByBlock: Map<string, BlockLevelSelectionDecorations>;
};

type BlockEditorViewSource = {
    state: CachedState<DefaultBlockEditorMeta>;
    registry: BlockEditorRegistry<DefaultBlockEditorMeta>;
};

const viewSources = new WeakMap<BlockEditorView, BlockEditorViewSource>();

export const buildBlockEditorView = ({
    state,
    selection,
    registry,
    previousView,
    dragSelection,
    activeAnnotationBodySelection,
    floatingDestinationEnabled,
    pendingInlineMarks,
    activeInlineMarkTypes,
    hasFocus,
    isExtendingSelection,
}: BlockEditorViewInput): BlockEditorView => {
    const previousSource = previousView ? viewSources.get(previousView) : null;
    const canReuseStateDerived =
        Boolean(previousView) && previousSource?.state === state && previousSource.registry === registry;

    const stateDerived = canReuseStateDerived && previousView
        ? {
              virtualParents: previousView.virtualParents,
              blocksWithAnnotationBodies: previousView.blocksWithAnnotationBodies,
              annotationBodyIds: previousView.annotationBodyIds,
              blocks: previousView.blocks,
              annotations: previousView.annotations,
              sidebarAnnotations: previousView.sidebarAnnotations,
              sidebarAnnotationKey: previousView.sidebarAnnotationKey,
              annotationsById: previousView.annotationsById,
              popoverAnnotationsById: previousView.popoverAnnotationsById,
              popoverTextById: previousView.popoverTextById,
              footnoteNumberById: previousView.footnoteNumberById,
              blocksById: previousView.blocksById,
              childIdsByBlockId: previousView.childIdsByBlockId,
              orderedRootIds: previousView.orderedRootIds,
              renderTree: previousView.renderTree,
              charIdsByBlock: previousView.charIdsByBlock,
              visibleBlockIdSet: previousView.visibleBlockIdSet,
              orderedListNumbers: previousView.orderedListNumbers,
          }
        : buildStateDerivedView(state, registry, previousView);

    const {
        virtualParents,
        blocksWithAnnotationBodies,
        annotationBodyIds,
        blocks,
        annotations,
        sidebarAnnotations,
        sidebarAnnotationKey,
        annotationsById,
        popoverAnnotationsById,
        popoverTextById,
        footnoteNumberById,
        blocksById,
        childIdsByBlockId,
        orderedRootIds,
        renderTree,
        charIdsByBlock,
        visibleBlockIdSet,
        orderedListNumbers,
    } = stateDerived;

    const retainedResolvedSelectionSet = reuseEditorSelectionSet(
        resolveSelectionSetFromRegistry(registry, state, selection),
        previousView?.retainedResolvedSelectionSet,
    );
    const resolvedSelectionSet = reuseEditorSelectionSet(
        dragSelection
            ? {
                  primaryId: retainedResolvedSelectionSet.primaryId,
                  entries: retainedResolvedSelectionSet.entries.length
                      ? retainedResolvedSelectionSet.entries.map((entry) =>
                            entry.id === retainedResolvedSelectionSet.primaryId
                                ? {...entry, selection: dragSelection}
                                : entry,
                        )
                      : [{id: retainedResolvedSelectionSet.primaryId, selection: dragSelection}],
              }
            : retainedResolvedSelectionSet,
        previousView?.resolvedSelectionSet,
    );
    const primaryResolvedSelection = reuseEditorSelection(
        primarySelection(resolvedSelectionSet),
        previousView?.primaryResolvedSelection,
    );
    const selectedPopoverSelection = reuseEditorSelection(
        activeAnnotationBodySelection ?? primaryResolvedSelection,
        previousView?.selectedPopoverSelection,
    );
    const selectedPopoverIds = reuseStringArray(
        floatingDestinationEnabled
            ? selectedPopoverIdsForSelection(
                  blocksWithAnnotationBodies,
                  selectedPopoverSelection,
                  popoverTextById,
              )
            : [],
        previousView?.selectedPopoverIds,
    );
    const selectedPopoverIdsKey = selectedPopoverIds.join('\0');
    const selectedBlockType = blockTypeMenuValueFromRegistry(
        registry,
        state.state.blocks[focusPointFromRegistry(registry, state, primaryResolvedSelection).blockId]?.meta,
    );
    const activeInlineMarks = reusePendingInlineMarks(
        deriveActiveInlineMarks(
            state,
            blocks,
            primaryResolvedSelection,
            pendingInlineMarks,
            activeInlineMarkTypes,
        ),
        previousView?.activeInlineMarks,
    );
    const decorationsByBlock = reuseMapEntries(
        decorationsForSelectionSet(state, resolvedSelectionSet, {
            includePrimary: !hasFocus || isExtendingSelection || dragSelection !== null,
            includePrimaryBoundaryCaret: true,
        }),
        previousView?.decorationsByBlock,
        blockSelectionDecorationsEqual,
    );
    const blockLevelDecorationsByBlock = reuseMapEntries(
        blockLevelDecorationsForSelectionSetFromRegistry(registry, state, resolvedSelectionSet),
        previousView?.blockLevelDecorationsByBlock,
        blockLevelSelectionDecorationsEqual,
    );

    const view: BlockEditorView = {
        virtualParents,
        blocksWithAnnotationBodies,
        annotationBodyIds,
        blocks,
        annotations,
        sidebarAnnotations,
        sidebarAnnotationKey,
        annotationsById,
        popoverAnnotationsById,
        popoverTextById,
        footnoteNumberById,
        blocksById,
        childIdsByBlockId,
        orderedRootIds,
        renderTree,
        charIdsByBlock,
        visibleBlockIdSet,
        orderedListNumbers,
        retainedResolvedSelectionSet,
        resolvedSelectionSet,
        primaryResolvedSelection,
        selectedPopoverSelection,
        selectedPopoverIds,
        selectedPopoverIdsKey,
        selectedBlockType,
        activeInlineMarks,
        decorationsByBlock,
        blockLevelDecorationsByBlock,
    };
    viewSources.set(view, {state, registry});
    return view;
};

const buildStateDerivedView = (
    state: CachedState<DefaultBlockEditorMeta>,
    registry: BlockEditorRegistry<DefaultBlockEditorMeta>,
    previousView?: BlockEditorView | null,
): Pick<
    BlockEditorView,
    | 'virtualParents'
    | 'blocksWithAnnotationBodies'
    | 'annotationBodyIds'
    | 'blocks'
    | 'annotations'
    | 'sidebarAnnotations'
    | 'sidebarAnnotationKey'
    | 'annotationsById'
    | 'popoverAnnotationsById'
    | 'popoverTextById'
    | 'footnoteNumberById'
    | 'blocksById'
    | 'childIdsByBlockId'
    | 'orderedRootIds'
    | 'renderTree'
    | 'charIdsByBlock'
    | 'visibleBlockIdSet'
    | 'orderedListNumbers'
> => {
    const virtualParents = richTextVirtualParentsFromRegistry(state, registry);
    const blocksWithAnnotationBodies = reuseArrayEntries(
        materializeFormattedBlocks(state, virtualParents),
        previousView?.blocksWithAnnotationBodies,
        (block) => block.id,
        formattedBlockEqual,
    );
    const nextAnnotationBodyIds = new Set<string>();
    for (const mark of Object.values(state.state.marks)) {
        if (mark.type !== ANNOTATION_MARK || mark.remove || !isAnnotationData(mark.data)) {
            continue;
        }
        for (const bodyId of annotationBodyBlockIds(state, mark.data.id, virtualParents)) {
            nextAnnotationBodyIds.add(bodyId);
        }
    }
    const annotationBodyIds = reuseStringSet(nextAnnotationBodyIds, previousView?.annotationBodyIds);
    const blocks = blocksWithAnnotationBodies.filter((block) => !annotationBodyIds.has(block.id));
    const reusedBlocks = reuseArrayByReference(blocks, previousView?.blocks);
    const annotations = reuseArrayEntries(
        renderedAnnotations(state, reusedBlocks, blocksWithAnnotationBodies, virtualParents),
        previousView?.annotations,
        (annotation) => annotation.id,
        renderedAnnotationEqual,
    );
    const sidebarAnnotations = reuseArrayByReference(
        renderedAnnotationsByPresentation(annotations, 'sidebar'),
        previousView?.sidebarAnnotations,
    );
    const sidebarAnnotationKey = sidebarAnnotations.map((annotation) => annotation.id).join('\0');
    const annotationsById = reuseMapEntries(
        renderedAnnotationMapById(annotations),
        previousView?.annotationsById,
        Object.is,
    );
    const popoverAnnotationsById = reuseMapEntries(
        renderedAnnotationMapById(annotations, 'popover'),
        previousView?.popoverAnnotationsById,
        Object.is,
    );
    const popoverTextById = reuseMapEntries(
        popoverTextByAnnotationId(annotations),
        previousView?.popoverTextById,
        Object.is,
    );
    const footnoteNumberById = reuseMapEntries(
        footnoteNumberByAnnotationId(annotations),
        previousView?.footnoteNumberById,
        Object.is,
    );
    const blocksById = reuseMapEntries(
        new Map(reusedBlocks.map((block) => [block.id, block] as const)),
        previousView?.blocksById,
        Object.is,
    );
    const renderTree = reuseRenderTree(buildRenderTree(reusedBlocks), previousView?.renderTree);
    const topology = indexedTopologyFromRenderTree(renderTree, previousView);
    const nextCharIdsByBlock = new Map<string, string[]>();
    for (const block of blocksWithAnnotationBodies) {
        nextCharIdsByBlock.set(block.id, orderedCharIdsForBlock(state, block.id, {visibleOnly: true}));
    }
    const charIdsByBlock = reuseMapEntries(
        nextCharIdsByBlock,
        previousView?.charIdsByBlock,
        stringArraysEqual,
    );
    const visibleBlockIdSet = reuseStringSet(
        new Set(blocksWithAnnotationBodies.map((block) => block.id)),
        previousView?.visibleBlockIdSet,
    );
    const orderedListNumbers = reuseMapEntries(
        deriveOrderedListNumbers(reusedBlocks),
        previousView?.orderedListNumbers,
        Object.is,
    );

    return {
        virtualParents,
        blocksWithAnnotationBodies,
        annotationBodyIds,
        blocks: reusedBlocks,
        annotations,
        sidebarAnnotations,
        sidebarAnnotationKey,
        annotationsById,
        popoverAnnotationsById,
        popoverTextById,
        footnoteNumberById,
        blocksById,
        childIdsByBlockId: topology.childIdsByBlockId,
        orderedRootIds: topology.orderedRootIds,
        renderTree,
        charIdsByBlock,
        visibleBlockIdSet,
        orderedListNumbers,
    };
};

export const buildRenderTree = (blocks: RichFormattedBlock[]): RenderTreeNode[] => {
    const roots: RenderTreeNode[] = [];
    const stack: RenderTreeNode[] = [];
    for (const block of blocks) {
        const node: RenderTreeNode = {id: block.id, block, children: []};
        while (stack.length && stack[stack.length - 1].block.depth >= block.depth) stack.pop();
        const parent = stack[stack.length - 1];
        if (parent) {
            parent.children.push(node);
        } else {
            roots.push(node);
        }
        stack.push(node);
    }
    return roots;
};

const indexedTopologyFromRenderTree = (
    renderTree: readonly RenderTreeNode[],
    previousView?: BlockEditorView | null,
): Pick<BlockEditorView, 'childIdsByBlockId' | 'orderedRootIds'> => {
    const childIdsByBlockId = new Map<string, string[]>();
    const visit = (node: RenderTreeNode) => {
        childIdsByBlockId.set(
            node.id,
            node.children.map((child) => child.id),
        );
        for (const child of node.children) visit(child);
    };
    for (const node of renderTree) visit(node);
    return {
        childIdsByBlockId: reuseMapEntries(
            childIdsByBlockId,
            previousView?.childIdsByBlockId,
            stringArraysEqual,
        ),
        orderedRootIds: reuseStringArray(
            renderTree.map((node) => node.id),
            previousView?.orderedRootIds,
        ),
    };
};

export const selectedPopoverIdsForSelection = (
    blocks: RichFormattedBlock[],
    selection: EditorSelection,
    popoverTextById: Map<string, string>,
): string[] => {
    const segments = selectionSegmentsForBlocks(blocks, selection);
    if (!segments.length) return [];

    const selectedByBlock = new Map(segments.map((segment) => [segment.blockId, segment] as const));
    const popoverRanges = new Map<
        string,
        Array<{blockId: string; startOffset: number; endOffset: number}>
    >();

    for (const block of blocks) {
        let offset = 0;
        for (const run of block.runs) {
            const length = segmentText(run.text).length;
            const ids = popoverIdsForRun(run, popoverTextById);
            if (length && ids.length) {
                for (const id of ids) {
                    const ranges = popoverRanges.get(id) ?? [];
                    ranges.push({
                        blockId: block.id,
                        startOffset: offset,
                        endOffset: offset + length,
                    });
                    popoverRanges.set(id, ranges);
                }
            }
            offset += length;
        }
    }

    const result: string[] = [];
    for (const [id, ranges] of popoverRanges) {
        if (
            ranges.every((range) => {
                const selected = selectedByBlock.get(range.blockId);
                return (
                    selected &&
                    selected.startOffset <= range.startOffset &&
                    selected.endOffset >= range.endOffset
                );
            })
        ) {
            result.push(id);
        }
    }
    return result;
};

const selectionSegmentsForBlocks = (
    blocks: RichFormattedBlock[],
    selection: EditorSelection,
): Array<{blockId: string; startOffset: number; endOffset: number}> => {
    if (selection.type !== 'range') return [];
    const blockIds = blocks.map((block) => block.id);
    const anchorIndex = blockIds.indexOf(selection.anchor.blockId);
    const focusIndex = blockIds.indexOf(selection.focus.blockId);
    if (anchorIndex < 0 || focusIndex < 0) return [];

    let start = selection.anchor;
    let end = selection.focus;
    if (
        anchorIndex > focusIndex ||
        (anchorIndex === focusIndex && selection.anchor.offset > selection.focus.offset)
    ) {
        start = selection.focus;
        end = selection.anchor;
    }

    const startIndex = blockIds.indexOf(start.blockId);
    const endIndex = blockIds.indexOf(end.blockId);
    const segments: Array<{blockId: string; startOffset: number; endOffset: number}> = [];
    for (let index = startIndex; index <= endIndex; index++) {
        const block = blocks[index];
        const length = formattedBlockTextLength(block);
        const startOffset = index === startIndex ? Math.min(start.offset, length) : 0;
        const endOffset = index === endIndex ? Math.min(end.offset, length) : length;
        if (startOffset < endOffset) {
            segments.push({blockId: block.id, startOffset, endOffset});
        }
    }
    return segments;
};

const formattedBlockTextLength = (block: RichFormattedBlock): number =>
    block.runs.reduce((length, run) => length + segmentText(run.text).length, 0);

const popoverIdsForRun = (
    run: RichFormattedBlock['runs'][number],
    popoverTextById?: Map<string, string>,
): string[] => {
    if (!popoverTextById) return [];
    const result: string[] = [];
    for (const data of annotationDataForRun(run)) {
        if (data.presentation !== 'popover') continue;
        const id = lamportToString(data.id);
        if (popoverTextById.has(id) && !result.includes(id)) result.push(id);
    }
    return result;
};

const annotationDataForRun = (run: RichFormattedBlock['runs'][number]): AnnotationMarkData[] =>
    formattedMarkValues(run, ANNOTATION_MARK).filter(isActiveAnnotationData);

export const blockPlainText = (block: RichFormattedBlock): string =>
    block.runs.map((run) => run.text).join('');

const reuseArrayEntries = <T>(
    next: T[],
    previous: readonly T[] | undefined,
    keyFor: (value: T) => string,
    equal: (next: T, previous: T) => boolean,
): T[] => {
    if (!previous) return next;

    const previousByKey = new Map(previous.map((value) => [keyFor(value), value] as const));
    let changed = next.length !== previous.length;
    const reused = next.map((value, index) => {
        const previousValue = previousByKey.get(keyFor(value));
        if (previousValue && equal(value, previousValue)) {
            if (previous[index] !== previousValue) changed = true;
            return previousValue;
        }
        changed = true;
        return value;
    });
    return changed ? reused : (previous as T[]);
};

const reuseArrayByReference = <T>(next: T[], previous: readonly T[] | undefined): T[] => {
    if (!previous || next.length !== previous.length) return next;
    for (let index = 0; index < next.length; index++) {
        if (next[index] !== previous[index]) return next;
    }
    return previous as T[];
};

const reuseMapEntries = <K, V>(
    next: Map<K, V>,
    previous: Map<K, V> | undefined,
    equal: (next: V, previous: V) => boolean,
): Map<K, V> => {
    if (!previous) return next;

    let changed = next.size !== previous.size;
    const result = new Map<K, V>();
    for (const [key, value] of next) {
        if (previous.has(key)) {
            const previousValue = previous.get(key);
            if (previousValue !== undefined && equal(value, previousValue)) {
                result.set(key, previousValue);
                continue;
            }
        }
        changed = true;
        result.set(key, value);
    }
    if (!changed && mapsHaveSameEntriesByReference(result, previous)) return previous;
    return result;
};

const mapsHaveSameEntriesByReference = <K, V>(next: Map<K, V>, previous: Map<K, V>): boolean => {
    if (next.size !== previous.size) return false;
    const nextEntries = [...next];
    const previousEntries = [...previous];
    return nextEntries.every(
        ([key, value], index) => previousEntries[index]?.[0] === key && previousEntries[index]?.[1] === value,
    );
};

const reuseStringSet = (next: Set<string>, previous: Set<string> | undefined): Set<string> => {
    if (!previous || next.size !== previous.size) return next;
    for (const value of next) {
        if (!previous.has(value)) return next;
    }
    return previous;
};

const reuseStringArray = (next: string[], previous: readonly string[] | undefined): string[] =>
    previous && stringArraysEqual(next, previous) ? (previous as string[]) : next;

const stringArraysEqual = (next: readonly string[], previous: readonly string[]): boolean =>
    next.length === previous.length && next.every((value, index) => value === previous[index]);

const formattedBlockEqual = (next: RichFormattedBlock, previous: RichFormattedBlock): boolean =>
    next.id === previous.id &&
    next.depth === previous.depth &&
    next.parentId === previous.parentId &&
    next.block === previous.block &&
    formattedRunsEqual(next.runs, previous.runs);

const formattedRunsEqual = (
    next: RichFormattedBlock['runs'],
    previous: RichFormattedBlock['runs'],
): boolean =>
    next.length === previous.length &&
    next.every(
        (run, index) =>
            run.text === previous[index]?.text &&
            markRecordsEqual(run.marks, previous[index]?.marks) &&
            stackedMarkRecordsEqual(run.stackedMarks, previous[index]?.stackedMarks),
    );

const markRecordsEqual = (
    next: Record<string, unknown>,
    previous: Record<string, unknown> | undefined,
): boolean => {
    if (!previous) return Object.keys(next).length === 0;
    const nextKeys = Object.keys(next);
    if (nextKeys.length !== Object.keys(previous).length) return false;
    return nextKeys.every((key) => Object.prototype.hasOwnProperty.call(previous, key) && jsonLikeEqual(next[key], previous[key]));
};

const stackedMarkRecordsEqual = (
    next: Record<string, unknown[]> | undefined,
    previous: Record<string, unknown[]> | undefined,
): boolean => {
    if (!next || !previous) return next === previous || (!next && Object.keys(previous ?? {}).length === 0);
    const nextKeys = Object.keys(next);
    if (nextKeys.length !== Object.keys(previous).length) return false;
    return nextKeys.every((key) => {
        const nextValues = next[key];
        const previousValues = previous[key];
        return (
            Array.isArray(previousValues) &&
            nextValues.length === previousValues.length &&
            nextValues.every((value, index) => jsonLikeEqual(value, previousValues[index]))
        );
    });
};

const renderedAnnotationEqual = (
    next: RenderedAnnotation,
    previous: RenderedAnnotation,
): boolean =>
    next.id === previous.id &&
    next.referenceText === previous.referenceText &&
    next.mark === previous.mark &&
    jsonLikeEqual(next.data, previous.data) &&
    next.bodyBlocks.length === previous.bodyBlocks.length &&
    next.bodyBlocks.every((body, index) => {
        const previousBody = previous.bodyBlocks[index];
        return (
            previousBody !== undefined &&
            body.id === previousBody.id &&
            body.text === previousBody.text &&
            body.meta === previousBody.meta &&
            formattedRunsEqual(body.runs, previousBody.runs)
        );
    });

const reuseRenderTree = (
    next: RenderTreeNode[],
    previous: readonly RenderTreeNode[] | undefined,
): RenderTreeNode[] => {
    if (!previous) return next;
    const previousById = new Map<string, RenderTreeNode>();
    const collect = (nodes: readonly RenderTreeNode[]) => {
        for (const node of nodes) {
            previousById.set(node.id, node);
            collect(node.children);
        }
    };
    collect(previous);

    const reuseNode = (node: RenderTreeNode): RenderTreeNode => {
        const previousNode = previousById.get(node.id);
        const children = reuseArrayByReference(
            node.children.map(reuseNode),
            previousNode?.children,
        );
        if (previousNode && previousNode.block === node.block && children === previousNode.children) {
            return previousNode;
        }
        return {...node, children};
    };

    return reuseArrayByReference(next.map(reuseNode), previous);
};

const reuseEditorSelectionSet = (
    next: EditorSelectionSet,
    previous: EditorSelectionSet | undefined,
): EditorSelectionSet => {
    if (!previous || next.primaryId !== previous.primaryId || next.entries.length !== previous.entries.length) {
        return next;
    }

    let changed = false;
    const entries = next.entries.map((entry, index): EditorSelectionSet['entries'][number] => {
        const previousEntry = previous.entries[index];
        if (
            previousEntry &&
            previousEntry.id === entry.id &&
            editorSelectionEqual(entry.selection, previousEntry.selection)
        ) {
            return previousEntry;
        }
        changed = true;
        return entry;
    });
    return changed ? {primaryId: next.primaryId, entries} : previous;
};

const reuseEditorSelection = (
    next: EditorSelection,
    previous: EditorSelection | undefined,
): EditorSelection => previous && editorSelectionEqual(next, previous) ? previous : next;

const editorSelectionEqual = (next: EditorSelection, previous: EditorSelection): boolean => {
    if (next.type !== previous.type) return false;
    if (next.type === 'caret' && previous.type === 'caret') return blockPointEqual(next.point, previous.point);
    if (next.type === 'range' && previous.type === 'range') {
        return blockPointEqual(next.anchor, previous.anchor) && blockPointEqual(next.focus, previous.focus);
    }
    if (next.type === 'block' && previous.type === 'block') {
        return next.anchorBlockId === previous.anchorBlockId && next.focusBlockId === previous.focusBlockId;
    }
    return jsonLikeEqual(next, previous);
};

const blockPointEqual = (
    next: {blockId: string; offset: number; visualAffinity?: unknown},
    previous: {blockId: string; offset: number; visualAffinity?: unknown},
): boolean =>
    next.blockId === previous.blockId &&
    next.offset === previous.offset &&
    next.visualAffinity === previous.visualAffinity;

const reusePendingInlineMarks = (
    next: PendingInlineMarks,
    previous: PendingInlineMarks | undefined,
): PendingInlineMarks => {
    if (!previous) return next;
    const nextKeys = Object.keys(next) as Array<keyof PendingInlineMarks>;
    if (nextKeys.length !== Object.keys(previous).length) return next;
    return nextKeys.every((key) => previous[key] === next[key]) ? previous : next;
};

const blockSelectionDecorationsEqual = (
    next: BlockSelectionDecorations,
    previous: BlockSelectionDecorations,
): boolean =>
    next.carets.length === previous.carets.length &&
    next.segments.length === previous.segments.length &&
    next.carets.every((caret, index) => {
        const previousCaret = previous.carets[index];
        return (
            previousCaret !== undefined &&
            caret.id === previousCaret.id &&
            caret.offset === previousCaret.offset &&
            caret.primary === previousCaret.primary
        );
    }) &&
    next.segments.every((segment, index) => {
        const previousSegment = previous.segments[index];
        return (
            previousSegment !== undefined &&
            segment.id === previousSegment.id &&
            segment.startOffset === previousSegment.startOffset &&
            segment.endOffset === previousSegment.endOffset &&
            segment.primary === previousSegment.primary
        );
    });

const blockLevelSelectionDecorationsEqual = (
    next: BlockLevelSelectionDecorations,
    previous: BlockLevelSelectionDecorations,
): boolean =>
    next.selected === previous.selected &&
    next.primary === previous.primary &&
    next.focus === previous.focus;

const jsonLikeEqual = (next: unknown, previous: unknown): boolean => {
    if (Object.is(next, previous)) return true;
    if (Array.isArray(next) || Array.isArray(previous)) {
        return (
            Array.isArray(next) &&
            Array.isArray(previous) &&
            next.length === previous.length &&
            next.every((value, index) => jsonLikeEqual(value, previous[index]))
        );
    }
    if (
        !next ||
        !previous ||
        typeof next !== 'object' ||
        typeof previous !== 'object'
    ) {
        return false;
    }
    const nextRecord = next as Record<string, unknown>;
    const previousRecord = previous as Record<string, unknown>;
    const nextKeys = Object.keys(nextRecord);
    if (nextKeys.length !== Object.keys(previousRecord).length) return false;
    return nextKeys.every(
        (key) =>
            Object.prototype.hasOwnProperty.call(previousRecord, key) &&
            jsonLikeEqual(nextRecord[key], previousRecord[key]),
    );
};
