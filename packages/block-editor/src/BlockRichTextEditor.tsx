import {
    useCallback,
    createContext,
    Fragment,
    useEffect,
    useId,
    useContext,
    useLayoutEffect,
    memo,
    useMemo,
    useRef,
    useState,
    type ClipboardEvent,
    type CSSProperties,
    type KeyboardEvent,
    type MouseEvent,
    type MutableRefObject,
    type PointerEvent,
    type ReactElement,
    type SetStateAction,
} from 'react';
import {createPortal} from 'react-dom';
import {
    applyMany,
    deleteBlockOps,
    formattedMarkValues,
    isDeleted,
    materializeFormattedBlocks,
    orderedCharIdsForBlock,
    visibleRangesForMark,
} from '@umkehr/block-crdt';
import type {BlockOrderTs, BlockStyle, CachedState, CharParentTs, HLC, Op, State} from '@umkehr/block-crdt';
import {lamportToString, parseLamportString} from '@umkehr/block-crdt';
import {
    advanceFromTableCellEnd,
    commandApplied,
    deleteEmptyTableRowBackward,
    deleteTableRowHeaderBackward,
    exitEmptyLastTableRow,
    insertInlineEmbed,
    insertPreviewBlock,
    insertTextWithMarkdownShortcuts,
    insertTextWithRetainedMarks,
    moveBlock,
    moveBlockToTableCellSlot,
    moveTableSelectionByArrow,
    patchBlockLayoutDims,
    setBlockLayoutDims,
    setBlockMeta,
    setBlockZIndex,
    updateBlockStyle,
    slideChildren,
    slideDeckForSlide,
    splitTableTitleToParagraph,
    type CommandContext,
    type CommandResult,
    type MoveTarget,
} from './blockCommands.js';
import {
    annotationVirtualParents,
    ANNOTATION_MARK,
    annotationMarkBehavior,
    createAnnotation,
    renderedAnnotationsByPresentation,
    resolveAnnotation,
    toggleAnnotationBodyCodeMark,
    type AnnotationMarkData,
    type AnnotationPresentation,
    type RenderedAnnotation,
} from './annotations.js';
import {
    BlockEditorConnectedAnnotationRuntimeContext,
    type BlockEditorConnectedAnnotationRuntime,
} from './plugins/annotationRenderer.js';
import {paragraphMeta} from './blockMeta.js';
import type {DefaultBlockEditorMeta} from './defaultBlockEditorMeta.js';
import {
    partitionPositionedChildren,
    positionedBlockStyle,
    type PositionedBlockEntry,
} from './positionedBlocks.js';
import {
    blockLayoutDimsValue,
    richBlockStyleValue,
    type BlockLayoutDims,
    type RichBlockTextStyleAttribute,
    type RichBlockStyleSize,
} from './blockStyle.js';
import type {PreviewMetadata} from './plugins/linkPreviewMeta.js';
import {
    isPreviewableCodeMetaFromRegistry,
} from './codePreviewRegistry.js';
import {
    closestCaretOffsetForHorizontalIntent,
    caretRectForBlockOffset,
    isCaretOnFirstVisualLine,
    isCaretOnLastVisualLine,
    readCaretHorizontalIntent,
    readPointFromMouseEvent,
    readSelectionFocusHorizontalIntent,
    readSelectionFromDom,
    restoreCaretToDom,
    restoreSelectionToDom,
} from './domSelection.js';
import {
    caret,
    editableBlockIds,
    firstPointForSelection,
    focusPoint,
    isBlockLevelSelection,
    isCollapsed,
    normalizeSelectionSegments,
    pointTextLength,
    selectedBlockIdsForSelection,
    segmentText,
    tableCellRectangleForSelection,
    tableCellsForSelection,
    tableRowsForSelection,
    visibleBlockIds,
    visibleSubtreeBlockIds,
    type EditorSelection,
} from './selectionModel.js';
import {constrainSelectionToFullscreenSlide} from './slidePresentationSelection.js';
import {
    deleteBackwardEverywhere,
    deleteForwardEverywhere,
    extendSelectionsHorizontally,
    extendSelectionsVertically,
    indentSelections,
    insertTextWithMarkdownShortcutsEverywhere,
    insertTextWithRetainedMarksEverywhere,
    moveSelectionsHorizontally,
    moveSelectionsVertically,
    pastePlainTextWithMarkdownShortcutsEverywhere,
    pasteRichClipboardEverywhere,
    setLinkMarkEverywhere,
    setBlockTypeEverywhere,
    splitBlockEverywhere,
    toggleMarkEverywhere,
    toggleDisplayMathMarkEverywhere,
    toggleMathMarkEverywhere,
    updateBlockMetaEverywhere,
    unindentSelections,
    closeRetainedInlineMarkSessionsEverywhere,
    toggleCodeMarkEverywhere,
    type HorizontalMovementUnit,
    type MultiCommandResult,
    type RetainedInlineMarkSessionMap,
} from './multiSelectionCommands.js';
import {
    BLOCK_RICH_TEXT_MIME,
    blockDomIdForBlockId,
    blockLinkHrefForClipboardPayload,
    clipboardPlanFromRegistry,
    filterRichClipboardPayloadForPlan,
    htmlWithClipboardPayload,
    parseBlockRichTextClipboardHtml,
    parseBlockRichTextClipboardPayload,
    serializeSelectionToClipboardPayload,
    serializedAttachmentsForClipboardPaste,
    type RichClipboardPayload,
} from './clipboard.js';
import {
    useBlockReorder,
    type BlockReorderStatus,
    type DropTarget,
} from './useBlockReorder.js';
import {
    appendSelection,
    appendSelectionFromRegistry,
    blockLevelDecorationsForSelectionSetFromRegistry,
    dedupeSelectionSet,
    decorationsForSelectionSet,
    mergeOverlappingRanges,
    primarySelection,
    replacePrimarySelection,
    replacePrimarySelectionFromRegistry,
    replaceSelectionSet,
    replaceSelectionSetFromRegistry,
    resolveSelectionSet,
    resolveSelectionSetFromRegistry,
    reverseSortedRetainedEntries,
    retainSelectionSet,
    retainSelectionSetFromRegistry,
    selectedTopLevelBlockIdsForSelectionSetFromRegistry,
    singleRetainedSelectionSet,
    type BlockLevelSelectionDecorations,
    type BlockSelectionDecorations,
    type EditorSelectionSet,
    type RetainedSelectionEntry,
    type RetainedSelectionSet,
} from './selectionSet.js';
import {resolveSelection, retainSelection} from './retainedSelection.js';
import {focusPointFromRegistry} from './selectionPlugins.js';
import {findWordOccurrences, wordAtPoint} from './wordOccurrences.js';
import {
    popoverIdsForTrigger,
    useAnnotationPopoverController,
    type PopoverPointerTransition,
} from './useAnnotationPopoverController.js';
import {
    isLinkLikeText,
    linkHrefForSelectionSegments,
    linkRangeAroundOffsetInRuns,
    LINK_MARK,
    CODE_MARK,
    MATH_MARK,
    codeLanguageFromMarkValue,
    codeLanguageForSelectionSegments,
    codeRangeAroundOffsetInRuns,
    isCodeMarkValue,
    type BareInlineMark,
    type CodeTargetRange,
    textForSelectionSegments,
    type BooleanInlineMark,
    type LinkTargetRange,
} from './inlineMarks.js';
import {
    INLINE_EMBED_MARK,
    INLINE_EMBED_TEXT,
    isInlineEmbedData,
} from './inlineEmbeds.js';
import {BrowserMathJaxRenderer, type MathRenderer} from './mathRendering.js';
import {highlightIngredientLine, type IngredientHighlightToken} from './ingredientHighlight.js';
import {highlightCode, type SyntaxToken} from './syntaxHighlight.js';
import {
    createAttachmentFromFile,
    deserializeAttachments,
    revokeAttachments,
    serializeAttachments,
    type AttachmentStore,
    type ImageAttachment,
    type SerializedImageAttachment,
} from './attachments.js';
import type {
    BlockTypeMenuValue,
    CodeHoverPopoverState,
    CodePopoverState,
    EmbedPopoverState,
    LinkHoverPopoverState,
    LinkPopoverState,
    PendingInlineMarks,
} from './blockEditorTypes.js';
import {Toolbar} from './Toolbar.js';
import {
    CodeFloatingPopover,
    CodeHoverPopover,
    DateEmbedFloatingPopover,
    LinkFloatingPopover,
    LinkHoverPopover,
} from './floatingPopovers.js';
import {activeInlineMarkTypesFromRegistry} from './inlineRunRendering.js';
import {
    orderDraggedBlockIds,
    orderDraggedBlockIdsForCellSlot,
} from './blockDropTargets.js';
import {
    tableDragTargetAtPoint,
    tableElementAtPoint,
    tableCellSlotAtPoint,
    tableRowSlotAtPoint,
    cellBorderPointerHit,
} from './tableDomTargets.js';
import {
    fullColumnSelectionCellIds,
    isTableCellBlock,
    selectedTableRectangleSelection,
    tableCellIdForSelection,
    tableCellRectangleSelectionForTextSelection,
    tableCellSelectionForCell,
} from './tableRenderHelpers.js';
import type {PollVoteCommandData} from './pollBlocks.js';
import {
    beforeInputLabel,
    editorSelectionKey,
    imageFilesFromDataTransfer,
    isImageFile,
    isJsdom,
    isPlainArrowKey,
    isSameClick,
    keyboardEventLabel,
    measureInput,
    measureTextInput,
    numberRecordEquals,
    removePrimaryDecorations,
    sameSelectionRange,
    stopEditorControlEvent,
} from './editorUiUtils.js';
import {
    blockTypeMetaFromRegistry,
} from './blockTypeHelpers.js';
import {
    canOpenSlashMenuForSelection,
    deleteSlashTriggers,
    SlashCommandPopover,
    slashCommandsFromRegistry,
    slashTriggersFromInsertResult,
    type SlashCommand,
    type SlashMenuState,
} from './slashCommands.js';
import {
    assertBlockEditorDocumentPluginsAvailable,
    createBlockEditorRegistry,
    type BlockEditorAnnotationFocusRequest,
    type BlockEditorAnnotationRenderServices,
    type BlockEditorAnyCommand,
    type BlockEditorBlockRenderContext,
    type BlockEditorCommand,
    type BlockEditorCommandContext,
    type BlockEditorCommandHostEffect,
    type BlockEditorCommandResult,
    type BlockEditorDestinationRenderContext,
    type BlockEditorEditableBlockOptions,
    type BlockEditorInlineRenderer,
    type BlockEditorInlineRenderChunk,
    type BlockEditorInlineRenderContext,
    type BlockEditorInlineRenderDecoration,
    type BlockEditorOrphanSlideDisplayMode,
    type BlockEditorPlugin,
    type BlockEditorRegistry,
    type BlockEditorSlideDeckUiState,
} from './plugins/index.js';
import {blockTypeMenuItemsFromToolbarSpecs} from './plugins/blockTypeMenu.js';
import {defaultBlockEditorPlugins} from './defaultBlockEditorPlugins.js';
import {BlockLayoutControls, BlockStyleControls} from './blockOptionControls.js';
import {
    blockPlainText,
    buildBlockDocumentView,
    buildEditorOverlayView,
    type BlockDocumentView,
    type EditorOverlayView,
    type RichFormattedBlock,
    type RenderTreeNode,
} from './editorView.js';
import {useStableEvent} from './useStableEvent.js';
import {
    createBlockEditorDragStore,
    useBlockEditorDragSnapshot,
    type BlockEditorDragStore,
} from './blockDragStore.js';
import {
    BlockEditorConnectedStructuralRuntimeContext,
    type BlockEditorConnectedStructuralRuntime,
} from './connectedStructuralRuntime.js';
import {
    useConnectedBlockSnapshot,
    useConnectedRootSnapshot,
} from './connectedEditorStore.js';

import {hlc} from '@umkehr/crdt';
import type {
    BlockEditorConnectedStore,
    BlockEditorDocumentBlockSnapshot,
} from './connectedEditorView.js';
type CommentFocusRequest = BlockEditorAnnotationFocusRequest;
export type PollEditorMode = 'view' | 'edit';
type SubmitCommandOptions = {constrainFullscreenSlideSelection?: boolean};
type SubmittedCommandResult = MultiCommandResult & {submit?: SubmitCommandOptions};

export type BlockEditorLiveOverlayInputs = {
    dragSelection: EditorSelection | null;
    activeAnnotationBodySelection: EditorSelection | null;
    pendingInlineMarks: PendingInlineMarks;
    hasFocus: boolean;
    isExtendingSelection: boolean;
};

export type BlockEditorPerBlockUi = {
    pollModesByBlockId: Readonly<Record<string, PollEditorMode>>;
    slideDeckUiByBlockId: Readonly<Record<string, SlideDeckUiState>>;
    orphanSlideModesByBlockId: Readonly<Record<string, OrphanSlideDisplayMode>>;
};

export type BlockEditorHostActions = {
    updateLiveOverlayInputs(
        update: (current: BlockEditorLiveOverlayInputs) => BlockEditorLiveOverlayInputs,
    ): void;
    updatePollModesByBlockId(
        update: (current: Readonly<Record<string, PollEditorMode>>) =>
            Readonly<Record<string, PollEditorMode>>,
    ): void;
    updateSlideDeckUiByBlockId(
        update: (current: Readonly<Record<string, SlideDeckUiState>>) =>
            Readonly<Record<string, SlideDeckUiState>>,
    ): void;
    updateOrphanSlideModesByBlockId(
        update: (current: Readonly<Record<string, OrphanSlideDisplayMode>>) =>
            Readonly<Record<string, OrphanSlideDisplayMode>>,
    ): void;
    resetEditorUi(): void;
};

export type BlockEditorHostRuntime = {
    documentView: BlockDocumentView;
    overlayView: EditorOverlayView;
    liveOverlayInputs: BlockEditorLiveOverlayInputs;
    perBlockUi: BlockEditorPerBlockUi;
    actions: BlockEditorHostActions;
    connectedStore?: BlockEditorConnectedStore;
};

export type BlockRichTextEditorProps = {
    replica: Replica;
    attachments: AttachmentStore;
    plugins?: readonly BlockEditorPlugin<DefaultBlockEditorMeta>[];
    registry?: BlockEditorRegistry<DefaultBlockEditorMeta>;
    hostRuntime?: BlockEditorHostRuntime;
    resetSignal: number;
    undoState: BlockEditorUndoState;
    undoStatus: string;
    rainbowLamportIds: boolean;
    userId: string;
    onUserIdChange(value: string): void;
    onCommand(command: (replica: Replica) => MultiCommandResult): void;
    onUndo(): void;
    onRedo(): void;
    onToggleOnline(): void;
    onCreateImageAttachment(file: File): Promise<ImageAttachment>;
    onMergeSerializedAttachments(attachments: SerializedImageAttachment[]): void;
    onKeystroke(blockId: string, event: KeyboardEvent<HTMLElement>): void;
    onKeyPerfSample?(sample: Omit<BlockEditorKeyPerfSampleInput, 'editorId'>): void;
};

const BOOLEAN_INLINE_MARKS: BooleanInlineMark[] = ['bold', 'italic', 'strikethrough', 'underline'];
const BARE_INLINE_MARKS: BareInlineMark[] = [...BOOLEAN_INLINE_MARKS, CODE_MARK];
const DEFAULT_DATE_EMBED_DATA = {type: 'date', value: '2026-06-23'} as const;
export const coreBlockEditorPlugins: readonly BlockEditorPlugin<DefaultBlockEditorMeta>[] = [];

const activePendingInlineMarks = (marks: PendingInlineMarks): BareInlineMark[] =>
    BARE_INLINE_MARKS.filter((mark) => marks[mark]);

const hasPendingInlineMarks = (marks: PendingInlineMarks): boolean =>
    activePendingInlineMarks(marks).length > 0;

const hasRetainedInlineMarkSessions = (marks: RetainedInlineMarkSessionMap): boolean =>
    Object.values(marks).some((sessions) => sessions.length > 0);

const inlineMarkToolbarCommandId = (markType: BooleanInlineMark): string => `mark:${markType}`;

type BlockRenderFeatures = ReadonlySet<DefaultBlockEditorMeta['type']>;

const blockRenderFeaturesFromRegistry = (
    registry: Pick<BlockEditorRegistry<DefaultBlockEditorMeta>, 'blockRenderers'>,
): BlockRenderFeatures => new Set([...registry.blockRenderers.keys()] as DefaultBlockEditorMeta['type'][]);

export type BlockEditorId = 'left' | 'right' | string;

export type BlockEditorReplica = {
    id: BlockEditorId;
    actor: string;
    state: CachedState<DefaultBlockEditorMeta>;
    selection: RetainedSelectionSet;
    online?: boolean;
    queue?: Array<Array<Op<DefaultBlockEditorMeta>>>;
    clock: hlc.HLC;
};

type Replica = BlockEditorReplica;
type EditorId = BlockEditorId;

type BlockEditorUndoState = {
    canUndo: boolean;
    canRedo: boolean;
    undoReason?: string;
    redoReason?: string;
};

export type BlockEditorKeyPerfSampleInput = {
    editorId: string;
    label: string;
    ms: number;
    blockId?: string;
};

export type BlockEditorRenderInstrumentationEvent = {
    kind: 'editable-block' | 'editable-surface';
    blockId: string;
};

let renderInstrumentationForTests:
    | ((event: BlockEditorRenderInstrumentationEvent) => void)
    | null = null;

export const setBlockEditorRenderInstrumentationForTests = (
    callback: ((event: BlockEditorRenderInstrumentationEvent) => void) | null,
): (() => void) => {
    renderInstrumentationForTests = callback;
    return () => {
        if (renderInstrumentationForTests === callback) renderInstrumentationForTests = null;
    };
};

const recordRenderInstrumentation = (event: BlockEditorRenderInstrumentationEvent) => {
    renderInstrumentationForTests?.(event);
};

export type BlockEditorControllerInstrumentationEvent = {
    editorId: BlockEditorId;
    controller: BlockEditorController;
};

let controllerInstrumentationForTests:
    | ((event: BlockEditorControllerInstrumentationEvent) => void)
    | null = null;

export const setBlockEditorControllerInstrumentationForTests = (
    callback: ((event: BlockEditorControllerInstrumentationEvent) => void) | null,
): (() => void) => {
    controllerInstrumentationForTests = callback;
    return () => {
        if (controllerInstrumentationForTests === callback) controllerInstrumentationForTests = null;
    };
};

const nextReplicaTs = (replica: Replica) => {
    replica.clock = hlc.inc(clockAfterReceivingState(replica), 0);
    return hlc.pack(replica.clock);
};

const previewReplicaTs = (replica: Replica) => {
    let clock = clockAfterReceivingState(replica);
    return () => {
        clock = hlc.inc(clock, 0);
        return hlc.pack(clock);
    };
};

const makeCommandContext = (replica: Replica) => ({
    actor: replica.actor,
    nextTs: () => nextReplicaTs(replica),
});

const clockAfterReceivingState = (replica: Replica): hlc.HLC => {
    let clock = replica.clock;
    for (const timestamp of stateTimestamps(replica.state.state)) {
        const remote = hlc.tryUnpack(timestamp);
        if (remote) clock = hlc.recv(clock, remote, 0);
    }
    return clock;
};

const stateTimestamps = (state: State<DefaultBlockEditorMeta>): HLC[] => {
    const timestamps: HLC[] = [];
    for (const block of Object.values(state.blocks)) {
        timestamps.push(block.meta.ts, ...blockOrderTimestamps(block.order.ts));
        timestamps.push(...Object.values(block.style).map((style) => style.ts));
    }
    for (const char of Object.values(state.chars)) {
        timestamps.push(...charParentTimestamps(char.parent.ts));
    }
    for (const join of Object.values(state.joins)) {
        timestamps.push(join.ts);
    }
    return timestamps;
};

const blockOrderTimestamps = (ts: BlockOrderTs): HLC[] =>
    typeof ts === 'string' ? [ts] : [ts[0], ts[2]];

const charParentTimestamps = (ts: CharParentTs): HLC[] =>
    typeof ts === 'string' ? [ts] : [ts[0], ts[2]];
