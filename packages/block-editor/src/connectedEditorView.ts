import {formattedMarkValues, lamportToString} from '@umkehr/block-crdt';

import {isActiveAnnotationData} from './annotations.js';
import type {AttachmentStore, ImageAttachment} from './attachments.js';
import {blockIdFromBlockLinkHref} from './clipboard.js';
import type {BlockDocumentView, EditorOverlayView, RichFormattedBlock} from './editorView.js';
import {LINK_MARK} from './inlineMarks.js';
import {partitionPositionedChildren} from './positionedBlocks.js';
import {segmentText, type EditorSelection} from './selectionModel.js';
import type {
    BlockLevelSelectionDecorations,
    BlockSelectionDecorations,
} from './selectionSet.js';
import {focusBlockIdFromRegistry} from './selectionPlugins.js';
import {ANNOTATION_MARK} from './virtualParents.js';
import type {
    BlockEditorOrphanSlideDisplayMode,
    BlockEditorSlideDeckUiState,
} from './plugins/types.js';
import type {BlockLayoutDims} from './blockStyle.js';

export type BlockEditorConnectedPerBlockUi = {
    pollModesByBlockId: Readonly<Record<string, 'view' | 'edit'>>;
    slideDeckUiByBlockId: Readonly<Record<string, BlockEditorSlideDeckUiState>>;
    orphanSlideModesByBlockId: Readonly<Record<string, BlockEditorOrphanSlideDisplayMode>>;
};

export type BlockEditorPositionedRootSnapshot = {
    blockId: string;
    dims: BlockLayoutDims;
    zIndex: number | null;
    siblingIndex: number;
};

export type BlockEditorRootSnapshot = {
    linearRootIds: readonly string[];
    positionedRoots: readonly BlockEditorPositionedRootSnapshot[];
};

export type BlockEditorBlockSnapshot = {
    block: RichFormattedBlock;
    childIds: readonly string[];
    charIdsByOffset: readonly string[];
    blockLength: number;
    previousEditableBlockId: string | null;
    previousEditableBlockLength: number;
    nextEditableBlockId: string | null;
    listNumber: number | null;
    selection: EditorSelection | null;
    hasMultipleSelections: boolean;
    decorations: BlockSelectionDecorations | null;
    blockLevelDecoration: BlockLevelSelectionDecorations | null;
    attachment: ImageAttachment | null;
    popoverTextById: ReadonlyMap<string, string>;
    footnoteNumberById: ReadonlyMap<string, number>;
    visibleBlockIdSet: ReadonlySet<string>;
    pollMode: 'view' | 'edit';
    slideDeckUi: BlockEditorSlideDeckUiState;
    orphanSlideMode: BlockEditorOrphanSlideDisplayMode;
    layoutEligible: boolean;
    rainbowLamportIds: boolean;
    compatibilityDocumentView: BlockDocumentView | null;
    compatibilityOverlayView: EditorOverlayView | null;
};

export type BlockEditorConnectedView = {
    root: BlockEditorRootSnapshot;
    blocksById: ReadonlyMap<string, BlockEditorBlockSnapshot>;
};

export type BlockEditorConnectedStore = {
    subscribe(listener: () => void): () => void;
    getRootSnapshot(): BlockEditorRootSnapshot;
    getBlockSnapshot(blockId: string): BlockEditorBlockSnapshot | null;
};

export type BuildBlockEditorConnectedViewInput = {
    documentView: BlockDocumentView;
    overlayView: EditorOverlayView;
    attachments: AttachmentStore;
    perBlockUi: BlockEditorConnectedPerBlockUi;
    rainbowLamportIds?: boolean;
    previousView?: BlockEditorConnectedView | null;
};

const EMPTY_STRING_MAP: ReadonlyMap<string, string> = new Map();
const EMPTY_NUMBER_MAP: ReadonlyMap<string, number> = new Map();
const EMPTY_STRING_SET: ReadonlySet<string> = new Set();
const DEFAULT_SLIDE_DECK_UI: BlockEditorSlideDeckUiState = {
    mode: 'overview',
    currentSlideId: null,
    fullScreen: false,
};

