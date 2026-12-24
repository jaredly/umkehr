import type {ClipboardEvent, KeyboardEvent, MutableRefObject, ReactElement} from 'react';

import type {FormattedBlock, FormattedRun, VirtualBlockParentConfig} from '@umkehr/block-crdt';
import type {
    Block,
    CachedState,
    JsonValue,
    Lamport,
    Mark,
    Op,
    TimestampedBlockMeta,
} from '@umkehr/block-crdt';
import type {EditorSelectionSet, RetainedSelectionSet} from '../selectionSet.js';
import type {
    BlockPoint,
    EditorSelection,
    PluginEditorSelection,
    PluginRetainedSelection,
} from '../selectionModel.js';
import type {BlockLevelSelectionDecorations} from '../selectionSet.js';
import type {RichBlockMeta} from '../blockMeta.js';
import type {RichBlockTextStyleAttribute} from '../blockStyle.js';
import type {CodePreviewKind} from './codeMeta.js';
import type {SlideTransition} from './slidesMeta.js';
import type {MoveTarget, TableCellSlotTarget} from '../blockCommands.js';
import type {CommandContext, CommandResult, RetainedInlineMarkSession} from '../blockCommands.js';
import type {TableCellRectangle} from '../tableSelectionPlugin.js';
import type {AnnotationPresentation, RenderedAnnotation} from '../annotations.js';
import type {CodeTargetRange, LinkTargetRange} from '../inlineMarks.js';
import type {MathRenderer} from '../mathRendering.js';
import type {ActivePopover, PopoverPointerTransition} from '../useAnnotationPopoverController.js';
import type {PollVoteCommandData} from '../pollBlocks.js';
import type {ClipboardFragment, ClipboardMarkRange, RichClipboardPayload} from '../clipboard.js';

export type BlockEditorPluginId = string;
export type BlockEditorContributionId = string;

export type BlockEditorPluginStyle =
    | {id: string; pluginId?: BlockEditorPluginId; order?: number; type: 'css'; cssText: string}
    | {id: string; pluginId?: BlockEditorPluginId; order?: number; type: 'import'; href: string};

export type BlockEditorBlockTypeSpec<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    id: string;
    pluginId?: BlockEditorPluginId;
    label?: string;
    create?(context: {ts: string; current?: Meta}): Meta;
    withTs?(meta: Meta, ts: string): Meta;
    isMeta?(meta: TimestampedBlockMeta): meta is Meta;
    validate?(meta: unknown): meta is Meta;
};

export type BlockEditorInlineMarkSpec = {
    id: string;
    pluginId?: BlockEditorPluginId;
    label?: string;
};

export type BlockEditorInlineEmbedSpec = {
    id: string;
    pluginId?: BlockEditorPluginId;
    label?: string;
};

export type BlockEditorSelectionTypeSpec = {
    id: string;
    pluginId?: BlockEditorPluginId;
    label?: string;
};

export type BlockEditorSelectionPlugin<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    id: string;
    pluginId?: BlockEditorPluginId;
    label?: string;
    retain(context: {state: CachedState<Meta>; selection: PluginEditorSelection}): PluginRetainedSelection;
    resolve(context: {state: CachedState<Meta>; selection: PluginRetainedSelection}): PluginEditorSelection;
    clamp?(context: {state: CachedState<Meta>; selection: PluginEditorSelection}): PluginEditorSelection;
    focusPoint?(context: {state: CachedState<Meta>; selection: PluginEditorSelection}): BlockPoint;
    focusBlockId?(context: {state: CachedState<Meta>; selection: PluginEditorSelection}): string;
    firstPoint?(context: {state: CachedState<Meta>; selection: PluginEditorSelection}): BlockPoint;
    selectedBlockIds?(context: {state: CachedState<Meta>; selection: PluginEditorSelection}): readonly string[];
    selectedTopLevelBlockIds?(context: {state: CachedState<Meta>; selection: PluginEditorSelection}): readonly string[];
    blockLevelDecorations?(context: {
        state: CachedState<Meta>;
        selection: PluginEditorSelection;
        entryId: string;
        primary: boolean;
    }): ReadonlyMap<string, BlockLevelSelectionDecorations>;
    compare?(context: {
        state: CachedState<Meta>;
        one: PluginEditorSelection | PluginRetainedSelection;
        two: PluginEditorSelection | PluginRetainedSelection;
    }): number;
};

export type BlockEditorToolbarItemSpec = {
    id: string;
    pluginId?: BlockEditorPluginId;
    group?: string;
    label?: string;
    order?: number;
    commandId?: string;
};