export function BlockRichTextEditor({
    replica,
    attachments,
    plugins = defaultBlockEditorPlugins,
    registry: providedRegistry,
    hostRuntime,
    resetSignal,
    undoState,
    undoStatus,
    rainbowLamportIds,
    userId,
    onUserIdChange,
    onCommand,
    onUndo,
    onRedo,
    onToggleOnline,
    onCreateImageAttachment,
    onMergeSerializedAttachments,
    onKeystroke,
    onKeyPerfSample,
}: BlockRichTextEditorProps) {
    const generatedRegistry = useMemo(() => createBlockEditorRegistry(plugins), [plugins]);
    const registry = providedRegistry ?? generatedRegistry;
    const latestCallbacksRef = useRef({
        onCommand,
        onUndo,
        onRedo,
        onCreateImageAttachment,
        onMergeSerializedAttachments,
        onKeystroke,
        onKeyPerfSample,
    });
    const latestHostRuntimeRef = useRef(hostRuntime);
    const latestReplicaRef = useRef(replica);
    latestHostRuntimeRef.current = hostRuntime;
    latestReplicaRef.current = replica;
    latestCallbacksRef.current = {
        onCommand,
        onUndo,
        onRedo,
        onCreateImageAttachment,
        onMergeSerializedAttachments,
        onKeystroke,
        onKeyPerfSample,
    };
    assertBlockEditorDocumentPluginsAvailable(registry, {
        state: replica.state,
        selections: replica.selection.entries,
    });
    const slashCommands = useMemo(() => slashCommandsFromRegistry(registry), [registry]);
    const blockTypeItems = useMemo(() => {
        return blockTypeMenuItemsFromToolbarSpecs(registry.toolbarItems);
    }, [registry]);
    const toolbarItemIds = useMemo(
        () => new Set(registry.toolbarItems.map((item) => item.id)),
        [registry],
    );
    const registeredCommandIds = useMemo(() => {
        const ids = new Set(registry.commands.keys());
        for (const item of registry.toolbarItems) {
            ids.add(item.commandId ?? item.id);
        }
        for (const command of registry.slashCommands) {
            ids.add(command.commandId ?? command.id);
        }
        return ids;
    }, [registry]);
    const isEditorCommandAvailable = useCallback(
        (commandId: string): boolean => registeredCommandIds.has(commandId),
        [registeredCommandIds],
    );
    const isToolbarCommandAvailable = useCallback(
        (commandId: string): boolean => isEditorCommandAvailable(commandId),
        [isEditorCommandAvailable],
    );
    const activeInlineMarkTypes = useMemo(() => activeInlineMarkTypesFromRegistry(registry), [registry]);
    const inlineRenderers = registry.inlineRenderers;
    const clipboardPlan = useMemo(() => clipboardPlanFromRegistry(registry), [registry]);
    const blockRenderFeatures = useMemo(() => blockRenderFeaturesFromRegistry(registry), [registry]);
    const floatingDestinationEnabled = useMemo(
        () => Boolean(registry.destinationRenderers.get('floating')?.length),
        [registry],
    );
    const rootRef = useRef<HTMLDivElement>(null);
    const editorContentRef = useRef<HTMLDivElement>(null);
    const pendingCaretRestoreBlockIdRef = useRef<string | null>(null);
    const pendingSelectionRestoreRef = useRef<EditorSelection | null>(null);
    const pendingBlockSelectionFocusRef = useRef<EditorSelection | null>(null);
    const verticalCaretXRef = useRef<number | null>(null);
    const nextSelectionIdRef = useRef(1);
    const nextCommentFocusTokenRef = useRef(1);
    const handledTripleClickRef = useRef(false);
    const handledNavigationKeyRef = useRef(false);
    const suppressNextBlockFocusSelectionRef = useRef(false);
    const suppressNextBlockKeySelectionRef = useRef(false);
    const pendingMultiselectClickRef = useRef<{
        point: {blockId: string; offset: number};
        x: number;
        y: number;
    } | null>(null);
    const pendingTextDragRef = useRef<{
        pointerId: number;
        anchor: {blockId: string; offset: number};
        startX: number;
        startY: number;
        dragging: boolean;
    } | null>(null);
    const suppressNextMouseSelectionRef = useRef(false);
    const pendingAddSelectionClickRef = useRef<{
        point: {blockId: string; offset: number};
        x: number;
        y: number;
    } | null>(null);
    const pendingDisplayInputRenderRef = useRef<{label: string; started: number} | null>(null);
    const pendingDomSelectionRef = useRef<{started: number} | null>(null);
    const pendingDomSelectionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pendingImageUploadSelectionRef = useRef<RetainedSelectionSet | null>(null);
    const linkHoverHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const codeHoverHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [localHasFocus, setLocalHasFocus] = useState(false);
    const [localIsExtendingSelection, setLocalIsExtendingSelection] = useState(false);
    const [localDragSelection, setLocalDragSelection] = useState<EditorSelection | null>(null);
    const [hasTextDragGesture, setHasTextDragGesture] = useState(false);
    const [commentsOpen, setCommentsOpen] = useState(false);
    const [commentFocusRequest, setCommentFocusRequest] = useState<CommentFocusRequest | null>(
        null,
    );
    const [lastEditedCommentBodyByAnnotation, setLastEditedCommentBodyByAnnotation] = useState<
        Record<string, string>
    >({});
    const [commentGutterTops, setCommentGutterTops] = useState<Record<string, number>>({});
    const [localActiveAnnotationBodySelection, setLocalActiveAnnotationBodySelection] =
        useState<EditorSelection | null>(null);
    const [linkPopover, setLinkPopover] = useState<LinkPopoverState | null>(null);
    const [linkHoverPopover, setLinkHoverPopover] = useState<LinkHoverPopoverState | null>(null);
    const [codePopover, setCodePopover] = useState<CodePopoverState | null>(null);
    const [codeHoverPopover, setCodeHoverPopover] = useState<CodeHoverPopoverState | null>(null);
    const [embedPopover, setEmbedPopover] = useState<EmbedPopoverState | null>(null);
    const [slashMenu, setSlashMenu] = useState<SlashMenuState | null>(null);
    const [localPollModesByBlockId, setLocalPollModesByBlockId] = useState<
        Record<string, PollEditorMode>
    >({});
    const [localSlideDeckUiByBlockId, setLocalSlideDeckUiByBlockId] = useState<Record<string, SlideDeckUiState>>({});
    const [localOrphanSlideModesByBlockId, setLocalOrphanSlideModesByBlockId] = useState<
        Record<string, OrphanSlideDisplayMode>
    >({});
    const [localPendingInlineMarks, setLocalPendingInlineMarks] = useState<PendingInlineMarks>({});
    const [retainedInlineMarks, setRetainedInlineMarks] = useState<RetainedInlineMarkSessionMap>(
        {},
    );
    const liveOverlayInputs = hostRuntime?.liveOverlayInputs;
    const hasFocus = liveOverlayInputs?.hasFocus ?? localHasFocus;
    const isExtendingSelection =
        liveOverlayInputs?.isExtendingSelection ?? localIsExtendingSelection;
    const dragSelection = liveOverlayInputs?.dragSelection ?? localDragSelection;
    const activeAnnotationBodySelection =
        liveOverlayInputs?.activeAnnotationBodySelection ?? localActiveAnnotationBodySelection;
    const pendingInlineMarks =
        liveOverlayInputs?.pendingInlineMarks ?? localPendingInlineMarks;
    const pollModesByBlockId =
        hostRuntime?.perBlockUi.pollModesByBlockId ?? localPollModesByBlockId;
    const slideDeckUiByBlockId =
        hostRuntime?.perBlockUi.slideDeckUiByBlockId ?? localSlideDeckUiByBlockId;
    const orphanSlideModesByBlockId =
        hostRuntime?.perBlockUi.orphanSlideModesByBlockId ?? localOrphanSlideModesByBlockId;
    const setHasFocus = useStableEvent((value: boolean) => {
        const runtime = latestHostRuntimeRef.current;
        if (runtime) {
            runtime.actions.updateLiveOverlayInputs((current) =>
                current.hasFocus === value ? current : {...current, hasFocus: value},
            );
        } else {
            setLocalHasFocus(value);
        }
    });
    const setIsExtendingSelection = useStableEvent((value: boolean) => {
        const runtime = latestHostRuntimeRef.current;
        if (runtime) {
            runtime.actions.updateLiveOverlayInputs((current) =>
                current.isExtendingSelection === value
                    ? current
                    : {...current, isExtendingSelection: value},
            );
        } else {
            setLocalIsExtendingSelection(value);
        }
    });
    const setDragSelection = useStableEvent((value: EditorSelection | null) => {
        const runtime = latestHostRuntimeRef.current;
        if (runtime) {
            runtime.actions.updateLiveOverlayInputs((current) =>
                current.dragSelection === value ? current : {...current, dragSelection: value},
            );
        } else {
            setLocalDragSelection(value);
        }
    });
    const setActiveAnnotationBodySelection = useStableEvent((value: EditorSelection | null) => {
        const runtime = latestHostRuntimeRef.current;
        if (runtime) {
            runtime.actions.updateLiveOverlayInputs((current) =>
                current.activeAnnotationBodySelection === value
                    ? current
                    : {...current, activeAnnotationBodySelection: value},
            );
        } else {
            setLocalActiveAnnotationBodySelection(value);
        }
    });
    const setPendingInlineMarks = useStableEvent(
        (update: PendingInlineMarks | ((current: PendingInlineMarks) => PendingInlineMarks)) => {
            const runtime = latestHostRuntimeRef.current;
            if (runtime) {
                runtime.actions.updateLiveOverlayInputs((current) => {
                    const next =
                        typeof update === 'function' ? update(current.pendingInlineMarks) : update;
                    return next === current.pendingInlineMarks
                        ? current
                        : {...current, pendingInlineMarks: next};
                });
            } else {
                setLocalPendingInlineMarks(update);
            }
        },
    );
    const setPollModesByBlockId = useStableEvent(
        (
            update:
                | Record<string, PollEditorMode>
                | ((current: Readonly<Record<string, PollEditorMode>>) =>
                      Readonly<Record<string, PollEditorMode>>),
        ) => {
            const runtime = latestHostRuntimeRef.current;
            if (runtime) {
                runtime.actions.updatePollModesByBlockId((current) =>
                    typeof update === 'function' ? update(current) : update,
                );
            } else {
                setLocalPollModesByBlockId(update as SetStateAction<Record<string, PollEditorMode>>);
            }
        },
    );
    const setSlideDeckUiByBlockId = useStableEvent(
        (
            update:
                | Record<string, SlideDeckUiState>
                | ((current: Readonly<Record<string, SlideDeckUiState>>) =>
                      Readonly<Record<string, SlideDeckUiState>>),
        ) => {
            const runtime = latestHostRuntimeRef.current;
            if (runtime) {
                runtime.actions.updateSlideDeckUiByBlockId((current) =>
                    typeof update === 'function' ? update(current) : update,
                );
            } else {
                setLocalSlideDeckUiByBlockId(update as SetStateAction<Record<string, SlideDeckUiState>>);
            }
        },
    );
    const setOrphanSlideModesByBlockId = useStableEvent(
        (
            update:
                | Record<string, OrphanSlideDisplayMode>
                | ((current: Readonly<Record<string, OrphanSlideDisplayMode>>) =>
                      Readonly<Record<string, OrphanSlideDisplayMode>>),
        ) => {
            const runtime = latestHostRuntimeRef.current;
            if (runtime) {
                runtime.actions.updateOrphanSlideModesByBlockId((current) =>
                    typeof update === 'function' ? update(current) : update,
                );
            } else {
                setLocalOrphanSlideModesByBlockId(
                    update as SetStateAction<Record<string, OrphanSlideDisplayMode>>,
                );
            }
        },
    );
    const previousDocumentViewRef = useRef<BlockDocumentView | null>(null);
    const documentView = useMemo(
        () =>
            hostRuntime?.documentView ??
            buildBlockDocumentView({
                state: replica.state,
                registry,
                previousView: previousDocumentViewRef.current,
            }),
        [hostRuntime?.documentView, registry, replica.state],
    );
    useEffect(() => {
        previousDocumentViewRef.current = documentView;
    }, [documentView]);
    const previousOverlayViewRef = useRef<EditorOverlayView | null>(null);
    const overlayView = useMemo(
        () =>
            hostRuntime?.overlayView ?? buildEditorOverlayView({
                documentView,
                selection: replica.selection,
                previousView: previousOverlayViewRef.current,
                dragSelection,
                activeAnnotationBodySelection,
                floatingDestinationEnabled,
                pendingInlineMarks,
                activeInlineMarkTypes,
                hasFocus,
                isExtendingSelection,
            }),
        [
            activeAnnotationBodySelection,
            activeInlineMarkTypes,
            dragSelection,
            floatingDestinationEnabled,
            hasFocus,
            isExtendingSelection,
            pendingInlineMarks,
            documentView,
            hostRuntime?.overlayView,
            replica.selection,
        ],
    );
    useEffect(() => {
        previousOverlayViewRef.current = overlayView;
    }, [overlayView]);
    const {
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
        renderTree,
        charIdsByBlock,
        visibleBlockIdSet,
        orderedListNumbers,
    } = documentView;
    const {
        resolvedSelectionSet,
        primaryResolvedSelection,
        selectedPopoverSelection,
        selectedPopoverIds,
        selectedPopoverIdsKey,
        selectedBlockType,
        activeInlineMarks,
        decorationsByBlock,
        blockLevelDecorationsByBlock,
    } = overlayView;
    const selectedPopoverSelectionKey = editorSelectionKey(selectedPopoverSelection);
    const layoutEligibleBlockIds = useMemo(() => positionedLayoutEligibleBlockIds(renderTree), [renderTree]);
    const [cellDragBlockDropTarget, setCellDragBlockDropTarget] = useState<DropTarget | null>(null);

    const focusBlockSelectionTarget = useCallback((editorSelection?: EditorSelection | null) => {
        const domSelection = window.getSelection();
        if (domSelection) domSelection.removeAllRanges();
        pendingBlockSelectionFocusRef.current = editorSelection ?? null;
        const focusBlockId = editorSelection
            ? focusPointFromRegistry(registry, replica.state, editorSelection).blockId
            : null;
        const target =
            editorSelection?.type === 'table-cells'
                ? rootRef.current?.querySelector<HTMLElement>(
                      `.tableCell[data-cell-id="${CSS.escape(focusBlockId ?? '')}"]`,
                  )
                : focusBlockId
                  ? rootRef.current?.querySelector<HTMLElement>(
                        `.slideViewport[data-slide-id="${CSS.escape(focusBlockId)}"], [data-block-id="${CSS.escape(focusBlockId)}"]`,
                    )
                  : null;
        suppressNextBlockFocusSelectionRef.current = true;
        suppressNextBlockKeySelectionRef.current = true;
        const focusTarget = target ?? rootRef.current;
        focusTarget?.focus({preventScroll: true});
        window.getSelection()?.removeAllRanges();
        if (target && !target.matches('.slideViewport:not(.slideViewport-presentation)')) {
            pendingBlockSelectionFocusRef.current = null;
        }
    }, [registry, replica.state]);

    const submitCommand = useCallback(
        (command: (replica: Replica) => SubmittedCommandResult, options: SubmitCommandOptions = {}) => {
            onCommand((current) => {
                const result = command(current);
                const resultOptions = {...options, ...result.submit};
                if (resultOptions.constrainFullscreenSlideSelection === false) return result;
                if (!blockRenderFeatures.has('slide_deck')) return result;
                const constrained = constrainSelectionToFullscreenSlide(
                    result.state,
                    result.selection,
                    slideDeckUiByBlockId,
                );
                if (!constrained.fallbackSelection) return result;
                focusBlockSelectionTarget(constrained.fallbackSelection);
                return {...result, selection: constrained.selection};
            });
        },
        [blockRenderFeatures, focusBlockSelectionTarget, onCommand, slideDeckUiByBlockId],
    );

    const {
        draggingId,
        draggingSubtreeIds,
        dropTarget,
        status: dragStatus,
        registerRow,
        startDrag,
    } = useBlockReorder({
        blocks: blocks.map(({id, depth, parentId}) => ({id, depth, parentId})),
        onMove: (blockIds, target) =>
            submitCommand((current) => {
                let working = current.state;
                const ops: Array<Op<DefaultBlockEditorMeta>> = [];
                if (target.type === 'table-cell-slot') {
                    const orderedBlockIds = orderDraggedBlockIdsForCellSlot(current.state, blockIds);
                    for (const blockId of orderedBlockIds) {
                        const result = moveBlockToTableCellSlot(
                            working,
                            blockId,
                            target.target,
                            makeCommandContext(current),
                        );
                        working = result.state;
                        ops.push(...result.ops);
                    }
                    return {state: working, ops, selection: current.selection};
                }
                const orderedBlockIds = orderDraggedBlockIds(current.state, blockIds, target);
                for (const blockId of orderedBlockIds) {
                    const result = moveBlock(
                        working,
                        blockId,
                        target,
                        makeCommandContext(current),
                    );
                    working = result.state;
                    ops.push(...result.ops);
                }
                return {state: working, ops, selection: current.selection};
            }),
    });
    const blockDragStore = useMemo(() => createBlockEditorDragStore(), []);
    useLayoutEffect(() => {
        blockDragStore.update(dragStatus, cellDragBlockDropTarget);
    }, [blockDragStore, cellDragBlockDropTarget, dragStatus]);

    const scheduleSelectionRestore = useCallback((selection: EditorSelection) => {
        if (selection.type === 'caret') {
            pendingCaretRestoreBlockIdRef.current = selection.point.blockId;
            pendingSelectionRestoreRef.current = null;
            return;
        }
        if (selection.type !== 'range') {
            pendingCaretRestoreBlockIdRef.current = null;
            pendingSelectionRestoreRef.current = null;
            return;
        }
        pendingCaretRestoreBlockIdRef.current = null;
        pendingSelectionRestoreRef.current = selection;
    }, []);

    const {
        activePopovers,
        cancelPopoverHide,
        closeAllPopovers,
        closeDeepestPopover,
        schedulePopoverHideFromPointer,
        setPopoverFocusPinned,
        showPopover,
    } = useAnnotationPopoverController({
        enabled: floatingDestinationEnabled,
        rootRef,
        selectedPopoverIds,
        selectedPopoverIdsKey,
        selectedPopoverSelectionKey,
    });

    const resetVerticalCaretIntent = useCallback(() => {
        verticalCaretXRef.current = null;
    }, []);

    const clearPendingInlineMarks = useCallback(() => {
        setPendingInlineMarks((current) =>
            hasPendingInlineMarks(current) && !hasRetainedInlineMarkSessions(retainedInlineMarks)
                ? {}
                : current,
        );
    }, [retainedInlineMarks]);

    const onInputMeasured = useStableEvent((label: string, ms: number) =>
        latestCallbacksRef.current.onKeyPerfSample?.({label, ms}),
    );

    const onDisplayInputRenderStarted = useCallback((label: string, started: number) => {
        pendingDisplayInputRenderRef.current = {label, started};
    }, []);

    useLayoutEffect(() => {
        const pending = pendingDisplayInputRenderRef.current;
        if (!pending) return;
        pendingDisplayInputRenderRef.current = null;
        onKeyPerfSample?.({
            label: `Render ${pending.label}`,
            ms: performance.now() - pending.started,
        });
    });

    useLayoutEffect(() => {
        const onSelectionChange = () => {
            const pending = pendingDomSelectionRef.current;
            const root = rootRef.current;
            if (!pending || !root || !readSelectionFromDom(root)) return;
            pendingDomSelectionRef.current = null;
            if (pendingDomSelectionTimerRef.current) {
                clearTimeout(pendingDomSelectionTimerRef.current);
                pendingDomSelectionTimerRef.current = null;
            }
            onKeyPerfSample?.({
                label: 'DOM selection',
                ms: performance.now() - pending.started,
            });
        };
        document.addEventListener('selectionchange', onSelectionChange);
        return () => document.removeEventListener('selectionchange', onSelectionChange);
    }, [onKeyPerfSample]);

    const nextSelectionId = useCallback(() => `sel-${nextSelectionIdRef.current++}`, []);

    const requestCommentFocus = useCallback(
        (blockId: string | null | undefined, selection?: EditorSelection) => {
            if (!blockId) return;
            setCommentFocusRequest({blockId, selection, token: nextCommentFocusTokenRef.current++});
        },
        [],
    );

    const recordCommentBodyActivity = useCallback((annotationId: string, bodyBlockId: string) => {
        setLastEditedCommentBodyByAnnotation((current) =>
            current[annotationId] === bodyBlockId
                ? current
                : {...current, [annotationId]: bodyBlockId},
        );
    }, []);

    const focusBodyBlockForAnnotation = useCallback(
        (annotation: RenderedAnnotation): string | null => {
            const bodyIds = annotation.bodyBlocks.map((block) => block.id);
            const lastEdited = lastEditedCommentBodyByAnnotation[annotation.id];
            if (lastEdited && bodyIds.includes(lastEdited)) return lastEdited;
            return bodyIds.at(-1) ?? bodyIds[0] ?? null;
        },
        [lastEditedCommentBodyByAnnotation],
    );

    const handleSidebarCommentCreated = useCallback(
        (result: ReturnType<typeof createAnnotation>) => {
            if (!result.ops.length || !result.annotationId || !result.bodyBlockId) return;
            const annotationId = lamportToString(result.annotationId);
            setCommentsOpen(true);
            recordCommentBodyActivity(annotationId, result.bodyBlockId);
            requestCommentFocus(result.bodyBlockId);
        },
        [recordCommentBodyActivity, requestCommentFocus],
    );

    useLayoutEffect(() => {
        const root = rootRef.current;
        const content = editorContentRef.current;
        if (!root || !content || !sidebarAnnotations.length) {
            setCommentGutterTops((current) => (Object.keys(current).length ? {} : current));
            return;
        }

        const measure = () => {
            const contentRect = content.getBoundingClientRect();
            const rootRect = root.getBoundingClientRect();
            const minTop = Math.max(12, rootRect.top - contentRect.top + 12);
            const maxTop = Math.max(minTop, rootRect.bottom - contentRect.top - 12);
            const desired = sidebarAnnotations.map((annotation, index) => {
                const selector = `[data-sidebar-annotation-ids~="${CSS.escape(annotation.id)}"]`;
                const trigger = root.querySelector<HTMLElement>(selector);
                const triggerRect = trigger?.getBoundingClientRect();
                if (triggerRect && (triggerRect.height || triggerRect.top)) {
                    return {
                        id: annotation.id,
                        top: triggerRect.top - contentRect.top + triggerRect.height / 2,
                    };
                }

                const range = visibleRangesForMark(
                    replica.state,
                    annotation.mark,
                    annotationVirtualParents(replica.state),
                )[0];
                if (range) {
                    const block = root.querySelector<HTMLElement>(
                        `[data-block-id="${CSS.escape(range.blockId)}"]`,
                    );
                    const blockRect = block?.getBoundingClientRect();
                    if (blockRect && (blockRect.height || blockRect.top)) {
                        return {
                            id: annotation.id,
                            top: blockRect.top - contentRect.top + blockRect.height / 2,
                        };
                    }
                }

                return {id: annotation.id, top: minTop + index * 24};
            });

            desired.sort((a, b) => a.top - b.top);
            const next: Record<string, number> = {};
            let previousTop = minTop - 24;
            for (const item of desired) {
                const top = Math.min(maxTop, Math.max(minTop, item.top, previousTop + 24));
                next[item.id] = top;
                previousTop = top;
            }
            setCommentGutterTops((current) => (numberRecordEquals(current, next) ? current : next));
        };

        measure();
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
    }, [commentsOpen, replica.state, sidebarAnnotationKey]);

    useLayoutEffect(() => {
        pendingCaretRestoreBlockIdRef.current = null;
        pendingSelectionRestoreRef.current = null;
        verticalCaretXRef.current = null;
        pendingMultiselectClickRef.current = null;
        pendingAddSelectionClickRef.current = null;
        pendingTextDragRef.current = null;
        suppressNextMouseSelectionRef.current = false;
        pendingDomSelectionRef.current = null;
        if (pendingDomSelectionTimerRef.current) clearTimeout(pendingDomSelectionTimerRef.current);
        pendingDomSelectionTimerRef.current = null;
        handledTripleClickRef.current = false;
        handledNavigationKeyRef.current = false;
        const externalRuntime = latestHostRuntimeRef.current;
        if (externalRuntime) {
            externalRuntime.actions.resetEditorUi();
        } else {
            setLocalIsExtendingSelection(false);
            setLocalDragSelection(null);
            setLocalPollModesByBlockId({});
            setLocalPendingInlineMarks({});
        }
        setHasTextDragGesture(false);
        setLinkPopover(null);
        setLinkHoverPopover(null);
        setCodePopover(null);
        setCodeHoverPopover(null);
        setEmbedPopover(null);
        setSlashMenu(null);
        setRetainedInlineMarks({});
        if (linkHoverHideTimerRef.current) clearTimeout(linkHoverHideTimerRef.current);
        linkHoverHideTimerRef.current = null;
        if (codeHoverHideTimerRef.current) clearTimeout(codeHoverHideTimerRef.current);
        codeHoverHideTimerRef.current = null;
    }, [resetSignal]);

    useLayoutEffect(
        () => () => {
            if (linkHoverHideTimerRef.current) clearTimeout(linkHoverHideTimerRef.current);
            if (codeHoverHideTimerRef.current) clearTimeout(codeHoverHideTimerRef.current);
            if (pendingDomSelectionTimerRef.current) {
                clearTimeout(pendingDomSelectionTimerRef.current);
            }
        },
        [],
    );

    useLayoutEffect(() => {
        if (!slashMenu) return;
        const nextPosition = slashPopoverPositionFromTrigger(rootRef.current, slashMenu);
        if (!nextPosition) return;
        if (
            Math.abs(nextPosition.top - slashMenu.top) < 0.5 &&
            Math.abs(nextPosition.left - slashMenu.left) < 0.5
        ) {
            return;
        }
        setSlashMenu((current) => (current ? {...current, ...nextPosition} : current));
    }, [replica.state, slashMenu]);

    const captureSelection = useCallback(
        (event: MouseEvent | KeyboardEvent) => {
            if (event.type === 'mouseup') {
                resetVerticalCaretIntent();
                setIsExtendingSelection(false);
                if ('detail' in event && event.detail === 3 && handledTripleClickRef.current) {
                    handledTripleClickRef.current = false;
                    return;
                }
            } else if (
                'key' in event &&
                event.type === 'keyup' &&
                isPlainArrowKey(event.key) &&
                handledNavigationKeyRef.current
            ) {
                handledNavigationKeyRef.current = false;
                return;
            } else if ('key' in event && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
                resetVerticalCaretIntent();
            }
            const root = rootRef.current;
            if (!root) return;
            if (event.type === 'mouseup' && suppressNextMouseSelectionRef.current) {
                suppressNextMouseSelectionRef.current = false;
                return;
            }
            if (event.type === 'mouseup' && pendingMultiselectClickRef.current) {
                const pendingClick = pendingMultiselectClickRef.current;
                pendingMultiselectClickRef.current = null;
                if (isSameClick(pendingClick, event)) {
                    const selection = caret(pendingClick.point.blockId, pendingClick.point.offset);
                    scheduleSelectionRestore(selection);
                    submitCommand((current) => ({
                        state: current.state,
                        ops: [],
                        selection: replaceSelectionSet(
                            current.state,
                            selection,
                            current.selection.primaryId,
                        ),
                    }));
                    return;
                }
            }
            if (event.type === 'mouseup' && pendingAddSelectionClickRef.current) {
                const pendingClick = pendingAddSelectionClickRef.current;
                pendingAddSelectionClickRef.current = null;
                if (
                    isSameClick(pendingClick, event) &&
                    'metaKey' in event &&
                    (event.metaKey || event.ctrlKey)
                ) {
                    const selection = caret(pendingClick.point.blockId, pendingClick.point.offset);
                    scheduleSelectionRestore(selection);
                    submitCommand((current) => ({
                        state: current.state,
                        ops: [],
                        selection: appendSelection(
                            current.state,
                            current.selection,
                            selection,
                            nextSelectionId(),
                        ),
                    }));
                    return;
                }
            }
            const selection = readSelectionFromDom(root);
            if (!selection) return;
            if (event.type === 'mouseup' && 'detail' in event && event.detail === 3) {
                scheduleSelectionRestore(selection);
                submitCommand((current) => ({
                    state: current.state,
                    ops: [],
                    selection: occurrenceSelectionSet(
                        current.state,
                        selection,
                        nextSelectionId,
                        current.selection,
                    ),
                }));
                return;
            }
            const addSelection = 'metaKey' in event && (event.metaKey || event.ctrlKey);
            if (
                event.type === 'mouseup' &&
                !addSelection &&
                resolvedSelectionSet.entries.length === 1 &&
                editorSelectionKey(selection) === editorSelectionKey(primaryResolvedSelection)
            ) {
                return;
            }
            scheduleSelectionRestore(selection);
            submitCommand((current) => ({
                state: current.state,
                ops: [],
                selection: addSelection
                    ? appendSelectionFromRegistry(
                          registry,
                          current.state,
                          current.selection,
                          selection,
                          nextSelectionId(),
                      )
                    : event.type === 'keyup'
                      ? replacePrimarySelectionFromRegistry(registry, current.state, current.selection, selection)
                      : replaceSelectionSetFromRegistry(registry, current.state, selection, current.selection.primaryId),
            }));
        },
        [
            clearPendingInlineMarks,
            nextSelectionId,
            registry,
            submitCommand,
            primaryResolvedSelection,
            resetVerticalCaretIntent,
            resolvedSelectionSet.entries.length,
            scheduleSelectionRestore,
        ],
    );

    const captureMouseDown = useCallback(
        (event: MouseEvent<HTMLElement>) => {
            const elementConstructor = event.currentTarget.ownerDocument.defaultView?.Element;
            if (
                elementConstructor &&
                event.target instanceof elementConstructor &&
                !event.target.closest('[data-popover-id]')
            ) {
                closeAllPopovers();
            }
            if (
                elementConstructor &&
                event.target instanceof elementConstructor &&
                !event.target.closest('.linkFloatingPopover')
            ) {
                setLinkPopover(null);
                setLinkHoverPopover(null);
                if (linkHoverHideTimerRef.current) clearTimeout(linkHoverHideTimerRef.current);
                linkHoverHideTimerRef.current = null;
            }
            if (
                elementConstructor &&
                event.target instanceof elementConstructor &&
                !event.target.closest('.codeFloatingPopover')
            ) {
                setCodePopover(null);
                setCodeHoverPopover(null);
                if (codeHoverHideTimerRef.current) clearTimeout(codeHoverHideTimerRef.current);
                codeHoverHideTimerRef.current = null;
            }
            if (
                elementConstructor &&
                event.target instanceof elementConstructor &&
                !event.target.closest('.slashCommandPopover')
            ) {
                setSlashMenu(null);
            }
            setIsExtendingSelection(
                event.detail <= 1 && !event.shiftKey && (event.metaKey || event.ctrlKey),
            );
            const root = rootRef.current;
            if (!root) return;
            const point = readPointFromMouseEvent(root, event.nativeEvent);
            if (!point) return;
            if (pendingDomSelectionTimerRef.current) {
                clearTimeout(pendingDomSelectionTimerRef.current);
            }
            pendingDomSelectionRef.current = {started: performance.now()};
            pendingDomSelectionTimerRef.current = setTimeout(() => {
                pendingDomSelectionRef.current = null;
                pendingDomSelectionTimerRef.current = null;
            }, 1000);

            if (
                event.detail <= 1 &&
                (event.metaKey || event.ctrlKey) &&
                !event.shiftKey &&
                !event.altKey
            ) {
                pendingAddSelectionClickRef.current = {
                    point,
                    x: event.clientX,
                    y: event.clientY,
                };
                return;
            }

            if (
                event.detail <= 1 &&
                resolvedSelectionSet.entries.length > 1 &&
                !event.metaKey &&
                !event.ctrlKey &&
                !event.shiftKey &&
                !event.altKey
            ) {
                pendingMultiselectClickRef.current = {
                    point,
                    x: event.clientX,
                    y: event.clientY,
                };
                return;
            }

            if (event.detail !== 3) return;

            event.preventDefault();
            handledTripleClickRef.current = true;
            resetVerticalCaretIntent();
            const selection = caret(point.blockId, point.offset);
            submitCommand((current) => {
                const nextSelection = occurrenceSelectionSet(
                    current.state,
                    selection,
                    nextSelectionId,
                    current.selection,
                );
                scheduleSelectionRestore(
                    primarySelection(resolveSelectionSet(current.state, nextSelection)),
                );
                return {
                    state: current.state,
                    ops: [],
                    selection: nextSelection,
                };
            });
        },
        [
            nextSelectionId,
            closeAllPopovers,
            submitCommand,
            resetVerticalCaretIntent,
            resolvedSelectionSet.entries.length,
            scheduleSelectionRestore,
        ],
    );

    const startTextDragSelection = useCallback((event: PointerEvent<HTMLElement>) => {
        if (!event.isPrimary || event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) {
            return;
        }
        const root = rootRef.current;
        if (!root) return;
        const elementConstructor = event.currentTarget.ownerDocument.defaultView?.Element;
        if (!elementConstructor || !(event.target instanceof elementConstructor)) return;
        if (
            event.target.closest(
                'button,input,select,textarea,[data-popover-id],[contenteditable="false"],.blockAffordance,.tableRowDrag,.tableColumnInsert,.tableRowInsertControl',
            )
        ) {
            return;
        }
        const editable = event.target.closest('[data-block-id]');
        if (!editable || !root.contains(editable)) return;
        const point = readPointFromMouseEvent(root, event.nativeEvent);
        if (!point) return;
        pendingTextDragRef.current = {
            pointerId: event.pointerId,
            anchor: point,
            startX: event.clientX,
            startY: event.clientY,
            dragging: false,
        };
        setHasTextDragGesture(true);
    }, []);

    useLayoutEffect(() => {
        if (!hasTextDragGesture) return;
        const pending = pendingTextDragRef.current;
        if (!pending) {
            setHasTextDragGesture(false);
            return;
        }

        const onPointerMove = (event: globalThis.PointerEvent) => {
            const current = pendingTextDragRef.current;
            const root = rootRef.current;
            if (!current || !root || event.pointerId !== current.pointerId) return;
            const deltaX = event.clientX - current.startX;
            const deltaY = event.clientY - current.startY;
            if (!current.dragging && Math.hypot(deltaX, deltaY) < 4) return;
            const focus = readPointFromMouseEvent(root, event);
            if (!focus) return;
            event.preventDefault();
            window.getSelection()?.removeAllRanges();
            current.dragging = true;
            const selection: EditorSelection =
                current.anchor.blockId === focus.blockId && current.anchor.offset === focus.offset
                    ? caret(focus.blockId, focus.offset)
                    : {type: 'range', anchor: current.anchor, focus};
            setDragSelection(selection);
        };

        const onPointerUp = (event: globalThis.PointerEvent) => {
            const current = pendingTextDragRef.current;
            const root = rootRef.current;
            if (!current || !root || event.pointerId !== current.pointerId) return;
            pendingTextDragRef.current = null;
            setHasTextDragGesture(false);
            const focus = readPointFromMouseEvent(root, event);
            const committed =
                current.dragging && focus
                    ? current.anchor.blockId === focus.blockId && current.anchor.offset === focus.offset
                        ? caret(focus.blockId, focus.offset)
                        : ({type: 'range', anchor: current.anchor, focus} satisfies EditorSelection)
                    : null;
            setDragSelection(null);
            if (!committed) return;
            event.preventDefault();
            suppressNextMouseSelectionRef.current = true;
            scheduleSelectionRestore(committed);
            submitCommand((currentReplica) => ({
                state: currentReplica.state,
                ops: [],
                selection: replaceSelectionSet(
                    currentReplica.state,
                    committed,
                    currentReplica.selection.primaryId,
                ),
            }));
        };

        const onPointerCancel = (event: globalThis.PointerEvent) => {
            const current = pendingTextDragRef.current;
            if (!current || event.pointerId !== current.pointerId) return;
            pendingTextDragRef.current = null;
            setHasTextDragGesture(false);
            setDragSelection(null);
        };

        window.addEventListener('pointermove', onPointerMove, {passive: false});
        window.addEventListener('pointerup', onPointerUp, {passive: false});
        window.addEventListener('pointercancel', onPointerCancel);
        return () => {
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onPointerCancel);
        };
    }, [hasTextDragGesture, scheduleSelectionRestore, submitCommand]);

    const liveSelectionSet = useCallback((current: Replica): RetainedSelectionSet => {
        const root = rootRef.current;
        const selection = root ? readSelectionFromDom(root) : null;
        return selection
            ? replacePrimarySelectionFromRegistry(registry, current.state, current.selection, selection)
            : current.selection;
    }, [registry]);

    const runEditCommand = useCallback(
        (command: (current: Replica, selection: RetainedSelectionSet) => MultiCommandResult) => {
            submitCommand((current) => {
                resetVerticalCaretIntent();
                const retainedSelection = current.selection;
                const currentPrimary = primarySelection(
                    resolveSelectionSetFromRegistry(registry, current.state, retainedSelection),
                );
                const selection = isBlockLevelSelection(currentPrimary)
                    ? retainedSelection
                    : liveSelectionSet(current);
                const result = command(current, selection);
                const primaryResultSelection = primarySelection(
                    resolveSelectionSetFromRegistry(registry, result.state, result.selection),
                );
                scheduleSelectionRestore(primaryResultSelection);
                return result;
            });
        },
        [liveSelectionSet, registry, resetVerticalCaretIntent, scheduleSelectionRestore, submitCommand],
    );

    const makePluginCommandContext = useCallback(
        (
            current: Replica,
            selection: RetainedSelectionSet = current.selection,
        ): BlockEditorCommandContext<DefaultBlockEditorMeta> => {
            const resolve = (target: RetainedSelectionSet = selection) =>
                resolveSelectionSetFromRegistry(registry, current.state, target);
            return {
                state: current.state,
                selection,
                clock: {
                    actor: current.actor,
                    nextTs: () => nextReplicaTs(current),
                },
                registry,
                selectionServices: {
                    live: () => liveSelectionSet(current),
                    resolve,
                    primary: (target) => primarySelection(resolve(target)),
                    replacePrimary: (target, nextPrimary) =>
                        replacePrimarySelectionFromRegistry(registry, current.state, target, nextPrimary),
                    restoreEffect: (nextSelection) => ({type: 'restore-selection', selection: nextSelection}),
                },
                inlineMarks: {
                    pending: pendingInlineMarks,
                    retained: retainedInlineMarks,
                },
                host: {
                    activeAnnotationBodySelection,
                    linkPopoverPosition: rootRef.current
                        ? linkPopoverPositionFromSelection(rootRef.current)
                        : null,
                    codePopoverPosition: rootRef.current
                        ? linkPopoverPositionFromSelection(rootRef.current)
                        : null,
                    inlineEmbedPopoverPosition: rootRef.current
                        ? linkPopoverPositionFromSelection(rootRef.current)
                        : null,
                },
                user: {id: userId},
            };
        },
        [
            activeAnnotationBodySelection,
            liveSelectionSet,
            pendingInlineMarks,
            registry,
            retainedInlineMarks,
            userId,
        ],
    );

    const applyCommandEffects = useCallback(
        (effects: readonly BlockEditorCommandHostEffect[] = []) => {
            for (const effect of effects) {
                switch (effect.type) {
                    case 'clear-vertical-caret-intent':
                        resetVerticalCaretIntent();
                        break;
                    case 'restore-selection':
                        scheduleSelectionRestore(effect.selection);
                        break;
                    case 'focus-selection-target':
                        focusBlockSelectionTarget(effect.selection);
                        break;
                    case 'clear-pending-inline-marks':
                        clearPendingInlineMarks();
                        break;
                    case 'set-pending-inline-mark':
                        setPendingInlineMarks((currentMarks) => ({
                            ...currentMarks,
                            [effect.markType]: effect.active,
                        }));
                        break;
                    case 'set-retained-inline-marks': {
                        const retained: RetainedInlineMarkSessionMap = {};
                        for (const [markType, sessions] of Object.entries(effect.retained)) {
                            retained[markType] = [...sessions];
                        }
                        setRetainedInlineMarks(retained);
                        break;
                    }
                    case 'open-link-popover':
                        setLinkPopover({
                            ranges: [...effect.ranges],
                            href: effect.href,
                            ...effect.position,
                        });
                        break;
                    case 'close-link-popover':
                        setLinkPopover(null);
                        break;
                    case 'open-code-popover':
                        setCodePopover({
                            ranges: [...effect.ranges],
                            language: effect.language,
                            ...effect.position,
                        });
                        break;
                    case 'close-code-popover':
                        setCodePopover(null);
                        break;
                    case 'open-inline-embed-popover':
                        setEmbedPopover({
                            charId: effect.charId,
                            type: effect.embedType,
                            value: effect.value,
                            ...effect.position,
                        });
                        break;
                    case 'close-inline-embed-popover':
                        setEmbedPopover(null);
                        break;
                    case 'request-image-upload':
                        pendingImageUploadSelectionRef.current = effect.selection;
                        break;
                    case 'set-poll-mode':
                        if (effect.mode === 'view' || effect.mode === 'edit') {
                            const mode: PollEditorMode = effect.mode;
                            setPollModesByBlockId((current) => ({
                                ...current,
                                [effect.blockId]: mode,
                            }));
                        }
                        break;
                    case 'set-slide-deck-current-slide':
                        setSlideDeckUiByBlockId((ui) => ({
                            ...ui,
                            [effect.deckId]: {
                                mode: ui[effect.deckId]?.mode ?? 'overview',
                                currentSlideId: effect.slideId,
                                fullScreen: ui[effect.deckId]?.fullScreen ?? false,
                            },
                        }));
                        break;
                    case 'open-annotation-sidebar':
                        setCommentsOpen(true);
                        break;
                    case 'focus-annotation-body':
                        requestCommentFocus(effect.blockId, effect.selection);
                        break;
                    case 'record-annotation-body-activity':
                        recordCommentBodyActivity(effect.annotationId, effect.bodyBlockId);
                        break;
                }
            }
        },
        [
            clearPendingInlineMarks,
            focusBlockSelectionTarget,
            recordCommentBodyActivity,
            requestCommentFocus,
            resetVerticalCaretIntent,
            scheduleSelectionRestore,
        ],
    );

    const runPluginCommandInTransaction = useCallback(
        (
            current: Replica,
            command: BlockEditorAnyCommand,
            initialSelection: RetainedSelectionSet = current.selection,
            initialState: CachedState<DefaultBlockEditorMeta> = current.state,
        ): MultiCommandResult & {effects: BlockEditorCommandHostEffect[]; submit?: SubmitCommandOptions} => {
            const effects: BlockEditorCommandHostEffect[] = [];
            const ops: Array<Op<DefaultBlockEditorMeta>> = [];
            const queue: BlockEditorAnyCommand[] = [command];
            const workingReplica: Replica = {
                ...current,
                state: initialState,
                selection: initialSelection,
            };
            let workingSelection = initialSelection;
            let commandLabel: string | undefined;
            let pollVote: PollVoteCommandData | undefined;
            let submitOptions: SubmitCommandOptions | undefined;

            while (queue.length) {
                const nextCommand = queue.shift()!;
                const handler = registry.commands.get(nextCommand.id);
                if (!handler) continue;

                const handled = handler.handle(
                    nextCommand,
                    makePluginCommandContext(workingReplica, workingSelection),
                ) as BlockEditorCommandResult<DefaultBlockEditorMeta> | void;
                if (!handled) continue;

                workingReplica.state = handled.state;
                ops.push(...handled.ops);
                workingSelection = handled.selection ?? workingSelection;
                workingReplica.selection = workingSelection;
                effects.push(...(handled.effects ?? []));
                if (handled.history?.label) commandLabel = handled.history.label;
                if (handled.history?.metadata?.type === 'poll-vote') {
                    pollVote = handled.history.metadata.pollVote;
                }
                submitOptions = {...submitOptions, ...handled.submit};
                if (handled.followUpCommands?.length) {
                    queue.unshift(...[...handled.followUpCommands].reverse());
                }
            }

            current.clock = workingReplica.clock;
            return {
                state: workingReplica.state,
                ops,
                selection: workingSelection,
                ...(commandLabel ? {commandLabel} : {}),
                ...(pollVote ? {pollVote} : {}),
                effects,
                ...(submitOptions ? {submit: submitOptions} : {}),
            };
        },
        [makePluginCommandContext, registry],
    );

    const runRegistryCommand = useCallback(
        (command: BlockEditorAnyCommand) => {
            if (command.id === 'history:undo') {
                onUndo();
                return;
            }
            if (command.id === 'history:redo') {
                onRedo();
                return;
            }
            if (!registry.commands.has(command.id)) return;

            submitCommand((current) => {
                const retainedSelection = current.selection;
                const currentPrimary = primarySelection(
                    resolveSelectionSetFromRegistry(registry, current.state, retainedSelection),
                );
                const selection = isBlockLevelSelection(currentPrimary)
                    ? retainedSelection
                    : liveSelectionSet(current);
                const result = runPluginCommandInTransaction(current, command, selection);
                applyCommandEffects(result.effects);
                return result;
            });
        },
        [
            applyCommandEffects,
            liveSelectionSet,
            onRedo,
            onUndo,
            registry,
            runPluginCommandInTransaction,
            submitCommand,
        ],
    );

    const currentClipboardPayload = useCallback((): RichClipboardPayload | null => {
            const currentPrimary = primarySelection(resolvedSelectionSet);
            const selection = isBlockLevelSelection(currentPrimary)
                ? retainSelectionSetFromRegistry(registry, replica.state, resolvedSelectionSet)
                : liveSelectionSet(replica);
            return serializeSelectionToClipboardPayload(
                replica.state,
                selection,
                serializeAttachments(attachments),
                undefined,
                undefined,
                registry,
            );
        },
        [attachments, liveSelectionSet, registry, replica, resolvedSelectionSet],
    );

    const writeCurrentSelectionToClipboard = useCallback(async () => {
        const payload = currentClipboardPayload();
        if (!payload) return;
        await writeClipboardPayload(payload);
    }, [currentClipboardPayload]);

    const writeClipboardEventPayload = useCallback(
        (event: ClipboardEvent<HTMLElement>, payload: RichClipboardPayload): void => {
            event.preventDefault();
            event.clipboardData.setData(BLOCK_RICH_TEXT_MIME, JSON.stringify(payload));
            event.clipboardData.setData('text/plain', payload.tsv ?? payload.plainText);
            event.clipboardData.setData('text/html', htmlWithClipboardPayload(payload));
            if (payload.tsv) {
                event.clipboardData.setData('text/tab-separated-values', payload.tsv);
            }
        },
        [],
    );

    const copyRichSelection = useCallback(
        (event: ClipboardEvent<HTMLElement>) => {
            const payload = currentClipboardPayload();
            if (!payload) return;
            writeClipboardEventPayload(event, payload);
        },
        [currentClipboardPayload, writeClipboardEventPayload],
    );

    const captureImageUploadSelection = useCallback(() => {
        pendingImageUploadSelectionRef.current = liveSelectionSet(replica);
    }, [liveSelectionSet, replica]);

    const insertImageFiles = useCallback(
        async (files: File[], selectionSnapshot?: RetainedSelectionSet | null) => {
            if (!isEditorCommandAvailable('image:upload')) return;
            const file = files.find(isImageFile);
            if (!file) return;
            const retainedSelection =
                selectionSnapshot ?? pendingImageUploadSelectionRef.current ?? liveSelectionSet(replica);
            pendingImageUploadSelectionRef.current = null;
            const attachment = await onCreateImageAttachment(file);
            runRegistryCommand({
                id: 'image:insert-uploaded',
                payload: {attachmentId: attachment.id, size: 'medium', selection: retainedSelection},
            });
        },
        [
            liveSelectionSet,
            onCreateImageAttachment,
            replica,
            isEditorCommandAvailable,
            runRegistryCommand,
        ],
    );

    const pasteRichPayload = useCallback(
        (rich: RichClipboardPayload) => {
            const filteredRich = filterRichClipboardPayloadForPlan(rich, clipboardPlan);
            if (!filteredRich.fragments.length) return;
            const attachmentsToMerge = serializedAttachmentsForClipboardPaste(filteredRich, clipboardPlan);
            if (attachmentsToMerge.length) {
                onMergeSerializedAttachments(attachmentsToMerge);
            }
            submitCommand((current) => {
                resetVerticalCaretIntent();
                const retainedSelection = current.selection;
                const currentPrimary = primarySelection(
                    resolveSelectionSet(current.state, retainedSelection),
                );
                const selection = isBlockLevelSelection(currentPrimary)
                    ? retainedSelection
                    : liveSelectionSet(current);
                const pastePrimary = primarySelection(resolveSelectionSet(current.state, selection));
                const isBlockLinkPaste =
                    clipboardPlan.markHooksByType.has('link') &&
                    pastePrimary.type === 'range' &&
                    !isCollapsed(pastePrimary) &&
                    (filteredRich.sourceSelectionType === 'block' ||
                        filteredRich.sourceSelectionType === 'table-cells');
                if (isBlockLinkPaste) {
                    const blockLinkHref = blockLinkHrefForClipboardPayload(current.state, filteredRich);
                    const result = blockLinkHref
                        ? setLinkMarkEverywhere(
                              current.state,
                              selection,
                              blockLinkHref,
                              makeCommandContext(current),
                          )
                        : {state: current.state, ops: [], selection};
                    const primaryResultSelection = primarySelection(
                        resolveSelectionSet(result.state, result.selection),
                    );
                    scheduleSelectionRestore(primaryResultSelection);
                    return result;
                }
                const result = pasteRichClipboardEverywhere(
                    current.state,
                    selection,
                    filteredRich,
                    makeCommandContext(current),
                    clipboardPlan,
                );
                const primaryResultSelection = primarySelection(
                    resolveSelectionSet(result.state, result.selection),
                );
                scheduleSelectionRestore(primaryResultSelection);
                return result;
            });
        },
        [
            liveSelectionSet,
            submitCommand,
            onMergeSerializedAttachments,
            resetVerticalCaretIntent,
            scheduleSelectionRestore,
            clipboardPlan,
        ],
    );

    const pastePlainClipboardText = useCallback(
        (text: string) => {
            runEditCommand((current, selection) => {
                const primary = primarySelection(resolveSelectionSet(current.state, selection));
                const primaryFocus = focusPoint(primary);
                const pasteSelection = isBlockLevelSelection(primary)
                    ? replacePrimarySelection(
                          current.state,
                          selection,
                          caret(
                              primaryFocus.blockId,
                              pointTextLength(current.state, primaryFocus.blockId),
                          ),
                      )
                    : selection;
                const pastePrimary = primarySelection(resolveSelectionSet(current.state, pasteSelection));
                if (isToolbarCommandAvailable('link:edit') && isLinkLikeText(text) && pastePrimary.type === 'range') {
                    return setLinkMarkEverywhere(
                        current.state,
                        pasteSelection,
                        text.trim(),
                        makeCommandContext(current),
                    );
                }
                return pastePlainTextWithMarkdownShortcutsEverywhere(
                    current.state,
                    pasteSelection,
                    text,
                    makeCommandContext(current),
                    registry.markdownShortcuts,
                );
            });
        },
        [
            isToolbarCommandAvailable,
            registry,
            runEditCommand,
        ],
    );

    const pasteFromClipboard = useCallback(
        (event: ClipboardEvent<HTMLElement>) => {
            if (!markClipboardEventUnhandled(event)) return;
            const imageFiles = imageFilesFromDataTransfer(event.clipboardData);
            if (imageFiles.length) {
                event.preventDefault();
                void insertImageFiles(imageFiles, liveSelectionSet(replica));
                return;
            }

            const rich = richClipboardPayloadFromDataTransfer(event.clipboardData);
            if (rich) {
                event.preventDefault();
                pasteRichPayload(rich);
                return;
            }

            event.preventDefault();
            pastePlainClipboardText(event.clipboardData.getData('text/plain'));
        },
        [
            insertImageFiles,
            liveSelectionSet,
            pastePlainClipboardText,
            pasteRichPayload,
            replica,
        ],
    );

    const runInlineMarkToggle = useCallback(
        (markType: BooleanInlineMark) => {
            submitCommand((current) => {
                resetVerticalCaretIntent();
                const selection = liveSelectionSet(current);
                const resolved = resolveSelectionSet(current.state, selection);
                if (resolved.entries.every((entry) => entry.selection.type === 'caret')) {
                    const primary = primarySelection(resolved);
                    scheduleSelectionRestore(primary);
                    if (pendingInlineMarks[markType]) {
                        const result = closeRetainedInlineMarkSessionsEverywhere(
                            current.state,
                            selection,
                            retainedInlineMarks,
                            markType,
                            makeCommandContext(current),
                        );
                        setRetainedInlineMarks(result.retainedMarks);
                        setPendingInlineMarks((currentMarks) => ({
                            ...currentMarks,
                            [markType]: false,
                        }));
                        return result;
                    }
                    setPendingInlineMarks((currentMarks) => ({
                        ...currentMarks,
                        [markType]: true,
                    }));
                    return {state: current.state, ops: [], selection};
                }

                clearPendingInlineMarks();
                const result = toggleMarkEverywhere(
                    current.state,
                    selection,
                    markType,
                    makeCommandContext(current),
                );
                const primaryResultSelection = primarySelection(
                    resolveSelectionSet(result.state, result.selection),
                );
                scheduleSelectionRestore(primaryResultSelection);
                return result;
            });
        },
        [
            clearPendingInlineMarks,
            liveSelectionSet,
            submitCommand,
            pendingInlineMarks,
            retainedInlineMarks,
            resetVerticalCaretIntent,
            scheduleSelectionRestore,
        ],
    );

    const runCodeToggle = useCallback(() => {
        submitCommand((current) => {
            resetVerticalCaretIntent();
            const selection = liveSelectionSet(current);
            const resolved = resolveSelectionSet(current.state, selection);
            if (resolved.entries.every((entry) => entry.selection.type === 'caret')) {
                const primary = primarySelection(resolved);
                scheduleSelectionRestore(primary);
                if (pendingInlineMarks[CODE_MARK]) {
                    const result = closeRetainedInlineMarkSessionsEverywhere(
                        current.state,
                        selection,
                        retainedInlineMarks,
                        CODE_MARK,
                        makeCommandContext(current),
                    );
                    setRetainedInlineMarks(result.retainedMarks);
                    setPendingInlineMarks((currentMarks) => ({
                        ...currentMarks,
                        [CODE_MARK]: false,
                    }));
                    return result;
                }
                setPendingInlineMarks((currentMarks) => ({
                    ...currentMarks,
                    [CODE_MARK]: true,
                }));
                return {state: current.state, ops: [], selection};
            }

            clearPendingInlineMarks();
            const result = toggleCodeMarkEverywhere(
                current.state,
                selection,
                makeCommandContext(current),
            );
            const primaryResultSelection = primarySelection(
                resolveSelectionSet(result.state, result.selection),
            );
            scheduleSelectionRestore(primaryResultSelection);
            return result;
        });
    }, [
        clearPendingInlineMarks,
        liveSelectionSet,
        submitCommand,
        pendingInlineMarks,
        retainedInlineMarks,
        resetVerticalCaretIntent,
        scheduleSelectionRestore,
    ]);

    const runMathToggle = useCallback(
        (mode: 'inline' | 'display') => {
            submitCommand((current) => {
                resetVerticalCaretIntent();
                const selection = liveSelectionSet(current);
                const resolved = resolveSelectionSet(current.state, selection);
                if (resolved.entries.every((entry) => entry.selection.type === 'caret')) {
                    const primary = primarySelection(resolved);
                    scheduleSelectionRestore(primary);
                    return {state: current.state, ops: [], selection};
                }

                clearPendingInlineMarks();
                const result =
                    mode === 'display'
                        ? toggleDisplayMathMarkEverywhere(
                              current.state,
                              selection,
                              makeCommandContext(current),
                          )
                        : toggleMathMarkEverywhere(
                              current.state,
                              selection,
                              makeCommandContext(current),
                          );
                const primaryResultSelection = primarySelection(
                    resolveSelectionSet(result.state, result.selection),
                );
                scheduleSelectionRestore(primaryResultSelection);
                return result;
            });
        },
        [
            clearPendingInlineMarks,
            liveSelectionSet,
            submitCommand,
            resetVerticalCaretIntent,
            scheduleSelectionRestore,
        ],
    );

    const insertTextWithPendingMarks = useCallback(
        (current: Replica, selection: RetainedSelectionSet, text: string): MultiCommandResult => {
            const activeMarks = activePendingInlineMarks(pendingInlineMarks);
            const result = !activeMarks.length
                ? insertTextWithMarkdownShortcutsEverywhere(
                      current.state,
                      selection,
                      text,
                      makeCommandContext(current),
                      registry.markdownShortcuts,
                  )
                : (() => {
                      const resolved = resolveSelectionSet(current.state, selection);
                      if (!resolved.entries.every((entry) => entry.selection.type === 'caret')) {
                          return insertTextWithMarkdownShortcutsEverywhere(
                              current.state,
                              selection,
                              text,
                              makeCommandContext(current),
                              registry.markdownShortcuts,
                          );
                      }
                      const marked = insertTextWithRetainedMarksEverywhere(
                          current.state,
                          selection,
                          text,
                          activeMarks,
                          retainedInlineMarks,
                          makeCommandContext(current),
                      );
                      setRetainedInlineMarks(marked.retainedMarks);
                      return marked;
                  })();
            if (text === '/' && canOpenSlashMenuForSelection(current.state, selection)) {
                const triggers = slashTriggersFromInsertResult(result);
                if (triggers.length) {
                    setSlashMenu({
                        triggers,
                        selection: result.selection,
                        ...slashPopoverPositionFromSelection(rootRef.current),
                        query: '',
                        activeIndex: 0,
                    });
                }
            } else if (text !== '/') {
                setSlashMenu(null);
            }
            return result;
        },
        [pendingInlineMarks, registry, retainedInlineMarks],
    );

    const closeSlashMenuAndRestoreSelection = useCallback(() => {
        const menu = slashMenu;
        setSlashMenu(null);
        if (!menu) return;
        scheduleSelectionRestore(primarySelection(resolveSelectionSet(replica.state, menu.selection)));
    }, [replica.state, scheduleSelectionRestore, slashMenu]);

    const updateSlashMenuQuery = useCallback((query: string) => {
        setSlashMenu((current) => (current ? {...current, query, activeIndex: 0} : current));
    }, []);

    const updateSlashMenuActiveIndex = useCallback((activeIndex: number) => {
        setSlashMenu((current) => (current ? {...current, activeIndex} : current));
    }, []);

    const runBlockTypeCommandEverywhere = (
        state: CachedState<DefaultBlockEditorMeta>,
        selection: RetainedSelectionSet,
        kind: BlockTypeMenuValue,
        context: CommandContext,
    ): MultiCommandResult => {
        if (kind === 'preview') {
            return runSelectionCommandEverywhere(state, selection, (working, entry) =>
                insertPreviewBlock(working, resolveSelection(working, entry.selection), '', context),
            );
        }
        return setBlockTypeEverywhere(state, selection, (_blockId, meta) => {
            const nextMeta = blockTypeMetaFromRegistry(registry, kind, meta, context.nextTs());
            return nextMeta ?? meta;
        });
    };

    const runSlashCommand = useCallback(
        (command: SlashCommand) => {
            const menu = slashMenu;
            if (!menu) return;
            setSlashMenu(null);
            submitCommand((current) => {
                resetVerticalCaretIntent();
                const context = makeCommandContext(current);
                const deleted = deleteSlashTriggers(current.state, menu, context);
                let result: MultiCommandResult;
                if (
                    command.commandId.startsWith('block-type:') &&
                    command.type === 'block' &&
                    registry.commands.has(command.commandId)
                ) {
                    const routed = runPluginCommandInTransaction(
                        current,
                        {id: command.commandId},
                        deleted.selection,
                        deleted.state,
                    );
                    applyCommandEffects(routed.effects);
                    result = {
                        state: routed.state,
                        ops: routed.ops,
                        selection: routed.selection,
                    };
                } else if (command.commandId.startsWith('block-type:') && command.type === 'block') {
                    result = runBlockTypeCommandEverywhere(
                        deleted.state,
                        deleted.selection,
                        command.value,
                        context,
                    );
                } else {
                    const routed = runPluginCommandInTransaction(
                        current,
                        {id: command.commandId},
                        deleted.selection,
                        deleted.state,
                    );
                    applyCommandEffects(routed.effects);
                    result = {
                        state: routed.state,
                        ops: routed.ops,
                        selection: routed.selection,
                    };
                }
                const primary = primarySelection(resolveSelectionSet(result.state, result.selection));
                scheduleSelectionRestore(primary);
                return {
                    state: result.state,
                    ops: [...deleted.ops, ...result.ops],
                    selection: result.selection,
                };
            });
        },
        [
            applyCommandEffects,
            registry,
            resetVerticalCaretIntent,
            runPluginCommandInTransaction,
            scheduleSelectionRestore,
            slashMenu,
            submitCommand,
        ],
    );

    const runBlockControlCommand = useCallback(
        (command: (current: Replica) => MultiCommandResult, options?: SubmitCommandOptions) => {
            submitCommand((current) => command(current), options);
        },
        [submitCommand],
    );

    const pollModeForBlock = useCallback(
        (blockId: string): PollEditorMode => pollModesByBlockId[blockId] ?? 'view',
        [pollModesByBlockId],
    );

    const moveSelectionFromHiddenPollChildren = useCallback(
        (blockId: string) => {
            submitCommand((current) => {
                const hiddenBlockIds = new Set(
                    visibleSubtreeBlockIds(current.state, blockId).filter((id) => id !== blockId),
                );
                const currentSelection = primarySelection(
                    resolveSelectionSet(current.state, current.selection),
                );
                const selectedBlockIds = selectedBlockIdsForSelection(
                    current.state,
                    currentSelection,
                );
                if (!selectedBlockIds.some((id) => hiddenBlockIds.has(id))) {
                    return {state: current.state, ops: [], selection: current.selection};
                }
                const nextSelection = caret(blockId, pointTextLength(current.state, blockId));
                scheduleSelectionRestore(nextSelection);
                return {
                    state: current.state,
                    ops: [],
                    selection: replacePrimarySelection(
                        current.state,
                        current.selection,
                        nextSelection,
                    ),
                };
            });
        },
        [scheduleSelectionRestore, submitCommand],
    );

    const setPollModeForBlock = useCallback(
        (blockId: string, mode: PollEditorMode) => {
            const currentMode = pollModeForBlock(blockId);
            setPollModesByBlockId((current) => {
                if ((current[blockId] ?? 'view') === mode) return current;
                return {...current, [blockId]: mode};
            });
            if (currentMode === 'edit' && mode === 'view') {
                moveSelectionFromHiddenPollChildren(blockId);
            }
        },
        [moveSelectionFromHiddenPollChildren, pollModeForBlock],
    );

    const slideDeckUiForBlock = useCallback(
        (blockId: string): SlideDeckUiState => {
            const slides = slideChildren(replica.state, blockId);
            const current = slideDeckUiByBlockId[blockId];
            const currentSlideId =
                current?.currentSlideId && slides.includes(current.currentSlideId)
                    ? current.currentSlideId
                    : slides[0] ?? null;
            return {
                mode: current?.mode ?? 'overview',
                currentSlideId,
                fullScreen: current?.fullScreen ?? false,
            };
        },
        [replica.state, slideDeckUiByBlockId],
    );

    const setSlideDeckUiForBlock = useCallback(
        (blockId: string, update: (current: SlideDeckUiState) => SlideDeckUiState) => {
            setSlideDeckUiByBlockId((current) => {
                const slides = slideChildren(replica.state, blockId);
                const stored = current[blockId];
                const previous = {
                    mode: stored?.mode ?? 'overview',
                    currentSlideId:
                        stored?.currentSlideId && slides.includes(stored.currentSlideId)
                            ? stored.currentSlideId
                            : slides[0] ?? null,
                    fullScreen: stored?.fullScreen ?? false,
                };
                const next = update(previous);
                const currentSlideId =
                    next.currentSlideId && slides.includes(next.currentSlideId)
                        ? next.currentSlideId
                        : slides[0] ?? null;
                return {
                    ...current,
                    [blockId]: {
                        mode: next.mode,
                        currentSlideId,
                        fullScreen: next.fullScreen,
                    },
                };
            });
        },
        [replica.state],
    );

    const orphanSlideModeForBlock = useCallback(
        (blockId: string): OrphanSlideDisplayMode => orphanSlideModesByBlockId[blockId] ?? 'view',
        [orphanSlideModesByBlockId],
    );

    const setOrphanSlideModeForBlock = useCallback(
        (blockId: string, mode: OrphanSlideDisplayMode) => {
            setOrphanSlideModesByBlockId((current) =>
                (current[blockId] ?? 'view') === mode ? current : {...current, [blockId]: mode},
            );
        },
        [],
    );

    const selectBlockFromHandle = useCallback(
        (blockId: string) => {
            submitCommand((current) => {
                return {
                    state: current.state,
                    ops: [],
                    selection: replaceSelectionSet(current.state, {
                        type: 'block',
                        anchorBlockId: blockId,
                        focusBlockId: blockId,
                    }),
                };
            });
            focusBlockSelectionTarget({
                type: 'block',
                anchorBlockId: blockId,
                focusBlockId: blockId,
            });
        },
        [focusBlockSelectionTarget, submitCommand],
    );

    const startBlockDragFromHandle = useCallback(
        (blockId: string, event: PointerEvent<HTMLElement>) => {
            const primary = primarySelection(resolvedSelectionSet);
            const selectedTopLevelBlockIds =
                primary.type === 'caret'
                    ? []
                    : selectedTopLevelBlockIdsForSelectionSetFromRegistry(registry, replica.state, resolvedSelectionSet);
            if (selectedTopLevelBlockIds.includes(blockId)) {
                startDrag(blockId, event, selectedTopLevelBlockIds);
                return;
            }
            selectBlockFromHandle(blockId);
            startDrag(blockId, event, [blockId]);
        },
        [registry, replica.state, resolvedSelectionSet, selectBlockFromHandle, startDrag],
    );

    const textCaretForBlockSelection = useCallback(
        (state: Replica['state'], selection: EditorSelection, placement: 'focus' | 'document-end') => {
            const selectedBlockIds = selectedBlockIdsForSelection(state, selection);
            const blockId =
                placement === 'focus'
                    ? focusPoint(selection).blockId
                    : selectedBlockIds[selectedBlockIds.length - 1] ?? focusPoint(selection).blockId;
            return caret(blockId, pointTextLength(state, blockId));
        },
        [],
    );

    const deleteBlockLevelSelection = useCallback(
        (current: Replica): MultiCommandResult => {
            const activeSelection = primarySelection(
                resolveSelectionSet(current.state, current.selection),
            );
            const context = makeCommandContext(current);
            if (activeSelection.type === 'table-cells') {
                if (!registry.commands.has('table:delete-selection')) {
                    return {state: current.state, ops: [], selection: current.selection};
                }
                const result = runPluginCommandInTransaction(current, {
                    id: 'table:delete-selection',
                    payload: {selection: activeSelection},
                });
                applyCommandEffects(result.effects);
                return result;
            }
            const resolved = resolveSelectionSet(current.state, current.selection);
            const blockIds = selectedTopLevelBlockIdsForSelectionSetFromRegistry(registry, current.state, resolved);
            if (!blockIds.length) {
                return {state: current.state, ops: [], selection: current.selection};
            }
            let working = current.state;
            const ops: Array<Op<DefaultBlockEditorMeta>> = [];
            for (const blockId of blockIds) {
                if (!working.state.blocks[blockId] || isDeleted(working.state.blocks[blockId])) continue;
                const deleted = deleteBlockOps(working, {
                    block: parseLamportString(blockId),
                    mode: 'subtree',
                    virtualParents: annotationVirtualParents(working),
                    ts: context.nextTs,
                });
                working = applyMany(working, deleted, annotationVirtualParents(working));
                ops.push(...deleted);
            }
            const fallbackBlockId = editableBlockIds(working)[0] ?? blockIds[0];
            const fallback = caret(fallbackBlockId, pointTextLength(working, fallbackBlockId));
            scheduleSelectionRestore(fallback);
            return {
                state: working,
                ops,
                selection: replaceSelectionSet(working, fallback, current.selection.primaryId),
            };
        },
        [applyCommandEffects, registry, runPluginCommandInTransaction, scheduleSelectionRestore],
    );

    const cutRichSelection = useCallback(
        (event: ClipboardEvent<HTMLElement>) => {
            const payload = currentClipboardPayload();
            if (!payload) return;
            writeClipboardEventPayload(event, payload);
            const currentPrimary = primarySelection(resolvedSelectionSet);
            if (isBlockLevelSelection(currentPrimary)) {
                submitCommand(deleteBlockLevelSelection);
                return;
            }
            runEditCommand((current, selection) =>
                deleteBackwardEverywhere(current.state, selection, makeCommandContext(current)),
            );
        },
        [
            currentClipboardPayload,
            deleteBlockLevelSelection,
            resolvedSelectionSet,
            runEditCommand,
            submitCommand,
            writeClipboardEventPayload,
        ],
    );

    const handleBlockSelectionKeyDown = useCallback(
        (event: KeyboardEvent<HTMLElement>): boolean => {
            const selection = primarySelection(resolvedSelectionSet);
            if (selection.type !== 'block' && selection.type !== 'table-cells') return false;
            if (
                (event.metaKey || event.ctrlKey) &&
                !event.altKey &&
                event.key.toLowerCase() === 'c'
            ) {
                event.preventDefault();
                void writeCurrentSelectionToClipboard();
                return true;
            }
            if (
                (event.metaKey || event.ctrlKey) &&
                !event.altKey &&
                !event.shiftKey &&
                event.key.toLowerCase() === 'x'
            ) {
                event.preventDefault();
                void writeCurrentSelectionToClipboard();
                submitCommand(deleteBlockLevelSelection);
                return true;
            }
            const modifierPressed = event.metaKey || event.ctrlKey || event.altKey;

            if (event.key.length === 1 && !modifierPressed) {
                event.preventDefault();
                submitCommand((current) => {
                    const textSelection = textCaretForBlockSelection(current.state, selection, 'focus');
                    const selectionSet = replacePrimarySelection(current.state, current.selection, textSelection);
                    const result = insertTextWithPendingMarks(current, selectionSet, event.key);
                    scheduleSelectionRestore(primarySelection(resolveSelectionSet(result.state, result.selection)));
                    return result;
                });
                return true;
            }

            if (
                selection.type === 'block' &&
                !modifierPressed &&
                (event.key === 'ArrowUp' ||
                    event.key === 'ArrowDown' ||
                    event.key === 'ArrowLeft' ||
                    event.key === 'ArrowRight')
            ) {
                event.preventDefault();
                submitCommand((current) => {
                    const blocks = visibleBlockIds(current.state);
                    const focusIndex = blocks.indexOf(selection.focusBlockId);
                    const delta = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1;
                    const targetBlockId =
                        focusIndex >= 0
                            ? blocks[Math.max(0, Math.min(blocks.length - 1, focusIndex + delta))]
                            : null;
                    if (!targetBlockId) return {state: current.state, ops: [], selection: current.selection};
                    const nextSelection: EditorSelection = {
                        type: 'block',
                        anchorBlockId: targetBlockId,
                        focusBlockId: targetBlockId,
                    };
                    focusBlockSelectionTarget(nextSelection);
                    return {
                        state: current.state,
                        ops: [],
                        selection: replacePrimarySelection(current.state, current.selection, nextSelection),
                    };
                });
                return true;
            }

            if (selection.type === 'block' && event.key === 'Tab' && !modifierPressed) {
                event.preventDefault();
                submitCommand((current) => {
                    const result = (event.shiftKey ? unindentSelections : indentSelections)(
                        current.state,
                        current.selection,
                        makeCommandContext(current),
                    );
                    const nextSelection = primarySelection(resolveSelectionSet(result.state, result.selection));
                    if (nextSelection.type === 'block') focusBlockSelectionTarget(nextSelection);
                    return result;
                });
                return true;
            }

            if (event.key === 'Enter' && !modifierPressed) {
                event.preventDefault();
                if (selection.type === 'block') {
                    submitCommand((current) => {
                        const blockId = focusPoint(selection).blockId;
                        const nextSelection: EditorSelection = {
                            type: 'range',
                            anchor: {blockId, offset: 0},
                            focus: {blockId, offset: pointTextLength(current.state, blockId)},
                        };
                        scheduleSelectionRestore(nextSelection);
                        return {
                            state: current.state,
                            ops: [],
                            selection: replacePrimarySelection(current.state, current.selection, nextSelection),
                        };
                    });
                    return true;
                }
                submitCommand((current) => {
                    const textSelection = textCaretForBlockSelection(current.state, selection, 'document-end');
                    const selectionSet = replacePrimarySelection(current.state, current.selection, textSelection);
                    const result = splitBlockEverywhere(current.state, selectionSet, makeCommandContext(current));
                    scheduleSelectionRestore(primarySelection(resolveSelectionSet(result.state, result.selection)));
                    return result;
                });
                return true;
            }

            if ((event.key === 'Backspace' || event.key === 'Delete') && !modifierPressed) {
                event.preventDefault();
                submitCommand(deleteBlockLevelSelection);
                return true;
            }

            return false;
        },
        [
            focusBlockSelectionTarget,
            insertTextWithPendingMarks,
            submitCommand,
            deleteBlockLevelSelection,
            resolvedSelectionSet,
            scheduleSelectionRestore,
            textCaretForBlockSelection,
            writeCurrentSelectionToClipboard,
        ],
    );

    const insertDateEmbedFromCurrentSelection = useCallback(() => {
        runEditCommand((current, selection) => {
            const result = insertInlineEmbed(
                current.state,
                primarySelection(resolveSelectionSet(current.state, selection)),
                DEFAULT_DATE_EMBED_DATA,
                makeCommandContext(current),
            );
            return {
                state: result.state,
                ops: result.ops,
                selection: replacePrimarySelection(result.state, selection, result.selection),
            };
        });
    }, [runEditCommand]);

    const openEmbedPopover = useCallback(
        (charId: string, element: HTMLElement) => {
            const data = inlineEmbedDataByCharId(replica.state, charId);
            if (!data) return;
            setEmbedPopover({
                charId,
                type: data.type,
                value: data.value,
                ...linkPopoverPositionFromElement(element),
            });
        },
        [replica.state],
    );

    const applyEmbedPopover = useCallback(
        (value: string) => {
            const target = embedPopover;
            setEmbedPopover(null);
            if (!target) return;
            runRegistryCommand({
                id: 'inline-embed:update',
                payload: {charId: target.charId, embedType: target.type, value},
            });
        },
        [embedPopover, runRegistryCommand],
    );

    const openLinkPopoverForRanges = useCallback(
        (
            state: Replica['state'],
            ranges: LinkTargetRange[],
            position: {top: number; left: number},
        ) => {
            if (!ranges.length) return;
            const formatted = materializeFormattedBlocks(state, annotationMarkBehavior);
            setLinkPopover({
                ranges,
                href: linkHrefForSelectionSegments(formatted, ranges) ?? '',
                ...position,
            });
        },
        [],
    );

    const openLinkFromCurrentSelection = useCallback(() => {
        submitCommand((current) => {
            const selection = liveSelectionSet(current);
            const ranges = linkRangesForSelectionSet(current.state, selection);
            const formatted = materializeFormattedBlocks(current.state, annotationMarkBehavior);
            if (ranges.length) {
                const selectedText = textForSelectionSegments(formatted, ranges).trim();
                if (isLinkLikeText(selectedText)) {
                    const result = setLinkMarkEverywhere(
                        current.state,
                        selection,
                        selectedText,
                        makeCommandContext(current),
                    );
                    setLinkPopover(null);
                    return result;
                }
                openLinkPopoverForRanges(
                    current.state,
                    ranges,
                    linkPopoverPositionFromSelection(rootRef.current),
                );
                return {state: current.state, ops: [], selection};
            }

            const primary = primarySelection(resolveSelectionSet(current.state, selection));
            if (primary.type === 'caret') {
                const block = formatted.find((candidate) => candidate.id === primary.point.blockId);
                const linkRange = block
                    ? linkRangeAroundOffsetInRuns(block.id, block.runs, primary.point.offset)
                    : null;
                if (linkRange) {
                    openLinkPopoverForRanges(
                        current.state,
                        [linkRange],
                        linkPopoverPositionFromSelection(rootRef.current),
                    );
                }
            }

            return {state: current.state, ops: [], selection};
        });
    }, [liveSelectionSet, openLinkPopoverForRanges, submitCommand]);

    const cancelLinkHoverHide = useCallback(() => {
        if (linkHoverHideTimerRef.current) clearTimeout(linkHoverHideTimerRef.current);
        linkHoverHideTimerRef.current = null;
    }, []);

    const scheduleLinkHoverHide = useCallback(() => {
        if (linkHoverHideTimerRef.current) clearTimeout(linkHoverHideTimerRef.current);
        linkHoverHideTimerRef.current = setTimeout(() => {
            setLinkHoverPopover(null);
            linkHoverHideTimerRef.current = null;
        }, 100);
    }, []);

    const showLinkHoverFromRange = useCallback(
        (range: LinkTargetRange & {href: string}, element: HTMLElement) => {
            cancelLinkHoverHide();
            setLinkHoverPopover({
                ranges: [
                    {
                        blockId: range.blockId,
                        startOffset: range.startOffset,
                        endOffset: range.endOffset,
                    },
                ],
                href: range.href,
                ...linkPopoverPositionFromElement(element),
            });
        },
        [cancelLinkHoverHide],
    );

    const cancelCodeHoverHide = useCallback(() => {
        if (codeHoverHideTimerRef.current) clearTimeout(codeHoverHideTimerRef.current);
        codeHoverHideTimerRef.current = null;
    }, []);

    const scheduleCodeHoverHide = useCallback(() => {
        if (codeHoverHideTimerRef.current) clearTimeout(codeHoverHideTimerRef.current);
        codeHoverHideTimerRef.current = setTimeout(() => {
            setCodeHoverPopover(null);
            codeHoverHideTimerRef.current = null;
        }, 100);
    }, []);

    const showCodeHoverFromRange = useCallback(
        (range: CodeTargetRange & {language: string}, element: HTMLElement) => {
            cancelCodeHoverHide();
            setCodeHoverPopover({
                ranges: [
                    {
                        blockId: range.blockId,
                        startOffset: range.startOffset,
                        endOffset: range.endOffset,
                    },
                ],
                language: range.language,
                ...linkPopoverPositionFromElement(element),
            });
        },
        [cancelCodeHoverHide],
    );

    const applyLinkPopover = useCallback(
        (href: string) => {
            const ranges = linkPopover?.ranges ?? [];
            setLinkPopover(null);
            if (!ranges.length) return;
            const value = href.trim();
            if (value) {
                runRegistryCommand({id: 'link:apply', payload: {ranges, href: value}});
            } else {
                runRegistryCommand({id: 'link:remove', payload: {ranges}});
            }
        },
        [linkPopover?.ranges, runRegistryCommand],
    );

    const removeLinkPopover = useCallback(() => {
        const ranges = linkPopover?.ranges ?? [];
        setLinkPopover(null);
        if (ranges.length) runRegistryCommand({id: 'link:remove', payload: {ranges}});
    }, [linkPopover?.ranges, runRegistryCommand]);

    const applyCodePopover = useCallback(
        (language: string, ranges: CodeTargetRange[]) => {
            setCodePopover(null);
            if (!ranges.length) return;
            const value = language.trim();
            if (value) {
                runRegistryCommand({id: 'mark:code-set-language', payload: {ranges, language: value}});
            } else {
                runRegistryCommand({id: 'mark:code-clear-language', payload: {ranges}});
            }
        },
        [runRegistryCommand],
    );

    const clearCodePopoverLanguage = useCallback((ranges: CodeTargetRange[]) => {
        setCodePopover(null);
        if (ranges.length) runRegistryCommand({id: 'mark:code-clear-language', payload: {ranges}});
    }, [runRegistryCommand]);

    const removeCodePopover = useCallback((ranges: CodeTargetRange[]) => {
        setCodePopover(null);
        if (ranges.length) runRegistryCommand({id: 'mark:code-remove', payload: {ranges}});
    }, [runRegistryCommand]);

    const runAnnotationBodyCommand = useCallback(
        (
            command: (
                current: Replica,
                context: ReturnType<typeof makeCommandContext>,
            ) => CommandResult,
        ) => {
            runBlockControlCommand((current) => {
                const result = command(current, makeCommandContext(current));
                return {state: result.state, ops: result.ops, selection: current.selection};
            });
        },
        [runBlockControlCommand],
    );

    const moveSelectionsHorizontallyEverywhere = useCallback(
        (direction: 'left' | 'right', unit: HorizontalMovementUnit = 'character') => {
            handledNavigationKeyRef.current = true;
            runEditCommand((current, selection) =>
                moveSelectionsHorizontally(current.state, selection, direction, unit),
            );
        },
        [runEditCommand],
    );

    const moveSelectionsVerticallyEverywhere = useCallback(
        (direction: 'up' | 'down') => {
            handledNavigationKeyRef.current = true;
            runEditCommand((current, selection) =>
                moveSelectionsVertically(current.state, selection, direction),
            );
        },
        [runEditCommand],
    );

    const extendSelectionsHorizontallyEverywhere = useCallback(
        (direction: 'left' | 'right', unit: HorizontalMovementUnit = 'character') => {
            handledNavigationKeyRef.current = true;
            runEditCommand((current, selection) =>
                extendSelectionsHorizontally(current.state, selection, direction, unit),
            );
        },
        [runEditCommand],
    );

    const extendSelectionsVerticallyEverywhere = useCallback(
        (direction: 'up' | 'down') => {
            handledNavigationKeyRef.current = true;
            runEditCommand((current, selection) =>
                extendSelectionsVertically(current.state, selection, direction),
            );
        },
        [runEditCommand],
    );

    const extendSelectionVerticallyWithVisualIntent = useCallback(
        (direction: 'up' | 'down', sourceBlock: HTMLElement) => {
            handledNavigationKeyRef.current = true;
            submitCommand((current) => {
                const root = rootRef.current;
                if (!root) return {state: current.state, ops: [], selection: current.selection};

                const liveSelection =
                    readSelectionFromDom(root) ??
                    primarySelection(resolveSelectionSet(current.state, current.selection));
                const focus = focusPoint(liveSelection);
                const blockOrder = editableBlockIds(current.state);
                const index = blockOrder.indexOf(focus.blockId);
                const targetBlockId = blockOrder[direction === 'up' ? index - 1 : index + 1];
                if (!targetBlockId) {
                    return {
                        state: current.state,
                        ops: [],
                        selection: replacePrimarySelection(
                            current.state,
                            current.selection,
                            liveSelection,
                        ),
                    };
                }

                const targetBlock = root.querySelector<HTMLElement>(
                    `[data-block-id="${CSS.escape(targetBlockId)}"]`,
                );
                if (!targetBlock) {
                    return {
                        state: current.state,
                        ops: [],
                        selection: replacePrimarySelection(
                            current.state,
                            current.selection,
                            liveSelection,
                        ),
                    };
                }

                if (verticalCaretXRef.current === null) {
                    const intent =
                        readSelectionFocusHorizontalIntent(root) ??
                        readCaretHorizontalIntent(sourceBlock);
                    if (!intent) {
                        return {
                            state: current.state,
                            ops: [],
                            selection: replacePrimarySelection(
                                current.state,
                                current.selection,
                                liveSelection,
                            ),
                        };
                    }
                    verticalCaretXRef.current = intent.x;
                }

                const offset = closestCaretOffsetForHorizontalIntent(targetBlock, {
                    x: verticalCaretXRef.current,
                });
                const nextSelection: EditorSelection = {
                    type: 'range',
                    anchor:
                        liveSelection.type === 'range'
                            ? liveSelection.anchor
                            : firstPointForSelection(current.state, liveSelection),
                    focus: {blockId: targetBlockId, offset},
                };
                scheduleSelectionRestore(nextSelection);
                return {
                    state: current.state,
                    ops: [],
                    selection: replacePrimarySelection(
                        current.state,
                        current.selection,
                        nextSelection,
                    ),
                };
            });
        },
        [scheduleSelectionRestore, submitCommand],
    );

    const moveCaret = useCallback(
        (selection: EditorSelection) => {
            scheduleSelectionRestore(selection);
            submitCommand((current) => ({
                state: current.state,
                ops: [],
                selection: replacePrimarySelection(current.state, current.selection, selection),
            }));
        },
        [scheduleSelectionRestore, submitCommand],
    );

    const moveCaretHorizontally = useCallback(
        (selection: EditorSelection) => {
            resetVerticalCaretIntent();
            moveCaret(selection);
        },
        [moveCaret, resetVerticalCaretIntent],
    );

    const moveCaretVertically = useCallback(
        (sourceBlock: HTMLElement, targetBlockId: string) => {
            const root = rootRef.current;
            if (!root) return;
            const targetBlock = root.querySelector<HTMLElement>(
                `[data-block-id="${CSS.escape(targetBlockId)}"]`,
            );
            if (!targetBlock) return;

            if (verticalCaretXRef.current === null) {
                const intent = readCaretHorizontalIntent(sourceBlock);
                if (!intent) return;
                verticalCaretXRef.current = intent.x;
            }

            const offset = closestCaretOffsetForHorizontalIntent(targetBlock, {
                x: verticalCaretXRef.current,
            });
            moveCaret(caret(targetBlockId, offset));
        },
        [moveCaret],
    );

    const moveTableSelectionByArrowKey = useCallback(
        (
            selection: EditorSelection,
            direction: 'left' | 'right' | 'up' | 'down',
            sourceBlock?: HTMLElement,
        ): boolean => {
            const preview = moveTableSelectionByArrow(replica.state, selection, direction, {
                actor: replica.actor,
                nextTs: previewReplicaTs(replica),
            });
            if (!preview) return false;
            if (direction === 'left' || direction === 'right') resetVerticalCaretIntent();

            let applied = false;
            submitCommand((current) => {
                const result = moveTableSelectionByArrow(
                    current.state,
                    selection,
                    direction,
                    makeCommandContext(current),
                );
                if (!result) {
                    return {state: current.state, ops: [], selection: current.selection};
                }
                applied = true;
                const nextSelection = adjustTableVerticalSelectionForIntent(
                    result.selection,
                    direction,
                    sourceBlock,
                );
                scheduleSelectionRestore(nextSelection);
                return {
                    state: result.state,
                    ops: result.ops,
                    selection: replacePrimarySelection(
                        result.state,
                        current.selection,
                        nextSelection,
                    ),
                };
            });
            return applied;
        },
        [replica, resetVerticalCaretIntent, scheduleSelectionRestore, submitCommand],
    );

    const extendTableSelectionByArrowKey = useCallback(
        (
            selection: EditorSelection,
            direction: 'left' | 'right' | 'up' | 'down',
            sourceBlock?: HTMLElement,
        ): boolean => {
            const preview = moveTableSelectionByArrow(replica.state, selection, direction, {
                actor: replica.actor,
                nextTs: previewReplicaTs(replica),
            });
            if (!preview) return false;
            if (direction === 'left' || direction === 'right') resetVerticalCaretIntent();

            let applied = false;
            submitCommand((current) => {
                const result = moveTableSelectionByArrow(
                    current.state,
                    selection,
                    direction,
                    makeCommandContext(current),
                );
                if (!result) {
                    return {state: current.state, ops: [], selection: current.selection};
                }
                applied = true;
                const adjusted = adjustTableVerticalSelectionForIntent(
                    result.selection,
                    direction,
                    sourceBlock,
                );
            const nextSelection: EditorSelection = {
                type: 'range',
                anchor:
                    selection.type === 'range'
                        ? selection.anchor
                        : firstPointForSelection(result.state, selection),
                focus: focusPoint(adjusted),
            };
                scheduleSelectionRestore(nextSelection);
                return {
                    state: result.state,
                    ops: result.ops,
                    selection: replacePrimarySelection(
                        result.state,
                        current.selection,
                        nextSelection,
                    ),
                };
            });
            return applied;
        },
        [replica, resetVerticalCaretIntent, scheduleSelectionRestore, submitCommand],
    );

    const adjustTableVerticalSelectionForIntent = useCallback(
        (
            selection: EditorSelection,
            direction: 'left' | 'right' | 'up' | 'down',
            sourceBlock?: HTMLElement,
        ): EditorSelection => {
            if ((direction !== 'up' && direction !== 'down') || !sourceBlock) return selection;
            const root = rootRef.current;
            if (!root) return selection;
            const point = focusPoint(selection);
            const targetBlock = root.querySelector<HTMLElement>(
                `[data-block-id="${CSS.escape(point.blockId)}"]`,
            );
            if (!targetBlock) return selection;

            if (verticalCaretXRef.current === null) {
                const intent = readCaretHorizontalIntent(sourceBlock);
                if (!intent) return selection;
                verticalCaretXRef.current = intent.x;
            }

            const offset = closestCaretOffsetForHorizontalIntent(targetBlock, {
                x: verticalCaretXRef.current,
            });
            if (selection.type === 'caret') return caret(point.blockId, offset);
            if (selection.type !== 'range') return selection;
            return {...selection, focus: {...selection.focus, offset}};
        },
        [],
    );

    useLayoutEffect(() => {
        const root = rootRef.current;
        const selection = pendingSelectionRestoreRef.current;
        if (!root || !selection || selection.type !== 'range') return;
        if (document.activeElement === null || !root.contains(document.activeElement)) return;
        pendingSelectionRestoreRef.current = null;
        restoreSelectionToDom(root, selection);
    }, [replica.state, replica.selection]);

    useLayoutEffect(() => {
        const selection = pendingBlockSelectionFocusRef.current;
        const root = rootRef.current;
        if (!selection || !root) return;
        const focusBlockId = focusPoint(selection).blockId;
        const target = root.querySelector<HTMLElement>(
            `.slideViewport[data-slide-id="${CSS.escape(focusBlockId)}"], [data-block-id="${CSS.escape(focusBlockId)}"]`,
        );
        if (!target) return;
        const domSelection = window.getSelection();
        if (domSelection) domSelection.removeAllRanges();
        suppressNextBlockFocusSelectionRef.current = true;
        suppressNextBlockKeySelectionRef.current = true;
        target.focus({preventScroll: true});
        window.getSelection()?.removeAllRanges();
        pendingBlockSelectionFocusRef.current = null;
    }, [replica.state, replica.selection]);

    const runToolbarAnnotationCommand = (presentation: AnnotationPresentation) => {
        if (!isEditorCommandAvailable(`annotation:${presentation}`)) return;
        if (activeAnnotationBodySelection) {
            runBlockControlCommand((current) => {
                const result = createAnnotation(
                    current.state,
                    activeAnnotationBodySelection,
                    presentation,
                    makeCommandContext(current),
                );
                if (presentation === 'sidebar') handleSidebarCommentCreated(result);
                return {
                    state: result.state,
                    ops: result.ops,
                    selection: current.selection,
                };
            });
            return;
        }

        runEditCommand((current, selection) => {
            const result = createAnnotation(
                current.state,
                primarySelection(resolveSelectionSet(current.state, selection)),
                presentation,
                makeCommandContext(current),
            );
            if (presentation === 'sidebar') handleSidebarCommentCreated(result);
            return {state: result.state, ops: result.ops, selection};
        });
    };

    const runToolbarBlockTypeCommand = (kind: BlockTypeMenuValue) => {
        const commandId = `block-type:${kind}`;
        if (registry.commands.has(commandId)) {
            runRegistryCommand({id: commandId});
            return;
        }
        runEditCommand((current, selection) => {
            return runBlockTypeCommandEverywhere(current.state, selection, kind, makeCommandContext(current));
        });
    };

    const runToolbarCommand = (commandId: string) => {
        if (!isToolbarCommandAvailable(commandId)) return;
        if (commandId.startsWith('block-type:')) {
            runToolbarBlockTypeCommand(commandId.slice('block-type:'.length) as BlockTypeMenuValue);
            return;
        }
        switch (commandId) {
            case 'history:undo':
                onUndo();
                return;
            case 'history:redo':
                onRedo();
                return;
            case 'mark:bold':
            case 'mark:italic':
            case 'mark:strikethrough':
            case 'mark:underline':
                runRegistryCommand({id: commandId});
                return;
            case 'mark:code':
                if (activeAnnotationBodySelection) {
                    runAnnotationBodyCommand((current, context) =>
                        toggleAnnotationBodyCodeMark(current.state, activeAnnotationBodySelection, context),
                    );
                } else {
                    runRegistryCommand({id: commandId});
                }
                return;
            case 'mark:math':
                if (!activeAnnotationBodySelection) runRegistryCommand({id: commandId});
                return;
            case 'mark:display-math':
                if (!activeAnnotationBodySelection) runRegistryCommand({id: commandId});
                return;
            case 'link:edit':
                runRegistryCommand({id: commandId});
                return;
            case 'inline-embed:date':
                runRegistryCommand({id: commandId});
                return;
            case 'image:upload':
                runRegistryCommand({id: commandId});
                return;
            case 'annotation:sidebar':
                runToolbarAnnotationCommand('sidebar');
                return;
            case 'annotation:footnote':
                runToolbarAnnotationCommand('footnote');
                return;
            case 'annotation:popover':
                runToolbarAnnotationCommand('popover');
                return;
            default:
                runRegistryCommand({id: commandId});
        }
    };

    const controllerSetCellDragBlockDropTarget = useStableEvent(setCellDragBlockDropTarget);
    const controllerRegisterRow = useStableEvent(registerRow);
    const controllerStartDrag = useStableEvent(startDrag);
    const controllerRunEditCommand = useStableEvent(runEditCommand);
    const controllerInsertText = useStableEvent(insertTextWithPendingMarks);
    const controllerRunInlineMarkToggle = useStableEvent((markType: BooleanInlineMark) => {
        if (!isToolbarCommandAvailable(inlineMarkToolbarCommandId(markType))) return;
        runInlineMarkToggle(markType);
    });
    const controllerRunCodeToggle = useStableEvent(() => {
        if (isToolbarCommandAvailable('mark:code')) runCodeToggle();
    });
    const controllerRunBlockControlCommand = useStableEvent(runBlockControlCommand);
    const controllerRunCommand = useStableEvent(runRegistryCommand);
    const controllerFocusBlockSelectionTarget = useStableEvent(focusBlockSelectionTarget);
    const controllerStartBlockDragFromHandle = useStableEvent(startBlockDragFromHandle);
    const controllerOnCopy = useStableEvent(copyRichSelection);
    const controllerOnCut = useStableEvent(cutRichSelection);
    const controllerOnPaste = useStableEvent(pasteFromClipboard);
    const controllerMoveCaretHorizontally = useStableEvent(moveCaretHorizontally);
    const controllerMoveCaretVertically = useStableEvent(moveCaretVertically);
    const controllerMoveTableSelectionByArrowKey = useStableEvent(moveTableSelectionByArrowKey);
    const controllerExtendTableSelectionByArrowKey = useStableEvent(extendTableSelectionByArrowKey);
    const controllerMoveSelectionsHorizontallyEverywhere = useStableEvent(
        moveSelectionsHorizontallyEverywhere,
    );
    const controllerMoveSelectionsVerticallyEverywhere = useStableEvent(
        moveSelectionsVerticallyEverywhere,
    );
    const controllerExtendSelectionsHorizontallyEverywhere = useStableEvent(
        extendSelectionsHorizontallyEverywhere,
    );
    const controllerExtendSelectionsVerticallyEverywhere = useStableEvent(
        extendSelectionsVerticallyEverywhere,
    );
    const controllerExtendSelectionVerticallyWithVisualIntent = useStableEvent(
        extendSelectionVerticallyWithVisualIntent,
    );
    const controllerOnPopoverTriggerEnter = useStableEvent(showPopover);
    const controllerOnPopoverTriggerLeave = useStableEvent(schedulePopoverHideFromPointer);
    const controllerOpenLinkFromCurrentSelection = useStableEvent(() => {
        if (isToolbarCommandAvailable('link:edit')) openLinkFromCurrentSelection();
    });
    const controllerShowLinkHoverFromRange = useStableEvent(showLinkHoverFromRange);
    const controllerHideLinkHover = useStableEvent(scheduleLinkHoverHide);
    const controllerShowCodeHoverFromRange = useStableEvent(showCodeHoverFromRange);
    const controllerHideCodeHover = useStableEvent(scheduleCodeHoverHide);
    const controllerOpenInlineEmbed = useStableEvent(openEmbedPopover);
    const controllerPollModeForBlock = useStableEvent(pollModeForBlock);
    const controllerSetPollModeForBlock = useStableEvent(setPollModeForBlock);
    const controllerSlideDeckUiForBlock = useStableEvent(slideDeckUiForBlock);
    const controllerSetSlideDeckUiForBlock = useStableEvent(setSlideDeckUiForBlock);
    const controllerOrphanSlideModeForBlock = useStableEvent(orphanSlideModeForBlock);
    const controllerSetOrphanSlideModeForBlock = useStableEvent(setOrphanSlideModeForBlock);
    const controllerOnUndo = useStableEvent(() => latestCallbacksRef.current.onUndo());
    const controllerOnRedo = useStableEvent(() => latestCallbacksRef.current.onRedo());
    const controllerOnKeystroke = useStableEvent((blockId: string, event: KeyboardEvent<HTMLElement>) =>
        latestCallbacksRef.current.onKeystroke(blockId, event),
    );
    const controllerOnInputMeasured = useStableEvent(onInputMeasured);
    const controllerOnDisplayInputRenderStarted = useStableEvent(onDisplayInputRenderStarted);
    const editorController = useMemo<BlockEditorController>(() => ({
        setCellDragBlockDropTarget: controllerSetCellDragBlockDropTarget,
        registerRow: controllerRegisterRow,
        startDrag: controllerStartDrag,
        runEditCommand: controllerRunEditCommand,
        insertText: controllerInsertText,
        runInlineMarkToggle: controllerRunInlineMarkToggle,
        runCodeToggle: controllerRunCodeToggle,
        runBlockControlCommand: controllerRunBlockControlCommand,
        runCommand: controllerRunCommand,
        focusBlockSelectionTarget: controllerFocusBlockSelectionTarget,
        startBlockDragFromHandle: controllerStartBlockDragFromHandle,
        onCopy: controllerOnCopy,
        onCut: controllerOnCut,
        onPaste: controllerOnPaste,
        moveCaretHorizontally: controllerMoveCaretHorizontally,
        moveCaretVertically: controllerMoveCaretVertically,
        moveTableSelectionByArrowKey: controllerMoveTableSelectionByArrowKey,
        extendTableSelectionByArrowKey: controllerExtendTableSelectionByArrowKey,
        moveSelectionsHorizontallyEverywhere: controllerMoveSelectionsHorizontallyEverywhere,
        moveSelectionsVerticallyEverywhere: controllerMoveSelectionsVerticallyEverywhere,
        extendSelectionsHorizontallyEverywhere: controllerExtendSelectionsHorizontallyEverywhere,
        extendSelectionsVerticallyEverywhere: controllerExtendSelectionsVerticallyEverywhere,
        extendSelectionVerticallyWithVisualIntent:
            controllerExtendSelectionVerticallyWithVisualIntent,
        onPopoverTriggerEnter: controllerOnPopoverTriggerEnter,
        onPopoverTriggerLeave: controllerOnPopoverTriggerLeave,
        openLinkFromCurrentSelection: controllerOpenLinkFromCurrentSelection,
        showLinkHoverFromRange: controllerShowLinkHoverFromRange,
        hideLinkHover: controllerHideLinkHover,
        showCodeHoverFromRange: controllerShowCodeHoverFromRange,
        hideCodeHover: controllerHideCodeHover,
        openInlineEmbed: controllerOpenInlineEmbed,
        pollModeForBlock: controllerPollModeForBlock,
        setPollModeForBlock: controllerSetPollModeForBlock,
        slideDeckUiForBlock: controllerSlideDeckUiForBlock,
        setSlideDeckUiForBlock: controllerSetSlideDeckUiForBlock,
        orphanSlideModeForBlock: controllerOrphanSlideModeForBlock,
        setOrphanSlideModeForBlock: controllerSetOrphanSlideModeForBlock,
        onUndo: controllerOnUndo,
        onRedo: controllerOnRedo,
        onKeystroke: controllerOnKeystroke,
        onInputMeasured: controllerOnInputMeasured,
        onDisplayInputRenderStarted: controllerOnDisplayInputRenderStarted,
    }), [
        controllerExtendSelectionVerticallyWithVisualIntent,
        controllerExtendSelectionsHorizontallyEverywhere,
        controllerExtendSelectionsVerticallyEverywhere,
        controllerExtendTableSelectionByArrowKey,
        controllerFocusBlockSelectionTarget,
        controllerHideCodeHover,
        controllerHideLinkHover,
        controllerInsertText,
        controllerMoveCaretHorizontally,
        controllerMoveCaretVertically,
        controllerMoveSelectionsHorizontallyEverywhere,
        controllerMoveSelectionsVerticallyEverywhere,
        controllerMoveTableSelectionByArrowKey,
        controllerOnCopy,
        controllerOnCut,
        controllerOnDisplayInputRenderStarted,
        controllerOnInputMeasured,
        controllerOnKeystroke,
        controllerOnPaste,
        controllerOnPopoverTriggerEnter,
        controllerOnPopoverTriggerLeave,
        controllerOnRedo,
        controllerOnUndo,
        controllerOpenInlineEmbed,
        controllerOpenLinkFromCurrentSelection,
        controllerOrphanSlideModeForBlock,
        controllerPollModeForBlock,
        controllerRegisterRow,
        controllerRunBlockControlCommand,
        controllerRunCodeToggle,
        controllerRunCommand,
        controllerRunEditCommand,
        controllerRunInlineMarkToggle,
        controllerSetCellDragBlockDropTarget,
        controllerSetOrphanSlideModeForBlock,
        controllerSetPollModeForBlock,
        controllerSetSlideDeckUiForBlock,
        controllerShowCodeHoverFromRange,
        controllerShowLinkHoverFromRange,
        controllerSlideDeckUiForBlock,
        controllerStartBlockDragFromHandle,
        controllerStartDrag,
    ]);
    controllerInstrumentationForTests?.({editorId: replica.id, controller: editorController});
    const latestRenderBlockContextRef = useRef<RenderBlockContext | null>(null);
    const connectedRenderServices = useMemo<BlockEditorConnectedRenderServices>(() => ({
        current: () => {
            const current = latestRenderBlockContextRef.current;
            if (!current) throw new Error('Connected block render context is not ready.');
            return current;
        },
        dragStore: blockDragStore,
    }), [blockDragStore]);
    const connectedStructuralRuntime = useMemo<BlockEditorConnectedStructuralRuntime | null>(
        () => hostRuntime?.connectedStore
            ? {
                  store: hostRuntime.connectedStore,
                  dragStore: blockDragStore,
                  current: () =>
                      pluginBlockRenderContext(connectedRenderServices.current()),
                  renderNode: (blockId, baseDepth) => (
                      <ConnectedBlockNode
                          key={blockId}
                          store={hostRuntime.connectedStore!}
                          blockId={blockId}
                          baseDepth={baseDepth}
                      />
                  ),
                  renderEditable: (blockId, options, baseDepth) => (
                      <ConnectedStructuralEditableBlock
                          key={blockId}
                          store={hostRuntime.connectedStore!}
                          blockId={blockId}
                          options={options}
                          baseDepth={baseDepth}
                      />
                  ),
              }
            : null,
        [blockDragStore, connectedRenderServices, hostRuntime?.connectedStore],
    );

    const latestAnnotationRenderServicesRef = useRef<BlockEditorAnnotationRenderServices | null>(null);
    const annotationRenderServices = useMemo<BlockEditorAnnotationRenderServices>(() => ({
        all: () => annotations,
        byPresentation: (presentation) => renderedAnnotationsByPresentation(annotations, presentation),
        idsByPresentation: (presentation) =>
            annotations
                .filter((annotation) => annotation.data.presentation === presentation)
                .map((annotation) => annotation.id),
        byId: (id) => annotationsById.get(id) ?? null,
        popoverTextById: () => popoverTextById,
        footnoteNumberById: () => footnoteNumberById,
        sidebarOpen: () => commentsOpen,
        gutterTops: () => commentGutterTops,
        focusRequest: () => commentFocusRequest,
        activePopovers: () => activePopovers,
        popoverAnnotation: (id) => popoverAnnotationsById.get(id) ?? null,
        visibleBodyBlockIds: () => annotationBodyIds,
        setSidebarOpen: setCommentsOpen,
        focusAnnotation: (annotation) => {
            setCommentsOpen(true);
            requestCommentFocus(focusBodyBlockForAnnotation(annotation));
        },
        focusBodyBlock: focusBodyBlockForAnnotation,
        requestBodyFocus: requestCommentFocus,
        markFocusRequestHandled: () => setCommentFocusRequest(null),
        recordBodyActivity: recordCommentBodyActivity,
        setActiveBodySelection: setActiveAnnotationBodySelection,
        resolve: (annotation) => {
            if (!isEditorCommandAvailable('annotation:resolve')) return;
            runAnnotationBodyCommand((current, context) =>
                resolveAnnotation(current.state, annotation.id, context),
            );
        },
        isToolbarCommandAvailable,
        runBodyCommand: runAnnotationBodyCommand,
        dispatch: (command) => runToolbarCommand(command.id),
        showPopover,
        schedulePopoverHide: schedulePopoverHideFromPointer,
        cancelPopoverHide,
        setPopoverFocusPinned,
        closeDeepestPopover,
        registry: () => registry,
        rainbowLamportIds: () => rainbowLamportIds,
        renderEditableSurface: (props) => (
            <RichTextEditableSurface
                {...props}
                state={replica.state}
                registry={registry}
                inlineRenderers={registry.inlineRenderers}
            />
        ),
        onInputMeasured,
        onDisplayInputRenderStarted,
    }), [
        activePopovers,
        annotationBodyIds,
        annotations,
        annotationsById,
        cancelPopoverHide,
        closeDeepestPopover,
        commentFocusRequest,
        commentGutterTops,
        commentsOpen,
        focusBodyBlockForAnnotation,
        footnoteNumberById,
        isEditorCommandAvailable,
        isToolbarCommandAvailable,
        onDisplayInputRenderStarted,
        onInputMeasured,
        popoverAnnotationsById,
        popoverTextById,
        rainbowLamportIds,
        replica.state,
        recordCommentBodyActivity,
        registry,
        requestCommentFocus,
        runAnnotationBodyCommand,
        runToolbarCommand,
        schedulePopoverHideFromPointer,
        setPopoverFocusPinned,
        showPopover,
    ]);
    latestAnnotationRenderServicesRef.current = annotationRenderServices;
    const connectedAnnotationRuntime = useMemo<BlockEditorConnectedAnnotationRuntime | null>(
        () => hostRuntime?.connectedStore
            ? {
                  store: hostRuntime.connectedStore,
                  current: () => {
                      const current = latestAnnotationRenderServicesRef.current;
                      if (!current) throw new Error('Connected annotation services are not ready.');
                      return current;
                  },
                  currentState: () => latestReplicaRef.current.state,
              }
            : null,
        [hostRuntime?.connectedStore],
    );

    const renderBlockContext: RenderBlockContext = {
        ...editorController,
        controller: editorController,
        dragStatus,
        blocks,
        state: replica.state,
        attachments,
        userId,
        charIdsByBlock,
        visibleBlockIdSet,
        rainbowLamportIds,
        selection: primaryResolvedSelection,
        hasMultipleSelections: resolvedSelectionSet.entries.length > 1,
        decorationsByBlock,
        blockLevelDecorationsByBlock,
        pendingCaretRestoreBlockIdRef,
        suppressNextBlockFocusSelectionRef,
        suppressNextBlockKeySelectionRef,
        draggingSubtreeIds,
        draggingId,
        dropTarget,
        cellDragBlockDropTarget,
        orderedListNumbers,
        popoverTextById,
        footnoteNumberById,
        inlineRenderers,
        blockRenderFeatures,
        registry,
        layoutEligibleBlockIds,
        annotations: annotationRenderServices,
    };
    latestRenderBlockContextRef.current = renderBlockContext;

    const renderDestination = (destination: 'footer' | 'sidebar' | 'floating'): ReactElement | null => {
        const renderers = registry.destinationRenderers.get(destination) ?? [];
        const rendered = renderers
            .map((renderer) => {
                const renderContext: BlockEditorDestinationRenderContext<DefaultBlockEditorMeta> = {
                    state: replica.state,
                    registry,
                    destination,
                    userId,
                    annotations: annotationRenderServices,
                    dispatch: annotationRenderServices.dispatch,
                };
                const element = renderer.render(renderContext);
                return element ? <Fragment key={renderer.id}>{element}</Fragment> : null;
            })
            .filter((element): element is ReactElement => element !== null);
        return rendered.length ? <>{rendered}</> : null;
    };

    return (
        <BlockEditorControllerContext.Provider value={editorController}>
        <BlockEditorConnectedRenderServicesContext.Provider value={connectedRenderServices}>
        <BlockEditorConnectedAnnotationRuntimeContext.Provider value={connectedAnnotationRuntime}>
        <BlockEditorConnectedStructuralRuntimeContext.Provider value={connectedStructuralRuntime}>
        <article className={replica.online ? 'editorPanel' : 'editorPanel offline'}>
            <header className="editorHeader">
                <div>
                    <h2>{replica.id === 'left' ? 'Editor A' : 'Editor B'}</h2>
                    <span>
                        {replica.online === false ? 'offline' : 'online'} · queued{' '}
                        {replica.queue?.length ?? 0}
                    </span>
                </div>
                <label className="userIdControl">
                    <span>User</span>
                    <input
                        type="text"
                        value={userId}
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        onChange={(event) => onUserIdChange(event.currentTarget.value)}
                    />
                </label>
                <label className="switch">
                    <input type="checkbox" checked={replica.online} onChange={onToggleOnline} />
                    <span>Online</span>
                </label>
            </header>
            <Toolbar
                canUndo={undoState.canUndo}
                canRedo={undoState.canRedo}
                blockType={selectedBlockType}
                blockTypeItems={blockTypeItems}
                toolbarItemIds={toolbarItemIds}
                activeMarks={activeInlineMarks}
                onCommand={runToolbarCommand}
                onUndo={onUndo}
                onRedo={onRedo}
                onBold={() => runInlineMarkToggle('bold')}
                onItalic={() => runInlineMarkToggle('italic')}
                onStrikethrough={() => runInlineMarkToggle('strikethrough')}
                onUnderline={() => runInlineMarkToggle('underline')}
                onCode={() =>
                    activeAnnotationBodySelection
                        ? runAnnotationBodyCommand((current, context) =>
                              toggleAnnotationBodyCodeMark(
                                  current.state,
                                  activeAnnotationBodySelection,
                                  context,
                              ),
                          )
                        : runCodeToggle()
                }
                onMath={() => {
                    if (!activeAnnotationBodySelection) runMathToggle('inline');
                }}
                onDisplayMath={() => {
                    if (!activeAnnotationBodySelection) runMathToggle('display');
                }}
                onLink={openLinkFromCurrentSelection}
                onDateEmbed={insertDateEmbedFromCurrentSelection}
                onImageUploadStart={captureImageUploadSelection}
                onImageUpload={(files) => void insertImageFiles(files)}
                onAnnotation={(presentation) =>
                    activeAnnotationBodySelection
                        ? runBlockControlCommand((current) => {
                              const result = createAnnotation(
                                  current.state,
                                  activeAnnotationBodySelection,
                                  presentation,
                                  makeCommandContext(current),
                              );
                              if (presentation === 'sidebar') handleSidebarCommentCreated(result);
                              return {
                                  state: result.state,
                                  ops: result.ops,
                                  selection: current.selection,
                              };
                          })
                        : runEditCommand((current, selection) => {
                              const result = createAnnotation(
                                  current.state,
                                  primarySelection(resolveSelectionSet(current.state, selection)),
                                  presentation,
                                  makeCommandContext(current),
                              );
                              if (presentation === 'sidebar') handleSidebarCommentCreated(result);
                              return {state: result.state, ops: result.ops, selection};
                          })
                }
                onBlockType={runToolbarBlockTypeCommand}
            />
            {undoStatus || undoState.undoReason || undoState.redoReason ? (
                <p className="editorUndoStatus">
                    {undoStatus || undoState.undoReason || undoState.redoReason}
                </p>
            ) : null}
            <div
                ref={editorContentRef}
                className={
                    commentsOpen ? 'editorContent commentsOpen' : 'editorContent commentsCollapsed'
                }
            >
                <div className="documentColumn">
                    <div
                        ref={rootRef}
                        className="blockList"
                        tabIndex={-1}
                        onFocus={() => {
                            setActiveAnnotationBodySelection(null);
                            setHasFocus(true);
                        }}
                        onBlur={(event) => {
                            if (event.currentTarget.contains(event.relatedTarget)) return;
                            resetVerticalCaretIntent();
                            setIsExtendingSelection(false);
                            clearPendingInlineMarks();
                            setHasFocus(false);
                        }}
                        onPointerDown={startTextDragSelection}
                        onMouseDown={captureMouseDown}
                        onMouseUp={captureSelection}
                        onCopy={copyRichSelection}
                        onCut={cutRichSelection}
                        onPaste={pasteFromClipboard}
                        onKeyDown={(event) => {
                            if (handleBlockSelectionKeyDown(event)) return;
                            if (event.key !== 'Escape' || !activePopovers.length) return;
                            event.preventDefault();
                            closeDeepestPopover();
                        }}
                        onKeyUp={captureSelection}
                    >
                        {hostRuntime?.connectedStore ? (
                            <ConnectedBlockDocument store={hostRuntime.connectedStore} />
                        ) : (
                            renderRootBlockNodes(renderTree, renderBlockContext)
                        )}
                    </div>
                    {renderDestination('footer')}
                </div>
                {renderDestination('sidebar')}
            </div>
            {renderDestination('floating')}
            <SlashCommandPopover
                state={slashMenu}
                commands={slashCommands}
                onQueryChange={updateSlashMenuQuery}
                onActiveIndexChange={updateSlashMenuActiveIndex}
                onSelect={runSlashCommand}
                onClose={closeSlashMenuAndRestoreSelection}
            />
            <LinkFloatingPopover
                state={linkPopover}
                onApply={applyLinkPopover}
                onRemove={removeLinkPopover}
                onClose={() => setLinkPopover(null)}
            />
            <LinkHoverPopover
                state={linkHoverPopover}
                onEdit={(state) => {
                    cancelLinkHoverHide();
                    setLinkHoverPopover(null);
                    setLinkPopover(state);
                }}
                onMouseEnter={cancelLinkHoverHide}
                onMouseLeave={scheduleLinkHoverHide}
            />
            <CodeFloatingPopover
                state={codePopover}
                onApply={applyCodePopover}
                onClearLanguage={clearCodePopoverLanguage}
                onRemove={removeCodePopover}
                onClose={() => setCodePopover(null)}
            />
            <CodeHoverPopover
                state={codeHoverPopover}
                onEdit={(state) => {
                    cancelCodeHoverHide();
                    setCodeHoverPopover(null);
                    setCodePopover(state);
                }}
                onMouseEnter={cancelCodeHoverHide}
                onMouseLeave={scheduleCodeHoverHide}
            />
            <DateEmbedFloatingPopover
                state={embedPopover}
                onApply={applyEmbedPopover}
                onClose={() => setEmbedPopover(null)}
            />
        </article>
        </BlockEditorConnectedStructuralRuntimeContext.Provider>
        </BlockEditorConnectedAnnotationRuntimeContext.Provider>
        </BlockEditorConnectedRenderServicesContext.Provider>
        </BlockEditorControllerContext.Provider>
    );
}