export const buildBlockEditorConnectedView = ({
    documentView,
    overlayView,
    attachments,
    perBlockUi,
    rainbowLamportIds = false,
    previousView,
}: BuildBlockEditorConnectedViewInput): BlockEditorConnectedView => {
    const root = buildRootSnapshot(documentView, previousView?.root);
    const blocksById = new Map<string, BlockEditorBlockSnapshot>();
    const previousBlocks = previousView?.blocksById;
    const layoutEligibleIds = positionedLayoutEligibleBlockIds(documentView);
    const hasMultipleSelections = overlayView.resolvedSelectionSet.entries.length > 1;
    const primarySelection = overlayView.primaryResolvedSelection;

    for (let index = 0; index < documentView.blocks.length; index++) {
        const block = documentView.blocks[index];
        const previousBlock = documentView.blocks[index - 1] ?? null;
        const nextBlock = documentView.blocks[index + 1] ?? null;
        const previousSnapshot = previousBlocks?.get(block.id);
        const compatibilityRenderer = usesCompatibilityRenderer(documentView, block);
        const popoverTextById = projectAnnotationMap(
            block,
            documentView.popoverTextById,
            'popover',
            previousSnapshot?.popoverTextById,
            EMPTY_STRING_MAP,
        );
        const footnoteNumberById = projectAnnotationMap(
            block,
            documentView.footnoteNumberById,
            'footnote',
            previousSnapshot?.footnoteNumberById,
            EMPTY_NUMBER_MAP,
        );
        const visibleBlockIdSet = projectVisibleBlockIds(
            block,
            documentView.visibleBlockIdSet,
            previousSnapshot?.visibleBlockIdSet,
        );
        const nextSnapshot: BlockEditorBlockSnapshot = {
            block,
            childIds: documentView.childIdsByBlockId.get(block.id) ?? EMPTY_STRING_ARRAY,
            charIdsByOffset: documentView.charIdsByBlock.get(block.id) ?? EMPTY_STRING_ARRAY,
            blockLength: formattedBlockTextLength(block),
            previousEditableBlockId: previousBlock?.id ?? null,
            previousEditableBlockLength: previousBlock
                ? formattedBlockTextLength(previousBlock)
                : 0,
            nextEditableBlockId: nextBlock?.id ?? null,
            listNumber: documentView.orderedListNumbers.get(block.id) ?? null,
            selection: selectionForBlock(
                documentView,
                primarySelection,
                block.id,
            ),
            hasMultipleSelections,
            decorations: overlayView.decorationsByBlock.get(block.id) ?? null,
            blockLevelDecoration:
                overlayView.blockLevelDecorationsByBlock.get(block.id) ?? null,
            attachment: attachmentForBlock(block, attachments),
            popoverTextById,
            footnoteNumberById,
            visibleBlockIdSet,
            pollMode: perBlockUi.pollModesByBlockId[block.id] ?? 'view',
            slideDeckUi:
                perBlockUi.slideDeckUiByBlockId[block.id] ?? DEFAULT_SLIDE_DECK_UI,
            orphanSlideMode:
                perBlockUi.orphanSlideModesByBlockId[block.id] ?? 'view',
            layoutEligible: layoutEligibleIds.has(block.id),
            rainbowLamportIds,
            compatibilityDocumentView: compatibilityRenderer ? documentView : null,
            compatibilityOverlayView: compatibilityRenderer ? overlayView : null,
        };
        blocksById.set(
            block.id,
            previousSnapshot && blockSnapshotsEqual(previousSnapshot, nextSnapshot)
                ? previousSnapshot
                : nextSnapshot,
        );
    }

    const reusedBlocks = reuseMap(blocksById, previousBlocks);
    if (previousView && root === previousView.root && reusedBlocks === previousView.blocksById) {
        return previousView;
    }
    return {root, blocksById: reusedBlocks};
};

const EMPTY_STRING_ARRAY: readonly string[] = [];