export type BlockEditorSlashCommandSpec = {
    id: string;
    pluginId?: BlockEditorPluginId;
    label: string;
    group?: string;
    keywords?: string[];
    order?: number;
    commandId?: string;
};

export type BlockEditorMarkdownShortcutSpec<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    id: string;
    pluginId?: BlockEditorPluginId;
    match(context: {
        text: string;
        currentMeta: Meta;
        nextTs(): string;
    }): null | {length: number; meta: Meta; kind?: string};
};

export type BlockEditorCommandContext<
    Meta extends TimestampedBlockMeta = TimestampedBlockMeta,
    Effect extends BlockEditorCommandHostEffect = BlockEditorCommandHostEffect,
    HistoryMetadata = BlockEditorDefaultCommandHistoryMetadata,
> = {
    state: CachedState<Meta>;
    selection: RetainedSelectionSet;
    clock: BlockEditorCommandClock;
    registry: BlockEditorRegistry<Meta>;
    selectionServices: BlockEditorCommandSelectionServices<Meta>;
    inlineMarks: BlockEditorInlineMarkCommandState;
    host: BlockEditorCommandHostSnapshot;
    user: BlockEditorCommandUserSnapshot;
};

export type BlockEditorCommand<
    Id extends string = string,
    Payload = JsonValue | undefined,
> = undefined extends Payload
    ? {id: Id; payload?: Exclude<Payload, undefined>}
    : {id: Id; payload: Payload};

export type BlockEditorAnyCommand = BlockEditorCommand<string, unknown>;

export type BlockEditorPopoverPosition = {
    top: number;
    left: number;
};

export type BlockEditorPollVoteHistoryMetadata = {
    type: 'poll-vote';
    pollVote: PollVoteCommandData;
};

export type BlockEditorDefaultCommandHistoryMetadata = BlockEditorPollVoteHistoryMetadata;

export type BlockEditorCommandHistory<Metadata = BlockEditorDefaultCommandHistoryMetadata> = {
    label?: string;
    metadata?: Metadata;
};

export type BlockEditorCommandSubmitOptions = {
    constrainFullscreenSlideSelection?: boolean;
};

export type BlockEditorCommandClock = {
    actor: string;
    nextTs(): string;
};

export type BlockEditorCommandSelectionServices<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    live(): RetainedSelectionSet;
    resolve(selection?: RetainedSelectionSet): EditorSelectionSet;
    primary(selection?: RetainedSelectionSet): EditorSelection;
    replacePrimary(selection: RetainedSelectionSet, nextPrimary: EditorSelection): RetainedSelectionSet;
    restoreEffect(selection: EditorSelection): BlockEditorCommandHostEffect;
};

export type BlockEditorRetainedInlineMarkSessions = Readonly<
    Record<string, readonly RetainedInlineMarkSession[]>
>;

export type BlockEditorInlineMarkCommandState = {
    pending: Readonly<Record<string, boolean | undefined>>;
    retained: BlockEditorRetainedInlineMarkSessions;
};

export type BlockEditorCommandHostSnapshot = {
    activeAnnotationBodySelection: EditorSelection | null;
    linkPopoverPosition: BlockEditorPopoverPosition | null;
    codePopoverPosition: BlockEditorPopoverPosition | null;
    inlineEmbedPopoverPosition: BlockEditorPopoverPosition | null;
};

export type BlockEditorCommandUserSnapshot = {
    id: string;
};

export type BlockEditorCommandHostEffect =
    | {type: 'clear-vertical-caret-intent'}
    | {type: 'restore-selection'; selection: EditorSelection}
    | {type: 'focus-selection-target'; selection: EditorSelection | null}
    | {type: 'clear-pending-inline-marks'}
    | {type: 'set-pending-inline-mark'; markType: string; active: boolean}
    | {type: 'set-retained-inline-marks'; retained: BlockEditorRetainedInlineMarkSessions}
    | {type: 'open-link-popover'; ranges: readonly LinkTargetRange[]; href: string; position: BlockEditorPopoverPosition}
    | {type: 'close-link-popover'}
    | {type: 'open-code-popover'; ranges: readonly CodeTargetRange[]; language: string; position: BlockEditorPopoverPosition}
    | {type: 'close-code-popover'}
    | {
          type: 'open-inline-embed-popover';
          charId: string;
          embedType: string;
          value: string;
          position: BlockEditorPopoverPosition;
      }
    | {type: 'close-inline-embed-popover'}
    | {type: 'request-image-upload'; selection: RetainedSelectionSet}
    | {type: 'set-poll-mode'; blockId: string; mode: string}
    | {type: 'set-slide-deck-current-slide'; deckId: string; slideId: string | null}
    | {type: 'open-annotation-sidebar'}
    | {type: 'focus-annotation-body'; blockId: string | null; selection?: EditorSelection}
    | {type: 'record-annotation-body-activity'; annotationId: string; bodyBlockId: string};