type SlideDeckUiState = BlockEditorSlideDeckUiState;
type OrphanSlideDisplayMode = BlockEditorOrphanSlideDisplayMode;

const runSelectionCommandEverywhere = (
    state: CachedState<DefaultBlockEditorMeta>,
    selection: RetainedSelectionSet,
    command: (
        working: CachedState<DefaultBlockEditorMeta>,
        entry: RetainedSelectionEntry,
    ) => CommandResult,
): MultiCommandResult => {
    const deduped = dedupeSelectionSet(state, selection);
    const commandEntries = reverseSortedRetainedEntries(state, mergeOverlappingRanges(state, deduped));
    if (!commandEntries.length) return {state, ops: [], selection: deduped};

    let working = state;
    const ops: Array<Op<DefaultBlockEditorMeta>> = [];
    const nextEntries: RetainedSelectionEntry[] = [];
    for (const entry of commandEntries) {
        const result = command(working, entry);
        working = result.state;
        ops.push(...result.ops);
        nextEntries.push({id: entry.id, selection: retainSelection(working, result.selection)});
    }
    return {
        state: working,
        ops,
        selection: dedupeSelectionSet(working, {
            primaryId: selection.primaryId,
            entries: nextEntries,
        }),
    };
};

const staticPluginCommandContext = (
    state: CachedState<DefaultBlockEditorMeta>,
    selection: RetainedSelectionSet,
    registry: BlockEditorRegistry<DefaultBlockEditorMeta>,
    actor = 'host',
): BlockEditorCommandContext<DefaultBlockEditorMeta> => {
    const resolve = (target: RetainedSelectionSet = selection) =>
        resolveSelectionSetFromRegistry(registry, state, target);
    return {
        state,
        selection,
        clock: {
            actor,
            nextTs: () => hlc.pack(hlc.init(actor, Date.now())),
        },
        registry,
        selectionServices: {
            live: () => selection,
            resolve,
            primary: (target) => primarySelection(resolve(target)),
            replacePrimary: (target, nextPrimary) =>
                replacePrimarySelectionFromRegistry(registry, state, target, nextPrimary),
            restoreEffect: (nextSelection) => ({type: 'restore-selection', selection: nextSelection}),
        },
        inlineMarks: {
            pending: {},
            retained: {},
        },
        host: {
            activeAnnotationBodySelection: null,
            linkPopoverPosition: null,
            codePopoverPosition: null,
            inlineEmbedPopoverPosition: null,
        },
        user: {id: actor},
    };
};