const buildRootSnapshot = (
    documentView: BlockDocumentView,
    previous?: BlockEditorRootSnapshot,
): BlockEditorRootSnapshot => {
    const {linear, positioned} = partitionPositionedChildren(documentView.renderTree);
    const linearRootIds = reuseStringArray(
        linear.map((node) => node.id),
        previous?.linearRootIds,
    );
    const positionedRoots = reusePositionedRoots(
        positioned.map(({node, dims, zIndex, siblingIndex}) => ({
            blockId: node.id,
            dims,
            zIndex,
            siblingIndex,
        })),
        previous?.positionedRoots,
    );
    return previous &&
        linearRootIds === previous.linearRootIds &&
        positionedRoots === previous.positionedRoots
        ? previous
        : {linearRootIds, positionedRoots};
};

const formattedBlockTextLength = (block: RichFormattedBlock): number =>
    block.runs.reduce((length, run) => length + segmentText(run.text).length, 0);

const selectionForBlock = (
    documentView: BlockDocumentView,
    selection: EditorSelection,
    blockId: string,
): EditorSelection | null => {
    if (selection.type === 'caret') return selection.point.blockId === blockId ? selection : null;
    if (selection.type === 'range') {
        return selection.anchor.blockId === blockId || selection.focus.blockId === blockId
            ? selection
            : null;
    }
    if (selection.type === 'block') {
        return selection.anchorBlockId === blockId || selection.focusBlockId === blockId
            ? selection
            : null;
    }
    return focusBlockIdFromRegistry(
        documentView.registry,
        documentView.state,
        selection,
    ) === blockId
        ? selection
        : null;
};

const annotationIdsForBlock = (
    block: RichFormattedBlock,
    presentation: 'popover' | 'footnote',
): string[] => {
    const result: string[] = [];
    for (const run of block.runs) {
        for (const data of formattedMarkValues(run, ANNOTATION_MARK).filter(isActiveAnnotationData)) {
            if (data.presentation !== presentation) continue;
            const id = lamportToString(data.id);
            if (!result.includes(id)) result.push(id);
        }
    }
    return result;
};

const projectAnnotationMap = <Value,>(
    block: RichFormattedBlock,
    source: ReadonlyMap<string, Value>,
    presentation: 'popover' | 'footnote',
    previous: ReadonlyMap<string, Value> | undefined,
    empty: ReadonlyMap<string, Value>,
): ReadonlyMap<string, Value> => {
    const entries = annotationIdsForBlock(block, presentation)
        .map((id) => [id, source.get(id)] as const)
        .filter((entry): entry is readonly [string, Value] => entry[1] !== undefined);
    if (!entries.length) return empty;
    const next = new Map(entries);
    return previous && mapsEqual(previous, next) ? previous : next;
};

const projectVisibleBlockIds = (
    block: RichFormattedBlock,
    visibleIds: ReadonlySet<string>,
    previous?: ReadonlySet<string>,
): ReadonlySet<string> => {
    const targets = new Set<string>();
    for (const run of block.runs) {
        const href = run.marks[LINK_MARK];
        if (typeof href !== 'string') continue;
        const target = blockIdFromBlockLinkHref(href);
        if (target && visibleIds.has(target)) targets.add(target);
    }
    if (!targets.size) return EMPTY_STRING_SET;
    return previous && setsEqual(previous, targets) ? previous : targets;
};

const attachmentForBlock = (
    block: RichFormattedBlock,
    attachments: AttachmentStore,
): ImageAttachment | null => {
    const meta = block.block.meta;
    return meta.type === 'image' ? attachments.get(meta.attachmentId) ?? null : null;
};

const positionedLayoutEligibleBlockIds = (documentView: BlockDocumentView): Set<string> => {
    const result = new Set<string>();
    for (const node of documentView.renderTree) {
        result.add(node.id);
        if (node.block.block.meta.type !== 'slide') continue;
        for (const child of node.children) result.add(child.id);
    }
    const visit = (node: BlockDocumentView['renderTree'][number]) => {
        if (node.block.block.meta.type === 'slide') {
            for (const child of node.children) result.add(child.id);
        }
        for (const child of node.children) visit(child);
    };
    for (const node of documentView.renderTree) visit(node);
    return result;
};