export type BlockEditorCommandResult<
    Meta extends TimestampedBlockMeta = TimestampedBlockMeta,
    Effect extends BlockEditorCommandHostEffect = BlockEditorCommandHostEffect,
    HistoryMetadata = BlockEditorDefaultCommandHistoryMetadata,
    FollowUpCommand extends BlockEditorAnyCommand = BlockEditorAnyCommand,
> = {
    state: CachedState<Meta>;
    ops: Array<Op<Meta>>;
    selection?: RetainedSelectionSet;
    effects?: readonly Effect[];
    followUpCommands?: readonly FollowUpCommand[];
    history?: BlockEditorCommandHistory<HistoryMetadata>;
    submit?: BlockEditorCommandSubmitOptions;
};

export type BlockEditorCommandSpec<
    Meta extends TimestampedBlockMeta = TimestampedBlockMeta,
    Command extends BlockEditorAnyCommand = BlockEditorAnyCommand,
    Effect extends BlockEditorCommandHostEffect = BlockEditorCommandHostEffect,
    HistoryMetadata = BlockEditorDefaultCommandHistoryMetadata,
> = {
    id: Command['id'];
    pluginId?: BlockEditorPluginId;
    handle: {
        bivarianceHack(
            command: Command,
            context: BlockEditorCommandContext<Meta, Effect, HistoryMetadata>,
        ): BlockEditorCommandResult<Meta, Effect, HistoryMetadata> | void;
    }['bivarianceHack'];
};

export type BlockEditorRenderContext<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    state: CachedState<Meta>;
    registry: BlockEditorRegistry<Meta>;
};

export type BlockEditorRenderedBlockNode<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    id: string;
    block: FormattedBlock<Meta>;
    children: BlockEditorRenderedBlockNode<Meta>[];
};

export type BlockEditorBlockChildrenMode = 'core' | 'renderer';

export type BlockEditorEditableBlockOptions = {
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

export type BlockEditorBlockRenderServices<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    renderEditableBlock(
        node: BlockEditorRenderedBlockNode<Meta> | FormattedBlock<Meta>,
        options?: BlockEditorEditableBlockOptions,
    ): ReactElement;
    renderChildren(node: BlockEditorRenderedBlockNode<Meta>): ReactElement[];
    renderChildrenAtRelativeDepth(
        node: BlockEditorRenderedBlockNode<Meta>,
        baseDepth: number,
    ): ReactElement[];
    renderNodeAtRelativeDepth(
        node: BlockEditorRenderedBlockNode<Meta>,
        baseDepth: number,
    ): ReactElement;
    blockText(block: FormattedBlock<Meta>): string;
    nodeText(node: BlockEditorRenderedBlockNode<Meta>): string;
};

export type BlockEditorSelectionRenderServices = {
    focus(selection?: EditorSelection | null): void;
    dispatch(command: BlockEditorCommand): void;
};

export type BlockEditorAttachmentRenderServices = {
    get(id: string): unknown;
};

export type BlockEditorPreviewRenderServices = {
    setUrl(blockId: string, url: string): void;
    setMetadata(blockId: string, url: string, metadata: JsonValue | null): void;
};

export type BlockEditorBlockDropIndicator = {
    indicatorPlacement: string;
};

export type BlockEditorTableBlockDropTarget = {
    command: MoveTarget | {type: 'table-cell-slot'; target: TableCellSlotTarget};
    indicatorBlockId: string;
    indicatorPlacement: 'before' | 'after';
    indicatorDepth: number;
};

export type BlockEditorDragDropRenderServices = {
    registerRow(blockId: string, element: HTMLElement | null): void;
    startBlockDragFromHandle(blockId: string, event: unknown): void;
    isDragging(blockId: string): boolean;
    isDraggingRoot(blockId: string): boolean;
    dropTargetForBlock(blockId: string): BlockEditorBlockDropIndicator | null;
};

export type BlockEditorDecorationRenderServices = {
    blockLevel(blockId: string): BlockLevelSelectionDecorations | null;
};

export type BlockEditorTableCellSlotTarget = TableCellSlotTarget;
export type BlockEditorTableRowSlotTarget = {
    kind: 'row-slot';
    tableId: string;
    beforeRowId: string | null;
    afterRowId: string | null;
    indicatorRowId: string;
    indicatorPlacement: 'before' | 'after';
};
export type BlockEditorTableBlockSlotTarget = {
    kind: 'block-slot';
    dropTarget: BlockEditorTableBlockDropTarget;
};
export type BlockEditorTableCellDragTarget =
    | ({kind: 'cell-slot'} & BlockEditorTableCellSlotTarget)
    | BlockEditorTableRowSlotTarget
    | BlockEditorTableBlockSlotTarget;