export type BlockEditorController = {
    setCellDragBlockDropTarget(target: DropTarget | null): void;
    registerRow(id: string, element: HTMLElement | null): void;
    startDrag: ReturnType<typeof useBlockReorder>['startDrag'];
    runEditCommand(
        command: (current: Replica, selection: RetainedSelectionSet) => MultiCommandResult,
    ): void;
    insertText(current: Replica, selection: RetainedSelectionSet, text: string): MultiCommandResult;
    runInlineMarkToggle(markType: BooleanInlineMark): void;
    runCodeToggle(): void;
    runBlockControlCommand(
        command: (current: Replica) => MultiCommandResult,
        options?: SubmitCommandOptions,
    ): void;
    runCommand(command: BlockEditorAnyCommand): void;
    focusBlockSelectionTarget(selection?: EditorSelection | null): void;
    startBlockDragFromHandle(blockId: string, event: PointerEvent<HTMLElement>): void;
    onCopy(event: ClipboardEvent<HTMLElement>): void;
    onCut(event: ClipboardEvent<HTMLElement>): void;
    onPaste(event: ClipboardEvent<HTMLElement>): void;
    moveCaretHorizontally(selection: EditorSelection): void;
    moveCaretVertically(sourceBlock: HTMLElement, targetBlockId: string): void;
    moveTableSelectionByArrowKey(
        selection: EditorSelection,
        direction: 'left' | 'right' | 'up' | 'down',
        sourceBlock?: HTMLElement,
    ): boolean;
    extendTableSelectionByArrowKey(
        selection: EditorSelection,
        direction: 'left' | 'right' | 'up' | 'down',
        sourceBlock?: HTMLElement,
    ): boolean;
    moveSelectionsHorizontallyEverywhere(
        direction: 'left' | 'right',
        unit?: HorizontalMovementUnit,
    ): void;
    moveSelectionsVerticallyEverywhere(direction: 'up' | 'down'): void;
    extendSelectionsHorizontallyEverywhere(
        direction: 'left' | 'right',
        unit?: HorizontalMovementUnit,
    ): void;
    extendSelectionsVerticallyEverywhere(direction: 'up' | 'down'): void;
    extendSelectionVerticallyWithVisualIntent(
        direction: 'up' | 'down',
        sourceBlock: HTMLElement,
    ): void;
    onPopoverTriggerEnter(id: string, element: HTMLElement): void;
    onPopoverTriggerLeave(id?: string, transition?: PopoverPointerTransition): void;
    openLinkFromCurrentSelection(): void;
    showLinkHoverFromRange(range: LinkTargetRange & {href: string}, element: HTMLElement): void;
    hideLinkHover(): void;
    showCodeHoverFromRange(range: CodeTargetRange & {language: string}, element: HTMLElement): void;
    hideCodeHover(): void;
    openInlineEmbed(charId: string, element: HTMLElement): void;
    pollModeForBlock(blockId: string): PollEditorMode;
    setPollModeForBlock(blockId: string, mode: PollEditorMode): void;
    slideDeckUiForBlock(blockId: string): SlideDeckUiState;
    setSlideDeckUiForBlock(blockId: string, update: (current: SlideDeckUiState) => SlideDeckUiState): void;
    orphanSlideModeForBlock(blockId: string): OrphanSlideDisplayMode;
    setOrphanSlideModeForBlock(blockId: string, mode: OrphanSlideDisplayMode): void;
    onUndo(): void;
    onRedo(): void;
    onKeystroke(blockId: string, event: KeyboardEvent<HTMLElement>): void;
    onInputMeasured(label: string, ms: number): void;
    onDisplayInputRenderStarted(label: string, started: number): void;
};