const CONNECTED_RENDERER_BLOCK_TYPES = new Set([
    'heading',
    'list_item',
    'todo',
    'blockquote',
    'callout',
    'recipe_ingredient',
    'code',
    'preview',
    'image',
]);

const usesCompatibilityRenderer = (
    documentView: BlockDocumentView,
    block: RichFormattedBlock,
): boolean => {
    const type = block.block.meta.type;
    return documentView.registry.blockRenderers.has(type) &&
        !CONNECTED_RENDERER_BLOCK_TYPES.has(type);
};

const blockSnapshotsEqual = (
    left: BlockEditorBlockSnapshot,
    right: BlockEditorBlockSnapshot,
): boolean =>
    left.block === right.block &&
    left.childIds === right.childIds &&
    left.charIdsByOffset === right.charIdsByOffset &&
    left.blockLength === right.blockLength &&
    left.previousEditableBlockId === right.previousEditableBlockId &&
    left.previousEditableBlockLength === right.previousEditableBlockLength &&
    left.nextEditableBlockId === right.nextEditableBlockId &&
    left.listNumber === right.listNumber &&
    left.selection === right.selection &&
    left.hasMultipleSelections === right.hasMultipleSelections &&
    left.decorations === right.decorations &&
    left.blockLevelDecoration === right.blockLevelDecoration &&
    left.attachment === right.attachment &&
    left.popoverTextById === right.popoverTextById &&
    left.footnoteNumberById === right.footnoteNumberById &&
    left.visibleBlockIdSet === right.visibleBlockIdSet &&
    left.pollMode === right.pollMode &&
    left.slideDeckUi === right.slideDeckUi &&
    left.orphanSlideMode === right.orphanSlideMode &&
    left.layoutEligible === right.layoutEligible &&
    left.rainbowLamportIds === right.rainbowLamportIds &&
    left.compatibilityDocumentView === right.compatibilityDocumentView &&
    left.compatibilityOverlayView === right.compatibilityOverlayView;

const reuseMap = <Key, Value>(
    next: Map<Key, Value>,
    previous?: ReadonlyMap<Key, Value>,
): ReadonlyMap<Key, Value> => previous && mapsEqual(previous, next) ? previous : next;

const mapsEqual = <Key, Value>(
    left: ReadonlyMap<Key, Value>,
    right: ReadonlyMap<Key, Value>,
): boolean => {
    if (left.size !== right.size) return false;
    for (const [key, value] of left) {
        if (!right.has(key) || right.get(key) !== value) return false;
    }
    return true;
};

const setsEqual = <Value,>(left: ReadonlySet<Value>, right: ReadonlySet<Value>): boolean => {
    if (left.size !== right.size) return false;
    for (const value of left) if (!right.has(value)) return false;
    return true;
};

const reuseStringArray = (
    next: string[],
    previous?: readonly string[],
): readonly string[] =>
    previous &&
    previous.length === next.length &&
    previous.every((value, index) => value === next[index])
        ? previous
        : next;

const reusePositionedRoots = (
    next: BlockEditorPositionedRootSnapshot[],
    previous?: readonly BlockEditorPositionedRootSnapshot[],
): readonly BlockEditorPositionedRootSnapshot[] => {
    if (!previous || previous.length !== next.length) return next;
    let changed = false;
    const reused = next.map((entry, index) => {
        const old = previous[index];
        if (
            old.blockId === entry.blockId &&
            old.zIndex === entry.zIndex &&
            old.siblingIndex === entry.siblingIndex &&
            layoutDimsEqual(old.dims, entry.dims)
        ) {
            return old;
        }
        changed = true;
        return entry;
    });
    return changed ? reused : previous;
};

const layoutDimsEqual = (left: BlockLayoutDims, right: BlockLayoutDims): boolean =>
    left.left === right.left &&
    left.top === right.top &&
    left.width === right.width &&
    left.height === right.height;