export type BlockEditorTableCellDragState = {
    sourceCellId: string;
    columnCellIds?: string[];
    rectangleSelection?: EditorSelection;
    target: BlockEditorTableCellDragTarget | null;
};
export type BlockEditorTableCellSelectionDragState = {
    tableId: string;
    anchorCellId: string;
    focusCellId: string;
};
export type BlockEditorTableRenderServices = {
    currentSelection(): EditorSelection;
    cellIdForSelection(selection: EditorSelection): string | null;
    cellSelectionForCell(cellId: string): EditorSelection | null;
    isCellBlock(blockId: string): boolean;
    fullColumnSelectionCellIds(selection: EditorSelection, tableId: string): string[] | null;
    selectedRectangleSelection(selection: EditorSelection, tableId: string): EditorSelection | null;
    rectangleSelectionForTextSelection(selection: EditorSelection, tableId: string): EditorSelection | null;
    rectangleForSelection(selection: EditorSelection): TableCellRectangle | null;
    rowsForTable(tableId: string): string[];
    cellsForRow(rowId: string): string[];
    blockLevelDecoration(blockId: string): BlockLevelSelectionDecorations | null;
    dropTarget(): BlockEditorTableBlockDropTarget | null;
    createMissingCell(tableId: string, rowId: string, columnIndex: number): void;
    addRow(tableId: string, afterRowId?: string): void;
    addColumn(tableId: string, columnIndex?: number): void;
    selectCells(selection: EditorSelection): void;
    moveCellsToNewRow(cellIds: string[], target: Pick<BlockEditorTableRowSlotTarget, 'tableId' | 'beforeRowId' | 'afterRowId'>): void;
    moveCellsOutAsBlocks(cellIds: string[], dropCommand: MoveTarget): void;
    moveRectangleOutToNewTable(selection: EditorSelection, dropCommand: MoveTarget): void;
    moveCellRectangleContents(selection: EditorSelection, target: BlockEditorTableCellSlotTarget): void;
    moveCell(cellId: string, target: BlockEditorTableCellSlotTarget): void;
    moveColumnCells(cellIds: string[], targetColumnIndex: number): void;
    setCellDragBlockDropTarget(dropTarget: BlockEditorTableBlockDropTarget | null): void;
    cellElementFromPoint(clientX: number, clientY: number): HTMLElement | null;
    cellSlotTargetFromPoint(clientX: number, clientY: number, tableId: string): BlockEditorTableCellSlotTarget | null;
    rowSlotTargetFromPoint(clientX: number, clientY: number, tableId: string): BlockEditorTableCellDragTarget | null;
    dragTargetFromPoint(clientX: number, clientY: number, tableId: string): BlockEditorTableCellDragTarget | null;
    isCellBorderPointer(
        event: Pick<PointerEvent, 'isPrimary' | 'button' | 'clientX' | 'clientY'> & {
            currentTarget: HTMLElement;
        },
    ): boolean;
    onCopy(event: ClipboardEvent<HTMLElement>): void;
    onCut(event: ClipboardEvent<HTMLElement>): void;
    onPaste(event: ClipboardEvent<HTMLElement>): void;
    onKeystroke(blockId: string, event: KeyboardEvent<HTMLElement>): void;
    onUndo(): void;
    onRedo(): void;
    moveSelectionByArrowKey(
        selection: EditorSelection,
        direction: 'left' | 'right' | 'up' | 'down',
        sourceBlock?: HTMLElement,
    ): boolean;
    extendSelectionByArrowKey(
        selection: EditorSelection,
        direction: 'left' | 'right' | 'up' | 'down',
        sourceBlock?: HTMLElement,
    ): boolean;
};
export type BlockEditorSlideDeckDisplayMode = 'presentation' | 'overview' | 'outline';
export type BlockEditorOrphanSlideDisplayMode = 'view' | 'outline';
export type BlockEditorSlideDeckUiState = {
    mode: BlockEditorSlideDeckDisplayMode;
    currentSlideId: string | null;
    fullScreen: boolean;
};
export type BlockEditorElementSize = {
    width: number;
    height: number;
};
export type BlockEditorSlideRenderServices = {
    deckUiForBlock(deckId: string): BlockEditorSlideDeckUiState;
    setDeckUiForBlock(
        deckId: string,
        update: (current: BlockEditorSlideDeckUiState) => BlockEditorSlideDeckUiState,
    ): void;
    orphanModeForBlock(slideId: string): BlockEditorOrphanSlideDisplayMode;
    setOrphanModeForBlock(slideId: string, mode: BlockEditorOrphanSlideDisplayMode): void;
    deckForSlide(slideId: string): string | null;
    addSlideToDeck(deckId: string, afterSlideId?: string): void;
    selectSlideBlock(
        slideId: string | null,
        options?: {constrainFullscreenSlideSelection?: boolean},
    ): void;
    isCurrentBlockSelection(blockId: string): boolean;
    isEditableSurfaceEventTarget(target: EventTarget | null): boolean;
    registerSlideViewport(slideId: string, element: HTMLElement | null): void;
    setSlideTitleVisibility(slideId: string, showTitle: boolean): void;
    setSlideTransition(slideId: string, transition: SlideTransition): void;
    setBlockStyle(blockId: string, attribute: RichBlockTextStyleAttribute, value: string | null): void;
};
export type BlockEditorPollRenderServices = {
    modeForBlock(blockId: string): string;
    setModeForBlock(blockId: string, mode: string): void;
    vote(blockId: string, optionId: string, rowId?: string): void;
    answerLong(blockId: string, text: string): void;
};