export const BlockEditorControllerContext = createContext<BlockEditorController | null>(null);

export const useBlockEditorController = (): BlockEditorController => {
    const controller = useContext(BlockEditorControllerContext);
    if (!controller) throw new Error('BlockEditorControllerContext is missing.');
    return controller;
};

type RenderBlockContext = BlockEditorController & {
    controller: BlockEditorController;
    dragStatus: BlockReorderStatus;
    blocks: RichFormattedBlock[];
    state: Replica['state'];
    attachments: AttachmentStore;
    userId: string;
    charIdsByBlock: Map<string, string[]>;
    visibleBlockIdSet: Set<string>;
    rainbowLamportIds: boolean;
    selection: EditorSelection;
    hasMultipleSelections: boolean;
    decorationsByBlock: Map<string, BlockSelectionDecorations>;
    blockLevelDecorationsByBlock: Map<string, BlockLevelSelectionDecorations>;
    pendingCaretRestoreBlockIdRef: MutableRefObject<string | null>;
    suppressNextBlockFocusSelectionRef: MutableRefObject<boolean>;
    suppressNextBlockKeySelectionRef: MutableRefObject<boolean>;
    draggingSubtreeIds: Set<string>;
    draggingId: string | null;
    dropTarget: DropTarget | null;
    cellDragBlockDropTarget: DropTarget | null;
    orderedListNumbers: Map<string, number>;
    popoverTextById: Map<string, string>;
    footnoteNumberById: Map<string, number>;
    inlineRenderers: readonly BlockEditorInlineRenderer<DefaultBlockEditorMeta>[];
    blockRenderFeatures: BlockRenderFeatures;
    registry: BlockEditorRegistry<DefaultBlockEditorMeta>;
    layoutEligibleBlockIds: Set<string>;
    annotations: BlockEditorAnnotationRenderServices;
};

type BlockEditorConnectedRenderServices = {
    current(): RenderBlockContext;
    dragStore: BlockEditorDragStore;
};

const BlockEditorConnectedRenderServicesContext =
    createContext<BlockEditorConnectedRenderServices | null>(null);

const useBlockEditorConnectedRenderServices = (): BlockEditorConnectedRenderServices => {
    const services = useContext(BlockEditorConnectedRenderServicesContext);
    if (!services) throw new Error('BlockEditorConnectedRenderServicesContext is missing.');
    return services;
};

const EMPTY_CONNECTED_SELECTION: EditorSelection = caret('', 0);

const ConnectedBlockDocument = memo(function ConnectedBlockDocument({
    store,
}: {
    store: BlockEditorConnectedStore;
}): ReactElement {
    const root = useConnectedRootSnapshot(store);
    return (
        <>
            {root.linearRootIds.map((blockId) => (
                <ConnectedBlockNode key={blockId} store={store} blockId={blockId} />
            ))}
            {root.positionedRoots.length ? (
                <div className="positionedBlockLayer">
                    {root.positionedRoots.map((entry) => (
                        <div
                            key={entry.blockId}
                            className={[
                                'positionedBlock',
                                entry.dims.height === undefined ? '' : 'positionedBlockWithHeight',
                            ].filter(Boolean).join(' ')}
                            style={positionedBlockStyle(entry)}
                            data-positioned-block-id={entry.blockId}
                        >
                            <ConnectedBlockNode store={store} blockId={entry.blockId} />
                        </div>
                    ))}
                </div>
            ) : null}
        </>
    );
});

const ConnectedBlockNode = memo(function ConnectedBlockNodeComponent({
    store,
    blockId,
    baseDepth,
}: {
    store: BlockEditorConnectedStore;
    blockId: string;
    baseDepth?: number;
}): ReactElement | null {
    const snapshot = useConnectedBlockSnapshot(store, blockId);
    const services = useBlockEditorConnectedRenderServices();
    useBlockEditorDragSnapshot(
        services.dragStore,
        blockId,
        snapshot?.kind === 'document' && Boolean(snapshot.compatibilityDocumentView),
    );
    if (!snapshot || snapshot.kind !== 'document') return null;
    const current = services.current();
    const rowContext = connectedRowContext(current, snapshot);

    if (snapshot.compatibilityDocumentView) {
        const node = findRenderTreeNode(snapshot.compatibilityDocumentView.renderTree, blockId);
        return node ? renderBlockNode(node, current) : null;
    }

    const block = baseDepth === undefined
        ? snapshot.block
        : {...snapshot.block, depth: Math.max(0, snapshot.block.depth - baseDepth)};
    const node: RenderTreeNode = {id: block.id, block, children: []};
    const pluginRenderer = rowContext.registry.blockRenderers.get(block.block.meta.type);
    if (pluginRenderer) {
        const pluginRendered = pluginRenderer.render(
            node,
            connectedPluginBlockRenderContext(rowContext, store),
        );
        if (pluginRendered) {
            return pluginRenderer.children === 'renderer' ? (
                <Fragment>{pluginRendered}</Fragment>
            ) : (
                <div className="renderTreeBranch">
                    {pluginRendered}
                    {snapshot.childIds.map((childId) => (
                        <ConnectedBlockNode key={childId} store={store} blockId={childId} />
                    ))}
                </div>
            );
        }
    }
    return (
        <div className="renderTreeBranch">
            {renderEditableBlock(block, rowContext)}
            {snapshot.childIds.map((childId) => (
                <ConnectedBlockNode key={childId} store={store} blockId={childId} />
            ))}
        </div>
    );
});

const ConnectedStructuralEditableBlock = memo(function ConnectedStructuralEditableBlockComponent({
    store,
    blockId,
    options,
    baseDepth,
}: {
    store: BlockEditorConnectedStore;
    blockId: string;
    options?: BlockEditorEditableBlockOptions;
    baseDepth?: number;
}): ReactElement | null {
    const snapshot = useConnectedBlockSnapshot(store, blockId);
    const services = useBlockEditorConnectedRenderServices();
    useBlockEditorDragSnapshot(services.dragStore, blockId, false);
    if (!snapshot || snapshot.kind !== 'document') return null;
    const block = baseDepth === undefined
        ? snapshot.block
        : {...snapshot.block, depth: Math.max(0, snapshot.block.depth - baseDepth)};
    return renderEditableBlock(
        block,
        connectedRowContext(services.current(), snapshot),
        options,
    );
});

const connectedRowContext = (
    context: RenderBlockContext,
    snapshot: BlockEditorDocumentBlockSnapshot,
): RenderBlockContext => ({
    ...context,
    rainbowLamportIds: snapshot.rainbowLamportIds,
    selection: snapshot.selection ?? EMPTY_CONNECTED_SELECTION,
    visibleBlockIdSet: snapshot.visibleBlockIdSet as Set<string>,
    popoverTextById: snapshot.popoverTextById as Map<string, string>,
    footnoteNumberById: snapshot.footnoteNumberById as Map<string, number>,
});

const connectedPluginBlockRenderContext = (
    context: RenderBlockContext,
    store: BlockEditorConnectedStore,
): BlockEditorBlockRenderContext<DefaultBlockEditorMeta> => {
    const compatibility = pluginBlockRenderContext(context);
    return {
        ...compatibility,
        blocks: {
            renderEditableBlock: (nodeOrBlock, options) =>
                renderEditableBlock(
                    'children' in nodeOrBlock ? nodeOrBlock.block : nodeOrBlock,
                    context,
                    options,
                ),
            renderChildren: (node) =>
                (connectedDocumentSnapshot(store, node.id)?.childIds ?? []).map((childId) => (
                    <ConnectedBlockNode key={childId} store={store} blockId={childId} />
                )),
            renderChildrenAtRelativeDepth: (node, baseDepth) =>
                (connectedDocumentSnapshot(store, node.id)?.childIds ?? []).map((childId) => (
                    <ConnectedBlockNode
                        key={childId}
                        store={store}
                        blockId={childId}
                        baseDepth={baseDepth}
                    />
                )),
            renderNodeAtRelativeDepth: (node, baseDepth) => (
                <ConnectedBlockNode
                    key={node.id}
                    store={store}
                    blockId={node.id}
                    baseDepth={baseDepth}
                />
            ),
            blockText: blockPlainText,
            nodeText: (node) => blockPlainText(node.block),
        },
    };
};

const connectedDocumentSnapshot = (
    store: BlockEditorConnectedStore,
    blockId: string,
): BlockEditorDocumentBlockSnapshot | null => {
    const snapshot = store.getBlockSnapshot(blockId);
    return snapshot?.kind === 'document' ? snapshot : null;
};

const findRenderTreeNode = (
    roots: readonly RenderTreeNode[],
    blockId: string,
): RenderTreeNode | null => {
    for (const node of roots) {
        if (node.id === blockId) return node;
        const child = findRenderTreeNode(node.children, blockId);
        if (child) return child;
    }
    return null;
};

const positionedLayoutEligibleBlockIds = (roots: RenderTreeNode[]): Set<string> => {
    const result = new Set<string>();
    for (const node of roots) {
        result.add(node.id);
        if (node.block.block.meta.type !== 'slide') continue;
        for (const child of node.children) result.add(child.id);
    }
    const visit = (node: RenderTreeNode) => {
        if (node.block.block.meta.type === 'slide') {
            for (const child of node.children) result.add(child.id);
        }
        for (const child of node.children) visit(child);
    };
    for (const node of roots) visit(node);
    return result;
};

const pluginBlockRenderContext = (
    context: RenderBlockContext,
): BlockEditorBlockRenderContext<DefaultBlockEditorMeta> => ({
    state: context.state,
    registry: context.registry,
    userId: context.userId,
    blocks: {
        renderEditableBlock: (nodeOrBlock, options) =>
            renderEditableBlock(
                'children' in nodeOrBlock ? nodeOrBlock.block : nodeOrBlock,
                context,
                options,
            ),
        renderChildren: (node) => node.children.map((child) => renderBlockNode(child, context)),
        renderChildrenAtRelativeDepth: (node, baseDepth) =>
            node.children.map((child) => renderBlockNodeAtRelativeDepth(child, context, baseDepth)),
        renderNodeAtRelativeDepth: (node, baseDepth) =>
            renderBlockNodeAtRelativeDepth(node, context, baseDepth),
        blockText: blockPlainText,
        nodeText: (node) => blockPlainText(node.block),
    },
    selection: {
        focus: context.focusBlockSelectionTarget,
        dispatch: (command) => {
            const selection = singleRetainedSelectionSet(context.state, context.selection);
            context.registry.commands
                .get(command.id)
                ?.handle(command, staticPluginCommandContext(context.state, selection, context.registry, context.userId));
        },
    },
    attachments: {
        get: (id) => context.attachments.get(id) ?? null,
    },
    previews: {
        setUrl: (blockId, url) => {
            context.runCommand({id: 'preview:set-url', payload: {blockId, url}});
        },
        setMetadata: (blockId, url, metadata) => {
            context.runCommand({
                id: 'preview:set-metadata',
                payload: {blockId, url, metadata: metadata as PreviewMetadata | null},
            });
        },
    },
    dragDrop: {
        registerRow: context.registerRow,
        startBlockDragFromHandle: (blockId, event) =>
            context.startBlockDragFromHandle(blockId, event as PointerEvent<HTMLElement>),
        isDragging: (blockId) => context.draggingSubtreeIds.has(blockId),
        isDraggingRoot: (blockId) => context.draggingId === blockId,
        dropTargetForBlock: (blockId) =>
            context.dropTarget?.indicatorBlockId === blockId
                ? {indicatorPlacement: context.dropTarget.indicatorPlacement}
                : null,
    },
    decorations: {
        blockLevel: (blockId) => context.blockLevelDecorationsByBlock.get(blockId) ?? null,
    },
    table: {
        currentSelection: () => context.selection,
        cellIdForSelection: (selection) => tableCellIdForSelection(context.state, selection),
        cellSelectionForCell: (cellId) => tableCellSelectionForCell(context.state, cellId),
        isCellBlock: (blockId) => isTableCellBlock(context.state, blockId),
        fullColumnSelectionCellIds: (selection, tableId) =>
            fullColumnSelectionCellIds(context.state, selection, tableId),
        selectedRectangleSelection: (selection, tableId) =>
            selectedTableRectangleSelection(context.state, selection, tableId),
        rectangleSelectionForTextSelection: (selection, tableId) =>
            tableCellRectangleSelectionForTextSelection(context.state, selection, tableId),
        rectangleForSelection: (selection) => tableCellRectangleForSelection(context.state, selection),
        rowsForTable: (tableId) => tableRowsForSelection(context.state, tableId),
        cellsForRow: (rowId) => tableCellsForSelection(context.state, rowId),
        blockLevelDecoration: (blockId) => context.blockLevelDecorationsByBlock.get(blockId) ?? null,
        dropTarget: () => context.dropTarget,
        createMissingCell: (tableId, rowId, columnIndex) => {
            context.runCommand({
                id: 'table:create-missing-cell',
                payload: {tableId, rowId, columnIndex},
            });
        },
        addRow: (tableId, afterRowId) => {
            context.runCommand({
                id: 'table:add-row',
                payload: {
                    tableId,
                    ...(afterRowId ? {afterRowId} : {}),
                },
            });
        },
        addColumn: (tableId, columnIndex) => {
            context.runCommand({
                id: 'table:add-column',
                payload: {
                    tableId,
                    ...(columnIndex === undefined ? {} : {columnIndex}),
                },
            });
        },
        selectCells: (selection) => {
            context.runBlockControlCommand((current) => ({
                state: current.state,
                ops: [],
                selection: replaceSelectionSet(current.state, selection, current.selection.primaryId),
            }));
        },
        moveCellsToNewRow: (cellIds, target) => {
            context.runCommand({
                id: 'table:drag-drop',
                payload: {
                    type: 'move-cells-to-new-row',
                    cellIds,
                    target,
                },
            });
        },
        moveCellsOutAsBlocks: (cellIds, dropCommand) => {
            context.runCommand({
                id: 'table:drag-drop',
                payload: {
                    type: 'move-cells-out-as-blocks',
                    cellIds,
                    dropCommand,
                },
            });
        },
        moveRectangleOutToNewTable: (selection, dropCommand) => {
            context.runCommand({
                id: 'table:drag-drop',
                payload: {
                    type: 'move-rectangle-out-to-new-table',
                    selection,
                    dropCommand,
                },
            });
        },
        moveCellRectangleContents: (selection, target) => {
            context.runCommand({
                id: 'table:move-cell-rectangle',
                payload: {selection, target},
            });
        },
        moveCell: (cellId, target) => {
            context.runCommand({
                id: 'table:move-cell',
                payload: {cellId, target},
            });
        },
        moveColumnCells: (cellIds, targetColumnIndex) => {
            context.runCommand({
                id: 'table:drag-drop',
                payload: {type: 'move-column-cells', cellIds, targetColumnIndex},
            });
        },
        setCellDragBlockDropTarget: context.setCellDragBlockDropTarget,
        cellElementFromPoint: tableElementAtPoint,
        cellSlotTargetFromPoint: tableCellSlotAtPoint,
        rowSlotTargetFromPoint: tableRowSlotAtPoint,
        dragTargetFromPoint: (clientX, clientY, tableId) =>
            tableDragTargetAtPoint(clientX, clientY, tableId, context),
        isCellBorderPointer: cellBorderPointerHit,
        onCopy: context.onCopy,
        onCut: context.onCut,
        onPaste: context.onPaste,
        onKeystroke: context.onKeystroke,
        onUndo: context.onUndo,
        onRedo: context.onRedo,
        moveSelectionByArrowKey: context.moveTableSelectionByArrowKey,
        extendSelectionByArrowKey: context.extendTableSelectionByArrowKey,
    },
    slides: {
        deckUiForBlock: context.slideDeckUiForBlock,
        setDeckUiForBlock: context.setSlideDeckUiForBlock,
        orphanModeForBlock: context.orphanSlideModeForBlock,
        setOrphanModeForBlock: context.setOrphanSlideModeForBlock,
        deckForSlide: (slideId) => slideDeckForSlide(context.state, slideId),
        addSlideToDeck: (deckId, afterSlideId) => {
            context.runCommand({
                id: 'slides:add-slide',
                payload: {
                    deckId,
                    ...(afterSlideId ? {afterSlideId} : {}),
                },
            });
        },
        selectSlideBlock: (slideId, options) => {
            if (!slideId) return;
            const selection = {
                type: 'block' as const,
                anchorBlockId: slideId,
                focusBlockId: slideId,
            };
            context.runBlockControlCommand(
                (current) => ({
                    state: current.state,
                    ops: [],
                    selection: replaceSelectionSet(current.state, selection, current.selection.primaryId),
                }),
                options,
            );
            context.focusBlockSelectionTarget(selection);
        },
        isCurrentBlockSelection: (blockId) =>
            context.selection.type === 'block' &&
            context.selection.anchorBlockId === blockId &&
            context.selection.focusBlockId === blockId,
        isEditableSurfaceEventTarget: eventFromEditableSurface,
        registerSlideViewport: context.registerRow,
        setSlideTitleVisibility: (blockId, showTitle) => {
            context.runCommand({id: 'slides:set-title-visibility', payload: {blockId, showTitle}});
        },
        setSlideTransition: (blockId, transition) => {
            context.runCommand({id: 'slides:set-transition', payload: {blockId, transition}});
        },
        setBlockStyle: (blockId, attribute, value) => {
            context.runBlockControlCommand((current) => {
                const result = updateBlockStyle(
                    current.state,
                    blockId,
                    attribute,
                    value,
                    makeCommandContext(current),
                );
                return {
                    state: result.state,
                    ops: result.ops,
                    selection: current.selection,
                    commandLabel: `Set block ${attribute}`,
                };
            });
        },
    },
    polls: {
        modeForBlock: context.pollModeForBlock,
        setModeForBlock: (blockId, mode) => {
            if (mode === 'view' || mode === 'edit') context.setPollModeForBlock(blockId, mode);
        },
        vote: (blockId, optionId, rowId) => {
            context.runCommand({
                id: 'poll:vote',
                payload: {
                    blockId,
                    optionId,
                    ...(rowId ? {rowId} : {}),
                },
            });
        },
        answerLong: (blockId, text) => {
            context.runCommand({
                id: 'poll:answer-long',
                payload: {blockId, text},
            });
        },
    },
    annotations: context.annotations,
});

const renderRootBlockNodes = (
    nodes: RenderTreeNode[],
    context: RenderBlockContext,
): ReactElement => {
    const {linear, positioned} = partitionPositionedChildren(nodes);
    return (
        <>
            {linear.map((node) => renderBlockNode(node, context))}
            {positioned.length ? (
                <div className="positionedBlockLayer">
                    {positioned.map((entry) => renderPositionedBlock(entry, context, 'positionedBlock'))}
                </div>
            ) : null}
        </>
    );
};

const renderPositionedBlock = (
    entry: PositionedBlockEntry<DefaultBlockEditorMeta>,
    context: RenderBlockContext,
    className: string,
): ReactElement => (
    <div
        key={entry.node.id}
        className={[
            className,
            entry.dims.height === undefined ? '' : 'positionedBlockWithHeight',
        ].filter(Boolean).join(' ')}
        style={positionedBlockStyle(entry)}
        data-positioned-block-id={entry.node.id}
    >
        {renderBlockNode(entry.node, context)}
    </div>
);

const renderBlockNode = (node: RenderTreeNode, context: RenderBlockContext): ReactElement => (
    <BlockNode key={node.id} node={node} context={context} />
);

type BlockNodeProps = {
    node: RenderTreeNode;
    context: RenderBlockContext;
};

function BlockNode({node, context}: BlockNodeProps): ReactElement {
    const meta = node.block.block.meta;
    const pluginRenderer = context.registry.blockRenderers.get(meta.type);
    if (pluginRenderer) {
        const pluginRendered = pluginRenderer.render(node, pluginBlockRenderContext(context));
        if (pluginRendered) {
            return pluginRenderer.children === 'renderer' ? (
                <Fragment key={node.block.id}>{pluginRendered}</Fragment>
            ) : (
                <div key={node.block.id} className="renderTreeBranch">
                    {pluginRendered}
                    {node.children.map((child) => renderBlockNode(child, context))}
                </div>
            );
        }
    }
    return (
        <div className="renderTreeBranch">
            {renderEditableBlock(node.block, context)}
            {node.children.map((child) => renderBlockNode(child, context))}
        </div>
    );
}

const markClipboardEventUnhandled = (event: ClipboardEvent<HTMLElement>): boolean => {
    const nativeEvent = event.nativeEvent as ClipboardEvent<HTMLElement>['nativeEvent'] & {
        __umkehrBlockEditorClipboardHandled?: boolean;
    };
    if (nativeEvent.__umkehrBlockEditorClipboardHandled) return false;
    nativeEvent.__umkehrBlockEditorClipboardHandled = true;
    return true;
};

const eventFromEditableSurface = (target: EventTarget | null): boolean => {
    const ownerDocument = (target as {ownerDocument?: Document} | null)?.ownerDocument;
    const elementConstructor = ownerDocument?.defaultView?.Element;
    if (!elementConstructor || !(target instanceof elementConstructor)) return false;
    return Boolean(target.closest('[contenteditable="true"], input, textarea, select, button'));
};

const renderBlockNodeAtRelativeDepth = (
    node: RenderTreeNode,
    context: RenderBlockContext,
    baseDepth: number,
): ReactElement => {
    const relativeNode = withRelativeDepth(node, baseDepth);
    return renderBlockNode(relativeNode, context);
};

const withRelativeDepth = (node: RenderTreeNode, baseDepth: number): RenderTreeNode => ({
    id: node.id,
    block: {...node.block, depth: Math.max(0, node.block.depth - baseDepth)},
    children: node.children.map((child) => withRelativeDepth(child, baseDepth)),
});

type EditableBlockRenderOptions = {
    variant?: 'block' | 'table-row-header';
    ariaLabel?: string;
    placeholder?: string;
    surfaceClassName?: string;
    hideBlockAffordance?: boolean;
    hideInlineControls?: boolean;
    hideBlockLevelDecoration?: boolean;
    registerBlockRow?: boolean;
    renderContent?(editableSurface: ReactElement): ReactElement;
    onSplit?(): void;
};