export type BlockEditorAnnotationFocusRequest = {
    blockId: string;
    token: number;
    selection?: EditorSelection;
};
export type BlockEditorRenderedAnnotation = RenderedAnnotation;
export type BlockEditorAnnotationBodyBlock = RenderedAnnotation['bodyBlocks'][number];
export type BlockEditorAnnotationPopover = ActivePopover;
export type BlockEditorAnnotationPopoverPointerTransition = PopoverPointerTransition;
export type BlockEditorAnnotationBodyMutation = (
    current: {state: CachedState<RichBlockMeta>},
    context: CommandContext,
) => CommandResult;
export type BlockEditorAnnotationEditableSurfaceProps = {
    blockId: string;
    runs: BlockEditorAnnotationBodyBlock['runs'];
    charIdsByOffset: string[];
    visibleBlockIdSet: Set<string>;
    rainbowLamportIds: boolean;
    decorations: null;
    pendingCaretRestoreBlockIdRef: MutableRefObject<string | null>;
    pendingSelectionRestoreRef: MutableRefObject<EditorSelection | null>;
    selection: EditorSelection;
    className: string;
    ariaLabel: string;
    placeholder: string;
    popoverTextById: Map<string, string>;
    footnoteNumberById: Map<string, number>;
    onPopoverTriggerEnter(id: string, element: HTMLElement): void;
    onPopoverTriggerLeave(id?: string, transition?: PopoverPointerTransition): void;
    onLinkHoverEnter(range: LinkTargetRange & {href: string}, element: HTMLElement): void;
    onLinkHoverLeave(): void;
    onCodeHoverEnter(range: CodeTargetRange & {language: string}, element: HTMLElement): void;
    onCodeHoverLeave(): void;
    onSelectionChange(selection: EditorSelection | null): void;
    onInputMeasured(label: string, ms: number): void;
    onDisplayInputRenderStarted(label: string, started: number): void;
    onInsertText(text: string, selection?: EditorSelection): void;
    onDeleteBackward(selection?: EditorSelection): void;
    onDeleteForward(selection?: EditorSelection): void;
    onCopy(event: ClipboardEvent<HTMLDivElement>): void;
    onCut(event: ClipboardEvent<HTMLDivElement>): void;
    onPaste(event: ClipboardEvent<HTMLDivElement>): void;
    onKeyDown(event: KeyboardEvent<HTMLDivElement>): void;
};
export type BlockEditorAnnotationRenderServices = {
    all(): readonly RenderedAnnotation[];
    byPresentation(presentation: AnnotationPresentation): readonly RenderedAnnotation[];
    idsByPresentation(presentation: AnnotationPresentation): readonly string[];
    byId(id: string): RenderedAnnotation | null;
    popoverTextById(): ReadonlyMap<string, string>;
    footnoteNumberById(): ReadonlyMap<string, number>;
    sidebarOpen(): boolean;
    gutterTops(): Readonly<Record<string, number>>;
    focusRequest(): BlockEditorAnnotationFocusRequest | null;
    activePopovers(): readonly ActivePopover[];
    popoverAnnotation(id: string): RenderedAnnotation | null;
    visibleBodyBlockIds(): ReadonlySet<string>;
    setSidebarOpen(open: boolean): void;
    focusAnnotation(annotation: RenderedAnnotation): void;
    focusBodyBlock(annotation: RenderedAnnotation): string | null;
    requestBodyFocus(blockId: string | null | undefined, selection?: EditorSelection): void;
    markFocusRequestHandled(): void;
    recordBodyActivity(annotationId: string, bodyBlockId: string): void;
    setActiveBodySelection(selection: EditorSelection | null): void;
    resolve(annotation: RenderedAnnotation): void;
    isToolbarCommandAvailable(commandId: string): boolean;
    runBodyCommand(command: BlockEditorAnnotationBodyMutation): void;
    dispatch(command: BlockEditorCommand): void;
    showPopover(id: string, element: HTMLElement): void;
    schedulePopoverHide(id?: string, transition?: PopoverPointerTransition): void;
    cancelPopoverHide(): void;
    setPopoverFocusPinned(focused: boolean, id?: string, relatedTarget?: EventTarget | null): void;
    closeDeepestPopover(): void;
    registry(): BlockEditorRegistry<RichBlockMeta>;
    rainbowLamportIds(): boolean;
    renderEditableSurface(props: BlockEditorAnnotationEditableSurfaceProps): ReactElement;
    onInputMeasured(label: string, ms: number): void;
    onDisplayInputRenderStarted(label: string, started: number): void;
};

export type BlockEditorBlockRenderContext<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> =
    BlockEditorRenderContext<Meta> & {
        userId: string;
        blocks: BlockEditorBlockRenderServices<Meta>;
        selection: BlockEditorSelectionRenderServices;
        attachments: BlockEditorAttachmentRenderServices;
        previews: BlockEditorPreviewRenderServices;
        dragDrop: BlockEditorDragDropRenderServices;
        decorations: BlockEditorDecorationRenderServices;
        table: BlockEditorTableRenderServices;
        slides: BlockEditorSlideRenderServices;
        polls: BlockEditorPollRenderServices;
        annotations: BlockEditorAnnotationRenderServices;
    };

export type BlockEditorInlineRenderChunk = {
    run: FormattedRun;
    text: string;
    blockStartOffset: number;
    blockEndOffset: number;
    decoratorClassNames: readonly string[];
};

export type BlockEditorInlineRenderDecoration = {
    classNames?: readonly string[];
    attributes?: Record<string, string | undefined>;
    dataset?: Record<string, string | undefined>;
};

export type BlockEditorInlineRenderContext<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> =
    BlockEditorRenderContext<Meta> & {
        blockId: string;
        charIdAt(offset: number): string | undefined;
        visibleBlockIds: ReadonlySet<string>;
        selection?: EditorSelection;
        activeMathSourceKey?: string | null;
        mathRenderer?: MathRenderer | null;
        popoverTextById: ReadonlyMap<string, string>;
        footnoteNumberById: ReadonlyMap<string, number>;
        rainbowLamportIds: boolean;
        selectionIntersectsChunk(chunk: BlockEditorInlineRenderChunk): boolean;
        dispatch(command: BlockEditorCommand): void;
    };

export type BlockEditorDestinationRenderContext<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> =
    BlockEditorRenderContext<Meta> & {
        destination: string;
        userId: string;
        annotations: BlockEditorAnnotationRenderServices;
        dispatch(command: BlockEditorCommand): void;
    };

export type BlockEditorOptionPanelRenderContext<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> =
    BlockEditorRenderContext<Meta> & {
        blockId: string;
        updateBlockMeta(blockId: string, meta: Meta): void;
        updateBlockStyle(blockId: string, attribute: RichBlockTextStyleAttribute, value: string | null): void;
        dispatch(command: BlockEditorCommand): void;
    };

export type BlockEditorBlockRenderer<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    id: string;
    pluginId?: BlockEditorPluginId;
    blockType: string;
    children?: BlockEditorBlockChildrenMode;
    render(
        node: BlockEditorRenderedBlockNode<Meta>,
        context: BlockEditorBlockRenderContext<Meta>,
    ): ReactElement | null;
};

export type BlockEditorInlineRenderer<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    id: string;
    pluginId?: BlockEditorPluginId;
    order?: number;
    markType?: string;
    embedType?: string;
    decorate?(
        chunk: BlockEditorInlineRenderChunk,
        context: BlockEditorInlineRenderContext<Meta>,
    ): BlockEditorInlineRenderDecoration | void;
    replace?(
        chunk: BlockEditorInlineRenderChunk,
        context: BlockEditorInlineRenderContext<Meta>,
    ): HTMLElement | null | undefined;
    afterRun?(
        chunk: BlockEditorInlineRenderChunk,
        nextChunk: BlockEditorInlineRenderChunk | null,
        context: BlockEditorInlineRenderContext<Meta>,
    ): readonly Node[];
};