const renderEditableBlock = (
    block: RichFormattedBlock,
    context: RenderBlockContext,
    options: EditableBlockRenderOptions = {},
) => {
    const index = context.blocks.findIndex((candidate) => candidate.id === block.id);
    const previousBlock = context.blocks[index - 1] ?? null;
    const nextBlock = context.blocks[index + 1] ?? null;
    return (
        <EditableBlock
            key={block.id}
            block={block}
            variant={options.variant}
            ariaLabel={options.ariaLabel}
            placeholder={options.placeholder}
            surfaceClassName={options.surfaceClassName}
            hideBlockAffordance={options.hideBlockAffordance}
            hideInlineControls={options.hideInlineControls}
            registerBlockRow={options.registerBlockRow}
            renderContent={options.renderContent}
            isTableCell={isTableCellBlock(context.state, block.id)}
            listNumber={context.orderedListNumbers.get(block.id) ?? null}
            previousBlockId={previousBlock?.id ?? null}
            previousBlockLength={
                previousBlock ? pointTextLength(context.state, previousBlock.id) : 0
            }
            blockLength={pointTextLength(context.state, block.id)}
            state={context.state}
            charIdsByOffset={context.charIdsByBlock.get(block.id) ?? []}
            visibleBlockIdSet={context.visibleBlockIdSet}
            rainbowLamportIds={context.rainbowLamportIds}
            nextBlockId={nextBlock?.id ?? null}
            selection={context.selection}
            hasMultipleSelections={context.hasMultipleSelections}
            decorations={context.decorationsByBlock.get(block.id) ?? null}
            pendingCaretRestoreBlockIdRef={context.pendingCaretRestoreBlockIdRef}
            suppressNextFocusSelectionRef={context.suppressNextBlockFocusSelectionRef}
            suppressNextKeySelectionRef={context.suppressNextBlockKeySelectionRef}
            isDragging={context.draggingSubtreeIds.has(block.id)}
            isDraggingRoot={context.draggingId === block.id}
            blockLevelDecoration={
                options.hideBlockLevelDecoration
                    ? null
                    : context.blockLevelDecorationsByBlock.get(block.id) ?? null
            }
            dropTarget={
                context.dropTarget?.indicatorBlockId === block.id
                    ? context.dropTarget
                    : context.cellDragBlockDropTarget?.indicatorBlockId === block.id
                      ? context.cellDragBlockDropTarget
                      : null
            }
            registerRow={context.registerRow}
            onStartBlockDragFromHandle={context.startBlockDragFromHandle}
            popoverTextById={context.popoverTextById}
            footnoteNumberById={context.footnoteNumberById}
            inlineRenderers={context.inlineRenderers}
            blockRenderFeatures={context.blockRenderFeatures}
            layoutEligible={context.layoutEligibleBlockIds.has(block.id)}
            registry={context.registry}
            onPopoverTriggerEnter={context.onPopoverTriggerEnter}
            onPopoverTriggerLeave={context.onPopoverTriggerLeave}
            onInsertText={(text, activeSelection) =>
                context.runEditCommand((current, selection) =>
                    context.insertText(
                        current,
                        activeSelection
                            ? replacePrimarySelection(current.state, selection, activeSelection)
                            : selection,
                        text,
                    ),
                )
            }
            onDeleteBackward={() =>
                context.runEditCommand((current, selection) => {
                    const selected = primarySelection(
                        resolveSelectionSet(current.state, selection),
                    );
                    const tableResult = deleteEmptyTableRowBackward(
                        current.state,
                        selected,
                        makeCommandContext(current),
                    );
                    if (commandApplied(tableResult)) {
                        return {
                            state: tableResult.state,
                            ops: tableResult.ops,
                            selection: replacePrimarySelection(
                                tableResult.state,
                                current.selection,
                                tableResult.selection,
                            ),
                        };
                    }
                    const rowHeaderResult = deleteTableRowHeaderBackward(
                        current.state,
                        selected,
                        makeCommandContext(current),
                    );
                    if (commandApplied(rowHeaderResult)) {
                        return {
                            state: rowHeaderResult.state,
                            ops: rowHeaderResult.ops,
                            selection: replacePrimarySelection(
                                rowHeaderResult.state,
                                current.selection,
                                rowHeaderResult.selection,
                            ),
                        };
                    }
                    return deleteBackwardEverywhere(
                        current.state,
                        selection,
                        makeCommandContext(current),
                    );
                })
            }
            onDeleteForward={() =>
                context.runEditCommand((current, selection) =>
                    deleteForwardEverywhere(current.state, selection, makeCommandContext(current)),
                )
            }
            onSplit={options.onSplit ?? (() =>
                context.runEditCommand((current, selection) => {
                    const selected = primarySelection(
                        resolveSelectionSet(current.state, selection),
                    );
                    const tableTitleResult = splitTableTitleToParagraph(
                        current.state,
                        selected,
                        makeCommandContext(current),
                    );
                    if (commandApplied(tableTitleResult)) {
                        return {
                            state: tableTitleResult.state,
                            ops: tableTitleResult.ops,
                            selection: replacePrimarySelection(
                                tableTitleResult.state,
                                current.selection,
                                tableTitleResult.selection,
                            ),
                        };
                    }
                    return splitBlockEverywhere(
                        current.state,
                        selection,
                        makeCommandContext(current),
                    );
                })
            )}
            onAdvanceFromTableCellEnd={(selection) =>
                context.runEditCommand((current) => {
                    const exitResult = exitEmptyLastTableRow(
                        current.state,
                        selection,
                        makeCommandContext(current),
                    );
                    if (commandApplied(exitResult)) {
                        return {
                            state: exitResult.state,
                            ops: exitResult.ops,
                            selection: replacePrimarySelection(
                                exitResult.state,
                                current.selection,
                                exitResult.selection,
                            ),
                        };
                    }
                    const result = advanceFromTableCellEnd(
                        current.state,
                        selection,
                        makeCommandContext(current),
                    );
                    if (!result) {
                        return splitBlockEverywhere(
                            current.state,
                            replacePrimarySelection(current.state, current.selection, selection),
                            makeCommandContext(current),
                        );
                    }
                    return {
                        state: result.state,
                        ops: result.ops,
                        selection: replacePrimarySelection(
                            result.state,
                            current.selection,
                            result.selection,
                        ),
                    };
                })
            }
            onForceCodeNewline={() =>
                context.runEditCommand((current, selection) =>
                    splitBlockEverywhere(current.state, selection, makeCommandContext(current), {
                        forceCodeNewline: true,
                    }),
                )
            }
            onIndent={() =>
                context.runEditCommand((current, selection) =>
                    indentSelections(current.state, selection, makeCommandContext(current)),
                )
            }
            onUnindent={() =>
                context.runEditCommand((current, selection) =>
                    unindentSelections(current.state, selection, makeCommandContext(current)),
                )
            }
            onMoveTableCellByTab={(direction) =>
                {
                    context.runCommand({
                        id: 'table:keyboard-navigation',
                        payload: {
                            type: 'move-cell-by-tab',
                            blockId: block.id,
                            direction,
                        },
                    });
                }
            }
            onToggleBold={() => context.runInlineMarkToggle('bold')}
            onToggleItalic={() => context.runInlineMarkToggle('italic')}
            onToggleStrikethrough={() => context.runInlineMarkToggle('strikethrough')}
            onToggleCode={context.runCodeToggle}
            onOpenLink={context.openLinkFromCurrentSelection}
            onLinkHoverEnter={context.showLinkHoverFromRange}
            onLinkHoverLeave={context.hideLinkHover}
            onCodeHoverEnter={context.showCodeHoverFromRange}
            onCodeHoverLeave={context.hideCodeHover}
            onInlineEmbedOpen={context.openInlineEmbed}
            onToggleTodo={() =>
                context.runEditCommand((current, selection) =>
                    updateBlockMetaEverywhere(
                        current.state,
                        selection,
                        (currentMeta, ts) =>
                            currentMeta.type === 'todo'
                                ? {type: 'todo', checked: !currentMeta.checked, ts}
                                : currentMeta,
                        makeCommandContext(current),
                    ),
                )
            }
            onRunOptionCommand={context.runCommand}
            onSetBlockStyle={(attribute, value) =>
                context.runBlockControlCommand((current) => {
                    const result = updateBlockStyle(
                        current.state,
                        block.id,
                        attribute,
                        value,
                        makeCommandContext(current),
                    );
                    return {
                        state: result.state,
                        ops: result.ops,
                        selection: current.selection,
                        commandLabel: `Set block ${attribute}`,
                    };
                })
            }
            onSetBlockLayoutDims={(dims) =>
                context.runBlockControlCommand((current) => {
                    const result = setBlockLayoutDims(
                        current.state,
                        block.id,
                        dims,
                        makeCommandContext(current),
                    );
                    return {
                        state: result.state,
                        ops: result.ops,
                        selection: current.selection,
                        commandLabel: 'Set block layout',
                    };
                })
            }
            onPatchBlockLayoutDims={(patch) =>
                context.runBlockControlCommand((current) => {
                    const result = patchBlockLayoutDims(
                        current.state,
                        block.id,
                        patch,
                        makeCommandContext(current),
                    );
                    return {
                        state: result.state,
                        ops: result.ops,
                        selection: current.selection,
                        commandLabel: 'Set block layout',
                    };
                })
            }
            onSetBlockZIndex={(zIndex) =>
                context.runBlockControlCommand((current) => {
                    const result = setBlockZIndex(
                        current.state,
                        block.id,
                        zIndex,
                        makeCommandContext(current),
                    );
                    return {
                        state: result.state,
                        ops: result.ops,
                        selection: current.selection,
                        commandLabel: 'Set block z-index',
                    };
                })
            }
            onUpdateBlockMeta={(nextMeta) =>
                context.runBlockControlCommand((current) => {
                    const result = setBlockMeta(current.state, block.id, nextMeta);
                    return {state: result.state, ops: result.ops, selection: current.selection};
                })
            }
            onCopy={context.onCopy}
            onCut={context.onCut}
            onPaste={context.onPaste}
            onMoveCaret={context.moveCaretHorizontally}
            onMoveCaretVertically={context.moveCaretVertically}
            onMoveTableSelectionByArrowKey={context.moveTableSelectionByArrowKey}
            onExtendTableSelectionByArrowKey={context.extendTableSelectionByArrowKey}
            onMoveSelectionsHorizontally={context.moveSelectionsHorizontallyEverywhere}
            onMoveSelectionsVertically={context.moveSelectionsVerticallyEverywhere}
            onExtendSelectionsHorizontally={context.extendSelectionsHorizontallyEverywhere}
            onExtendSelectionsVertically={context.extendSelectionsVerticallyEverywhere}
            onExtendSelectionVerticallyWithVisualIntent={
                context.extendSelectionVerticallyWithVisualIntent
            }
            onUndo={context.onUndo}
            onRedo={context.onRedo}
            onKeystroke={context.onKeystroke}
            onInputMeasured={context.onInputMeasured}
            onDisplayInputRenderStarted={context.onDisplayInputRenderStarted}
        />
    );
};

const renderStaticRuns = (runs: RichFormattedBlock['runs']): ReactElement[] =>
    runs.map((run, index) => (
        <span
            key={index}
            className={[
                run.marks.bold ? 'markBold' : '',
                run.marks.italic ? 'markItalic' : '',
                run.marks.strikethrough ? 'markStrikethrough' : '',
                run.marks.underline ? 'markUnderline' : '',
                typeof run.marks[LINK_MARK] === 'string' ? 'markLink' : '',
                isCodeMarkValue(run.marks[CODE_MARK]) ? 'markCode' : '',
                hasAnnotationMark(run) ? 'markAnnotation' : '',
            ]
                .filter(Boolean)
                .join(' ')}
            data-link-href={
                typeof run.marks[LINK_MARK] === 'string' ? run.marks[LINK_MARK] : undefined
            }
        >
            {run.text}
        </span>
    ));

function EditableBlock({
    block,
    state,
    variant = 'block',
    ariaLabel = 'Block text',
    placeholder,
    surfaceClassName,
    hideBlockAffordance = false,
    hideInlineControls = false,
    registerBlockRow = true,
    renderContent,
    isTableCell,
    listNumber,
    previousBlockId,
    previousBlockLength,
    blockLength,
    charIdsByOffset,
    visibleBlockIdSet,
    rainbowLamportIds,
    nextBlockId,
    selection,
    hasMultipleSelections,
    decorations,
    pendingCaretRestoreBlockIdRef,
    suppressNextFocusSelectionRef,
    suppressNextKeySelectionRef,
    isDragging,
    isDraggingRoot,
    blockLevelDecoration,
    dropTarget,
    registerRow,
    onStartBlockDragFromHandle,
    popoverTextById,
    footnoteNumberById,
    inlineRenderers,
    blockRenderFeatures,
    layoutEligible,
    registry,
    onPopoverTriggerEnter,
    onPopoverTriggerLeave,
    onInsertText,
    onDeleteBackward,
    onDeleteForward,
    onSplit,
    onAdvanceFromTableCellEnd,
    onForceCodeNewline,
    onIndent,
    onUnindent,
    onMoveTableCellByTab,
    onToggleBold,
    onToggleItalic,
    onToggleStrikethrough,
    onToggleCode,
    onOpenLink,
    onLinkHoverEnter,
    onLinkHoverLeave,
    onCodeHoverEnter,
    onCodeHoverLeave,
    onInlineEmbedOpen,
    onToggleTodo,
    onRunOptionCommand,
    onSetBlockStyle,
    onSetBlockLayoutDims,
    onPatchBlockLayoutDims,
    onSetBlockZIndex,
    onUpdateBlockMeta,
    onCopy,
    onCut,
    onPaste,
    onMoveCaret,
    onMoveCaretVertically,
    onMoveTableSelectionByArrowKey,
    onExtendTableSelectionByArrowKey,
    onMoveSelectionsHorizontally,
    onMoveSelectionsVertically,
    onExtendSelectionsHorizontally,
    onExtendSelectionsVertically,
    onExtendSelectionVerticallyWithVisualIntent,
    onUndo,
    onRedo,
    onKeystroke,
    onInputMeasured,
    onDisplayInputRenderStarted,
}: {
    block: RichFormattedBlock;
    state: CachedState<DefaultBlockEditorMeta>;
    variant?: 'block' | 'table-row-header';
    ariaLabel?: string;
    placeholder?: string;
    surfaceClassName?: string;
    hideBlockAffordance?: boolean;
    hideInlineControls?: boolean;
    registerBlockRow?: boolean;
    renderContent?(editableSurface: ReactElement): ReactElement;
    isTableCell: boolean;
    listNumber: number | null;
    previousBlockId: string | null;
    previousBlockLength: number;
    blockLength: number;
    charIdsByOffset: string[];
    visibleBlockIdSet: Set<string>;
    rainbowLamportIds: boolean;
    nextBlockId: string | null;
    selection: EditorSelection;
    hasMultipleSelections: boolean;
    decorations: BlockSelectionDecorations | null;
    pendingCaretRestoreBlockIdRef: MutableRefObject<string | null>;
    suppressNextFocusSelectionRef: MutableRefObject<boolean>;
    suppressNextKeySelectionRef: MutableRefObject<boolean>;
    isDragging: boolean;
    isDraggingRoot: boolean;
    blockLevelDecoration: BlockLevelSelectionDecorations | null;
    dropTarget: DropTarget | null;
    registerRow(id: string, element: HTMLElement | null): void;
    onStartBlockDragFromHandle(blockId: string, event: PointerEvent<HTMLElement>): void;
    popoverTextById: Map<string, string>;
    footnoteNumberById: Map<string, number>;
    inlineRenderers: readonly BlockEditorInlineRenderer<DefaultBlockEditorMeta>[];
    blockRenderFeatures: BlockRenderFeatures;
    layoutEligible: boolean;
    registry: BlockEditorRegistry<DefaultBlockEditorMeta>;
    onPopoverTriggerEnter(id: string, element: HTMLElement): void;
    onPopoverTriggerLeave(id?: string, transition?: PopoverPointerTransition): void;
    onInsertText(text: string, selection?: EditorSelection): void;
    onDeleteBackward(selection?: EditorSelection): void;
    onDeleteForward(selection?: EditorSelection): void;
    onSplit(): void;
    onAdvanceFromTableCellEnd(selection: EditorSelection): void;
    onForceCodeNewline(): void;
    onIndent(): void;
    onUnindent(): void;
    onMoveTableCellByTab(direction: 'forward' | 'backward'): void;
    onToggleBold(): void;
    onToggleItalic(): void;
    onToggleStrikethrough(): void;
    onToggleCode(): void;
    onOpenLink(): void;
    onLinkHoverEnter(range: LinkTargetRange & {href: string}, element: HTMLElement): void;
    onLinkHoverLeave(): void;
    onCodeHoverEnter(range: CodeTargetRange & {language: string}, element: HTMLElement): void;
    onCodeHoverLeave(): void;
    onInlineEmbedOpen(charId: string, element: HTMLElement): void;
    onToggleTodo(): void;
    onRunOptionCommand(command: BlockEditorAnyCommand): void;
    onSetBlockStyle(attribute: RichBlockTextStyleAttribute, value: string | null): void;
    onSetBlockLayoutDims(dims: BlockLayoutDims | null): void;
    onPatchBlockLayoutDims(patch: Partial<BlockLayoutDims>): void;
    onSetBlockZIndex(zIndex: number | null): void;
    onUpdateBlockMeta(meta: DefaultBlockEditorMeta): void;
    onCopy(event: ClipboardEvent<HTMLElement>): void;
    onCut(event: ClipboardEvent<HTMLElement>): void;
    onPaste(event: ClipboardEvent<HTMLElement>): void;
    onMoveCaret(selection: EditorSelection): void;
    onMoveCaretVertically(sourceBlock: HTMLElement, targetBlockId: string): void;
    onMoveTableSelectionByArrowKey(
        selection: EditorSelection,
        direction: 'left' | 'right' | 'up' | 'down',
        sourceBlock?: HTMLElement,
    ): boolean;
    onExtendTableSelectionByArrowKey(
        selection: EditorSelection,
        direction: 'left' | 'right' | 'up' | 'down',
        sourceBlock?: HTMLElement,
    ): boolean;
    onMoveSelectionsHorizontally(direction: 'left' | 'right', unit?: HorizontalMovementUnit): void;
    onMoveSelectionsVertically(direction: 'up' | 'down'): void;
    onExtendSelectionsHorizontally(
        direction: 'left' | 'right',
        unit?: HorizontalMovementUnit,
    ): void;
    onExtendSelectionsVertically(direction: 'up' | 'down'): void;
    onExtendSelectionVerticallyWithVisualIntent(
        direction: 'up' | 'down',
        sourceBlock: HTMLElement,
    ): void;
    onUndo(): void;
    onRedo(): void;
    onKeystroke(blockId: string, event: KeyboardEvent<HTMLElement>): void;
    onInputMeasured(label: string, ms: number): void;
    onDisplayInputRenderStarted(label: string, started: number): void;
}) {
    if (renderInstrumentationForTests) {
        recordRenderInstrumentation({kind: 'editable-block', blockId: block.id});
    }

    const meta = block.block.meta;
    const hasBlockRenderFeature = blockRenderFeatures.has(meta.type);
    const tableKeyboardAvailable = registry.commands.has('table:keyboard-navigation');
    const isCodeBlock = meta.type === 'code';
    const isRenderedCodeBlock = isCodeBlock && hasBlockRenderFeature;
    const isPlainTextCodeLikeBlock = isRenderedCodeBlock;
    const codeLikeHasTrailingNewline =
        isPlainTextCodeLikeBlock &&
        block.runs
            .map((run) => run.text)
            .join('')
            .endsWith('\n');
    const codeText = isCodeBlock ? block.runs.map((run) => run.text).join('') : '';
    const codeLanguage = isCodeBlock ? meta.language : '';
    const blockText = block.runs.map((run) => run.text).join('');
    const blockStyle = blockStyleProps(block.block.style);
    const layoutDims = blockLayoutDimsValue(block.block.style);
    const blockRowRef = useRef<HTMLDivElement | null>(null);
    const syntaxTokens = useMemo(
        () => (isRenderedCodeBlock ? highlightCode(codeText, codeLanguage) : undefined),
        [codeLanguage, codeText, isRenderedCodeBlock],
    );
    const ingredientTokens = useMemo(
        () =>
            meta.type === 'recipe_ingredient' && hasBlockRenderFeature
                ? highlightIngredientLine(blockText)
                : undefined,
        [blockText, hasBlockRenderFeature, meta.type],
    );
    const editableSurface = (
        <RichTextEditableSurface
            blockId={block.id}
            state={state}
            registry={registry}
            runs={block.runs}
            charIdsByOffset={charIdsByOffset}
            visibleBlockIdSet={visibleBlockIdSet}
            rainbowLamportIds={rainbowLamportIds}
            decorations={decorations}
            pendingCaretRestoreBlockIdRef={pendingCaretRestoreBlockIdRef}
            suppressNextFocusSelectionRef={suppressNextFocusSelectionRef}
            suppressNextKeySelectionRef={suppressNextKeySelectionRef}
            selection={selection}
            className={[
                'editableBlock',
                isPlainTextCodeLikeBlock ? 'codeBlock' : '',
                isPreviewableCodeMetaFromRegistry(registry, meta) ? 'previewCodeEditor' : '',
                meta.type === 'heading' && hasBlockRenderFeature ? `headingLevel${meta.level}` : '',
                meta.type === 'image' && hasBlockRenderFeature ? 'imageCaption' : '',
                meta.type === 'recipe_ingredient' && hasBlockRenderFeature ? 'recipeIngredientBlock' : '',
                surfaceClassName ?? '',
            ]
                .filter(Boolean)
                .join(' ')}
            ariaLabel={ariaLabel}
            placeholder={placeholder}
            trailingCodeNewline={codeLikeHasTrailingNewline}
            syntaxTokens={syntaxTokens}
            ingredientTokens={ingredientTokens}
            popoverTextById={popoverTextById}
            footnoteNumberById={footnoteNumberById}
            inlineRenderers={inlineRenderers}
            onPopoverTriggerEnter={onPopoverTriggerEnter}
            onPopoverTriggerLeave={onPopoverTriggerLeave}
            onLinkHoverEnter={onLinkHoverEnter}
            onLinkHoverLeave={onLinkHoverLeave}
            onCodeHoverEnter={onCodeHoverEnter}
            onCodeHoverLeave={onCodeHoverLeave}
            onInlineEmbedOpen={onInlineEmbedOpen}
            onInputMeasured={onInputMeasured}
            onDisplayInputRenderStarted={onDisplayInputRenderStarted}
            onInsertText={onInsertText}
            onDeleteBackward={onDeleteBackward}
            onDeleteForward={onDeleteForward}
            onCopy={onCopy}
            onCut={onCut}
            onKeyDown={(event) => {
                onKeystroke(block.id, event);
                const modifierPressed = event.metaKey || event.ctrlKey;
                const key = event.key.toLowerCase();
                if (modifierPressed && key === 'z' && event.shiftKey) {
                    event.preventDefault();
                    onRedo();
                } else if (modifierPressed && key === 'z') {
                    event.preventDefault();
                    onUndo();
                } else if (modifierPressed && key === 'y') {
                    event.preventDefault();
                    onRedo();
                } else if (modifierPressed && key === 'b') {
                    event.preventDefault();
                    onToggleBold();
                } else if (modifierPressed && key === 'i') {
                    event.preventDefault();
                    onToggleItalic();
                } else if (modifierPressed && event.shiftKey && key === 'x') {
                    event.preventDefault();
                    onToggleStrikethrough();
                } else if (modifierPressed && key === 'e') {
                    event.preventDefault();
                    onToggleCode();
                } else if (modifierPressed && key === 'k') {
                    event.preventDefault();
                    onOpenLink();
                } else if (event.key === 'Enter') {
                    event.preventDefault();
                    if (meta.type === 'code' && event.shiftKey) {
                        onForceCodeNewline();
                    } else if (isPlainTextCodeLikeBlock) {
                        onSplit();
                    } else if (tableKeyboardAvailable && isTableCell && !event.shiftKey && meta.type !== 'image') {
                        onAdvanceFromTableCellEnd(
                            readSelectionFromDom(event.currentTarget) ??
                                caret(block.id, blockLength),
                        );
                    } else {
                        onSplit();
                    }
                } else if (event.key === 'Tab' && !event.altKey && !modifierPressed) {
                    event.preventDefault();
                    if (isPlainTextCodeLikeBlock) {
                        onInsertText('    ');
                    } else if (tableKeyboardAvailable && isTableCell) {
                        onMoveTableCellByTab(event.shiftKey ? 'backward' : 'forward');
                    } else if (event.shiftKey) {
                        onUnindent();
                    } else {
                        onIndent();
                    }
                } else if (event.key === 'Backspace') {
                    event.preventDefault();
                    onDeleteBackward();
                } else if (event.key === 'Delete') {
                    event.preventDefault();
                    onDeleteForward();
                } else if (event.key === 'Home' || event.key === 'End') {
                    event.preventDefault();
                    const direction = event.key === 'Home' ? 'left' : 'right';
                    if (event.shiftKey) {
                        onExtendSelectionsHorizontally(direction, 'block');
                    } else {
                        onMoveSelectionsHorizontally(direction, 'block');
                    }
                } else if (
                    (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
                    (event.altKey || modifierPressed)
                ) {
                    event.preventDefault();
                    const direction = event.key === 'ArrowLeft' ? 'left' : 'right';
                    const unit = event.altKey ? 'word' : 'block';
                    if (event.shiftKey) {
                        onExtendSelectionsHorizontally(direction, unit);
                    } else {
                        onMoveSelectionsHorizontally(direction, unit);
                    }
                } else if (
                    isPlainArrowKey(event.key) &&
                    event.shiftKey &&
                    !event.altKey &&
                    !modifierPressed
                ) {
                    event.preventDefault();
                    const currentSelection = readSelectionFromDom(event.currentTarget);
                    if (currentSelection && !hasMultipleSelections) {
                        const focus = focusPoint(currentSelection);
                        if (
                            event.key === 'ArrowLeft' &&
                            focus.offset === 0 &&
                            tableKeyboardAvailable &&
                            onExtendTableSelectionByArrowKey(currentSelection, 'left')
                        ) {
                            return;
                        }
                        if (
                            event.key === 'ArrowRight' &&
                            focus.offset === blockLength &&
                            tableKeyboardAvailable &&
                            onExtendTableSelectionByArrowKey(currentSelection, 'right')
                        ) {
                            return;
                        }
                        if (
                            event.key === 'ArrowUp' &&
                            isCaretOnFirstVisualLine(event.currentTarget) &&
                            tableKeyboardAvailable &&
                            onExtendTableSelectionByArrowKey(
                                currentSelection,
                                'up',
                                event.currentTarget,
                            )
                        ) {
                            return;
                        }
                        if (
                            event.key === 'ArrowDown' &&
                            isCaretOnLastVisualLine(event.currentTarget) &&
                            tableKeyboardAvailable &&
                            onExtendTableSelectionByArrowKey(
                                currentSelection,
                                'down',
                                event.currentTarget,
                            )
                        ) {
                            return;
                        }
                    }
                    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                        onExtendSelectionsHorizontally(
                            event.key === 'ArrowLeft' ? 'left' : 'right',
                        );
                    } else if (hasMultipleSelections) {
                        onExtendSelectionsVertically(event.key === 'ArrowUp' ? 'up' : 'down');
                    } else {
                        onExtendSelectionVerticallyWithVisualIntent(
                            event.key === 'ArrowUp' ? 'up' : 'down',
                            event.currentTarget,
                        );
                    }
                } else if (
                    hasMultipleSelections &&
                    isPlainArrowKey(event.key) &&
                    !event.shiftKey &&
                    !event.altKey &&
                    !modifierPressed
                ) {
                    event.preventDefault();
                    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                        onMoveSelectionsHorizontally(
                            event.key === 'ArrowLeft' ? 'left' : 'right',
                        );
                    } else {
                        onMoveSelectionsVertically(event.key === 'ArrowUp' ? 'up' : 'down');
                    }
                } else if (
                    event.key === 'ArrowLeft' &&
                    !event.shiftKey &&
                    !event.altKey &&
                    !modifierPressed &&
                    previousBlockId
                ) {
                    const currentSelection = readSelectionFromDom(event.currentTarget);
                    if (
                        currentSelection?.type === 'caret' &&
                        currentSelection.point.offset === 0
                    ) {
                        if (tableKeyboardAvailable && onMoveTableSelectionByArrowKey(currentSelection, 'left')) {
                            event.preventDefault();
                            return;
                        }
                        event.preventDefault();
                        onMoveCaret(caret(previousBlockId, previousBlockLength));
                    }
                } else if (
                    event.key === 'ArrowRight' &&
                    !event.shiftKey &&
                    !event.altKey &&
                    !modifierPressed &&
                    nextBlockId
                ) {
                    const currentSelection = readSelectionFromDom(event.currentTarget);
                    if (
                        currentSelection?.type === 'caret' &&
                        currentSelection.point.offset === blockLength
                    ) {
                        if (tableKeyboardAvailable && onMoveTableSelectionByArrowKey(currentSelection, 'right')) {
                            event.preventDefault();
                            return;
                        }
                        event.preventDefault();
                        onMoveCaret(caret(nextBlockId, 0));
                    }
                } else if (
                    event.key === 'ArrowUp' &&
                    !event.shiftKey &&
                    !event.altKey &&
                    !modifierPressed &&
                    previousBlockId
                ) {
                    const currentSelection = readSelectionFromDom(event.currentTarget);
                    if (
                        currentSelection?.type === 'caret' &&
                        isCaretOnFirstVisualLine(event.currentTarget)
                    ) {
                        if (
                            tableKeyboardAvailable &&
                            onMoveTableSelectionByArrowKey(
                                currentSelection,
                                'up',
                                event.currentTarget,
                            )
                        ) {
                            event.preventDefault();
                            return;
                        }
                        event.preventDefault();
                        onMoveCaretVertically(event.currentTarget, previousBlockId);
                    }
                } else if (
                    event.key === 'ArrowDown' &&
                    !event.shiftKey &&
                    !event.altKey &&
                    !modifierPressed &&
                    nextBlockId
                ) {
                    const currentSelection = readSelectionFromDom(event.currentTarget);
                    if (
                        currentSelection?.type === 'caret' &&
                        isCaretOnLastVisualLine(event.currentTarget)
                    ) {
                        if (
                            tableKeyboardAvailable &&
                            onMoveTableSelectionByArrowKey(
                                currentSelection,
                                'down',
                                event.currentTarget,
                            )
                        ) {
                            event.preventDefault();
                            return;
                        }
                        event.preventDefault();
                        onMoveCaretVertically(event.currentTarget, nextBlockId);
                    }
                }
            }}
            onPaste={onPaste}
        />
    );
    const renderedContent = renderContent ? renderContent(editableSurface) : editableSurface;
    const enableLayout = () => {
        const dims = initialBlockLayoutDims(blockRowRef.current);
        if (dims) onSetBlockLayoutDims(dims);
    };
    const startLayoutDrag = (event: PointerEvent<HTMLElement>) => {
        if (!layoutEligible) return;
        const row = blockRowRef.current;
        const storedDims = layoutDims ?? initialBlockLayoutDims(row);
        if (!row || !storedDims) return;
        const initialDims = layoutDims ? visibleBlockLayoutDims(row, layoutDims) : storedDims;
        const geometry = layoutGeometryForRow(row, initialDims);
        if (!geometry) return;
        const previewTarget = positionedPreviewTargetForRow(row);
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const startY = event.clientY;
        let latest = initialDims;
        const move = (moveEvent: globalThis.PointerEvent) => {
            moveEvent.preventDefault();
            const left = clampLayoutValue(
                initialDims.left + (moveEvent.clientX - startX) / geometry.scale,
                0,
                geometry.maxLeft,
            );
            const top = clampLayoutValue(
                initialDims.top + (moveEvent.clientY - startY) / geometry.scale,
                0,
                geometry.maxTop,
            );
            latest = {...initialDims, left, top};
            previewTarget.style.transform = `translate(${left - initialDims.left}px, ${top - initialDims.top}px)`;
        };
        const finish = () => {
            cleanup();
            previewTarget.style.transform = '';
            onSetBlockLayoutDims(latest);
        };
        const cancel = () => {
            cleanup();
            previewTarget.style.transform = '';
        };
        const cleanup = () => {
            row.ownerDocument.removeEventListener('pointermove', move);
            row.ownerDocument.removeEventListener('pointerup', finish);
            row.ownerDocument.removeEventListener('pointercancel', cancel);
        };
        row.ownerDocument.addEventListener('pointermove', move);
        row.ownerDocument.addEventListener('pointerup', finish, {once: true});
        row.ownerDocument.addEventListener('pointercancel', cancel, {once: true});
    };
    const startLayoutResize = (event: PointerEvent<HTMLButtonElement>) => {
        if (!layoutEligible || !layoutDims) return;
        const row = blockRowRef.current;
        const geometry = layoutGeometryForRow(row, layoutDims);
        if (!row || !geometry) return;
        const previewTarget = positionedPreviewTargetForRow(row);
        const initialRowWidth = row.style.width;
        const initialRowHeight = row.style.height;
        const initialPreviewWidth = previewTarget.style.width;
        const initialPreviewHeight = previewTarget.style.height;
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const startY = event.clientY;
        const startWidth = layoutDims.width ?? geometry.rowWidth;
        const startHeight = layoutDims.height ?? geometry.rowHeight;
        let latest = layoutDims;
        const move = (moveEvent: globalThis.PointerEvent) => {
            moveEvent.preventDefault();
            const width = clampLayoutValue(
                startWidth + (moveEvent.clientX - startX) / geometry.scale,
                1,
                geometry.maxWidth,
            );
            const height = clampLayoutValue(
                startHeight + (moveEvent.clientY - startY) / geometry.scale,
                1,
                geometry.maxHeight,
            );
            latest = {...layoutDims, width, height};
            row.style.width = `${width}px`;
            row.style.height = `${height}px`;
            if (previewTarget !== row) {
                previewTarget.style.width = `${width}px`;
                previewTarget.style.height = `${height}px`;
            }
        };
        const restorePreview = () => {
            row.style.width = initialRowWidth;
            row.style.height = initialRowHeight;
            if (previewTarget !== row) {
                previewTarget.style.width = initialPreviewWidth;
                previewTarget.style.height = initialPreviewHeight;
            }
        };
        const finish = () => {
            cleanup();
            row.style.width = initialRowWidth;
            row.style.height = initialRowHeight;
            onSetBlockLayoutDims(latest);
        };
        const cancel = () => {
            cleanup();
            restorePreview();
        };
        const cleanup = () => {
            row.ownerDocument.removeEventListener('pointermove', move);
            row.ownerDocument.removeEventListener('pointerup', finish);
            row.ownerDocument.removeEventListener('pointercancel', cancel);
        };
        row.ownerDocument.addEventListener('pointermove', move);
        row.ownerDocument.addEventListener('pointerup', finish, {once: true});
        row.ownerDocument.addEventListener('pointercancel', cancel, {once: true});
    };

    return (
        <div
            ref={(element) => {
                blockRowRef.current = element;
                if (registerBlockRow) registerRow(block.id, element);
            }}
            className={[
                'blockRow',
                hideBlockAffordance ? 'blockRowNoAffordance' : '',
                variant === 'table-row-header' ? 'tableRowHeaderBlock' : '',
                `blockType-${meta.type}`,
                meta.type === 'callout' && hasBlockRenderFeature ? `callout${capitalize(meta.kind)}` : '',
                blockLevelDecoration?.selected ? 'blockSelected' : '',
                blockLevelDecoration?.focus ? 'blockSelectionFocus' : '',
                isDragging ? 'dragging' : '',
                isDraggingRoot ? 'draggingRoot' : '',
                dropTarget ? `drop${capitalize(dropTarget.indicatorPlacement)}` : '',
                dropTarget?.command.type === 'child' && dropTarget.command.parentBlockId === block.id
                    ? 'dropChildTarget'
                    : '',
            ]
                .filter(Boolean)
                .join(' ')}
            style={
                {
                    '--block-depth': block.depth,
                    '--drop-depth': dropTarget?.indicatorDepth ?? block.depth,
                    '--drop-offset': `${((dropTarget?.indicatorDepth ?? block.depth) - block.depth) * 24}px`,
                    ...blockStyle,
                } as CSSProperties
            }
        >
            {!isTableCell && !hideBlockAffordance && (
                <BlockAffordance
                    blockId={block.id}
                    meta={meta}
                    listNumber={blockRenderFeatures.has('list_item') ? listNumber : null}
                    blockRenderFeatures={blockRenderFeatures}
                    onStartPositionDrag={
                        layoutEligible && layoutDims && !hideInlineControls ? startLayoutDrag : undefined
                    }
                    onStartBlockDragFromHandle={onStartBlockDragFromHandle}
                    onToggleTodo={onToggleTodo}
                />
            )}
            {renderedContent}
            {layoutEligible && layoutDims && !hideInlineControls ? (
                <button
                    type="button"
                    className="blockLayoutHandle blockLayoutResizeHandle"
                    aria-label="Resize block"
                    onPointerDown={startLayoutResize}
                >
                    <BlockResizeIcon />
                </button>
            ) : null}
            {!hideInlineControls && (
                <BlockOptions
                    blockId={block.id}
                    block={block.block}
                    state={state}
                    registry={registry}
                    style={block.block.style}
                    layoutEligible={layoutEligible}
                    onEnableLayout={enableLayout}
                    onSetBlockLayoutDims={onSetBlockLayoutDims}
                    onPatchBlockLayoutDims={onPatchBlockLayoutDims}
                    onSetBlockZIndex={onSetBlockZIndex}
                    onRunCommand={onRunOptionCommand}
                    onSetBlockStyle={onSetBlockStyle}
                    onUpdateBlockMeta={onUpdateBlockMeta}
                />
            )}
        </div>
    );
}