export type BlockEditorDestinationRenderer<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    id: string;
    pluginId?: BlockEditorPluginId;
    destination: 'sidebar' | 'footer' | 'floating' | string;
    order?: number;
    render(context: BlockEditorDestinationRenderContext<Meta>): ReactElement | null;
};

export type BlockEditorOptionPanelSpec<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    id: string;
    pluginId?: BlockEditorPluginId;
    blockType: string;
    label?: string;
    render(block: Block<Meta>, context: BlockEditorOptionPanelRenderContext<Meta>): ReactElement | null;
};

export type BlockEditorCodePreviewRenderer = {
    id: string;
    pluginId?: BlockEditorPluginId;
    languages: readonly string[];
    label?: string;
    previewKind: CodePreviewKind;
    emptyLabel: string;
    loadingLabel: string;
    errorLabel: string;
    render(source: string, renderId: string): Promise<{html: string}>;
};

export type BlockEditorCrdtHooks<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    markBehavior?: VirtualBlockParentConfig<Meta>['markBehavior'];
    virtualParents?: (block: Block<Meta>) => readonly Mark['id'][];
    markVirtualParents?: (mark: Mark) => readonly Mark['id'][];
    mergeBlockMeta?: (current: Meta, incoming: Meta) => Meta | null | undefined;
    mergeBlockMetaTypes?: readonly string[];
};

export type BlockEditorClipboardTextHelpers = {
    escapeHtml(value: string): string;
    escapeAttribute(value: string): string;
};

export type BlockEditorClipboardMarkHook<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    id: string;
    pluginId?: BlockEditorPluginId;
    type: string;
    markType?: string;
    order?: number;
    serialize?(context: {
        run: FormattedRun;
        startOffset: number;
        endOffset: number;
    }): ClipboardMarkRange | readonly ClipboardMarkRange[] | null | undefined;
    matches?(mark: ClipboardMarkRange): boolean;
    validate?(mark: ClipboardMarkRange): boolean;
    dataForPaste?(mark: ClipboardMarkRange): JsonValue | undefined | null;
    apply?(context: {
        state: CachedState<Meta>;
        blockId: string;
        baseOffset: number;
        mark: ClipboardMarkRange;
        actor: string;
        markId: Lamport;
    }): Op<Meta> | null;
    wrapHtml?(context: BlockEditorClipboardTextHelpers & {
        html: string;
        mark: ClipboardMarkRange;
    }): string;
    plainText?(context: {
        mark: ClipboardMarkRange;
        text: string;
    }): string | null | undefined;
    renderHtml?(context: BlockEditorClipboardTextHelpers & {
        mark: ClipboardMarkRange;
        plainText: string;
    }): string | null | undefined;
};

export type BlockEditorClipboardHtmlDecoration = {
    startOffset: number;
    endOffset: number;
    type: string;
    data?: unknown;
};

export type BlockEditorClipboardBlockHook<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    id: string;
    pluginId?: BlockEditorPluginId;
    blockType: string;
    preserveEmpty?: boolean;
    htmlTag?(context: {fragment: ClipboardFragment}): string | null | undefined;
    renderHtml?(context: BlockEditorClipboardTextHelpers & {
        fragment: ClipboardFragment;
        innerHtml: string;
        attributes: string;
    }): string | null | undefined;
    htmlDecorations?(context: {fragment: ClipboardFragment}): readonly BlockEditorClipboardHtmlDecoration[];
    wrapHtmlDecoration?(context: BlockEditorClipboardTextHelpers & {
        html: string;
        decoration: BlockEditorClipboardHtmlDecoration;
        marks: readonly ClipboardMarkRange[];
    }): string;
};

export type BlockEditorClipboardResourceHook<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    id: string;
    pluginId?: BlockEditorPluginId;
    collect?(context: {
        state: CachedState<Meta>;
        fragments: readonly ClipboardFragment[];
        attachments?: readonly unknown[];
    }): Partial<Pick<RichClipboardPayload, 'attachments'>> | null | undefined;
    filter?(context: {
        payload: RichClipboardPayload;
        fragments: readonly ClipboardFragment[];
    }): Partial<Pick<RichClipboardPayload, 'attachments'>> | null | undefined;
    paste?(context: {payload: RichClipboardPayload}): Partial<Pick<RichClipboardPayload, 'attachments'>> | null | undefined;
};