function BlockResizeIcon() {
    return (
        <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
            focusable="false"
        >
            <path d="M9.5 3.5H12.5V6.5" />
            <path d="M12.5 3.5L8.5 7.5" />
            <path d="M6.5 12.5H3.5V9.5" />
            <path d="M3.5 12.5L7.5 8.5" />
        </svg>
    );
}

function RichTextEditableSurfaceInner({
    blockId,
    state,
    registry,
    runs,
    charIdsByOffset,
    visibleBlockIdSet = new Set(),
    rainbowLamportIds,
    decorations,
    pendingCaretRestoreBlockIdRef,
    pendingSelectionRestoreRef,
    suppressNextFocusSelectionRef,
    suppressNextKeySelectionRef,
    selection,
    className,
    ariaLabel,
    placeholder,
    trailingCodeNewline = false,
    syntaxTokens,
    ingredientTokens,
    popoverTextById = new Map(),
    footnoteNumberById = new Map(),
    inlineRenderers,
    onInsertText,
    onDeleteBackward,
    onDeleteForward,
    onSelectionChange,
    onPopoverTriggerEnter,
    onPopoverTriggerLeave,
    onLinkHoverEnter,
    onLinkHoverLeave,
    onCodeHoverEnter,
    onCodeHoverLeave,
    onInlineEmbedOpen,
    onInputMeasured,
    onDisplayInputRenderStarted,
    onKeyDown,
    onCopy,
    onCut,
    onPaste,
    activeMathSourceKey,
    setActiveMathSourceKey,
    mathRenderVersion,
    mathRenderer,
}: {
    blockId: string;
    state: CachedState<DefaultBlockEditorMeta>;
    registry: BlockEditorRegistry<DefaultBlockEditorMeta>;
    runs: RichFormattedBlock['runs'];
    charIdsByOffset: string[];
    visibleBlockIdSet?: Set<string>;
    rainbowLamportIds: boolean;
    decorations: BlockSelectionDecorations | null;
    pendingCaretRestoreBlockIdRef: MutableRefObject<string | null>;
    pendingSelectionRestoreRef?: MutableRefObject<EditorSelection | null>;
    suppressNextFocusSelectionRef?: MutableRefObject<boolean>;
    suppressNextKeySelectionRef?: MutableRefObject<boolean>;
    selection: EditorSelection;
    className: string;
    ariaLabel: string;
    placeholder?: string;
    trailingCodeNewline?: boolean;
    syntaxTokens?: SyntaxToken[];
    ingredientTokens?: IngredientHighlightToken[];
    popoverTextById?: Map<string, string>;
    footnoteNumberById?: Map<string, number>;
    inlineRenderers: readonly BlockEditorInlineRenderer<DefaultBlockEditorMeta>[];
    onInsertText(text: string, selection?: EditorSelection): void;
    onDeleteBackward(selection?: EditorSelection): void;
    onDeleteForward(selection?: EditorSelection): void;
    onSelectionChange?(selection: EditorSelection | null): void;
    onPopoverTriggerEnter?(id: string, element: HTMLElement): void;
    onPopoverTriggerLeave?(id?: string, transition?: PopoverPointerTransition): void;
    onLinkHoverEnter?(range: LinkTargetRange & {href: string}, element: HTMLElement): void;
    onLinkHoverLeave?(): void;
    onCodeHoverEnter?(range: CodeTargetRange & {language: string}, element: HTMLElement): void;
    onCodeHoverLeave?(): void;
    onInlineEmbedOpen?(charId: string, element: HTMLElement): void;
    onInputMeasured?(label: string, ms: number): void;
    onDisplayInputRenderStarted?(label: string, started: number): void;
    onKeyDown?(event: KeyboardEvent<HTMLDivElement>): void;
    onCopy?(event: ClipboardEvent<HTMLDivElement>): void;
    onCut?(event: ClipboardEvent<HTMLDivElement>): void;
    onPaste?(event: ClipboardEvent<HTMLDivElement>): void;
    activeMathSourceKey: string | null;
    setActiveMathSourceKey(value: string | null): void;
    mathRenderVersion: number;
    mathRenderer: MathRenderer | null;
}) {
    if (renderInstrumentationForTests) {
        recordRenderInstrumentation({kind: 'editable-surface', blockId});
    }

    const handledBeforeInputRef = useRef(false);
    const editableRef = useRef<HTMLDivElement>(null);
    const renderedRunsRef = useRef('');
    const pendingMathSourceRestoreRef = useRef<EditorSelection | null>(null);

    useLayoutEffect(() => {
        const element = editableRef.current;
        if (!element) return;

        const onBeforeInput = (event: InputEvent) => {
            if (event.isComposing) return;
            const selection = readSelectionFromDom(element) ?? undefined;
            if (event.inputType === 'insertText' && event.data) {
                event.preventDefault();
                handledBeforeInputRef.current = true;
                measureTextInput(
                    onInputMeasured,
                    onDisplayInputRenderStarted,
                    event.data,
                    () => onInsertText(event.data ?? '', selection),
                );
            } else if (event.inputType === 'deleteContentBackward') {
                event.preventDefault();
                handledBeforeInputRef.current = true;
                measureInput(onInputMeasured, 'Backspace', () => onDeleteBackward(selection));
            } else if (event.inputType === 'deleteContentForward') {
                event.preventDefault();
                handledBeforeInputRef.current = true;
                measureInput(onInputMeasured, 'Delete', () => onDeleteForward(selection));
            } else if (event.inputType === 'deleteByCut') {
                event.preventDefault();
                handledBeforeInputRef.current = true;
                measureInput(onInputMeasured, 'Cut', () => onDeleteBackward(selection));
            }
        };

        element.addEventListener('beforeinput', onBeforeInput);
        return () => element.removeEventListener('beforeinput', onBeforeInput);
    }, [
        onDeleteBackward,
        onDeleteForward,
        onDisplayInputRenderStarted,
        onInputMeasured,
        onInsertText,
    ]);

    useLayoutEffect(() => {
        const element = editableRef.current;
        if (!element) return;
        const renderedRuns = serializeRuns(
            runs,
            charIdsByOffset,
            rainbowLamportIds,
            decorations,
            trailingCodeNewline,
            footnoteNumberById,
            syntaxTokens,
            ingredientTokens,
            visibleBlockIdSet,
            selection,
            activeMathSourceKey,
            mathRenderVersion,
            inlineRenderers,
        );
        if (renderedRunsRef.current !== renderedRuns) {
            renderedRunsRef.current = renderedRuns;
            element.replaceChildren(
                ...renderRunNodes(runs, decorations, {
                    blockId,
                    state,
                    registry,
                    charIdsByOffset,
                    rainbowLamportIds,
                    trailingCodeNewline,
                    syntaxTokens,
                    ingredientTokens,
                    visibleBlockIdSet,
                    popoverTextById,
                    footnoteNumberById,
                    selection,
                    activeMathSourceKey,
                    mathRenderer,
                    inlineRenderers,
                }),
            );
        }
        const pendingMathSelection = pendingMathSourceRestoreRef.current;
        if (pendingMathSelection) {
            pendingMathSourceRestoreRef.current = null;
            if (document.activeElement !== element) element.focus();
            if (pendingMathSelection.type === 'caret') {
                restoreCaretToDom(element, pendingMathSelection.point);
            } else if (pendingMathSelection.type === 'range') {
                restoreSelectionToDom(element, pendingMathSelection);
            }
        }
        const point = selection.type === 'caret' ? selection.point : null;
        if (point?.blockId === blockId && pendingCaretRestoreBlockIdRef.current === blockId) {
            pendingCaretRestoreBlockIdRef.current = null;
            if (document.activeElement !== element) element.focus();
            restoreCaretToDom(element, point);
        }
        const rangeSelection = pendingSelectionRestoreRef?.current;
        if (pendingSelectionRestoreRef && rangeSelection?.type === 'range') {
            pendingSelectionRestoreRef.current = null;
            if (document.activeElement !== element) element.focus();
            restoreSelectionToDom(element, rangeSelection);
        }
    }, [
        blockId,
        charIdsByOffset,
        decorations,
        footnoteNumberById,
        ingredientTokens,
        inlineRenderers,
        activeMathSourceKey,
        mathRenderVersion,
        mathRenderer,
        pendingCaretRestoreBlockIdRef,
        pendingSelectionRestoreRef,
        popoverTextById,
        rainbowLamportIds,
        registry,
        runs,
        selection,
        state,
        syntaxTokens,
        trailingCodeNewline,
        visibleBlockIdSet,
    ]);

    useEffect(() => {
        if (!activeMathSourceKey) return;
        if (selection.type === 'caret') {
            const range = mathRangeFromSourceKey(activeMathSourceKey);
            if (
                range &&
                selection.point.blockId === range.blockId &&
                selection.point.offset >= range.startOffset &&
                selection.point.offset <= range.endOffset
            ) {
                return;
            }
        }
        setActiveMathSourceKey(null);
    }, [activeMathSourceKey, selection]);

    return (
        <div
            ref={editableRef}
            className={className}
            contentEditable
            role="textbox"
            aria-label={ariaLabel}
            suppressContentEditableWarning
            spellCheck
            id={blockDomIdForBlockId(blockId)}
            data-block-id={blockId}
            data-empty={runs.length === 0 ? 'true' : undefined}
            data-placeholder={placeholder ?? '...'}
            data-trailing-newline={trailingCodeNewline ? 'true' : undefined}
            onFocus={(event) => {
                if (suppressNextFocusSelectionRef?.current) {
                    suppressNextFocusSelectionRef.current = false;
                } else {
                    onSelectionChange?.(readSelectionFromDom(event.currentTarget));
                }
                const nextDecorations = removePrimaryDecorations(decorations);
                if (nextDecorations === decorations) return;
                event.currentTarget.replaceChildren(
                    ...renderRunNodes(runs, nextDecorations, {
                        blockId,
                        state,
                        registry,
                        charIdsByOffset,
                        rainbowLamportIds,
                        trailingCodeNewline,
                        syntaxTokens,
                        ingredientTokens,
                        visibleBlockIdSet,
                        popoverTextById,
                        footnoteNumberById,
                        selection,
                        activeMathSourceKey,
                        mathRenderer,
                        inlineRenderers,
                    }),
                );
                renderedRunsRef.current = serializeRuns(
                    runs,
                    charIdsByOffset,
                    rainbowLamportIds,
                    nextDecorations,
                    trailingCodeNewline,
                    footnoteNumberById,
                    syntaxTokens,
                    ingredientTokens,
                    visibleBlockIdSet,
                    selection,
                    activeMathSourceKey,
                    mathRenderVersion,
                    inlineRenderers,
                );
            }}
            onMouseUp={(event) => onSelectionChange?.(readSelectionFromDom(event.currentTarget))}
            onKeyUp={(event) => {
                if (suppressNextKeySelectionRef?.current) {
                    suppressNextKeySelectionRef.current = false;
                    event.stopPropagation();
                    return;
                }
                onSelectionChange?.(readSelectionFromDom(event.currentTarget));
            }}
            onMouseOver={(event) => {
                const linkTrigger = linkTriggerFromEvent(event.currentTarget, event.target);
                if (linkTrigger) {
                    const relatedLinkTrigger = linkTriggerFromEvent(
                        event.currentTarget,
                        event.relatedTarget,
                    );
                    if (relatedLinkTrigger !== linkTrigger) {
                        const range = linkRangeFromTrigger(linkTrigger, blockId, runs);
                        if (range) onLinkHoverEnter?.(range, linkTrigger);
                    }
                }
                const codeTrigger = codeTriggerFromEvent(event.currentTarget, event.target);
                if (codeTrigger) {
                    const relatedCodeTrigger = codeTriggerFromEvent(
                        event.currentTarget,
                        event.relatedTarget,
                    );
                    if (relatedCodeTrigger !== codeTrigger) {
                        const range = codeRangeFromTrigger(codeTrigger, blockId, runs);
                        if (range) onCodeHoverEnter?.(range, codeTrigger);
                    }
                }
                const trigger = popoverTriggerFromEvent(event.currentTarget, event.target);
                if (!trigger) return;
                const relatedTrigger = popoverTriggerFromEvent(
                    event.currentTarget,
                    event.relatedTarget,
                );
                if (relatedTrigger === trigger) return;
                for (const id of popoverIdsForTrigger(trigger)) {
                    onPopoverTriggerEnter?.(id, trigger);
                }
            }}
            onMouseOut={(event) => {
                const linkTrigger = linkTriggerFromEvent(event.currentTarget, event.target);
                if (linkTrigger) {
                    const relatedLinkTrigger = linkTriggerFromEvent(
                        event.currentTarget,
                        event.relatedTarget,
                    );
                    if (relatedLinkTrigger !== linkTrigger) {
                        onLinkHoverLeave?.();
                    }
                }
                const codeTrigger = codeTriggerFromEvent(event.currentTarget, event.target);
                if (codeTrigger) {
                    const relatedCodeTrigger = codeTriggerFromEvent(
                        event.currentTarget,
                        event.relatedTarget,
                    );
                    if (relatedCodeTrigger !== codeTrigger) {
                        onCodeHoverLeave?.();
                    }
                }
                const trigger = popoverTriggerFromEvent(event.currentTarget, event.target);
                if (!trigger) return;
                const relatedTrigger = popoverTriggerFromEvent(
                    event.currentTarget,
                    event.relatedTarget,
                );
                if (relatedTrigger === trigger) return;
                for (const id of popoverIdsForTrigger(trigger)) {
                    onPopoverTriggerLeave?.(id, {
                        source: 'trigger',
                        relatedTarget: event.relatedTarget,
                        clientX: event.clientX,
                        clientY: event.clientY,
                    });
                }
            }}
            onClick={(event) => {
                const mathTrigger = mathPreviewFromEvent(event.currentTarget, event.target);
                if (mathTrigger?.dataset.mathStartOffset && mathTrigger.dataset.mathEndOffset && mathTrigger.dataset.mathMode) {
                    event.preventDefault();
                    const startOffset = Number(mathTrigger.dataset.mathStartOffset);
                    const endOffset = Number(mathTrigger.dataset.mathEndOffset);
                    const mode = mathTrigger.dataset.mathMode === 'display' ? 'display' : 'inline';
                    const nextSelection = caret(blockId, startOffset);
                    setActiveMathSourceKey(mathSourceKey(blockId, startOffset, endOffset, mode));
                    pendingMathSourceRestoreRef.current = nextSelection;
                    onSelectionChange?.(nextSelection);
                    return;
                }
                const embedTrigger = embedTriggerFromEvent(event.currentTarget, event.target);
                if (embedTrigger?.dataset.embedCharId) {
                    event.preventDefault();
                    onInlineEmbedOpen?.(embedTrigger.dataset.embedCharId, embedTrigger);
                    return;
                }
                const trigger = popoverTriggerFromEvent(event.currentTarget, event.target);
                if (!trigger) return;
                for (const id of popoverIdsForTrigger(trigger)) {
                    onPopoverTriggerEnter?.(id, trigger);
                }
            }}
            onInput={(event) => {
                const native = event.nativeEvent as InputEvent;
                if (handledBeforeInputRef.current) {
                    handledBeforeInputRef.current = false;
                    event.currentTarget.replaceChildren(
                        ...renderRunNodes(runs, decorations, {
                            blockId,
                            state,
                            registry,
                            charIdsByOffset,
                            rainbowLamportIds,
                            trailingCodeNewline,
                            syntaxTokens,
                            ingredientTokens,
                            visibleBlockIdSet,
                            popoverTextById,
                            footnoteNumberById,
                            selection,
                            activeMathSourceKey,
                            mathRenderer,
                            inlineRenderers,
                        }),
                    );
                    return;
                }
                if (native.isComposing) return;
                if (isJsdom() && native.inputType === 'insertText' && native.data) {
                    measureTextInput(
                        onInputMeasured,
                        onDisplayInputRenderStarted,
                        native.data,
                        () => onInsertText(
                            native.data ?? '',
                            readSelectionFromDom(event.currentTarget) ?? undefined,
                        ),
                    );
                }
            }}
            onKeyDown={(event) => {
                if (!onKeyDown) return;
                const started = performance.now();
                onKeyDown(event);
                if (!event.defaultPrevented) return;
                onInputMeasured?.(keyboardEventLabel(event), performance.now() - started);
            }}
            onCopy={onCopy}
            onCut={(event) => {
                if (!onCut) return;
                measureInput(onInputMeasured, 'Cut', () => onCut(event));
                if (event.defaultPrevented) event.stopPropagation();
            }}
            onPaste={(event) => {
                if (!onPaste) return;
                event.stopPropagation();
                measureInput(onInputMeasured, 'Paste', () => onPaste(event));
            }}
        />
    );
}

type RichTextEditableSurfaceProps = Omit<
    Parameters<typeof RichTextEditableSurfaceInner>[0],
    'activeMathSourceKey' | 'setActiveMathSourceKey' | 'mathRenderVersion' | 'mathRenderer'
>;

function RichTextEditableSurface(props: RichTextEditableSurfaceProps) {
    if (hasMathInlineRenderer(props.inlineRenderers) && blockHasMathRuns(props.runs)) {
        return <MathRichTextEditableSurface {...props} />;
    }
    return (
        <RichTextEditableSurfaceInner
            {...props}
            activeMathSourceKey={null}
            setActiveMathSourceKey={() => {}}
            mathRenderVersion={0}
            mathRenderer={null}
        />
    );
}

function MathRichTextEditableSurface(props: RichTextEditableSurfaceProps) {
    const [activeMathSourceKey, setActiveMathSourceKey] = useState<string | null>(null);
    const [mathRenderVersion, setMathRenderVersion] = useState(0);
    const mathRendererRef = useRef<MathRenderer | null>(null);
    if (!mathRendererRef.current) {
        mathRendererRef.current = new BrowserMathJaxRenderer(() =>
            setMathRenderVersion((version) => version + 1),
        );
    }

    return (
        <RichTextEditableSurfaceInner
            {...props}
            activeMathSourceKey={activeMathSourceKey}
            setActiveMathSourceKey={setActiveMathSourceKey}
            mathRenderVersion={mathRenderVersion}
            mathRenderer={mathRendererRef.current}
        />
    );
}

function BlockAffordance({
    blockId,
    meta,
    listNumber,
    blockRenderFeatures,
    onStartPositionDrag,
    onStartBlockDragFromHandle,
    onToggleTodo,
}: {
    blockId: string;
    meta: DefaultBlockEditorMeta;
    listNumber: number | null;
    blockRenderFeatures: BlockRenderFeatures;
    onStartPositionDrag?: (event: PointerEvent<HTMLElement>) => void;
    onStartBlockDragFromHandle(blockId: string, event: PointerEvent<HTMLElement>): void;
    onToggleTodo(): void;
}) {
    const selectAndStartDrag = (event: PointerEvent<HTMLElement>) => {
        if (onStartPositionDrag) {
            onStartPositionDrag(event);
            return;
        }
        onStartBlockDragFromHandle(blockId, event);
    };

    if (meta.type === 'list_item' && blockRenderFeatures.has('list_item')) {
        return (
            <button
                type="button"
                className="blockAffordance blockAffordanceButton blockAffordanceMarker"
                aria-label="Move block"
                onPointerDown={selectAndStartDrag}
            >
                {meta.kind === 'ordered' ? `${listNumber ?? 1}.` : '•'}
            </button>
        );
    }
    if (meta.type === 'todo' && blockRenderFeatures.has('todo')) {
        return (
            <span
                className="blockAffordance blockAffordanceTodo"
                data-block-drag-affordance="todo"
                onPointerDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    selectAndStartDrag(event);
                }}
                onClickCapture={(event) => {
                    if (event.currentTarget.dataset.blockDragSuppressClick !== 'true') return;
                    delete event.currentTarget.dataset.blockDragSuppressClick;
                    event.preventDefault();
                    event.stopPropagation();
                }}
            >
                <input
                    className="todoToggle"
                    type="checkbox"
                    checked={meta.checked}
                    aria-label="Toggle todo"
                    onPointerDown={selectAndStartDrag}
                    onClickCapture={(event) => {
                        if (event.currentTarget.dataset.blockDragSuppressClick !== 'true') return;
                        delete event.currentTarget.dataset.blockDragSuppressClick;
                        event.preventDefault();
                        event.stopPropagation();
                    }}
                    onChange={onToggleTodo}
                />
            </span>
        );
    }
    if (meta.type === 'recipe_ingredient' && blockRenderFeatures.has('recipe_ingredient')) {
        return (
            <button
                type="button"
                className="blockAffordance blockAffordanceButton blockAffordanceIngredient"
                aria-label="Move block"
                onPointerDown={selectAndStartDrag}
            >
                🥕
            </button>
        );
    }
    return (
        <button
            type="button"
            className="blockAffordance blockAffordanceButton blockAffordanceHandle"
            aria-label="Move block"
            onPointerDown={selectAndStartDrag}
        >
            ⋮⋮
        </button>
    );
}

function BlockOptions({
    className,
    blockId,
    block,
    state,
    registry,
    style,
    layoutEligible,
    onEnableLayout,
    onSetBlockLayoutDims,
    onPatchBlockLayoutDims,
    onSetBlockZIndex,
    onRunCommand,
    onSetBlockStyle,
    onUpdateBlockMeta,
}: {
    className?: string;
    blockId: string;
    block: RichFormattedBlock['block'];
    state: CachedState<DefaultBlockEditorMeta>;
    registry: BlockEditorRegistry<DefaultBlockEditorMeta>;
    style?: BlockStyle;
    layoutEligible: boolean;
    onEnableLayout(): void;
    onSetBlockLayoutDims(dims: BlockLayoutDims | null): void;
    onPatchBlockLayoutDims(patch: Partial<BlockLayoutDims>): void;
    onSetBlockZIndex(zIndex: number | null): void;
    onRunCommand(command: BlockEditorAnyCommand): void;
    onSetBlockStyle(attribute: RichBlockTextStyleAttribute, value: string | null): void;
    onUpdateBlockMeta(meta: DefaultBlockEditorMeta): void;
}) {
    const [open, setOpen] = useState(false);
    const [portalRoot, setPortalRoot] = useState<HTMLElement | null>(null);
    const [menuPosition, setMenuPosition] = useState<BlockOptionsMenuPosition | null>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const menuId = useId();
    let label = 'Block style options';
    const pluginPanels: ReactElement[] = [];
    for (const panel of registry.optionPanels.get(block.meta.type) ?? []) {
        const rendered = panel.render(block, {
            state,
            registry,
            blockId,
            updateBlockMeta: (targetBlockId, nextMeta) => {
                if (targetBlockId === blockId) onUpdateBlockMeta(nextMeta);
            },
            updateBlockStyle: (targetBlockId, attribute, value) => {
                if (targetBlockId === blockId) onSetBlockStyle(attribute, value);
            },
            dispatch: onRunCommand,
        });
        if (!rendered) continue;
        if (label === 'Block style options' && panel.label) label = panel.label;
        pluginPanels.push(<Fragment key={panel.id}>{rendered}</Fragment>);
    }

    const controls = (
        <>
            {pluginPanels}
            <BlockStyleControls style={style} onSetBlockStyle={onSetBlockStyle} />
            {layoutEligible ? (
                <BlockLayoutControls
                    style={style}
                    onEnableLayout={onEnableLayout}
                    onSetLayoutDims={onSetBlockLayoutDims}
                    onPatchLayoutDims={onPatchBlockLayoutDims}
                    onSetZIndex={onSetBlockZIndex}
                />
            ) : null}
        </>
    );
    const popoverAvailable = blockOptionsPopoverAvailable(portalRoot?.ownerDocument ?? null);
    const closeMenu = useCallback(() => {
        const popover = blockOptionsPopoverElement(menuRef.current);
        if (popover && blockOptionsPopoverIsOpen(popover)) {
            try {
                popover.hidePopover();
            } catch {
                // The menu is already closing or has been detached.
            }
        }
        setOpen(false);
        setMenuPosition(null);
    }, []);
    const openMenu = useCallback(() => {
        const button = buttonRef.current;
        if (!button) return;
        setPortalRoot(button.ownerDocument.body);
        setMenuPosition(null);
        setOpen(true);
    }, []);

    useLayoutEffect(() => {
        if (!open) return;
        const button = buttonRef.current;
        const menu = menuRef.current;
        if (!button || !menu) return;
        const popover = blockOptionsPopoverElement(menu);
        if (popover && !blockOptionsPopoverIsOpen(popover)) {
            try {
                popover.showPopover({source: button});
            } catch {
                // Fall back to the fixed-position portal behavior.
            }
        }
        const next = blockOptionsMenuPosition(button, menu);
        setMenuPosition((current) =>
            current?.top === next.top && current.left === next.left && current.ready === next.ready
                ? current
                : next,
        );
    }, [controls, open]);

    useEffect(() => {
        if (!open) return;
        const button = buttonRef.current;
        const menu = menuRef.current;
        const ownerDocument = button?.ownerDocument ?? menu?.ownerDocument;
        const ownerWindow = ownerDocument?.defaultView;
        if (!ownerDocument || !ownerWindow) return;

        const handlePointerDown = (event: globalThis.PointerEvent) => {
            if (
                blockOptionsEventContains(event, buttonRef.current) ||
                blockOptionsEventContains(event, menuRef.current)
            ) {
                return;
            }
            closeMenu();
        };
        const handleScroll = (event: Event) => {
            if (blockOptionsEventTargetInside(event.target, menuRef.current)) return;
            closeMenu();
        };
        const handleResize = () => closeMenu();

        ownerDocument.addEventListener('pointerdown', handlePointerDown, true);
        ownerWindow.addEventListener('scroll', handleScroll, true);
        ownerWindow.addEventListener('resize', handleResize);
        return () => {
            ownerDocument.removeEventListener('pointerdown', handlePointerDown, true);
            ownerWindow.removeEventListener('scroll', handleScroll, true);
            ownerWindow.removeEventListener('resize', handleResize);
        };
    }, [closeMenu, open]);

    useEffect(() => {
        if (!open) return;
        const menu = menuRef.current;
        if (!menu || !blockOptionsPopoverElement(menu)) return;
        const handleToggle = (event: Event) => {
            const nextState = (event as Event & {newState?: string}).newState;
            if (nextState === 'closed') {
                setOpen(false);
                setMenuPosition(null);
            }
        };
        menu.addEventListener('toggle', handleToggle);
        return () => menu.removeEventListener('toggle', handleToggle);
    }, [open]);

    const menu = open && portalRoot
        ? createPortal(
              <div
                  id={menuId}
                  ref={menuRef}
                  className="blockOptionsMenu blockOptionsMenuPortal"
                  role="dialog"
                  aria-label={label}
                  contentEditable={false}
                  popover={popoverAvailable ? 'auto' : undefined}
                  style={
                      {
                          top: menuPosition?.top ?? 0,
                          left: menuPosition?.left ?? 0,
                          visibility: menuPosition?.ready ? undefined : 'hidden',
                      } as CSSProperties
                  }
                  onPointerDown={stopEditorControlEvent}
                  onMouseDown={stopEditorControlEvent}
                  onMouseUp={stopEditorControlEvent}
                  onClick={stopEditorControlEvent}
                  onKeyDown={(event) => {
                      if (event.key !== 'Escape') return;
                      event.preventDefault();
                      event.stopPropagation();
                      closeMenu();
                  }}
              >
                  {controls}
              </div>,
              portalRoot,
          )
        : null;

    return (
        <div
            className={['blockOptions', open ? 'blockOptionsOpen' : '', className ?? ''].filter(Boolean).join(' ')}
            contentEditable={false}
            onPointerDown={stopEditorControlEvent}
            onMouseDown={stopEditorControlEvent}
            onMouseUp={stopEditorControlEvent}
            onClick={stopEditorControlEvent}
        >
            <button
                ref={buttonRef}
                type="button"
                className="blockOptionsButton"
                aria-label={label}
                aria-expanded={open}
                aria-controls={menuId}
                onClick={(event) => {
                    event.stopPropagation();
                    if (open) {
                        closeMenu();
                    } else {
                        openMenu();
                    }
                }}
                onKeyDown={(event) => {
                    if (event.key !== 'Escape' || !open) return;
                    event.preventDefault();
                    event.stopPropagation();
                    closeMenu();
                }}
            >
                <span aria-hidden="true">...</span>
            </button>
            {menu}
        </div>
    );
}

type BlockOptionsMenuPosition = {
    top: number;
    left: number;
    ready: boolean;
};

type BlockOptionsPopoverElement = HTMLElement & {
    showPopover(options?: {source?: HTMLElement}): void;
    hidePopover(): void;
};

const BLOCK_OPTIONS_MENU_MARGIN = 8;
const BLOCK_OPTIONS_MENU_GAP = 4;

const blockOptionsPopoverAvailable = (ownerDocument: Document | null): boolean => {
    const prototype = ownerDocument?.defaultView?.HTMLElement?.prototype as Partial<BlockOptionsPopoverElement> | undefined;
    return typeof prototype?.showPopover === 'function' && typeof prototype.hidePopover === 'function';
};

const blockOptionsPopoverElement = (element: HTMLElement | null): BlockOptionsPopoverElement | null =>
    element && blockOptionsPopoverAvailable(element.ownerDocument)
        ? (element as BlockOptionsPopoverElement)
        : null;

const blockOptionsPopoverIsOpen = (element: HTMLElement): boolean => {
    try {
        return element.matches(':popover-open');
    } catch {
        return false;
    }
};

const blockOptionsMenuPosition = (
    button: HTMLElement,
    menu: HTMLElement,
): BlockOptionsMenuPosition => {
    const ownerWindow = button.ownerDocument.defaultView;
    const viewportWidth = ownerWindow?.innerWidth ?? 0;
    const viewportHeight = ownerWindow?.innerHeight ?? 0;
    const buttonRect = button.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const maxLeft = Math.max(BLOCK_OPTIONS_MENU_MARGIN, viewportWidth - menuRect.width - BLOCK_OPTIONS_MENU_MARGIN);
    const maxTop = Math.max(BLOCK_OPTIONS_MENU_MARGIN, viewportHeight - menuRect.height - BLOCK_OPTIONS_MENU_MARGIN);
    return {
        top: clampLayoutValue(buttonRect.bottom + BLOCK_OPTIONS_MENU_GAP, BLOCK_OPTIONS_MENU_MARGIN, maxTop),
        left: clampLayoutValue(buttonRect.right - menuRect.width, BLOCK_OPTIONS_MENU_MARGIN, maxLeft),
        ready: true,
    };
};

const blockOptionsEventContains = (event: Event, element: HTMLElement | null): boolean => {
    if (!element) return false;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    return path.includes(element) || blockOptionsEventTargetInside(event.target, element);
};

const blockOptionsEventTargetInside = (target: EventTarget | null, element: HTMLElement | null): boolean => {
    if (!element || !target) return false;
    const ownerWindow = element.ownerDocument.defaultView;
    return Boolean(ownerWindow && target instanceof ownerWindow.Node && element.contains(target));
};

const BLOCK_STYLE_SIZE_VALUES: Record<RichBlockStyleSize, string> = {
    xsmall: '0.85em',
    small: '0.93em',
    normal: '1em',
    large: '1.15em',
    xlarge: '1.35em',
};

const BLOCK_STYLE_PADDING_VALUES: Record<RichBlockStyleSize, string> = {
    xsmall: '2px 4px',
    small: '4px 8px',
    normal: '8px 12px',
    large: '12px 16px',
    xlarge: '18px 22px',
};

const blockStyleProps = (style: BlockStyle | undefined): CSSProperties => {
    const result: CSSProperties = {};
    const backgroundColor = richBlockStyleValue(style, 'background-color');
    const color = richBlockStyleValue(style, 'color');
    const fontSize = richBlockStyleValue(style, 'font-size') as RichBlockStyleSize | null;
    const padding = richBlockStyleValue(style, 'padding') as RichBlockStyleSize | null;
    if (backgroundColor) result.backgroundColor = backgroundColor;
    if (color) result.color = color;
    if (fontSize) result.fontSize = BLOCK_STYLE_SIZE_VALUES[fontSize];
    if (padding) result.padding = BLOCK_STYLE_PADDING_VALUES[padding];
    return result;
};

const initialBlockLayoutDims = (row: HTMLElement | null): BlockLayoutDims | null => {
    if (!row) return null;
    const position = layoutPositionForElement(row, row);
    return position ? {left: position.left, top: position.top} : null;
};

const visibleBlockLayoutDims = (row: HTMLElement, dims: BlockLayoutDims): BlockLayoutDims => {
    const target = positionedPreviewTargetForRow(row);
    const position = layoutPositionForElement(row, target);
    return position ? {...dims, left: position.left, top: position.top} : dims;
};

const layoutPositionForElement = (
    row: HTMLElement,
    element: HTMLElement,
): Pick<BlockLayoutDims, 'left' | 'top'> | null => {
    const slideSurface = row.closest<HTMLElement>('.slideSurface');
    const surface = slideSurface ?? row.closest<HTMLElement>('.blockList');
    if (!surface) return null;
    const elementRect = element.getBoundingClientRect();
    const surfaceRect = surface.getBoundingClientRect();
    const scale = slideSurface
        ? Number(row.closest<HTMLElement>('[data-slide-scale]')?.dataset.slideScale) || 1
        : 1;
    return {
        left: roundLayoutNumber(Math.max(0, (elementRect.left - surfaceRect.left) / scale)),
        top: roundLayoutNumber(Math.max(0, (elementRect.top - surfaceRect.top) / scale)),
    };
};

const positionedPreviewTargetForRow = (row: HTMLElement): HTMLElement =>
    row.closest<HTMLElement>('.slidePositionedBlock, .positionedBlock') ?? row;

const layoutGeometryForRow = (
    row: HTMLElement | null,
    dims: BlockLayoutDims,
): {
    scale: number;
    rowWidth: number;
    rowHeight: number;
    maxLeft: number;
    maxTop: number;
    maxWidth: number;
    maxHeight: number;
} | null => {
    if (!row) return null;
    const slideSurface = row.closest<HTMLElement>('.slideSurface');
    const surface = slideSurface ?? row.closest<HTMLElement>('.blockList');
    if (!surface) return null;
    const scale = slideSurface
        ? Number(row.closest<HTMLElement>('[data-slide-scale]')?.dataset.slideScale) || 1
        : 1;
    const rowRect = row.getBoundingClientRect();
    const surfaceRect = surface.getBoundingClientRect();
    const surfaceWidth = surfaceRect.width / scale;
    const surfaceHeight = surfaceRect.height / scale;
    const rowWidth = rowRect.width / scale;
    const rowHeight = rowRect.height / scale;
    const width = dims.width ?? rowWidth;
    const height = dims.height ?? rowHeight;
    return {
        scale,
        rowWidth,
        rowHeight,
        maxLeft: Math.max(0, surfaceWidth - width),
        maxTop: Math.max(0, surfaceHeight - height),
        maxWidth: Math.max(1, surfaceWidth - dims.left),
        maxHeight: Math.max(1, surfaceHeight - dims.top),
    };
};

const clampLayoutValue = (value: number, min: number, max: number): number =>
    roundLayoutNumber(Math.max(min, Math.min(max, value)));

const roundLayoutNumber = (value: number): number => Math.round(value * 100) / 100;

const popoverTriggerFromEvent = (
    root: HTMLElement,
    target: EventTarget | null,
): HTMLElement | null => {
    const elementConstructor = root.ownerDocument.defaultView?.Element;
    if (!elementConstructor || !(target instanceof elementConstructor)) return null;
    const trigger = target.closest<HTMLElement>('[data-popover-id]');
    return trigger && root.contains(trigger) ? trigger : null;
};

const linkTriggerFromEvent = (
    root: HTMLElement,
    target: EventTarget | null,
): HTMLElement | null => {
    const elementConstructor = root.ownerDocument.defaultView?.Element;
    if (!elementConstructor || !(target instanceof elementConstructor)) return null;
    const trigger = target.closest<HTMLElement>('[data-link-href]');
    return trigger && root.contains(trigger) ? trigger : null;
};

const codeTriggerFromEvent = (
    root: HTMLElement,
    target: EventTarget | null,
): HTMLElement | null => {
    const elementConstructor = root.ownerDocument.defaultView?.Element;
    if (!elementConstructor || !(target instanceof elementConstructor)) return null;
    const trigger = target.closest<HTMLElement>('[data-code-start-offset]');
    return trigger && root.contains(trigger) ? trigger : null;
};

const mathPreviewFromEvent = (
    root: HTMLElement,
    target: EventTarget | null,
): HTMLElement | null => {
    const elementConstructor = root.ownerDocument.defaultView?.Element;
    if (!elementConstructor || !(target instanceof elementConstructor)) return null;
    const trigger = target.closest<HTMLElement>('[data-math-preview="true"]');
    return trigger && root.contains(trigger) ? trigger : null;
};

const embedTriggerFromEvent = (
    root: HTMLElement,
    target: EventTarget | null,
): HTMLElement | null => {
    const elementConstructor = root.ownerDocument.defaultView?.Element;
    if (!elementConstructor || !(target instanceof elementConstructor)) return null;
    const trigger = target.closest<HTMLElement>('[data-inline-embed="true"]');
    return trigger && root.contains(trigger) ? trigger : null;
};

const linkRangeFromTrigger = (
    trigger: HTMLElement,
    blockId: string,
    runs: RichFormattedBlock['runs'],
): (LinkTargetRange & {href: string}) | null => {
    const startOffset = Number(trigger.dataset.linkStartOffset);
    if (!Number.isFinite(startOffset)) return null;
    return linkRangeAroundOffsetInRuns(blockId, runs, startOffset);
};

const codeRangeFromTrigger = (
    trigger: HTMLElement,
    blockId: string,
    runs: RichFormattedBlock['runs'],
): (CodeTargetRange & {language: string}) | null => {
    const startOffset = Number(trigger.dataset.codeStartOffset);
    if (!Number.isFinite(startOffset)) return null;
    return codeRangeAroundOffsetInRuns(blockId, runs, startOffset);
};

const inlineEmbedDataByCharId = (
    state: Replica['state'],
    charId: string,
): {type: string; value: string} | null => {
    const blocks = materializeFormattedBlocks(state, annotationMarkBehavior);
    for (const block of blocks) {
        const charIds = orderedCharIdsForBlock(state, block.id, {visibleOnly: true});
        const offset = charIds.indexOf(charId);
        if (offset < 0) continue;
        let runStart = 0;
        for (const run of block.runs) {
            const length = segmentText(run.text).length;
            if (offset >= runStart && offset < runStart + length) {
                const data = run.marks[INLINE_EMBED_MARK];
                if (!isInlineEmbedData(data)) return null;
                return {type: data.type, value: inlineEmbedInputValue(data.value)};
            }
            runStart += length;
        }
    }
    return null;
};

const inlineEmbedInputValue = (value: unknown): string => {
    if (typeof value === 'string') return value;
    if (value && typeof value === 'object' && !Array.isArray(value) && typeof (value as {date?: unknown}).date === 'string') {
        return (value as {date: string}).date;
    }
    return '';
};

const writeClipboardPayload = async (payload: RichClipboardPayload): Promise<void> => {
    const clipboard = navigator.clipboard;
    if (!clipboard) return;
    const plainText = payload.tsv ?? payload.plainText;
    if (typeof clipboard.write === 'function' && typeof ClipboardItem !== 'undefined') {
        const items: Record<string, Blob> = {
            'text/plain': new Blob([plainText], {type: 'text/plain'}),
            'text/html': new Blob([htmlWithClipboardPayload(payload)], {type: 'text/html'}),
        };
        try {
            await clipboard.write([new ClipboardItem(items)]);
            return;
        } catch {
            // Some browsers reject rich async clipboard writes outside direct user gestures.
        }
    }
    await clipboard.writeText?.(plainText);
};

const richClipboardPayloadFromDataTransfer = (
    data: DataTransfer,
): RichClipboardPayload | null => {
    const types = data.types;
    const hasTypedClipboard = Boolean(types?.length);
    const canReadType = (type: string) => !hasTypedClipboard || Array.prototype.includes.call(types, type);
    return (
        (canReadType(BLOCK_RICH_TEXT_MIME)
            ? parseBlockRichTextClipboardPayload(data.getData(BLOCK_RICH_TEXT_MIME))
            : null) ??
        (canReadType('text/html')
            ? parseBlockRichTextClipboardHtml(data.getData('text/html'))
            : null)
    );
};

const occurrenceSelectionSet = (
    state: Replica['state'],
    clickedSelection: EditorSelection,
    nextSelectionId: () => string,
    fallback: RetainedSelectionSet,
): RetainedSelectionSet => {
    const word = wordAtPoint(state, firstPointForSelection(state, clickedSelection));
    if (!word) return fallback;
    const occurrences = findWordOccurrences(state, word.text);
    if (!occurrences.length) return fallback;

    let primaryId = '';
    const entries = occurrences.map((selection) => {
        const id = nextSelectionId();
        if (!primaryId && sameSelectionRange(selection, word.selection)) {
            primaryId = id;
        }
        return {id, selection};
    });
    const resolved: EditorSelectionSet = {primaryId: primaryId || entries[0].id, entries};
    return retainSelectionSet(state, resolved);
};

const linkRangesForSelectionSet = (
    state: Replica['state'],
    selection: RetainedSelectionSet,
): LinkTargetRange[] =>
    resolveSelectionSet(state, selection).entries.flatMap((entry) =>
        normalizeSelectionSegments(state, entry.selection),
    );

const linkPopoverPositionFromSelection = (
    root: HTMLElement | null,
): {top: number; left: number} => {
    const fallbackRect = root?.getBoundingClientRect();
    const selection = root?.ownerDocument.defaultView?.getSelection();
    const rect =
        selection &&
        selection.rangeCount > 0 &&
        typeof selection.getRangeAt(0).getBoundingClientRect === 'function'
            ? selection.getRangeAt(0).getBoundingClientRect()
            : null;
    const top = rect && rect.height ? rect.bottom + 8 : (fallbackRect?.top ?? 0) + 28;
    const left = rect && rect.width ? rect.left : (fallbackRect?.left ?? 0);
    return {top, left};
};

const slashPopoverPositionFromSelection = (
    root: HTMLElement | null,
): {top: number; left: number} => {
    const fallbackRect = root?.getBoundingClientRect();
    const selection = root?.ownerDocument.defaultView?.getSelection();
    const range =
        root &&
        selection &&
        selection.rangeCount > 0 &&
        root.contains(selection.getRangeAt(0).startContainer)
            ? selection.getRangeAt(0)
            : null;
    const rect =
        range && typeof range.getBoundingClientRect === 'function'
            ? range.getBoundingClientRect()
            : null;
    const clientRect =
        rect && (rect.top || rect.bottom || rect.left || rect.right)
            ? rect
            : (range?.getClientRects?.()[0] ?? null);
    return {
        top: clientRect ? clientRect.bottom + 8 : (fallbackRect?.top ?? 0) + 28,
        left: clientRect ? clientRect.left : (fallbackRect?.left ?? 0),
    };
};

const slashPopoverPositionFromTrigger = (
    root: HTMLElement | null,
    menu: SlashMenuState,
): {top: number; left: number} | null => {
    const trigger =
        menu.triggers.find((item) => item.selectionId === menu.selection.primaryId) ??
        menu.triggers[0];
    if (!root || !trigger) return null;
    const block = root.querySelector<HTMLElement>(
        `[data-block-id="${CSS.escape(trigger.fallbackBlockId)}"]`,
    );
    if (!block) return null;
    try {
        const rect = caretRectForBlockOffset(block, trigger.fallbackOffset + 1);
        return {top: rect.bottom + 8, left: rect.left};
    } catch {
        return null;
    }
};

const linkPopoverPositionFromElement = (element: HTMLElement): {top: number; left: number} => {
    const rect = element.getBoundingClientRect();
    return {top: rect.bottom + 8, left: rect.left};
};

const serializeRuns = (
    runs: RichFormattedBlock['runs'],
    charIdsByOffset: string[],
    rainbowLamportIds: boolean,
    decorations: BlockSelectionDecorations | null,
    trailingCodeNewline = false,
    footnoteNumberById: Map<string, number> = new Map(),
    syntaxTokens?: SyntaxToken[],
    ingredientTokens?: IngredientHighlightToken[],
    visibleBlockIdSet: Set<string> = new Set(),
    selection?: EditorSelection,
    activeMathSourceKey?: string | null,
    mathRenderVersion = 0,
    inlineRenderers: readonly BlockEditorInlineRenderer<DefaultBlockEditorMeta>[] = [],
) => {
    const hasMath = blockHasMathRuns(runs);
    return JSON.stringify({
        runs: runs.map((run) => [
            run.text,
            run.marks.bold,
            run.marks.italic,
            run.marks.strikethrough,
            run.marks.underline,
            run.marks[LINK_MARK],
            run.marks[CODE_MARK],
            run.marks[MATH_MARK],
            run.marks[INLINE_EMBED_MARK],
        ]),
        stackedMarks: runs.map((run) => run.stackedMarks),
        charIdsByOffset,
        rainbowLamportIds,
        decorations,
        trailingCodeNewline,
        syntaxTokens,
        ingredientTokens,
        visibleBlockIds: [...visibleBlockIdSet].sort(),
        mathRendering: hasMath
            ? {
                  selection,
                  activeMathSourceKey,
                  mathRenderVersion,
              }
            : undefined,
        inlineRenderers: inlineRenderers.map((renderer) => [
            renderer.id,
            renderer.pluginId,
            renderer.order,
            renderer.markType,
            renderer.embedType,
            Boolean(renderer.decorate),
            Boolean(renderer.replace),
            Boolean(renderer.afterRun),
        ]),
        footnoteNumbers: [...footnoteNumberById.entries()].sort(([a], [b]) => a.localeCompare(b)),
    });
};

const hasMathInlineRenderer = (inlineRenderers: readonly BlockEditorInlineRenderer<DefaultBlockEditorMeta>[]): boolean =>
    inlineRenderers.some((renderer) => renderer.markType === MATH_MARK);

const blockHasMathRuns = (runs: RichFormattedBlock['runs']): boolean =>
    runs.some((run) => run.marks[MATH_MARK] !== undefined);

const renderRunNodes = (
    runs: RichFormattedBlock['runs'],
    decorations: BlockSelectionDecorations | null,
    options: {
        state: CachedState<DefaultBlockEditorMeta>;
        registry: BlockEditorRegistry<DefaultBlockEditorMeta>;
        blockId?: string;
        charIdsByOffset?: string[];
        rainbowLamportIds?: boolean;
        trailingCodeNewline?: boolean;
        syntaxTokens?: SyntaxToken[];
        ingredientTokens?: IngredientHighlightToken[];
        visibleBlockIdSet?: Set<string>;
        popoverTextById?: Map<string, string>;
        footnoteNumberById?: Map<string, number>;
        selection?: EditorSelection;
        activeMathSourceKey?: string | null;
        mathRenderer?: MathRenderer | null;
        inlineRenderers: readonly BlockEditorInlineRenderer<DefaultBlockEditorMeta>[];
    },
): Node[] => {
    const chunks = runRenderChunks(
        runs,
        decorations,
        options.rainbowLamportIds ?? false,
        options.syntaxTokens,
        options.ingredientTokens,
    );
    const nodes: Node[] = [];
    const renderedCarets = new Set<string>();
    for (let index = 0; index < chunks.length; index++) {
        const chunk = chunks[index];
        if (decorations) {
            const chunkStart = chunk.blockStartOffset;
            const chunkEnd = chunk.blockEndOffset;
            renderCaretsAtOffset(nodes, decorations, renderedCarets, chunkStart);

            const node = renderRunChunkNode(chunk, options);
            const highlight = decorations.segments.find(
                (selectionSegment) =>
                    chunkStart >= selectionSegment.startOffset &&
                    chunkEnd <= selectionSegment.endOffset,
            );
            if (highlight) {
                node.classList.add('retainedSelectionHighlight');
                node.dataset.retainedSelection = 'highlight';
                node.dataset.selectionEntryId = highlight.id;
                node.dataset.selectionPrimary = String(highlight.primary);
            }
            nodes.push(node);
        } else {
            nodes.push(renderRunChunkNode(chunk, options));
        }
        nodes.push(...renderAfterRunNodes(chunk, chunks[index + 1] ?? null, options));
    }
    if (decorations) {
        const finalOffset = chunks.at(-1)?.blockEndOffset ?? formattedRunsTextLength(runs);
        renderCaretsAtOffset(nodes, decorations, renderedCarets, finalOffset);
    }
    return appendTrailingCodeNewlineSentinel(nodes, options);
};

const renderRunChunkNode = (
    chunk: RunRenderChunk,
    options: {
        state: CachedState<DefaultBlockEditorMeta>;
        registry: BlockEditorRegistry<DefaultBlockEditorMeta>;
        blockId?: string;
        charIdsByOffset?: string[];
        rainbowLamportIds?: boolean;
        popoverTextById?: Map<string, string>;
        visibleBlockIdSet?: Set<string>;
        selection?: EditorSelection;
        activeMathSourceKey?: string | null;
        mathRenderer?: MathRenderer | null;
        inlineRenderers: readonly BlockEditorInlineRenderer<DefaultBlockEditorMeta>[];
    },
): HTMLElement => {
    const rainbowColor = options.rainbowLamportIds
        ? rainbowLamportColor(options.charIdsByOffset?.[chunk.blockStartOffset])
        : null;
    const context = inlineRenderContext(options);
    for (const renderer of options.inlineRenderers) {
        const replacement = renderer.replace?.(chunk, context);
        if (!replacement) continue;
        if (rainbowColor) replacement.style.backgroundColor = rainbowColor;
        return replacement;
    }
    const span = document.createElement('span');
    span.textContent = chunk.text;
    if (chunk.decoratorClassNames.length) span.classList.add(...chunk.decoratorClassNames);
    for (const renderer of options.inlineRenderers) {
        applyInlineDecoration(span, renderer.decorate?.(chunk, context));
    }
    if (rainbowColor) span.style.backgroundColor = rainbowColor;
    return span;
};

const renderAfterRunNodes = (
    chunk: RunRenderChunk,
    nextChunk: RunRenderChunk | null,
    options: {
        state: CachedState<DefaultBlockEditorMeta>;
        registry: BlockEditorRegistry<DefaultBlockEditorMeta>;
        blockId?: string;
        charIdsByOffset?: string[];
        rainbowLamportIds?: boolean;
        popoverTextById?: Map<string, string>;
        visibleBlockIdSet?: Set<string>;
        footnoteNumberById?: Map<string, number>;
        selection?: EditorSelection;
        activeMathSourceKey?: string | null;
        mathRenderer?: MathRenderer | null;
        inlineRenderers: readonly BlockEditorInlineRenderer<DefaultBlockEditorMeta>[];
    },
): Node[] => {
    const context = inlineRenderContext(options);
    return options.inlineRenderers.flatMap((renderer) => [...(renderer.afterRun?.(chunk, nextChunk, context) ?? [])]);
};

const inlineRenderContext = (options: {
    state: CachedState<DefaultBlockEditorMeta>;
    registry: BlockEditorRegistry<DefaultBlockEditorMeta>;
    blockId?: string;
    charIdsByOffset?: string[];
    rainbowLamportIds?: boolean;
    popoverTextById?: Map<string, string>;
    visibleBlockIdSet?: Set<string>;
    footnoteNumberById?: Map<string, number>;
    selection?: EditorSelection;
    activeMathSourceKey?: string | null;
    mathRenderer?: MathRenderer | null;
}): BlockEditorInlineRenderContext<DefaultBlockEditorMeta> => ({
    state: options.state,
    registry: options.registry,
    blockId: options.blockId ?? '',
    charIdAt: (offset) => options.charIdsByOffset?.[offset],
    visibleBlockIds: options.visibleBlockIdSet ?? new Set(),
    selection: options.selection,
    activeMathSourceKey: options.activeMathSourceKey,
    mathRenderer: options.mathRenderer,
    popoverTextById: options.popoverTextById ?? new Map(),
    footnoteNumberById: options.footnoteNumberById ?? new Map(),
    rainbowLamportIds: options.rainbowLamportIds ?? false,
    selectionIntersectsChunk: (chunk) => selectionIntersectsChunk(options.blockId ?? '', options.selection, chunk),
    dispatch: () => {},
});

const applyInlineDecoration = (
    element: HTMLElement,
    decoration: BlockEditorInlineRenderDecoration | void,
): void => {
    if (!decoration) return;
    if (decoration.classNames?.length) element.classList.add(...decoration.classNames);
    for (const [name, value] of Object.entries(decoration.dataset ?? {})) {
        if (value === undefined) {
            delete element.dataset[name];
        } else {
            element.dataset[name] = value;
        }
    }
    for (const [name, value] of Object.entries(decoration.attributes ?? {})) {
        if (value === undefined) {
            element.removeAttribute(name);
        } else {
            element.setAttribute(name, value);
        }
    }
};

const rainbowLamportColor = (charId: string | undefined): string | null => {
    if (!charId) return null;
    try {
        const counter = parseLamportString(charId)[0];
        return `hsl(${(counter % 72) * 5}, 100%, 50%)`;
    } catch {
        return null;
    }
};

const selectionIntersectsChunk = (
    blockId: string,
    selection: EditorSelection | undefined,
    chunk: RunRenderChunk,
): boolean => {
    if (!selection) return false;
    if (selection.type === 'caret') {
        return (
            selection.point.blockId === blockId &&
            selection.point.offset >= chunk.blockStartOffset &&
            selection.point.offset <= chunk.blockEndOffset
        );
    }
    if (selection.type !== 'range') return false;
    const anchor = selection.anchor.blockId === blockId ? selection.anchor.offset : null;
    const focus = selection.focus.blockId === blockId ? selection.focus.offset : null;
    if (anchor === null && focus === null) return false;
    const start = Math.min(anchor ?? 0, focus ?? 0);
    const end = Math.max(anchor ?? Number.POSITIVE_INFINITY, focus ?? Number.POSITIVE_INFINITY);
    return start <= chunk.blockEndOffset && end >= chunk.blockStartOffset;
};

const mathSourceKey = (
    blockId: string,
    startOffset: number,
    endOffset: number,
    mode: 'inline' | 'display',
): string => `${blockId}:${startOffset}:${endOffset}:${mode}`;

const mathRangeFromSourceKey = (
    key: string,
): {blockId: string; startOffset: number; endOffset: number; mode: 'inline' | 'display'} | null => {
    const [blockId, start, end, mode] = key.split(':');
    const startOffset = Number(start);
    const endOffset = Number(end);
    if (!blockId || !Number.isFinite(startOffset) || !Number.isFinite(endOffset)) return null;
    if (mode !== 'inline' && mode !== 'display') return null;
    return {blockId, startOffset, endOffset, mode};
};

type RunRenderChunk = BlockEditorInlineRenderChunk;

const runRenderChunks = (
    runs: RichFormattedBlock['runs'],
    decorations: BlockSelectionDecorations | null,
    rainbowLamportIds: boolean,
    syntaxTokens?: SyntaxToken[],
    ingredientTokens?: IngredientHighlightToken[],
): RunRenderChunk[] => {
    const chunks: RunRenderChunk[] = [];
    const syntaxRanges = [
        ...syntaxTokenRanges(syntaxTokens, formattedRunsTextLength(runs)),
        ...inlineCodeSyntaxRanges(runs),
    ];
    let offset = 0;
    for (const run of runs) {
        const runSegments = segmentText(run.text);
        const runStart = offset;
        const runEnd = runStart + runSegments.length;
        const boundaries = new Set([0, runSegments.length]);
        if (rainbowLamportIds) {
            for (let index = 1; index < runSegments.length; index++) {
                boundaries.add(index);
            }
        }
        for (let index = 0; index < runSegments.length; index++) {
            if (runSegments[index] !== INLINE_EMBED_TEXT) continue;
            boundaries.add(index);
            boundaries.add(index + 1);
        }

        if (decorations) {
            for (const selectionSegment of decorations.segments) {
                addBoundaryInRun(
                    boundaries,
                    selectionSegment.startOffset - runStart,
                    runSegments.length,
                );
                addBoundaryInRun(
                    boundaries,
                    selectionSegment.endOffset - runStart,
                    runSegments.length,
                );
            }
            for (const caret of decorations.carets) {
                addBoundaryInRun(boundaries, caret.offset - runStart, runSegments.length);
            }
        }
        for (const range of syntaxRanges) {
            addBoundaryInRun(boundaries, range.startOffset - runStart, runSegments.length);
            addBoundaryInRun(boundaries, range.endOffset - runStart, runSegments.length);
        }
        for (const token of ingredientTokens ?? []) {
            addBoundaryInRun(boundaries, token.startOffset - runStart, runSegments.length);
            addBoundaryInRun(boundaries, token.endOffset - runStart, runSegments.length);
        }

        const sortedBoundaries = [...boundaries].sort((a, b) => a - b);
        for (let index = 0; index < sortedBoundaries.length - 1; index++) {
            const start = sortedBoundaries[index];
            const end = sortedBoundaries[index + 1];
            if (start === end) continue;
            chunks.push({
                run,
                text: runSegments.slice(start, end).join(''),
                blockStartOffset: runStart + start,
                blockEndOffset: runStart + end,
                decoratorClassNames: decoratorClassNamesForRange(
                    syntaxRanges,
                    ingredientTokens ?? [],
                    runStart + start,
                    runStart + end,
                ),
            });
        }
        offset = runEnd;
    }
    return chunks;
};

const formattedRunsTextLength = (runs: RichFormattedBlock['runs']): number =>
    runs.reduce((length, run) => length + segmentText(run.text).length, 0);

type SyntaxTokenRange = {
    startOffset: number;
    endOffset: number;
    className: string | null;
};

const syntaxTokenRanges = (
    syntaxTokens: SyntaxToken[] | undefined,
    expectedLength: number,
): SyntaxTokenRange[] => {
    if (!syntaxTokens?.length) return [];
    const ranges: SyntaxTokenRange[] = [];
    let offset = 0;
    for (const token of syntaxTokens) {
        const length = segmentText(token.text).length;
        if (length) {
            ranges.push({
                startOffset: offset,
                endOffset: offset + length,
                className: token.className,
            });
        }
        offset += length;
    }
    return offset === expectedLength ? ranges : [];
};

const decoratorClassNamesForRange = (
    ranges: SyntaxTokenRange[],
    ingredientTokens: IngredientHighlightToken[],
    startOffset: number,
    endOffset: number,
): string[] => {
    const classNames: string[] = [];
    for (let index = ranges.length - 1; index >= 0; index--) {
        const range = ranges[index];
        if (startOffset >= range.startOffset && endOffset <= range.endOffset) {
            if (range.className) classNames.push(range.className);
            break;
        }
    }
    for (const token of ingredientTokens) {
        if (startOffset >= token.startOffset && endOffset <= token.endOffset) {
            classNames.push(token.className);
        }
    }
    return classNames;
};

const inlineCodeSyntaxRanges = (runs: RichFormattedBlock['runs']): SyntaxTokenRange[] => {
    const ranges: SyntaxTokenRange[] = [];
    let active:
        | {
              language: string;
              startOffset: number;
              text: string;
          }
        | null = null;
    let offset = 0;

    const flush = () => {
        if (!active) return;
        const current = active;
        ranges.push(...syntaxTokenRanges(highlightCode(current.text, current.language), segmentText(current.text).length).map((range) => ({
            ...range,
            startOffset: range.startOffset + current.startOffset,
            endOffset: range.endOffset + current.startOffset,
        })));
        active = null;
    };

    for (const run of runs) {
        const length = segmentText(run.text).length;
        const language = codeLanguageFromMarkValue(run.marks[CODE_MARK]);
        if (language) {
            if (!active || active.language !== language) {
                flush();
                active = {language, startOffset: offset, text: ''};
            }
            active.text += run.text;
        } else {
            flush();
        }
        offset += length;
    }
    flush();

    return ranges;
};

const appendTrailingCodeNewlineSentinel = (
    nodes: Node[],
    options: {trailingCodeNewline?: boolean},
): Node[] => {
    if (!options.trailingCodeNewline) return nodes;

    const caretTarget = document.createElement('span');
    caretTarget.dataset.offsetSentinel = 'true';
    caretTarget.dataset.trailingCodeNewline = 'true';
    caretTarget.append(document.createTextNode('\u200b'));

    return [...nodes, caretTarget];
};

const addBoundaryInRun = (boundaries: Set<number>, boundary: number, runLength: number) => {
    if (boundary > 0 && boundary < runLength) boundaries.add(boundary);
};

const renderCaretsAtOffset = (
    nodes: Node[],
    decorations: BlockSelectionDecorations,
    renderedCarets: Set<string>,
    offset: number,
) => {
    for (const caret of decorations.carets.filter((caret) => caret.offset === offset)) {
        const key = `${caret.id}:${caret.offset}`;
        if (renderedCarets.has(key)) continue;
        renderedCarets.add(key);
        nodes.push(renderRetainedCaret(caret.id, caret.primary));
    }
};

const hasAnnotationMark = (run: RichFormattedBlock['runs'][number]) =>
    annotationDataForRun(run).length > 0;

const annotationDataForRun = (run: RichFormattedBlock['runs'][number]): AnnotationMarkData[] => {
    return formattedMarkValues(run, ANNOTATION_MARK).filter(isActiveAnnotationMarkData);
};

const isAnnotationMarkData = (value: unknown): value is AnnotationMarkData =>
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as AnnotationMarkData).id) &&
    ['sidebar', 'footnote', 'popover'].includes((value as AnnotationMarkData).presentation);

const isActiveAnnotationMarkData = (value: unknown): value is AnnotationMarkData =>
    isAnnotationMarkData(value) && !value.resolved;

const capitalize = (value: string) => value.slice(0, 1).toUpperCase() + value.slice(1);

const renderRetainedCaret = (id: string, primary: boolean) => {
    const span = document.createElement('span');
    span.className = 'retainedSelectionCaret';
    span.dataset.retainedSelection = 'caret';
    span.dataset.selectionEntryId = id;
    span.dataset.selectionPrimary = String(primary);
    span.contentEditable = 'false';
    return span;
};