export type BlockEditorClipboardSelectionHook<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    id: string;
    pluginId?: BlockEditorPluginId;
    selectionType: string;
    sourceSelectionType?: RichClipboardPayload['sourceSelectionType'];
    selectedBlockIds?(context: {
        state: CachedState<Meta>;
        selection: EditorSelection;
        registry: BlockEditorRegistry<Meta>;
    }): readonly string[];
    serialize?(context: {
        state: CachedState<Meta>;
        selection: EditorSelection;
    }): Pick<RichClipboardPayload, 'tsv'> | null | undefined;
};

export type BlockEditorClipboardHooks<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    id: string;
    pluginId?: BlockEditorPluginId;
    marks?: readonly BlockEditorClipboardMarkHook<Meta>[];
    inlineEmbeds?: readonly BlockEditorClipboardMarkHook<Meta>[];
    blocks?: readonly BlockEditorClipboardBlockHook<Meta>[];
    resources?: readonly BlockEditorClipboardResourceHook<Meta>[];
    selections?: readonly BlockEditorClipboardSelectionHook<Meta>[];
    serialize?(context: {state: CachedState<Meta>}): JsonValue | undefined;
    deserialize?(context: {state: CachedState<Meta>; data: JsonValue}): Array<Op<Meta>>;
};

export type BlockEditorPlugin<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    id: BlockEditorPluginId;
    requires?: readonly BlockEditorPluginId[];
    blockTypes?: readonly BlockEditorBlockTypeSpec<Meta>[];
    marks?: readonly BlockEditorInlineMarkSpec[];
    inlineEmbeds?: readonly BlockEditorInlineEmbedSpec[];
    selectionTypes?: readonly BlockEditorSelectionTypeSpec[];
    selectionPlugins?: readonly BlockEditorSelectionPlugin<Meta>[];
    toolbarItems?: readonly BlockEditorToolbarItemSpec[];
    slashCommands?: readonly BlockEditorSlashCommandSpec[];
    markdownShortcuts?: readonly BlockEditorMarkdownShortcutSpec<Meta>[];
    commands?: readonly BlockEditorCommandSpec<Meta>[];
    blockRenderers?: readonly BlockEditorBlockRenderer<Meta>[];
    inlineRenderers?: readonly BlockEditorInlineRenderer<Meta>[];
    destinationRenderers?: readonly BlockEditorDestinationRenderer<Meta>[];
    optionPanels?: readonly BlockEditorOptionPanelSpec<Meta>[];
    codePreviewRenderers?: readonly BlockEditorCodePreviewRenderer[];
    clipboard?: readonly BlockEditorClipboardHooks<Meta>[];
    crdt?: BlockEditorCrdtHooks<Meta>;
    styles?: readonly BlockEditorPluginStyle[];
};

export type BlockEditorRegistry<Meta extends TimestampedBlockMeta = TimestampedBlockMeta> = {
    plugins: readonly BlockEditorPlugin<Meta>[];
    blockTypes: ReadonlyMap<string, BlockEditorBlockTypeSpec<Meta>>;
    marks: ReadonlyMap<string, BlockEditorInlineMarkSpec>;
    inlineEmbeds: ReadonlyMap<string, BlockEditorInlineEmbedSpec>;
    selectionTypes: ReadonlyMap<string, BlockEditorSelectionTypeSpec>;
    selectionPlugins: ReadonlyMap<string, BlockEditorSelectionPlugin<Meta>>;
    toolbarItems: readonly BlockEditorToolbarItemSpec[];
    slashCommands: readonly BlockEditorSlashCommandSpec[];
    markdownShortcuts: readonly BlockEditorMarkdownShortcutSpec<Meta>[];
    commands: ReadonlyMap<string, BlockEditorCommandSpec<Meta>>;
    blockRenderers: ReadonlyMap<string, BlockEditorBlockRenderer<Meta>>;
    inlineRenderers: readonly BlockEditorInlineRenderer<Meta>[];
    destinationRenderers: ReadonlyMap<string, readonly BlockEditorDestinationRenderer<Meta>[]>;
    optionPanels: ReadonlyMap<string, readonly BlockEditorOptionPanelSpec<Meta>[]>;
    codePreviewRenderers: ReadonlyMap<string, BlockEditorCodePreviewRenderer>;
    codePreviewRenderersByLanguage: ReadonlyMap<string, BlockEditorCodePreviewRenderer>;
    clipboard: ReadonlyMap<string, BlockEditorClipboardHooks<Meta>>;
    styles: readonly BlockEditorPluginStyle[];
    crdtConfig(): VirtualBlockParentConfig<Meta>;
};

export class BlockEditorPluginRegistryError extends Error {
    readonly code: string;

    constructor(code: string, message: string) {
        super(message);
        this.name = 'BlockEditorPluginRegistryError';
        this.code = code;
    }
}
