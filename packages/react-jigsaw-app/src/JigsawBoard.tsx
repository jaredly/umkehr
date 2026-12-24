import {
    memo,
    useCallback,
    useEffect,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type ReactNode,
    type RefObject,
    type PointerEvent,
} from 'react';
import type {DraftPatch} from '@umkehr/core';
import {useValue} from '@umkehr/react';
import type {AppEditorContext} from '@umkehr/react-crdt-app';
import {hlc, type CrdtMeta} from '@umkehr/crdt';
import {
    currentJigsawBoard,
    currentJigsawImage,
    type JigsawBoardArtifact,
    type PieceBounds,
} from './artifacts.js';
import type {Coord, JigsawEphemeralData, JigsawState, JigsawSubBoard, PathSegment} from './model.js';
import {componentOuterBorderPaths, svgPathForMask} from '@umkehr/jigsaw';
import {
    add,
    arrangeUnplacedPieces,
    buildPuzzleLayout,
    canonicalMobiusPoint,
    canonicalTorusPoint,
    connectionPatch,
    dropAuthorityPiece,
    draggedMobiusPairsOutsideSurface,
    estimatedPieceSize,
    findNonOverlappingComponentPlacement,
    isInsideTorusViewport,
    isJigsawPuzzleComplete,
    jigsawCluePatch,
    jigsawCompletionStatsForComponents,
    jigsawDragRenderSpace,
    localUnplacedDisplayPieces,
    mobiusPeriodBack,
    mobiusPieceCopiesForRender,
    outerPosition,
    pairedPiece,
    nearestEquivalentPoint,
    positionPatch,
    positionPoint,
    positionsForComponent,
    projectedPositions,
    projectJigsawDrag,
    projectJigsawBoard,
    positiveModulo,
    rectForPiece,
    snapCandidates,
    snapDistanceForBoard,
    snapThreshold,
    subtract,
    sortedSubBoardEntries,
    surfacePosition,
    surfaceSizeForBoard,
    shufflePreviewMarginForStage,
    subBoardPosition,
    subBoardsForState,
    torusPieceCopies,
    unplacedPieces,
    validConnections,
    type ComponentPlacementSpace,
    type JigsawDragSpace,
    type MobiusPieceCopy,
    type ProjectedPiece,
    type ProjectionRenderSpace,
    type SnapDiagnostic,
} from './jigsaw.js';
import {JigsawMinimap, type JigsawBoardSpace, type JigsawViewport} from './JigsawMinimap.js';
import {jigsawPerformanceNames, measureJigsawPerformance} from './performance.js';

type DragState = {
    board: JigsawBoardArtifact;
    connections: ReturnType<typeof validConnections>;
    pointerId: number;
    pointerType: string;
    originPiece: number;
    component: number[];
    anchor: number;
    currentPointer: Coord;
    pointerOffset: Coord;
    pieceOffsets: Map<number, Coord>;
    originTarget: PlacementTarget;
    previewTarget: PlacementTarget;
    startClient: Coord;
    startTime: number;
    originPieceRect: JigsawScreenRect | null;
};

type PlacementTarget =
    | {kind: 'plane'}
    | {kind: 'surface'}
    | {kind: 'outer'}
    | {kind: 'subBoard'; id: string};

type DragSpace = JigsawDragSpace;

type PanState = {
    pointerId: number;
    mode: 'outer' | 'surface';
    startX: number;
    startY: number;
    panX: number;
    panY: number;
};

type MainBoardTouchGesture = {
    pointers: Map<number, Coord>;
    startViewport: JigsawViewport;
    startTorusViewport: TorusViewport;
    mode: 'outer' | 'surface';
    startPoint?: Coord;
    startDistance?: number;
    startMidpoint?: Coord;
};

type TorusViewport = {
    panX: number;
    panY: number;
};

export type JigsawBoardStats = {
    title: string;
    solvedConnections: number;
    totalConnections: number;
    tileCount: number;
    componentCount: number;
    completionRatio: number;
    completed: boolean;
    hasClue: boolean;
    contribution?: JigsawContributionStats;
};

export type JigsawContributionStats = {
    localCreatedConnections: number;
    totalCreatedConnections: number;
    actorCount: number;
};

export type JigsawBoardLocalLayout = {
    board: JigsawBoardArtifact;
    seed: number;
    positions: Map<number, Coord>;
};

export type JigsawSubBoardViewport = {
    panX: number;
    panY: number;
    zoom: number;
};

export type JigsawSubBoardSnap = 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';

type LegacyJigsawSubBoardPlacement = JigsawSubBoardSnap | 'bottom-center' | 'top-center';

export type JigsawSubBoardFrame = {
    x: number;
    y: number;
    snap?: JigsawSubBoardSnap | null;
};

export type JigsawSubBoardDimensions = {
    width: number;
    height: number;
};

type JigsawSubBoardRect = JigsawSubBoardFrame & JigsawSubBoardDimensions;

export type JigsawSubBoardLocalState = {
    openIds: string[];
    dimensions: Record<string, JigsawSubBoardDimensions>;
    viewports: Record<string, JigsawSubBoardViewport>;
    frames: Record<string, JigsawSubBoardFrame>;
    height?: number;
};

export type JigsawBoardBackgroundMode = 'light' | 'dark';

export type JigsawBoardProps = {
    editor: AppEditorContext<JigsawState, 'type', JigsawEphemeralData>;
    readOnly?: boolean;
    showPreviewImage: boolean;
    localLayout: JigsawBoardLocalLayout;
    onLocalLayoutChange(next: JigsawBoardLocalLayout): void;
    subBoardLocalState: JigsawSubBoardLocalState;
    onSubBoardLocalStateChange(next: JigsawSubBoardLocalState): void;
    clueRequestId?: number;
    onClueApplied?(): void;
    onStatsChange?(stats: JigsawBoardStats): void;
    onPieceMoved?(event: JigsawBoardPieceMovedEvent): void;
    overlay?(context: JigsawBoardOverlayContext): ReactNode;
    boardBackgroundMode?: JigsawBoardBackgroundMode;
    onBoardBackgroundModeChange?(mode: JigsawBoardBackgroundMode): void;
    localActor?: string;
    className?: string;
};

export type JigsawBoardPieceMovedEvent = {
    piece: number;
    boardX: number;
    boardY: number;
    viewportX: number;
    viewportY: number;
    subBoardId?: string;
};

export type JigsawBoardOverlayContext = {
    boardToViewport(point: Coord): Coord;
    subBoardToViewport(subBoardId: string, point: Coord): Coord | null;
    viewportSize: {width: number; height: number};
};

type SnapPulse = {
    id: number;
    pieces: Set<number>;
};

type CompletedPieceTap = {
    piece: number;
    pointerType: string;
    point: Coord;
    time: number;
};

type JigsawScreenRect = {
    left: number;
    top: number;
    width: number;
    height: number;
};

type JigsawPieceJumpTargetKind = 'subBoard' | 'pill';

type JigsawPieceJumpFlight = {
    id: number;
    piece: number;
    targetKind: JigsawPieceJumpTargetKind;
    left: number;
    top: number;
    width: number;
    height: number;
    deltaX: number;
    deltaY: number;
    startScaleX: number;
    startScaleY: number;
    endScale: number;
    endOpacity: number;
    renderScale: number;
};

type JigsawSubBoardJumpTarget = {
    kind: 'open' | 'collapsed';
    id: string;
    rect: JigsawScreenRect;
};

const minZoom = 0.1;
const minMaxZoom = 2.5;
const absoluteMaxZoom = 12;
const canvasBackingReferenceZoom = 2.5;
const wheelZoomInFactor = 1.04;
const wheelZoomOutFactor = 0.96;
const remoteMoveAnimationMs = 240;
const jumpPieceAnimationMs = 360;
const jumpPieceAnimationCleanupMs = 80;
const jumpPiecePillEndScale = 0.22;
const maxCanvasBackingScale = 4;
const maxDesktopAtlasCanvasPixels = 32_000_000;
const maxMobileAtlasCanvasPixels = 16_000_000;
const maxAtlasCanvasEdge = 8192;
const atlasWrapMarginPadding = 2;
const initialLocalLayoutSeed = 1;
const defaultSubBoardWidth = 800;
const minSubBoardWidth = 100;
const maxSubBoardWidth = 1400;
const defaultSubBoardHeight = 220;
const minSubBoardHeight = 100;
const maxSubBoardHeight = 1400;
const subBoardViewportUnmeasuredSize = 1;
const subBoardDesktopHorizontalInset = 20;
const subBoardMobileHorizontalInset = 12;
const subBoardDesktopEdgeInset = 8;
const subBoardMobileEdgeInset = 6;
const subBoardMobileBreakpoint = 620;
const subBoardDesktopPillWidth = 180;
const subBoardMobilePillWidth = 132;
const subBoardDesktopPillHeight = 32;
const subBoardMobilePillHeight = 30;
const subBoardFrameSnapThreshold = 40;
const subBoardFrameStagger = 34;
const jigsawMinimapOverlayWidth = 66;
const jigsawMinimapOverlayHeight = 46;
const jigsawViewportDesktopControlWidth = 84;
const jigsawViewportMobileControlWidth = 74;
const jigsawViewportDesktopControlHeight = 38;
const jigsawViewportMobileControlHeight = 34;
const jigsawViewportFloatingGap = 8;
const maxOpenSubBoards = 2;
const defaultSubBoardZoom = 0.55;
const minSubBoardZoom = 0.25;
const maxSubBoardZoom = 2.5;
const defaultSubBoardSnap: JigsawSubBoardSnap = 'bottom-left';
const jigsawSubBoardUiStorageVersion = 3;
const legacyJigsawSubBoardUiStorageVersion = 2;
const drawOnlyConnectedComponentOuterBorders = true;
const doubleTapMaxDelayMs = 400;
const touchDoubleTapMaxDelayMs = 500;
const tapMaxDurationMs = 600;
const tapMoveTolerancePx = 10;
const touchTapMoveTolerancePx = 22;
const doubleTapDistanceTolerancePx = 30;
const touchDoubleTapDistanceTolerancePx = 52;
const touchSnapThresholdMultiplier = 2.5;

const jigsawSubBoardSnaps = [
    'bottom-left',
    'top-left',
    'bottom-right',
    'top-right',
] as const satisfies readonly JigsawSubBoardSnap[];

const legacyJigsawSubBoardPlacements = [
    'bottom-left',
    'bottom-center',
    'bottom-right',
    'top-left',
    'top-center',
    'top-right',
] as const satisfies readonly LegacyJigsawSubBoardPlacement[];

type PersistedJigsawSubBoardUi = {
    storageVersion: typeof jigsawSubBoardUiStorageVersion;
    openIds: string[];
    frames: Record<string, JigsawSubBoardFrame>;
    dimensions: Record<string, JigsawSubBoardDimensions>;
};

type LegacyPersistedJigsawSubBoardUi = {
    storageVersion: typeof legacyJigsawSubBoardUiStorageVersion;
    openIds: string[];
    placements: Record<string, LegacyJigsawSubBoardPlacement>;
    dimensions: Record<string, JigsawSubBoardDimensions>;
};

type EditorWithCrdtMeta = AppEditorContext<JigsawState, 'type', JigsawEphemeralData> & {
    useCrdtMeta(node: unknown): CrdtMeta | undefined;
};

function useJigsawPositionVersions(
    editor: AppEditorContext<JigsawState, 'type', JigsawEphemeralData>,
) {
    if (!hasCrdtMeta(editor)) return undefined;
    const meta = editor.useCrdtMeta(editor.$.positions);
    return useMemo(() => positionVersionsFromMeta(meta), [meta]);
}

function useJigsawConnectionCreators(
    editor: AppEditorContext<JigsawState, 'type', JigsawEphemeralData>,
) {
    if (!hasCrdtMeta(editor)) return undefined;
    const meta = editor.useCrdtMeta(editor.$.connections);
    return useMemo(() => connectionCreatorsFromMeta(meta), [meta]);
}

function hasCrdtMeta(
    editor: AppEditorContext<JigsawState, 'type', JigsawEphemeralData>,
): editor is EditorWithCrdtMeta {
    return (
        'useCrdtMeta' in editor &&
        typeof (editor as {useCrdtMeta?: unknown}).useCrdtMeta === 'function'
    );
}

function positionVersionsFromMeta(meta: CrdtMeta | undefined) {
    if (!meta || meta.kind !== 'record') return undefined;
    const versions = new Map<number, string>();
    for (const [key, entry] of Object.entries(meta.entries)) {
        const piece = Number(key);
        const version = latestMetaTimestamp(entry);
        if (Number.isInteger(piece) && version) versions.set(piece, version);
    }
    return versions;
}

function connectionCreatorsFromMeta(meta: CrdtMeta | undefined) {
    if (!meta || meta.kind !== 'record') return undefined;
    const creators = new Map<string, string>();
    for (const [key, entry] of Object.entries(meta.entries)) {
        if (entry.kind !== 'primitive') continue;
        try {
            creators.set(key, hlc.unpack(entry.ts).node);
        } catch {
            // Ignore malformed metadata; it should not happen for local CRDT data.
        }
    }
    return creators;
}

function latestMetaTimestamp(meta: CrdtMeta | undefined): string | undefined {
    if (!meta) return undefined;
    switch (meta.kind) {
        case 'primitive':
            return meta.ts;
        case 'object':
            return maxTimestamp([
                meta.created,
                ...Object.values(meta.fields).map(latestMetaTimestamp),
            ]);
        case 'record':
            return maxTimestamp([
                meta.created,
                ...Object.values(meta.entries).map(latestMetaTimestamp),
            ]);
        case 'array':
            return maxTimestamp([
                meta.created,
                ...Object.values(meta.items).map((item) =>
                    item.kind === 'live'
                        ? maxTimestamp([item.order.ts, latestMetaTimestamp(item.value)])
                        : maxTimestamp([item.deleted, item.order?.ts]),
                ),
            ]);
        case 'tagged':
            return maxTimestamp([
                meta.created,
                meta.tagTs,
                ...Object.values(meta.fields).map(latestMetaTimestamp),
            ]);
        case 'tombstone':
            return meta.deleted;
        case 'leaf':
            return meta.created;
    }
}

function maxTimestamp(values: Array<string | undefined>) {
    return values
        .filter((value): value is string => value !== undefined)
        .sort()
        .at(-1);
}

function jigsawContributionStats(
    connections: ReturnType<typeof validConnections>,
    creators: Map<string, string> | undefined,
    localActor: string | undefined,
): JigsawContributionStats | undefined {
    if (!creators || !localActor) return undefined;
    const countsByActor = new Map<string, number>();
    let totalCreatedConnections = 0;
    for (const connection of connections) {
        const actor = creators.get(connection.key);
        if (!actor) continue;
        totalCreatedConnections += 1;
        countsByActor.set(actor, (countsByActor.get(actor) ?? 0) + 1);
    }
    if (countsByActor.size <= 1 || totalCreatedConnections <= 0) return undefined;
    return {
        localCreatedConnections: countsByActor.get(localActor) ?? 0,
        totalCreatedConnections,
        actorCount: countsByActor.size,
    };
}

function backgroundColorForPieces(board: JigsawBoardArtifact) {
    if (board.backgroundColor) return board.backgroundColor;
    if (board.surface !== undefined) return undefined;
    return board.pieces.some((piece) =>
        piece.mask.some((segment) => {
            const x = segment.to.x + piece.center.x;
            const y = segment.to.y + piece.center.y;
            return (
                x < -1e-6 ||
                y < -1e-6 ||
                x > board.imageSize.width + 1e-6 ||
                y > board.imageSize.height + 1e-6
            );
        }),
    )
        ? '#000000'
        : undefined;
}

export function JigsawBoard({
    editor,
    readOnly = false,
    showPreviewImage,
    localLayout,
    onLocalLayoutChange,
    subBoardLocalState,
    onSubBoardLocalStateChange,
    clueRequestId = 0,
    onClueApplied,
    onStatsChange,
    onPieceMoved,
    overlay,
    boardBackgroundMode = 'light',
    onBoardBackgroundModeChange,
    localActor,
    className,
}: JigsawBoardProps) {
    const board = currentJigsawBoard();
    const positions = useValue(editor.$.positions);
    const connections = useValue(editor.$.connections);
    const subBoards = useValue(editor.$.subBoards);
    const sourceImage = useJigsawSourceCanvas(board);
    const pieceBackgroundColor = useMemo(() => backgroundColorForPieces(board), [board]);
    const isTorusBoard = board.surface === 'torus';
    const isMobiusBoard = board.surface === 'mobius';
    const mobiusOrientation =
        isMobiusBoard && board.mobiusOrientation === 'horizontal' ? 'horizontal' : 'vertical';
    const isHorizontalMobius = isMobiusBoard && mobiusOrientation === 'horizontal';
    const isSurfaceBoard = isTorusBoard || isMobiusBoard;
    const surfaceSize = useMemo(() => surfaceSizeForBoard(board), [board]);
    const state = useMemo(
        () => ({positions, connections, ...(subBoards === undefined ? {} : {subBoards})}),
        [connections, positions, subBoards],
    );
    const sortedSubBoards = useMemo(() => sortedSubBoardEntries(state), [state]);
    const subBoardIds = useMemo(
        () => new Set(sortedSubBoards.map(([id]) => id)),
        [sortedSubBoards],
    );
    const positionVersions = useJigsawPositionVersions(editor);
    const connectionCreators = useJigsawConnectionCreators(editor);
    const layout = useMemo(
        () => buildPuzzleLayout(board, state, {positionVersions}),
        [board, positionVersions, state],
    );
    const componentBorderPaths = useMemo(
        () =>
            drawOnlyConnectedComponentOuterBorders
                ? componentOuterBorderPaths(board, layout.components)
                : null,
        [board, layout.components],
    );
    const pieceSize = useMemo(() => estimatedPieceSize(board), [board]);
    const boardGeometry = useMemo(
        () => boardSpaceFor(surfaceSize, pieceSize),
        [pieceSize, surfaceSize],
    );
    const threshold = useMemo(() => snapThreshold(board), [board]);
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const subBoardSurfaceRefs = useRef(new Map<string, HTMLElement>());
    const subBoardPillRefs = useRef(new Map<string, HTMLElement>());
    const pieceRefs = useRef(new Map<number, HTMLElement>());
    const jumpFlightIdRef = useRef(0);
    const pieceElementRefs = useMemo(
        () =>
            board.pieces.map(
                (_piece, index) => (element: HTMLButtonElement | null) =>
                    setPieceElement(pieceRefs.current, index, element),
            ),
        [board],
    );
    const [viewportSize, setViewportSize] = useState({
        width: subBoardViewportUnmeasuredSize,
        height: subBoardViewportUnmeasuredSize,
    });
    const maxViewportZoom = useMemo(
        () => maxZoomForViewport(pieceSize, viewportSize),
        [pieceSize, viewportSize],
    );
    const [viewport, setViewport] = useState<JigsawViewport>({panX: 0, panY: 0, zoom: 1});
    const [torusViewport, setTorusViewport] = useState<TorusViewport>({panX: 0, panY: 0});
    const latestViewportRef = useRef(viewport);
    const latestTorusViewportRef = useRef(torusViewport);
    latestViewportRef.current = viewport;
    latestTorusViewportRef.current = torusViewport;
    const imageAtlas = useJigsawImageAtlas({
        board,
        source: sourceImage,
        planeSourceUrl:
            board.surface !== 'torus' &&
            board.surface !== 'mobius' &&
            board.image === 'artifact:image'
                ? currentJigsawImage()?.dataUrl
                : undefined,
        surfaceSize,
        mobiusOrientation,
    });
    const [viewportInitialized, setViewportInitialized] = useState(false);
    const unplaced = useMemo(() => unplacedPieces(board, layout), [board, layout]);
    const [drag, setDrag] = useState<DragState | null>(null);
    const latestDragRef = useRef<DragState | null>(drag);
    latestDragRef.current = drag;
    const pendingDragEventRef = useRef<PointerEvent<HTMLDivElement> | null>(null);
    const pendingDragFrameRef = useRef<number | null>(null);
    const pendingMainGestureWorkRef = useRef<(() => void) | null>(null);
    const pendingMainGestureFrameRef = useRef<number | null>(null);
    const [pan, setPan] = useState<PanState | null>(null);
    const mainBoardTouchGestureRef = useRef<MainBoardTouchGesture | null>(null);
    const [draggingMinimap, setDraggingMinimap] = useState(false);
    const [snapPulse, setSnapPulse] = useState<SnapPulse | null>(null);
    const [jumpFlights, setJumpFlights] = useState<JigsawPieceJumpFlight[]>([]);
    const [localMoveAnimationNonce, setLocalMoveAnimationNonce] = useState(0);
    const lastPieceTapRef = useRef<CompletedPieceTap | null>(null);
    const localPositions = localLayout.positions;

    useEffect(() => {
        const openIds = subBoardLocalState.openIds.filter((id) => subBoardIds.has(id));
        const frames = filterRecordByKeys(subBoardLocalState.frames ?? {}, subBoardIds);
        const viewports = filterRecordByKeys(subBoardLocalState.viewports ?? {}, subBoardIds);
        const dimensions = filterRecordByKeys(subBoardLocalState.dimensions ?? {}, subBoardIds);
        if (
            openIds.length !== subBoardLocalState.openIds.length ||
            frames !== subBoardLocalState.frames ||
            viewports !== subBoardLocalState.viewports ||
            dimensions !== subBoardLocalState.dimensions
        ) {
            onSubBoardLocalStateChange({
                ...subBoardLocalState,
                openIds,
                frames,
                viewports,
                dimensions,
            });
        }
    }, [onSubBoardLocalStateChange, subBoardIds, subBoardLocalState]);

    useEffect(() => {
        setTorusViewport({panX: 0, panY: 0});
    }, [isSurfaceBoard, surfaceSize.height, surfaceSize.width]);

    useEffect(
        () => () => {
            if (pendingDragFrameRef.current !== null) {
                cancelAnimationFrame(pendingDragFrameRef.current);
            }
            if (pendingMainGestureFrameRef.current !== null) {
                cancelAnimationFrame(pendingMainGestureFrameRef.current);
            }
        },
        [],
    );

    useEffect(() => {
        const element = viewportRef.current;
        if (!element) return;
        if (typeof ResizeObserver === 'undefined') {
            const rect = element.getBoundingClientRect();
            setViewportSize({
                width: Math.max(1, rect.width),
                height: Math.max(1, rect.height),
            });
            return;
        }
        const observer = new ResizeObserver(([entry]) => {
            setViewportSize({
                width: entry.contentRect.width,
                height: entry.contentRect.height,
            });
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (viewportInitialized || viewportSize.width <= 1 || viewportSize.height <= 1) return;
        const fitZoom = clamp(
            Math.min(
                viewportSize.width / boardGeometry.boardSpace.width,
                viewportSize.height / boardGeometry.boardSpace.height,
            ) * 0.96,
            minZoom,
            1,
        );
        setViewport({
            zoom: fitZoom,
            panX: (viewportSize.width - boardGeometry.boardSpace.width * fitZoom) / 2,
            panY: (viewportSize.height - boardGeometry.boardSpace.height * fitZoom) / 2,
        });
        setViewportInitialized(true);
    }, [
        boardGeometry.boardSpace.height,
        boardGeometry.boardSpace.width,
        viewportInitialized,
        viewportSize,
    ]);

    useEffect(() => {
        const next = cleanedLocalLayout(localLayout, board, unplaced, surfaceSize);
        if (next !== localLayout) onLocalLayoutChange(next);
    }, [board, localLayout, onLocalLayoutChange, surfaceSize, unplaced]);

    useEffect(() => {
        if (clueRequestId === 0) return;
        applyClue();
        onClueApplied?.();
    }, [clueRequestId]);

    function updateLocalLayout(
        updater: (current: JigsawBoardLocalLayout) => JigsawBoardLocalLayout,
    ) {
        onLocalLayoutChange(updater(localLayout));
    }

    function cleanedLocalLayout(
        current: JigsawBoardLocalLayout,
        nextBoard: JigsawBoardArtifact,
        nextUnplaced: number[],
        nextSurfaceSize: {width: number; height: number},
    ): JigsawBoardLocalLayout {
        if (current.board !== nextBoard) {
            return {
                board: nextBoard,
                seed: current.seed,
                positions: arrangeLocalUnplacedPieces(
                    nextBoard,
                    nextUnplaced,
                    nextSurfaceSize,
                    current.seed,
                ),
            };
        }

        const nextPositions = new Map<number, Coord>();
        let changed = false;

        for (const piece of nextUnplaced) {
            const stagedPiece = stagedUnplacedPiece(nextBoard, current.positions, piece);
            if (stagedPiece !== null) {
                const existing = current.positions.get(stagedPiece);
                if (existing) nextPositions.set(stagedPiece, existing);
            }
        }
        if (nextPositions.size !== current.positions.size) changed = true;

        const missing = nextUnplaced.filter(
            (piece) => stagedUnplacedPiece(nextBoard, nextPositions, piece) === null,
        );
        if (missing.length) {
            const generated = arrangeLocalUnplacedPieces(
                nextBoard,
                nextUnplaced,
                nextSurfaceSize,
                current.seed,
            );
            for (const piece of missing) {
                const stagedPiece = stagedUnplacedPiece(nextBoard, generated, piece);
                if (stagedPiece !== null) {
                    const position = generated.get(stagedPiece);
                    if (position) nextPositions.set(stagedPiece, position);
                }
            }
            changed = true;
        }

        for (const piece of current.positions.keys()) {
            if (!nextPositions.has(piece)) changed = true;
        }

        return changed ? {...current, board: nextBoard, positions: nextPositions} : current;
    }

    useEffect(() => {
        if (!snapPulse) return;
        const timeout = window.setTimeout(() => setSnapPulse(null), 200);
        return () => window.clearTimeout(timeout);
    }, [snapPulse]);

    useEffect(() => {
        if (jumpFlights.length === 0) return;
        const timeout = window.setTimeout(
            () => setJumpFlights([]),
            jumpPieceAnimationMs + jumpPieceAnimationCleanupMs,
        );
        return () => window.clearTimeout(timeout);
    }, [jumpFlights]);

    const dragRenderTarget = drag
        ? dragRenderTargetFor(drag.originTarget, drag.previewTarget)
        : null;
    const dragRenderSpace = dragRenderTarget ? dragSpaceForTarget(dragRenderTarget) : null;
    const dragPositions = useMemo(
        () =>
            drag
                ? projectJigsawDrag({
                      board: drag.board,
                      connections: drag.connections,
                      component: drag.component,
                      anchor: drag.anchor,
                      pointer: drag.currentPointer,
                      pointerOffset: drag.pointerOffset,
                      pieceOffsets: drag.pieceOffsets,
                      space: dragRenderSpace ?? 'outer',
                      subBoardId:
                          dragRenderTarget?.kind === 'subBoard' ? dragRenderTarget.id : undefined,
                  }).positions
                : null,
        [drag, dragRenderSpace, dragRenderTarget],
    );
    const activeComponent = useMemo(() => {
        const active = new Set(drag?.component ?? []);
        if (
            drag &&
            drag.originTarget.kind === 'surface' &&
            dragRenderSpace === 'outer' &&
            dragPositions
        ) {
            for (const piece of draggedMobiusPairsOutsideSurface(
                board,
                active,
                dragPositions,
                surfaceSize,
            )) {
                active.add(piece);
            }
        }
        return active;
    }, [board, drag, dragPositions, dragRenderSpace, surfaceSize]);
    const activePieceKey = Array.from(activeComponent)
        .sort((a, b) => a - b)
        .join(',');
    const renderedActiveComponent = useMemo(() => new Set(activeComponent), [activePieceKey]);
    const baseProjection = useMemo(
        () =>
            projectJigsawBoard(board, state, {
                layout,
                positionVersions,
                localPositions,
            }),
        [board, layout, localPositions, positionVersions, state],
    );
    const activeProjection = useMemo(
        () =>
            dragPositions
                ? projectJigsawBoard(board, state, {
                      layout,
                      activeOnly: true,
                      activePieces: activeComponent,
                      activePositions: dragPositions,
                      activeRenderSpace: projectionRenderSpaceForDrag(dragRenderTarget),
                      activeSubBoardId:
                          dragRenderTarget?.kind === 'subBoard' ? dragRenderTarget.id : undefined,
                  })
                : null,
        [activeComponent, board, dragPositions, dragRenderTarget, layout, state],
    );
    const baseSurfacePlacedPositions = useMemo(
        () => projectedPositions(baseProjection.render.surface),
        [baseProjection.render.surface],
    );
    const activeSurfacePlacedPositions = useMemo(
        () => projectedPositions(activeProjection?.render.surface ?? new Map()),
        [activeProjection],
    );
    const baseOuterPlacedPositions = useMemo(
        () => projectedPositions(baseProjection.render.outerPlaced),
        [baseProjection.render.outerPlaced],
    );
    const activeOuterPlacedPositions = useMemo(
        () => projectedPositions(activeProjection?.render.outerPlaced ?? new Map()),
        [activeProjection],
    );
    const baseUnplacedPositions = useMemo(
        () => projectedPositions(baseProjection.render.unplaced),
        [baseProjection.render.unplaced],
    );
    const activeUnplacedPositions = useMemo(
        () => projectedPositions(activeProjection?.render.unplaced ?? new Map()),
        [activeProjection],
    );
    const renderedSubBoardPositions = useMemo(
        () =>
            overlaySubBoardProjection(
                baseProjection.render.subBoards,
                activeProjection?.render.subBoards,
                renderedActiveComponent,
            ),
        [activeProjection, baseProjection.render.subBoards, renderedActiveComponent],
    );
    const renderedAllPositions = useMemo(
        () => projectedPositions(baseProjection.render.all),
        [baseProjection.render.all],
    );
    const renderedMainBoardPositions = useMemo(
        () => projectedPositions(projectedMainBoardPieces(baseProjection.render.all)),
        [baseProjection.render.all],
    );
    const renderedActiveMainBoardPositions = useMemo(
        () =>
            projectedPositions(
                projectedMainBoardPieces(activeProjection?.render.all ?? new Map()),
            ),
        [activeProjection],
    );
    const minimapPositions = baseProjection.minimap;
    const activeMinimapPositions = activeProjection?.minimap;
    usePieceMoveAnimation(renderedMainBoardPositions, pieceRefs, {
        disabled: Boolean(drag) || isSurfaceBoard,
        durationMs: remoteMoveAnimationMs,
        localMoveAnimationNonce,
    });
    const activePlacedPieces = useMemo(
        () =>
            new Set(
                Array.from(activeProjection?.render.all.values() ?? [])
                    .filter((piece) => piece.space !== 'unplaced' && piece.space !== 'subBoard')
                    .map((piece) => piece.piece),
            ),
        [activeProjection],
    );
    const basePlacedPieces = useMemo(
        () =>
            new Set(
                Array.from(baseProjection.render.all.values())
                    .filter((piece) => piece.space !== 'unplaced' && piece.space !== 'subBoard')
                    .map((piece) => piece.piece),
            ),
        [baseProjection.render.all],
    );
    const canWheelPanSurface =
        baseSurfacePlacedPositions.size > 0 || activeSurfacePlacedPositions.size > 0;
    const totalConnections =
        board.pieces.reduce((sum, piece) => sum + piece.neighbors.length, 0) / 2;
    const explicitConnections = useMemo(
        () => validConnections(board, connections),
        [board, connections],
    );
    const solvedConnections = explicitConnections.length;
    const {tileCount, componentCount, completionRatio} = useMemo(
        () => jigsawCompletionStatsForComponents(board.pieces.length, layout.components.length),
        [board.pieces.length, layout.components.length],
    );
    const contribution = useMemo(
        () => jigsawContributionStats(explicitConnections, connectionCreators, localActor),
        [connectionCreators, explicitConnections, localActor],
    );
    const completed = useMemo(() => isJigsawPuzzleComplete(board, state), [board, state]);
    const hasClue = useMemo(
        () =>
            jigsawCluePatch({
                board,
                state,
                localPositions,
                positionVersions,
                rng: () => 0,
            }) !== null,
        [board, localPositions, positionVersions, state],
    );
    const nextBoardBackgroundMode: JigsawBoardBackgroundMode =
        boardBackgroundMode === 'dark' ? 'light' : 'dark';
    const boardBackgroundToggleLabel =
        boardBackgroundMode === 'dark' ? 'Use light board background' : 'Use dark board background';
    const subBoardOverlayRects = useMemo(
        () => subBoardOverlayRectsFor(sortedSubBoards, subBoardLocalState, viewportSize),
        [sortedSubBoards, subBoardLocalState, viewportSize],
    );
    const minimapRect = useMemo(
        () =>
            chooseFloatingOverlayRect({
                preferred: 'bottom-right',
                size: {width: jigsawMinimapOverlayWidth, height: jigsawMinimapOverlayHeight},
                viewportSize,
                occupiedRects: subBoardOverlayRects,
            }),
        [subBoardOverlayRects, viewportSize],
    );
    const viewportControlsRect = useMemo(
        () =>
            chooseFloatingOverlayRect({
                preferred: 'top-right',
                size: viewportControlsDimensionsFor(viewportSize),
                viewportSize,
                occupiedRects: [...subBoardOverlayRects, minimapRect],
            }),
        [minimapRect, subBoardOverlayRects, viewportSize],
    );
    const viewportClassName = [
        'jigsawViewport',
        className,
        subBoardLocalState.openIds.length ? 'hasOpenSubBoards' : '',
        boardBackgroundMode === 'dark' ? 'darkBoardBackground' : '',
    ]
        .filter(Boolean)
        .join(' ');

    useEffect(() => {
        onStatsChange?.({
            title: board.title,
            solvedConnections,
            totalConnections,
            tileCount,
            componentCount,
            completionRatio,
            completed,
            hasClue,
            ...(contribution ? {contribution} : {}),
        });
    }, [
        board.title,
        completed,
        componentCount,
        completionRatio,
        contribution,
        hasClue,
        onStatsChange,
        solvedConnections,
        tileCount,
        totalConnections,
    ]);

    const panOuterBy = useCallback((deltaX: number, deltaY: number) => {
        setViewport((current) => ({
            ...current,
            panX: current.panX + deltaX,
            panY: current.panY + deltaY,
        }));
    }, []);

    const panSurfaceBy = useCallback(
        (deltaX: number, deltaY: number) => {
            setTorusViewport((current) => pannedSurfaceViewport(current, deltaX, deltaY));
        },
        [isHorizontalMobius, isMobiusBoard, surfaceSize.height, surfaceSize.width],
    );

    function pannedSurfaceViewport(current: TorusViewport, deltaX: number, deltaY: number) {
        if (!isMobiusBoard) {
            return {
                panX: positiveModulo(current.panX + deltaX, surfaceSize.width),
                panY: positiveModulo(current.panY + deltaY, surfaceSize.height),
            };
        }
        return isHorizontalMobius
            ? {
                  panX: positiveModulo(current.panX + deltaX, surfaceSize.width * 2),
                  panY: 0,
              }
            : {
                  panX: 0,
                  panY: positiveModulo(current.panY + deltaY, surfaceSize.height * 2),
              };
    }

    useEffect(() => {
        const element = viewportRef.current;
        if (!element) return;
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            const subBoardId = subBoardIdForEventTarget(event.target);
            if (event.ctrlKey || event.metaKey) {
                if (subBoardId && zoomSubBoardAt(subBoardId, event)) return;
                const rect = element.getBoundingClientRect();
                const before = screenToCanvas(event.clientX, event.clientY, rect, viewport);
                const nextZoom = clamp(
                    viewport.zoom * (event.deltaY > 0 ? wheelZoomOutFactor : wheelZoomInFactor),
                    minZoom,
                    maxViewportZoom,
                );
                setViewport({
                    zoom: nextZoom,
                    panX: event.clientX - rect.left - before.x * nextZoom,
                    panY: event.clientY - rect.top - before.y * nextZoom,
                });
                return;
            }
            if (subBoardId && panSubBoardBy(subBoardId, -event.deltaX, -event.deltaY)) return;
            if (
                isSurfaceBoard &&
                canWheelPanSurface &&
                eventTargetIsInTorusViewport(event.target)
            ) {
                panSurfaceBy(-event.deltaX / viewport.zoom, -event.deltaY / viewport.zoom);
                return;
            }
            panOuterBy(-event.deltaX, -event.deltaY);
        };
        element.addEventListener('wheel', onWheel, {passive: false});
        return () => element.removeEventListener('wheel', onWheel);
    }, [
        canWheelPanSurface,
        isSurfaceBoard,
        maxViewportZoom,
        panOuterBy,
        panSurfaceBy,
        subBoardLocalState,
        viewport,
    ]);

    useEffect(() => {
        setViewport((current) =>
            current.zoom <= maxViewportZoom ? current : {...current, zoom: maxViewportZoom},
        );
    }, [maxViewportZoom]);

    const startDrag = (piece: number, event: PointerEvent<Element>) => {
        if (readOnly) return;
        event.preventDefault();
        event.stopPropagation();
        const originPieceRect = screenRectForElement(jigsawPieceElementForEvent(event));
        if (event.metaKey) {
            jumpPieceToNearestSubBoard(
                piece,
                {x: event.clientX, y: event.clientY},
                originPieceRect,
            );
            lastPieceTapRef.current = null;
            return;
        }
        const placed = layout.positions.has(piece);
        const originTarget = targetForPiece(piece, placed);
        const componentIndex = layout.pieceToComponent.get(piece);
        const component =
            componentIndex === undefined ? [piece] : (layout.components[componentIndex] ?? [piece]);
        const anchor =
            componentIndex === undefined ? piece : (layout.anchors.get(componentIndex) ?? piece);
        const initialPositions = new Map<number, Coord>();
        for (const componentPiece of component) {
            const position = renderedAllPositions.get(componentPiece);
            if (position) initialPositions.set(componentPiece, position);
        }
        if (!initialPositions.has(anchor)) {
            const fallback = renderedAllPositions.get(piece);
            if (fallback) initialPositions.set(anchor, fallback);
        }
        const anchorPosition = initialPositions.get(anchor);
        if (!anchorPosition) return;
        const pointer = pointerForTarget(event, originTarget, anchorPosition);
        if (!pointer) return;
        const pieceOffsets = new Map<number, Coord>();
        for (const [componentPiece, position] of initialPositions) {
            pieceOffsets.set(componentPiece, subtract(position, anchorPosition));
        }
        try {
            viewportRef.current?.setPointerCapture(event.pointerId);
        } catch {
            // Synthetic pointer events in tests do not always create capturable active pointers.
        }
        const nextDrag = {
            pointerId: event.pointerId,
            pointerType: event.pointerType,
            originPiece: piece,
            board,
            connections: layout.connections,
            component,
            anchor,
            currentPointer: pointer,
            pointerOffset: subtract(pointer, anchorPosition),
            pieceOffsets,
            originTarget,
            previewTarget: originTarget,
            startClient: {x: event.clientX, y: event.clientY},
            startTime: window.performance.now(),
            originPieceRect,
        } satisfies DragState;
        latestDragRef.current = nextDrag;
        setDrag(nextDrag);
    };
    const startDragRef = useRef(startDrag);
    startDragRef.current = startDrag;
    const handlePiecePointerDown = useCallback((piece: number, event: PointerEvent<Element>) => {
        if (!Number.isInteger(piece)) return;
        startDragRef.current(piece, event);
    }, []);

    const startPan = (event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0 || latestDragRef.current) return;
        if (event.pointerType === 'touch') {
            startMainBoardTouchGesture(event);
            return;
        }
        if (!event.isPrimary) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const mode =
            isSurfaceBoard && eventTargetIsInTorusViewport(event.target) ? 'surface' : 'outer';
        setPan({
            pointerId: event.pointerId,
            mode,
            startX: event.clientX,
            startY: event.clientY,
            panX: mode === 'surface' ? torusViewport.panX : viewport.panX,
            panY: mode === 'surface' ? torusViewport.panY : viewport.panY,
        });
    };

    const updateDrag = (event: PointerEvent<HTMLDivElement>) => {
        if (updateMainBoardTouchGesture(event)) return;
        if (pan && event.pointerId === pan.pointerId) {
            event.preventDefault();
            if (pan.mode === 'surface') {
                scheduleMainGestureWork(() =>
                    panSurfaceBy(
                        pan.panX -
                            torusViewport.panX +
                            (event.clientX - pan.startX) / viewport.zoom,
                        pan.panY -
                            torusViewport.panY +
                            (event.clientY - pan.startY) / viewport.zoom,
                    ),
                );
                return;
            }
            scheduleMainGestureWork(() =>
                panOuterBy(
                    pan.panX - viewport.panX + event.clientX - pan.startX,
                    pan.panY - viewport.panY + event.clientY - pan.startY,
                ),
            );
            return;
        }
        const activeDrag = latestDragRef.current;
        if (!activeDrag || event.pointerId !== activeDrag.pointerId) return;
        event.preventDefault();
        pendingDragEventRef.current = event;
        if (pendingDragFrameRef.current !== null) return;
        pendingDragFrameRef.current = requestAnimationFrame(() => {
            pendingDragFrameRef.current = null;
            const pending = pendingDragEventRef.current;
            pendingDragEventRef.current = null;
            if (!pending) return;
            setDrag((current) => {
                if (!current || pending.pointerId !== current.pointerId) return current;
                const previewTarget = targetForPointer(pending);
                const renderTarget = dragRenderTargetFor(current.originTarget, previewTarget);
                const pointer = pointerForTarget(pending, renderTarget, current.currentPointer);
                const next = pointer
                    ? {...current, currentPointer: pointer, previewTarget}
                    : current;
                latestDragRef.current = next;
                return next;
            });
        });
    };

    const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
        if (finishMainBoardTouchGesture(event)) return;
        if (pan && event.pointerId === pan.pointerId) {
            event.preventDefault();
            flushMainGestureWork();
            releasePointerCapture(event);
            setPan(null);
            return;
        }
        const drag = latestDragRef.current;
        if (!drag || event.pointerId !== drag.pointerId) return;
        event.preventDefault();
        flushPendingDragFrame();
        releasePointerCapture(event);
        const completedTap = completedPieceTapForDrag(drag, event);
        const isDoubleTap =
            completedTap !== null &&
            lastPieceTapRef.current !== null &&
            isMatchingPieceDoubleTap(lastPieceTapRef.current, completedTap);
        if (completedTap) {
            lastPieceTapRef.current = completedTap;
        } else {
            lastPieceTapRef.current = null;
        }
        if (
            isDoubleTap &&
            drag.originTarget.kind !== 'subBoard' &&
            completedTap &&
            jumpPieceToNearestSubBoard(drag.originPiece, completedTap.point, drag.originPieceRect)
        ) {
            lastPieceTapRef.current = null;
            clearDrag();
            return;
        }
        const dropTarget = targetForPointer(event);
        const dropSpace = dragSpaceForTarget(dropTarget);
        const dropPointer = pointerForTarget(event, dropTarget, drag.currentPointer);
        const dragProjection = projectJigsawDrag({
            board: drag.board,
            connections: drag.connections,
            component: drag.component,
            anchor: drag.anchor,
            pointer: dropPointer ?? drag.currentPointer,
            pointerOffset: drag.pointerOffset,
            pieceOffsets: drag.pieceOffsets,
            space: dropSpace,
            subBoardId: dropTarget.kind === 'subBoard' ? dropTarget.id : undefined,
        });
        const draggedPositions = dragProjection.positions;
        const draggedPieces = dragProjection.draggedPieces;
        if (!draggedPositions.has(drag.anchor)) {
            clearDrag();
            return;
        }

        const snapSpace: ComponentPlacementSpace = dragProjection.snapSpace;
        const latest = editor.latest();
        const latestProjection = projectJigsawBoard(board, latest, {
            positionVersions,
            localPositions,
            activePieces: draggedPieces,
            activePositions: draggedPositions,
            activeRenderSpace: projectionRenderSpaceForTarget(dropTarget),
            activeSubBoardId: dropTarget.kind === 'subBoard' ? dropTarget.id : undefined,
        });
        const latestLayout = latestProjection.layout;
        const allPositions = snapPositionsForTarget(latestProjection, snapSpace, dropTarget);
        const latestSurfacePlacedPositions = projectedPositions(latestProjection.render.surface);
        const latestOuterPlacedPositions = projectedPositions(latestProjection.render.outerPlaced);
        const latestUnplacedPositions = projectedPositions(latestProjection.render.unplaced);
        const distanceBetween = snapDistanceForBoard(board, snapSpace);
        const snapDiagnostics: SnapDiagnostic[] = [];
        const effectiveSnapThreshold = snapThresholdForPointer(threshold, drag.pointerType);
        const candidates = snapCandidates({
            board,
            layout: latestLayout,
            draggedPieces,
            draggedPositions,
            allPositions,
            snapThreshold: effectiveSnapThreshold,
            distanceBetween,
            onDiagnostic: (diagnostic) => snapDiagnostics.push(diagnostic),
        });
        const newConnections = candidates.filter(
            (candidate) => latest.connections[candidate.key] === undefined,
        );
        logJigsawSnapDiagnostics({
            board,
            drag,
            layout: latestLayout,
            dropTarget,
            snapSpace,
            threshold: effectiveSnapThreshold,
            draggedPieces,
            draggedPositions,
            allPositions,
            renderedSurfacePlacedPositions: latestSurfacePlacedPositions,
            renderedOuterPlacedPositions: latestOuterPlacedPositions,
            renderedUnplacedPositions: latestUnplacedPositions,
            candidateCount: candidates.length,
            newConnections,
            diagnostics: snapDiagnostics,
        });
        const authorityPiece = dropAuthorityPiece({
            fallback: drag.anchor,
            draggedPositions,
            connections: newConnections,
        });
        const authorityPosition = draggedPositions.get(authorityPiece);
        if (!authorityPosition) {
            clearDrag();
            return;
        }
        const storedAnchorPosition = isSurfaceBoard
            ? dropTarget.kind === 'subBoard'
                ? subBoardPosition(dropTarget.id, authorityPosition)
                : dropSpace === 'surface'
                  ? surfacePosition(
                        isMobiusBoard
                            ? canonicalMobiusPoint(
                                  authorityPosition,
                                  surfaceSize,
                                  mobiusOrientation,
                              )
                            : canonicalTorusPoint(authorityPosition, surfaceSize),
                    )
                  : outerPosition(authorityPosition)
            : dropTarget.kind === 'subBoard'
              ? subBoardPosition(dropTarget.id, authorityPosition)
              : authorityPosition;
        const patches = [
            positionPatch(latest, authorityPiece, storedAnchorPosition),
            ...newConnections.map(connectionPatch),
        ];
        suppressLocalMoveAnimation();
        editor.dispatch(patches);
        emitPieceMoved(authorityPiece, authorityPosition, dropTarget);
        if (
            (drag.originTarget.kind === 'outer' || drag.originTarget.kind === 'plane') &&
            (dropSpace === 'surface' || dropSpace === 'subBoard')
        ) {
            updateLocalLayout((current) => removeLocalPositions(current, draggedPieces));
        }
        if (newConnections.length) {
            setSnapPulse({
                id: window.performance.now(),
                pieces: new Set(
                    newConnections.flatMap((connection) => [connection.from, connection.to]),
                ),
            });
        }
        clearDrag();
    };

    function startMainBoardTouchGesture(event: PointerEvent<HTMLDivElement>) {
        event.preventDefault();
        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            // Synthetic pointer events in tests do not always create capturable active pointers.
        }
        const currentGesture = mainBoardTouchGestureRef.current;
        const gesture =
            currentGesture ??
            ({
                pointers: new Map<number, Coord>(),
                startViewport: latestViewportRef.current,
                startTorusViewport: latestTorusViewportRef.current,
                mode:
                    isSurfaceBoard && eventTargetIsInTorusViewport(event.target)
                        ? 'surface'
                        : 'outer',
            } satisfies MainBoardTouchGesture);
        gesture.pointers.set(event.pointerId, viewportPointerPoint(event));
        mainBoardTouchGestureRef.current = gesture;
        resetMainBoardTouchGestureStart(gesture);
    }

    function updateMainBoardTouchGesture(event: PointerEvent<HTMLDivElement>) {
        const gesture = mainBoardTouchGestureRef.current;
        if (!gesture || !gesture.pointers.has(event.pointerId)) return false;
        event.preventDefault();
        gesture.pointers.set(event.pointerId, viewportPointerPoint(event));
        const points = Array.from(gesture.pointers.values());
        if (points.length >= 2 && gesture.startDistance && gesture.startMidpoint) {
            const [first, second] = points;
            const distance = distanceBetween(first, second);
            if (distance <= 0 || gesture.startDistance <= 0) return true;
            const midpoint = midpointBetween(first, second);
            const nextZoom = clamp(
                gesture.startViewport.zoom * (distance / gesture.startDistance),
                minZoom,
                maxViewportZoom,
            );
            const logicalMidpoint = {
                x:
                    (gesture.startMidpoint.x - gesture.startViewport.panX) /
                    gesture.startViewport.zoom,
                y:
                    (gesture.startMidpoint.y - gesture.startViewport.panY) /
                    gesture.startViewport.zoom,
            };
            const nextViewport = {
                zoom: nextZoom,
                panX: midpoint.x - logicalMidpoint.x * nextZoom,
                panY: midpoint.y - logicalMidpoint.y * nextZoom,
            };
            latestViewportRef.current = nextViewport;
            scheduleMainGestureWork(() => setViewport(nextViewport));
            return true;
        }

        const point = points[0];
        if (!point || !gesture.startPoint) return true;
        if (gesture.mode === 'surface') {
            const latestTorusViewport = latestTorusViewportRef.current;
            const nextTorusViewport = pannedSurfaceViewport(
                latestTorusViewport,
                gesture.startTorusViewport.panX -
                    latestTorusViewport.panX +
                    (point.x - gesture.startPoint.x) / gesture.startViewport.zoom,
                gesture.startTorusViewport.panY -
                    latestTorusViewport.panY +
                    (point.y - gesture.startPoint.y) / gesture.startViewport.zoom,
            );
            latestTorusViewportRef.current = nextTorusViewport;
            scheduleMainGestureWork(() => setTorusViewport(nextTorusViewport));
            return true;
        }
        const nextViewport = {
            ...gesture.startViewport,
            panX: gesture.startViewport.panX + point.x - gesture.startPoint.x,
            panY: gesture.startViewport.panY + point.y - gesture.startPoint.y,
        };
        latestViewportRef.current = nextViewport;
        scheduleMainGestureWork(() => setViewport(nextViewport));
        return true;
    }

    function finishMainBoardTouchGesture(event: PointerEvent<HTMLDivElement>) {
        const gesture = mainBoardTouchGestureRef.current;
        if (!gesture || !gesture.pointers.has(event.pointerId)) return false;
        event.preventDefault();
        flushMainGestureWork();
        gesture.pointers.delete(event.pointerId);
        try {
            releasePointerCapture(event);
        } catch {
            // Ignore release failures for uncaptured synthetic pointers.
        }
        if (gesture.pointers.size === 0) {
            mainBoardTouchGestureRef.current = null;
            return true;
        }
        resetMainBoardTouchGestureStart(gesture);
        return true;
    }

    function resetMainBoardTouchGestureStart(gesture: MainBoardTouchGesture) {
        const points = Array.from(gesture.pointers.values());
        gesture.startViewport = latestViewportRef.current;
        gesture.startTorusViewport = latestTorusViewportRef.current;
        if (points.length >= 2) {
            const [first, second] = points;
            gesture.startDistance = distanceBetween(first, second);
            gesture.startMidpoint = midpointBetween(first, second);
            gesture.startPoint = undefined;
            return;
        }
        gesture.startPoint = points[0];
        gesture.startDistance = undefined;
        gesture.startMidpoint = undefined;
    }

    function viewportPointerPoint(event: PointerEvent<HTMLDivElement>): Coord {
        const rect = event.currentTarget.getBoundingClientRect();
        return {
            x: event.clientX - rect.left,
            y: event.clientY - rect.top,
        };
    }

    function completedPieceTapForDrag(
        dragState: DragState,
        event: PointerEvent<HTMLDivElement>,
    ): CompletedPieceTap | null {
        if (dragState.originTarget.kind === 'subBoard') return null;
        const point = {x: event.clientX, y: event.clientY};
        if (
            distanceBetween(dragState.startClient, point) >
            tapMoveToleranceForPointer(dragState.pointerType)
        )
            return null;
        const now = window.performance.now();
        if (now - dragState.startTime > tapMaxDurationMs) return null;
        return {
            piece: dragState.originPiece,
            pointerType: dragState.pointerType,
            point,
            time: now,
        };
    }

    function isMatchingPieceDoubleTap(previous: CompletedPieceTap, next: CompletedPieceTap) {
        return (
            previous.piece === next.piece &&
            previous.pointerType === next.pointerType &&
            next.time - previous.time <= doubleTapMaxDelayForPointer(next.pointerType) &&
            distanceBetween(previous.point, next.point) <=
                doubleTapDistanceToleranceForPointer(next.pointerType)
        );
    }

    const cancelDrag = (event: PointerEvent<HTMLDivElement>) => {
        if (finishMainBoardTouchGesture(event)) return;
        flushPendingDragFrame();
        releasePointerCapture(event);
        clearDrag();
        setPan(null);
        lastPieceTapRef.current = null;
    };

    function flushPendingDragFrame() {
        pendingDragEventRef.current = null;
        if (pendingDragFrameRef.current === null) return;
        cancelAnimationFrame(pendingDragFrameRef.current);
        pendingDragFrameRef.current = null;
    }

    function clearDrag() {
        latestDragRef.current = null;
        setDrag(null);
    }

    function scheduleMainGestureWork(work: () => void) {
        pendingMainGestureWorkRef.current = work;
        if (pendingMainGestureFrameRef.current !== null) return;
        pendingMainGestureFrameRef.current = requestAnimationFrame(() => {
            pendingMainGestureFrameRef.current = null;
            const pending = pendingMainGestureWorkRef.current;
            pendingMainGestureWorkRef.current = null;
            pending?.();
        });
    }

    function flushMainGestureWork() {
        if (pendingMainGestureFrameRef.current !== null) {
            cancelAnimationFrame(pendingMainGestureFrameRef.current);
            pendingMainGestureFrameRef.current = null;
        }
        const pending = pendingMainGestureWorkRef.current;
        pendingMainGestureWorkRef.current = null;
        pending?.();
    }

    const applyClue = () => {
        if (readOnly) return;
        const result = jigsawCluePatch({
            board,
            state: editor.latest(),
            localPositions,
            positionVersions,
        });
        if (!result) return;
        editor.dispatch(result.patches);
        if (result.movedPieces.size > 0) {
            updateLocalLayout((current) => removeLocalPositions(current, result.movedPieces));
        }
        if (result.snappedPieces.size > 0) {
            setSnapPulse({
                id: window.performance.now(),
                pieces: result.snappedPieces,
            });
        }
    };

    function jumpPieceToNearestSubBoard(
        piece: number,
        sourceClientPoint: Coord,
        originPieceRect: JigsawScreenRect | null,
    ) {
        if (readOnly) return false;
        const target = nearestSubBoardJumpTarget(sourceClientPoint);
        if (!target) return false;

        const latest = editor.latest();
        const latestProjection = projectJigsawBoard(board, latest, {
            positionVersions,
            localPositions,
        });
        const projected = latestProjection.render.all.get(piece);
        if (!projected || projected.space === 'subBoard') return false;

        const latestLayout = latestProjection.layout;
        const componentIndex = latestLayout.pieceToComponent.get(piece);
        const component =
            componentIndex === undefined
                ? [piece]
                : (latestLayout.components[componentIndex] ?? [piece]);
        let authorityPiece =
            componentIndex === undefined
                ? piece
                : (latestLayout.anchors.get(componentIndex) ?? piece);
        let authorityPosition = latestProjection.render.all.get(authorityPiece)?.position;
        if (!authorityPosition) {
            authorityPiece = piece;
            authorityPosition = projected.position;
        }

        const componentPositions = positionsForComponent(
            board,
            component,
            authorityPiece,
            authorityPosition,
            latestLayout.connections,
        );
        if (!componentPositions.has(piece) || !componentPositions.has(authorityPiece)) return false;

        const pieceOffsets = new Map<number, Coord>();
        for (const [componentPiece, position] of componentPositions) {
            pieceOffsets.set(componentPiece, subtract(position, authorityPosition));
        }

        const preferredPosition = preferredSubBoardAuthorityPosition(
            target,
            componentPositions,
            authorityPiece,
        );
        if (!preferredPosition) return false;

        const occupiedPositions = projectedPositions(
            latestProjection.render.subBoards.get(target.id) ?? new Map(),
        );
        const placement = findNonOverlappingComponentPlacement({
            board,
            movingPieces: Array.from(componentPositions.keys()),
            authorityPiece,
            pieceOffsets,
            occupiedPositions,
            preferredPosition,
        });
        if (!placement) return false;

        const targetPositions = new Map<number, Coord>();
        for (const [componentPiece, offset] of pieceOffsets) {
            targetPositions.set(componentPiece, add(placement, offset));
        }
        queueJumpPieceFlights({
            component,
            originPiece: piece,
            originPieceRect,
            target,
            targetPositions,
        });
        suppressLocalMoveAnimation();
        editor.dispatch(
            positionPatch(latest, authorityPiece, subBoardPosition(target.id, placement)),
        );
        emitPieceMoved(authorityPiece, placement, {kind: 'subBoard', id: target.id});
        updateLocalLayout((current) =>
            removeLocalPositions(current, new Set(componentPositions.keys())),
        );
        return true;
    }

    function nearestSubBoardJumpTarget(point: Coord): JigsawSubBoardJumpTarget | null {
        const openTarget = nearestOpenSubBoardJumpTarget(point);
        if (openTarget) return openTarget;
        if (subBoardLocalState.openIds.some((id) => subBoardIds.has(id))) return null;
        return nearestCollapsedSubBoardJumpTarget(point);
    }

    function nearestOpenSubBoardJumpTarget(point: Coord): JigsawSubBoardJumpTarget | null {
        let nearest: (JigsawSubBoardJumpTarget & {distance: number}) | null = null;
        for (const id of subBoardLocalState.openIds) {
            if (!subBoardIds.has(id)) continue;
            const rect = screenRectForElement(subBoardSurfaceRefs.current.get(id));
            if (!rect) continue;
            const distanceToRect = distanceFromPointToRect(point, rect);
            if (!nearest || distanceToRect <= nearest.distance) {
                nearest = {kind: 'open', id, rect, distance: distanceToRect};
            }
        }
        return nearest ? {kind: nearest.kind, id: nearest.id, rect: nearest.rect} : null;
    }

    function nearestCollapsedSubBoardJumpTarget(point: Coord): JigsawSubBoardJumpTarget | null {
        const openIds = new Set(subBoardLocalState.openIds);
        let nearest: (JigsawSubBoardJumpTarget & {distance: number}) | null = null;
        for (const [id] of sortedSubBoards) {
            if (openIds.has(id) || !subBoardIds.has(id)) continue;
            const rect = screenRectForElement(subBoardPillRefs.current.get(id));
            if (!rect) continue;
            const distanceToRect = distanceFromPointToRect(point, rect);
            if (!nearest || distanceToRect <= nearest.distance) {
                nearest = {kind: 'collapsed', id, rect, distance: distanceToRect};
            }
        }
        return nearest ? {kind: nearest.kind, id: nearest.id, rect: nearest.rect} : null;
    }

    function preferredSubBoardAuthorityPosition(
        target: JigsawSubBoardJumpTarget,
        componentPositions: Map<number, Coord>,
        authorityPiece: number,
    ): Coord | null {
        const authorityPosition = componentPositions.get(authorityPiece);
        if (!authorityPosition) return null;
        const visibleSize =
            target.kind === 'open'
                ? {width: target.rect.width, height: target.rect.height}
                : subBoardDimensionsFor(subBoardLocalState, target.id);
        if (visibleSize.width <= 0 || visibleSize.height <= 0) return null;
        const subViewport = subBoardViewportFor(subBoardLocalState, target.id);
        const visibleCenter = {
            x: (visibleSize.width / 2 - subViewport.panX) / subViewport.zoom,
            y: (visibleSize.height / 2 - subViewport.panY) / subViewport.zoom,
        };
        const bounds = componentBoundsForPositions(componentPositions);
        if (!bounds) return positionPoint(visibleCenter);
        const componentCenter = {
            x: (bounds.left + bounds.right) / 2,
            y: (bounds.top + bounds.bottom) / 2,
        };
        return subtract(visibleCenter, subtract(componentCenter, authorityPosition));
    }

    function queueJumpPieceFlights({
        component,
        originPiece,
        originPieceRect,
        target,
        targetPositions,
    }: {
        component: number[];
        originPiece: number;
        originPieceRect: JigsawScreenRect | null;
        target: JigsawSubBoardJumpTarget;
        targetPositions: Map<number, Coord>;
    }) {
        const viewportRect = screenRectForElement(viewportRef.current);
        if (!viewportRect) return;
        const sourceRects = sourceScreenRectsForComponent(component, originPiece, originPieceRect);
        const flights: JigsawPieceJumpFlight[] = [];

        for (const componentPiece of component) {
            const sourceRect = sourceRects.get(componentPiece);
            if (!sourceRect) continue;
            const destinationRect =
                target.kind === 'open'
                    ? openSubBoardPieceScreenRect(
                          target.id,
                          componentPiece,
                          targetPositions.get(componentPiece),
                      )
                    : pillJumpDestinationRect(target.rect, sourceRect);
            if (!destinationRect) continue;

            const source = rectRelativeTo(sourceRect, viewportRect);
            const destination = rectRelativeTo(destinationRect, viewportRect);
            const sourceCenter = rectCenter(source);
            const destinationCenter = rectCenter(destination);
            const piece = board.pieces[componentPiece];
            if (!piece) continue;

            flights.push({
                id: ++jumpFlightIdRef.current,
                piece: componentPiece,
                targetKind: target.kind === 'open' ? 'subBoard' : 'pill',
                left: destination.left,
                top: destination.top,
                width: destination.width,
                height: destination.height,
                deltaX: sourceCenter.x - destinationCenter.x,
                deltaY: sourceCenter.y - destinationCenter.y,
                startScaleX: safeScale(source.width, destination.width),
                startScaleY: safeScale(source.height, destination.height),
                endScale: target.kind === 'open' ? 1 : jumpPiecePillEndScale,
                endOpacity: 0,
                renderScale: safeScale(destination.width, piece.bounds.width),
            });
        }

        if (flights.length) {
            setJumpFlights((current) => [...current, ...flights]);
        }
    }

    function sourceScreenRectsForComponent(
        component: number[],
        originPiece: number,
        originPieceRect: JigsawScreenRect | null,
    ) {
        const rects = new Map<number, JigsawScreenRect>();
        for (const componentPiece of component) {
            const rect =
                componentPiece === originPiece && originPieceRect
                    ? originPieceRect
                    : screenRectForElement(pieceRefs.current.get(componentPiece));
            if (rect) rects.set(componentPiece, rect);
        }
        return rects;
    }

    function openSubBoardPieceScreenRect(
        id: string,
        piece: number,
        position: Coord | undefined,
    ): JigsawScreenRect | null {
        if (!position) return null;
        const surfaceRect = screenRectForElement(subBoardSurfaceRefs.current.get(id));
        const pieceArtifact = board.pieces[piece];
        if (!surfaceRect || !pieceArtifact) return null;
        const subViewport = subBoardViewportFor(subBoardLocalState, id);
        const pieceRect = rectForPiece(board, piece, position);
        return {
            left: surfaceRect.left + subViewport.panX + pieceRect.left * subViewport.zoom,
            top: surfaceRect.top + subViewport.panY + pieceRect.top * subViewport.zoom,
            width: pieceArtifact.bounds.width * subViewport.zoom,
            height: pieceArtifact.bounds.height * subViewport.zoom,
        };
    }

    function pillJumpDestinationRect(
        pillRect: JigsawScreenRect,
        sourceRect: JigsawScreenRect,
    ): JigsawScreenRect {
        const pillCenter = rectCenter(pillRect);
        return {
            left: pillCenter.x - sourceRect.width / 2,
            top: pillCenter.y - sourceRect.height / 2,
            width: sourceRect.width,
            height: sourceRect.height,
        };
    }

    function componentBoundsForPositions(positions: Map<number, Coord>) {
        let left = Infinity;
        let top = Infinity;
        let right = -Infinity;
        let bottom = -Infinity;
        for (const [piece, position] of positions) {
            const rect = rectForPiece(board, piece, position);
            left = Math.min(left, rect.left);
            top = Math.min(top, rect.top);
            right = Math.max(right, rect.right);
            bottom = Math.max(bottom, rect.bottom);
        }
        return Number.isFinite(left) &&
            Number.isFinite(top) &&
            Number.isFinite(right) &&
            Number.isFinite(bottom)
            ? {left, top, right, bottom}
            : null;
    }

    function distanceFromPointToRect(point: Coord, rect: JigsawScreenRect) {
        const right = rect.left + rect.width;
        const bottom = rect.top + rect.height;
        const dx =
            point.x < rect.left ? rect.left - point.x : point.x > right ? point.x - right : 0;
        const dy =
            point.y < rect.top ? rect.top - point.y : point.y > bottom ? point.y - bottom : 0;
        return Math.hypot(dx, dy);
    }

    function jigsawPieceElementForEvent(event: PointerEvent<Element>): HTMLElement | null {
        const target = event.target instanceof Element ? event.target : event.currentTarget;
        const pieceElement = target.closest('.jigsawPiece');
        return pieceElement instanceof HTMLElement ? pieceElement : null;
    }

    function screenRectForElement(element: Element | null | undefined): JigsawScreenRect | null {
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        return {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
        };
    }

    function rectRelativeTo(rect: JigsawScreenRect, origin: JigsawScreenRect): JigsawScreenRect {
        return {
            left: rect.left - origin.left,
            top: rect.top - origin.top,
            width: rect.width,
            height: rect.height,
        };
    }

    function rectCenter(rect: JigsawScreenRect): Coord {
        return {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
        };
    }

    function safeScale(numerator: number, denominator: number) {
        return denominator > 0 ? numerator / denominator : 1;
    }

    const recenterFromMinimap = (point: Coord) => {
        setViewport((current) => ({
            ...current,
            panX: viewportSize.width / 2 - point.x * current.zoom,
            panY: viewportSize.height / 2 - point.y * current.zoom,
        }));
    };

    function updateSubBoardLocalState(
        updater: (current: JigsawSubBoardLocalState) => JigsawSubBoardLocalState,
    ) {
        onSubBoardLocalStateChange(updater(subBoardLocalState));
    }

    function openSubBoard(id: string) {
        updateSubBoardLocalState((current) => {
            const withoutId = current.openIds.filter((openId) => openId !== id);
            const viewports = current.viewports ?? {};
            const dimensions = current.dimensions ?? {};
            const frames = current.frames ?? {};
            const nextDimensions = dimensions[id] ?? defaultSubBoardDimensions();
            return {
                ...current,
                openIds: [...withoutId, id].slice(-maxOpenSubBoards),
                viewports: {
                    ...viewports,
                    [id]: viewports[id] ?? defaultSubBoardViewport(),
                },
                dimensions: {
                    ...dimensions,
                    [id]: nextDimensions,
                },
                frames: {
                    ...frames,
                    [id]:
                        frames[id] ??
                        defaultSubBoardFrame(
                            current,
                            id,
                            sortedSubBoards,
                            viewportSize,
                            nextDimensions,
                        ),
                },
            };
        });
    }

    function closeSubBoard(id: string) {
        updateSubBoardLocalState((current) => ({
            ...current,
            openIds: current.openIds.filter((openId) => openId !== id),
        }));
    }

    function setSubBoardDimensions(id: string, dimensions: JigsawSubBoardDimensions) {
        updateSubBoardLocalState((current) => ({
            ...current,
            dimensions: {
                ...(current.dimensions ?? {}),
                [id]: clampSubBoardDimensions(dimensions),
            },
        }));
    }

    function setSubBoardFrame(id: string, frame: JigsawSubBoardFrame) {
        updateSubBoardLocalState((current) => ({
            ...current,
            frames: {
                ...(current.frames ?? {}),
                [id]: clampRawSubBoardFrame(frame),
            },
        }));
    }

    function setSubBoardDimensionsAndFrame(
        id: string,
        dimensions: JigsawSubBoardDimensions,
        frame: JigsawSubBoardFrame,
    ) {
        updateSubBoardLocalState((current) => ({
            ...current,
            dimensions: {
                ...(current.dimensions ?? {}),
                [id]: clampSubBoardDimensions(dimensions),
            },
            frames: {
                ...(current.frames ?? {}),
                [id]: clampRawSubBoardFrame(frame),
            },
        }));
    }

    function bringOpenSubBoardToFront(id: string) {
        updateSubBoardLocalState((current) => {
            if (!current.openIds.includes(id)) return current;
            return {
                ...current,
                openIds: [...current.openIds.filter((openId) => openId !== id), id],
            };
        });
    }

    function updateSubBoardViewport(
        id: string,
        updater: (current: JigsawSubBoardViewport) => JigsawSubBoardViewport,
    ) {
        updateSubBoardLocalState((current) => {
            const viewports = current.viewports ?? {};
            return {
                ...current,
                viewports: {
                    ...viewports,
                    [id]: clampSubBoardViewport(updater(subBoardViewportFor(current, id))),
                },
            };
        });
    }

    function createSubBoard() {
        if (readOnly) return;
        const latest = editor.latest();
        const existing = sortedSubBoardEntries(latest);
        const id = `sub-${randomId()}`;
        editor.dispatch(
            addSubBoardPatch(latest, id, {
                name: `Board ${existing.length + 1}`,
                createdAt: new Date().toISOString(),
            }),
        );
        openSubBoard(id);
    }

    function renameSubBoard(id: string, name: string) {
        if (readOnly) return;
        const latest = editor.latest();
        if (!subBoardsForState(latest)[id]) return;
        editor.dispatch(renameSubBoardPatch(id, name));
    }

    function deleteSubBoard(id: string) {
        if (readOnly) return;
        const latest = editor.latest();
        if (!subBoardsForState(latest)[id]) return;
        editor.dispatch(deleteSubBoardPatch(id));
        closeSubBoard(id);
    }

    const renderPiece = ({
        index,
        position,
        placed,
        layer,
        keyPrefix,
        copyKey,
        copyPrimary = true,
        elementRef = pieceElementRefs[index],
        sourceBand,
        mobiusSurface,
        mobiusCopy,
        renderScale = 1,
    }: {
        index: number;
        position: Coord;
        placed: boolean;
        layer: 'outer' | 'torus' | 'panel';
        keyPrefix: string;
        copyKey?: string;
        copyPrimary?: boolean;
        elementRef?: (element: HTMLButtonElement | null) => void;
        sourceBand?: SourceBand;
        mobiusSurface?: MobiusSurfaceSource;
        mobiusCopy?: MobiusPieceCopy;
        renderScale?: number;
    }) => {
        const piece = board.pieces[index];
        if (!piece) return null;
        const canvasPosition =
            layer === 'outer'
                ? imageToCanvas(position, boardGeometry.imageOffset)
                : positionPoint(position);
        const componentIndex = layout.pieceToComponent.get(index);
        const component =
            componentIndex === undefined ? [index] : (layout.components[componentIndex] ?? [index]);
        const anchor =
            componentIndex === undefined ? undefined : layout.anchors.get(componentIndex);
        const active = renderedActiveComponent.has(index);
        const snapped = snapPulse?.pieces.has(index) ?? false;
        const renderRect = rectForPiece(board, index, canvasPosition);
        return (
            <JigsawPieceView
                key={`${keyPrefix}-${index}${copyKey ? `-${copyKey}` : ''}`}
                elementRef={elementRef}
                piece={index}
                copyKey={copyKey}
                copyPrimary={copyPrimary}
                left={renderRect.left}
                top={renderRect.top}
                width={piece.bounds.width}
                height={piece.bounds.height}
                zIndex={pieceZIndex({
                    piece: index,
                    component,
                    anchor,
                    placed,
                    active,
                })}
                placed={placed}
                active={active}
                snapped={snapped}
                snapPulseId={snapPulse?.id}
                readOnly={readOnly}
                atlas={imageAtlas}
                backgroundColor={pieceBackgroundColor}
                pieceCenterX={piece.center.x}
                pieceCenterY={piece.center.y}
                bounds={piece.bounds}
                mask={piece.mask}
                borderPath={componentBorderPaths?.get(index)}
                sourceBand={sourceBand}
                mobiusSurface={mobiusSurface}
                mobiusCopy={mobiusCopy}
                renderScale={renderScale}
                onPointerDown={handlePiecePointerDown}
            />
        );
    };

    const renderJumpFlight = (flight: JigsawPieceJumpFlight) => {
        const piece = board.pieces[flight.piece];
        if (!piece) return null;
        return (
            <JigsawPieceView
                key={`jump-${flight.id}`}
                piece={flight.piece}
                copyPrimary={false}
                left={flight.left}
                top={flight.top}
                width={flight.width}
                height={flight.height}
                zIndex={9000}
                placed={true}
                active={false}
                snapped={false}
                readOnly={true}
                atlas={imageAtlas}
                backgroundColor={pieceBackgroundColor}
                pieceCenterX={piece.center.x}
                pieceCenterY={piece.center.y}
                bounds={piece.bounds}
                mask={piece.mask}
                borderPath={componentBorderPaths?.get(flight.piece)}
                renderScale={flight.renderScale}
                jumpFlight={flight}
                onPointerDown={() => {}}
            />
        );
    };

    return (
        <div
            ref={viewportRef}
            className={viewportClassName}
            data-testid="jigsaw-viewport"
            data-atlas-ready={imageAtlas ? 'true' : 'false'}
            data-piece-count={board.pieceCount}
            style={
                {
                    '--jigsaw-outer-grid-x': `${viewport.panX}px`,
                    '--jigsaw-outer-grid-y': `${viewport.panY}px`,
                } as CSSProperties
            }
            onPointerDown={startPan}
            onPointerMove={updateDrag}
            onPointerUp={finishDrag}
            onPointerCancel={cancelDrag}
        >
            <div
                className="jigsawViewportControls"
                aria-label="Jigsaw view controls"
                style={{
                    left: `${viewportControlsRect.x}px`,
                    top: `${viewportControlsRect.y}px`,
                    right: 'auto',
                }}
            >
                <button
                    type="button"
                    className="jigsawViewportIconButton jigsawSubBoardFloatingCreate"
                    disabled={readOnly}
                    aria-label="New sub-board"
                    onPointerDown={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                    }}
                    onClick={(event) => {
                        event.stopPropagation();
                        createSubBoard();
                    }}
                >
                    <JigsawPlusIcon />
                </button>
                <button
                    type="button"
                    className="jigsawViewportIconButton jigsawBackgroundToggle"
                    aria-label={boardBackgroundToggleLabel}
                    aria-pressed={boardBackgroundMode === 'dark'}
                    onPointerDown={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                    }}
                    onClick={(event) => {
                        event.stopPropagation();
                        onBoardBackgroundModeChange?.(nextBoardBackgroundMode);
                    }}
                >
                    <JigsawBoardBackgroundIcon mode={boardBackgroundMode} />
                </button>
            </div>
            <div
                className="jigsawCanvas"
                data-testid="jigsaw-canvas"
                style={{
                    width: boardGeometry.boardSpace.width,
                    height: boardGeometry.boardSpace.height,
                    transform: `translate(${viewport.panX}px, ${viewport.panY}px) scale(${viewport.zoom})`,
                }}
            >
                {isSurfaceBoard ? (
                    <>
                        <div
                            className={`jigsawTorusViewport ${isMobiusBoard ? 'jigsawMobiusViewport' : ''}`}
                            data-testid={
                                isMobiusBoard ? 'jigsaw-mobius-viewport' : 'jigsaw-torus-viewport'
                            }
                            style={
                                {
                                    left: boardGeometry.imageOffset.x,
                                    top: boardGeometry.imageOffset.y,
                                    width: surfaceSize.width,
                                    height: surfaceSize.height,
                                    '--jigsaw-surface-grid-x': `${torusViewport.panX}px`,
                                    '--jigsaw-surface-grid-y': `${torusViewport.panY}px`,
                                } as CSSProperties
                            }
                        >
                            <div
                                className={`jigsawTorusCanvas ${isMobiusBoard ? 'jigsawMobiusCanvas' : ''}`}
                                data-testid={
                                    isMobiusBoard ? 'jigsaw-mobius-canvas' : 'jigsaw-torus-canvas'
                                }
                                style={{
                                    width: surfaceSize.width,
                                    height: surfaceSize.height,
                                }}
                            >
                                {showPreviewImage && sourceImage && isTorusBoard
                                    ? torusImageTiles(torusViewport, surfaceSize).map((offset) => (
                                          <SolvedImageCanvas
                                              key={`${offset.x}:${offset.y}`}
                                              source={sourceImage}
                                              offset={offset}
                                          />
                                      ))
                                    : null}
                                {showPreviewImage && sourceImage && isMobiusBoard
                                    ? mobiusImageTiles(
                                          torusViewport,
                                          surfaceSize,
                                          mobiusOrientation,
                                      ).map((tile) => (
                                          <SolvedImageCanvas
                                              key={tile.key}
                                              source={sourceImage}
                                              offset={tile.position}
                                              size={surfaceSize}
                                              mobiusSurface={{
                                                  surfaceSize,
                                                  period: tile.period,
                                                  orientation: mobiusOrientation,
                                              }}
                                              mirrorX={!isHorizontalMobius && tile.back}
                                              mirrorY={isHorizontalMobius && tile.back}
                                          />
                                      ))
                                    : null}
                                {board.pieces.flatMap((_piece, index) => {
                                    const position = projectedLayerPosition(
                                        index,
                                        baseSurfacePlacedPositions,
                                        activeSurfacePlacedPositions,
                                        renderedActiveComponent,
                                    );
                                    if (!position) return [];
                                    if (isMobiusBoard) {
                                        const copies = mobiusPieceCopiesForRender({
                                            board,
                                            piece: index,
                                            position,
                                            pan: torusPanCoord(torusViewport),
                                            surfaceSize,
                                        });
                                        return copies.map((copy) =>
                                            renderPiece({
                                                index,
                                                position: copy.position,
                                                placed: layout.positions.has(index),
                                                layer: 'torus',
                                                keyPrefix: 'mobius',
                                                copyKey: copy.key,
                                                copyPrimary: copy.primary,
                                                elementRef: copy.primary
                                                    ? pieceElementRefs[index]
                                                    : undefined,
                                                mobiusCopy: copy,
                                            }),
                                        );
                                    }
                                    return torusPieceCopies({
                                        board,
                                        piece: index,
                                        position,
                                        pan: torusPanCoord(torusViewport),
                                    }).map((copy) =>
                                        renderPiece({
                                            index,
                                            position: copy.position,
                                            placed: layout.positions.has(index),
                                            layer: 'torus',
                                            keyPrefix: 'torus',
                                            copyKey: copy.key,
                                            copyPrimary: copy.primary,
                                            elementRef: copy.primary
                                                ? pieceElementRefs[index]
                                                : undefined,
                                        }),
                                    );
                                })}
                            </div>
                        </div>
                        {board.pieces.map((_piece, index) => {
                            const position = projectedLayerPosition(
                                index,
                                baseOuterPlacedPositions,
                                activeOuterPlacedPositions,
                                renderedActiveComponent,
                            );
                            if (!position) return null;
                            return renderPiece({
                                index,
                                position,
                                placed: true,
                                layer: 'outer',
                                keyPrefix: 'outer-placed',
                            });
                        })}
                        {board.pieces.map((_piece, index) => {
                            const position = projectedLayerPosition(
                                index,
                                baseUnplacedPositions,
                                activeUnplacedPositions,
                                renderedActiveComponent,
                            );
                            if (!position) return null;
                            return renderPiece({
                                index,
                                position,
                                placed: false,
                                layer: 'outer',
                                keyPrefix: 'outer',
                            });
                        })}
                    </>
                ) : (
                    <>
                        {showPreviewImage && sourceImage ? (
                            <SolvedImageCanvas
                                source={sourceImage}
                                offset={boardGeometry.imageOffset}
                            />
                        ) : null}
                        {board.pieces.map((_piece, index) => {
                            const position = projectedLayerPosition(
                                index,
                                renderedMainBoardPositions,
                                renderedActiveMainBoardPositions,
                                renderedActiveComponent,
                            );
                            if (!position) return null;
                            return renderPiece({
                                index,
                                position,
                                placed: layout.positions.has(index),
                                layer: 'outer',
                                keyPrefix: 'plane',
                            });
                        })}
                    </>
                )}
            </div>
            <JigsawSubBoardDock
                subBoards={sortedSubBoards}
                renderedSubBoards={renderedSubBoardPositions}
                localState={subBoardLocalState}
                viewportSize={viewportSize}
                readOnly={readOnly}
                renderPiece={(projected) =>
                    renderPiece({
                        index: projected.piece,
                        position: projected.position,
                        placed: projected.space !== 'unplaced',
                        layer: 'panel',
                        keyPrefix: `sub-board-${projected.subBoardId ?? 'unknown'}`,
                    })
                }
                setSurfaceElement={setSubBoardSurfaceElement}
                setPillElement={setSubBoardPillElement}
                openSubBoard={openSubBoard}
                closeSubBoard={closeSubBoard}
                renameSubBoard={renameSubBoard}
                deleteSubBoard={deleteSubBoard}
                setDimensionsAndFrame={setSubBoardDimensionsAndFrame}
                setFrame={setSubBoardFrame}
                bringToFront={bringOpenSubBoardToFront}
                updateViewport={updateSubBoardViewport}
            />
            {jumpFlights.map(renderJumpFlight)}
            <JigsawMinimap
                board={board}
                boardSpace={boardGeometry.boardSpace}
                imageOffset={boardGeometry.imageOffset}
                imageSize={surfaceSize}
                renderedPositions={minimapPositions}
                activePositions={activeMinimapPositions}
                placedPieces={basePlacedPieces}
                activePlacedPieces={activePlacedPieces}
                viewport={viewport}
                viewportSize={viewportSize}
                torus={
                    isSurfaceBoard
                        ? {
                              panX: torusViewport.panX,
                              panY: torusViewport.panY,
                              imageSize: surfaceSize,
                              mobius: isMobiusBoard,
                              mobiusOrientation,
                          }
                        : undefined
                }
                dragging={draggingMinimap}
                setDragging={setDraggingMinimap}
                recenter={recenterFromMinimap}
                style={{
                    left: `${minimapRect.x}px`,
                    top: `${minimapRect.y}px`,
                    right: 'auto',
                    bottom: 'auto',
                }}
            />
            {overlay?.({
                boardToViewport,
                subBoardToViewport,
                viewportSize,
            })}
            <JigsawCompletionCelebrationLayer completed={completed} />
        </div>
    );

    function emitPieceMoved(piece: number, point: Coord, target: PlacementTarget) {
        if (!onPieceMoved) return;
        const viewportPoint =
            target.kind === 'subBoard'
                ? subBoardToViewport(target.id, point)
                : target.kind === 'surface'
                  ? surfaceToViewport(point)
                  : boardToViewport(point);
        if (!viewportPoint) return;
        onPieceMoved({
            piece,
            boardX: point.x,
            boardY: point.y,
            viewportX: viewportPoint.x,
            viewportY: viewportPoint.y,
            ...(target.kind === 'subBoard' ? {subBoardId: target.id} : {}),
        });
    }

    function boardToViewport(point: Coord): Coord {
        return {
            x: (point.x + boardGeometry.imageOffset.x) * viewport.zoom + viewport.panX,
            y: (point.y + boardGeometry.imageOffset.y) * viewport.zoom + viewport.panY,
        };
    }

    function surfaceToViewport(point: Coord): Coord {
        const surfacePoint = isMobiusBoard
            ? mobiusSurfaceViewportPoint(point)
            : canonicalTorusPoint(add(point, torusPanCoord(torusViewport)), surfaceSize);
        return {
            x: (surfacePoint.x + boardGeometry.imageOffset.x) * viewport.zoom + viewport.panX,
            y: (surfacePoint.y + boardGeometry.imageOffset.y) * viewport.zoom + viewport.panY,
        };
    }

    function mobiusSurfaceViewportPoint(point: Coord): Coord {
        if (mobiusOrientation === 'horizontal') {
            const fullWidth = surfaceSize.width * 2;
            const rawX = point.x + torusViewport.panX;
            const baseCycle = Math.floor(rawX / fullWidth);
            return {
                x: rawX - baseCycle * fullWidth,
                y: point.y,
            };
        }
        const fullHeight = surfaceSize.height * 2;
        const rawY = point.y + torusViewport.panY;
        const baseCycle = Math.floor(rawY / fullHeight);
        return {
            x: point.x,
            y: rawY - baseCycle * fullHeight,
        };
    }

    function subBoardToViewport(subBoardId: string, point: Coord): Coord | null {
        const viewportElement = viewportRef.current;
        if (!viewportElement) return null;
        const viewportRect = viewportElement.getBoundingClientRect();
        if (viewportRect.width <= 0 || viewportRect.height <= 0) return null;

        const surfaceElement = subBoardSurfaceRefs.current.get(subBoardId);
        if (surfaceElement) {
            const surfaceRect = surfaceElement.getBoundingClientRect();
            if (surfaceRect.width <= 0 || surfaceRect.height <= 0) return null;
            const subViewport = subBoardViewportFor(subBoardLocalState, subBoardId);
            return {
                x:
                    surfaceRect.left -
                    viewportRect.left +
                    subViewport.panX +
                    point.x * subViewport.zoom,
                y:
                    surfaceRect.top -
                    viewportRect.top +
                    subViewport.panY +
                    point.y * subViewport.zoom,
            };
        }

        const pillElement = subBoardPillRefs.current.get(subBoardId);
        if (!pillElement) return null;
        const pillRect = pillElement.getBoundingClientRect();
        if (pillRect.width <= 0 || pillRect.height <= 0) return null;
        return {
            x: pillRect.left - viewportRect.left + pillRect.width / 2,
            y: pillRect.top - viewportRect.top + pillRect.height / 2,
        };
    }

    function pointerToBoard(event: PointerEvent<Element>): Coord | null {
        const viewportElement = viewportRef.current;
        if (!viewportElement) return null;
        const rect = viewportElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        return canvasToImage(
            screenToCanvas(event.clientX, event.clientY, rect, viewport),
            boardGeometry.imageOffset,
        );
    }

    function pointerToTorusLocal(event: PointerEvent<Element>): Coord | null {
        const viewportElement = viewportRef.current;
        if (!viewportElement) return null;
        const rect = viewportElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        return subtract(
            screenToCanvas(event.clientX, event.clientY, rect, viewport),
            boardGeometry.imageOffset,
        );
    }

    function pointerToTorusImage(event: PointerEvent<Element>, reference?: Coord): Coord | null {
        const local = pointerToTorusLocal(event);
        if (!local) return null;
        if (isMobiusBoard) {
            const canonical = pairedMobiusLogicalDropPosition(
                local,
                torusPanCoord(torusViewport),
                surfaceSize,
                mobiusOrientation,
            );
            return reference
                ? nearestEquivalentPairedMobiusPoint(
                      canonical,
                      reference,
                      surfaceSize,
                      mobiusOrientation,
                  )
                : canonical;
        }
        const raw = subtract(local, torusPanCoord(torusViewport));
        const canonical = canonicalTorusPoint(raw, surfaceSize);
        return reference ? nearestEquivalentPoint(canonical, reference, surfaceSize) : canonical;
    }

    function torusPointerIsInside(event: PointerEvent<Element>) {
        if (!isSurfaceBoard) return false;
        const local = pointerToTorusLocal(event);
        return local ? isInsideTorusViewport(local, surfaceSize) : false;
    }

    function pointerToSubBoard(event: PointerEvent<Element>, id: string): Coord | null {
        const element = subBoardSurfaceRefs.current.get(id);
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        const subViewport = subBoardViewportFor(subBoardLocalState, id);
        return {
            x: (event.clientX - rect.left - subViewport.panX) / subViewport.zoom,
            y: (event.clientY - rect.top - subViewport.panY) / subViewport.zoom,
        };
    }

    function subBoardIdForEventTarget(target: EventTarget | null): string | null {
        if (!(target instanceof Node)) return null;
        for (const id of [...subBoardLocalState.openIds].reverse()) {
            const element = subBoardSurfaceRefs.current.get(id);
            if (element?.contains(target)) return id;
        }
        return null;
    }

    function zoomSubBoardAt(id: string, event: WheelEvent) {
        const element = subBoardSurfaceRefs.current.get(id);
        if (!element) return false;
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const localPoint = {
            x: event.clientX - rect.left,
            y: event.clientY - rect.top,
        };
        updateSubBoardViewport(id, (current) => {
            const nextZoom = clampSubBoardZoom(
                current.zoom * (event.deltaY > 0 ? wheelZoomOutFactor : wheelZoomInFactor),
            );
            const before = {
                x: (localPoint.x - current.panX) / current.zoom,
                y: (localPoint.y - current.panY) / current.zoom,
            };
            return {
                zoom: nextZoom,
                panX: localPoint.x - before.x * nextZoom,
                panY: localPoint.y - before.y * nextZoom,
            };
        });
        return true;
    }

    function panSubBoardBy(id: string, deltaX: number, deltaY: number) {
        if (!subBoardSurfaceRefs.current.has(id)) return false;
        updateSubBoardViewport(id, (current) => ({
            ...current,
            panX: current.panX + deltaX,
            panY: current.panY + deltaY,
        }));
        return true;
    }

    function targetForPiece(piece: number, placed: boolean): PlacementTarget {
        if (placed && layout.pieceSpaces.get(piece) === 'subBoard') {
            const id = layout.pieceSubBoardIds.get(piece);
            if (id) return {kind: 'subBoard', id};
        }
        if (isSurfaceBoard && placed && layout.pieceSpaces.get(piece) === 'surface') {
            return {kind: 'surface'};
        }
        return isSurfaceBoard ? {kind: 'outer'} : {kind: 'plane'};
    }

    function targetForPointer(event: PointerEvent<Element>): PlacementTarget {
        for (const id of [...subBoardLocalState.openIds].reverse()) {
            const element = subBoardSurfaceRefs.current.get(id);
            if (!element) continue;
            const rect = element.getBoundingClientRect();
            if (
                event.clientX >= rect.left &&
                event.clientX <= rect.right &&
                event.clientY >= rect.top &&
                event.clientY <= rect.bottom
            ) {
                return {kind: 'subBoard', id};
            }
        }
        if (torusPointerIsInside(event)) return {kind: 'surface'};
        return isSurfaceBoard ? {kind: 'outer'} : {kind: 'plane'};
    }

    function pointerForTarget(
        event: PointerEvent<Element>,
        target: PlacementTarget,
        reference?: Coord,
    ) {
        if (target.kind === 'surface') return pointerToTorusImage(event, reference);
        if (target.kind === 'subBoard') return pointerToSubBoard(event, target.id);
        return pointerToBoard(event);
    }

    function dragSpaceForTarget(target: PlacementTarget): DragSpace {
        if (target.kind === 'surface') return 'surface';
        if (target.kind === 'subBoard') return 'subBoard';
        return 'outer';
    }

    function dragRenderTargetFor(
        origin: PlacementTarget,
        preview: PlacementTarget,
    ): PlacementTarget {
        const originSpace = dragSpaceForTarget(origin);
        const previewSpace = dragSpaceForTarget(preview);
        const renderSpace = jigsawDragRenderSpace(originSpace, previewSpace);
        if (renderSpace === 'subBoard' && preview.kind === 'subBoard') return preview;
        if (renderSpace === 'surface') return {kind: 'surface'};
        return isSurfaceBoard ? {kind: 'outer'} : {kind: 'plane'};
    }

    function projectionRenderSpaceForTarget(target: PlacementTarget): ProjectionRenderSpace {
        return target.kind === 'surface'
            ? 'surface'
            : target.kind === 'subBoard'
              ? 'subBoard'
              : 'outer';
    }

    function projectionRenderSpaceForDrag(
        target: PlacementTarget | null,
    ): ProjectionRenderSpace | null {
        return target ? projectionRenderSpaceForTarget(target) : null;
    }

    function snapPositionsForTarget(
        boardProjection: ReturnType<typeof projectJigsawBoard>,
        space: ComponentPlacementSpace,
        target: PlacementTarget,
    ): Map<number, Coord> {
        if (space === 'subBoard') {
            return target.kind === 'subBoard'
                ? new Map<number, Coord>(boardProjection.snap.subBoards.get(target.id) ?? [])
                : new Map<number, Coord>();
        }
        if (space === 'surface') return new Map(boardProjection.snap.surface);
        if (space === 'outer') return new Map(boardProjection.snap.outer);
        return new Map(boardProjection.snap.plane);
    }

    function setSubBoardSurfaceElement(id: string, element: HTMLElement | null) {
        if (element) {
            subBoardSurfaceRefs.current.set(id, element);
            return;
        }
        subBoardSurfaceRefs.current.delete(id);
    }

    function setSubBoardPillElement(id: string, element: HTMLElement | null) {
        if (element) {
            subBoardPillRefs.current.set(id, element);
            return;
        }
        subBoardPillRefs.current.delete(id);
    }

    function pieceZIndex({
        piece,
        component,
        anchor,
        placed,
        active,
    }: {
        piece: number;
        component: number[];
        anchor?: number;
        placed: boolean;
        active: boolean;
    }) {
        if (active) return 5000;
        const base = placed ? 1000 : 0;
        return base + Math.max(...component, anchor ?? piece);
    }

    function suppressLocalMoveAnimation() {
        setLocalMoveAnimationNonce((current) => current + 1);
    }
}

function JigsawBoardBackgroundIcon({mode}: {mode: JigsawBoardBackgroundMode}) {
    return mode === 'dark' ? <JigsawSunIcon /> : <JigsawMoonIcon />;
}

function JigsawSunIcon() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v3M12 19v3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12M2 12h3M19 12h3M4.93 19.07l2.12-2.12M16.95 7.05l2.12-2.12" />
        </svg>
    );
}

function JigsawMoonIcon() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M20.1 14.6A7.8 7.8 0 0 1 9.4 3.9a8.4 8.4 0 1 0 10.7 10.7Z" />
        </svg>
    );
}

export function JigsawCompletionCelebrationLayer({completed}: {completed: boolean}) {
    const previousCompletedRef = useRef<boolean | null>(null);
    const [celebrationId, setCelebrationId] = useState<number | null>(null);

    useEffect(() => {
        const previousCompleted = previousCompletedRef.current;
        previousCompletedRef.current = completed;
        if (completed && previousCompleted !== true) {
            setCelebrationId(Date.now());
        }
    }, [completed]);

    useEffect(() => {
        if (celebrationId === null) return;
        const timeout = window.setTimeout(() => setCelebrationId(null), 2600);
        return () => window.clearTimeout(timeout);
    }, [celebrationId]);

    return celebrationId === null ? null : <JigsawCompletionCelebration key={celebrationId} />;
}

function JigsawCompletionCelebration() {
    const pieces = useMemo(() => jigsawCompletionConfettiPieces(), []);
    return (
        <div
            className="jigsawCompletionCelebration"
            data-testid="jigsaw-completion-celebration"
            role="status"
            aria-live="polite"
        >
            <div className="jigsawCompletionBurst" aria-hidden="true">
                {pieces.map((piece) => (
                    <span
                        key={piece.index}
                        style={
                            {
                                '--jigsaw-confetti-x': `${piece.x}px`,
                                '--jigsaw-confetti-y': `${piece.y}px`,
                                '--jigsaw-confetti-rotate': `${piece.rotate}deg`,
                                '--jigsaw-confetti-delay': `${piece.delay}ms`,
                                '--jigsaw-confetti-color': piece.color,
                            } as CSSProperties
                        }
                    />
                ))}
            </div>
            <strong>Completed</strong>
        </div>
    );
}

function jigsawCompletionConfettiPieces() {
    const colors = ['#f43f5e', '#f59e0b', '#22c55e', '#0ea5e9', '#8b5cf6', '#111827'];
    return Array.from({length: 28}, (_value, index) => {
        const angle = (Math.PI * 2 * index) / 28;
        const distance = 58 + (index % 5) * 14;
        return {
            index,
            x: Math.cos(angle) * distance,
            y: Math.sin(angle) * distance,
            rotate: (index * 47) % 180,
            delay: (index % 7) * 24,
            color: colors[index % colors.length],
        };
    });
}

function JigsawPlusIcon() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M12 5v14M5 12h14" />
        </svg>
    );
}

type SubBoardGesture = {
    id: string;
    pointers: Map<number, Coord>;
    startViewport: JigsawSubBoardViewport;
    startPoint?: Coord;
    startDistance?: number;
    startMidpoint?: Coord;
};

type SubBoardOverlayDragKind = 'panel' | 'pill';

function JigsawSubBoardDock({
    subBoards,
    renderedSubBoards,
    localState,
    viewportSize,
    readOnly,
    renderPiece,
    setSurfaceElement,
    setPillElement,
    openSubBoard,
    closeSubBoard,
    renameSubBoard,
    deleteSubBoard,
    setDimensionsAndFrame,
    setFrame,
    bringToFront,
    updateViewport,
}: {
    subBoards: Array<[string, JigsawSubBoard]>;
    renderedSubBoards: Map<string, Map<number, ProjectedPiece>>;
    localState: JigsawSubBoardLocalState;
    viewportSize: {width: number; height: number};
    readOnly: boolean;
    renderPiece(projected: ProjectedPiece): ReactNode;
    setSurfaceElement(id: string, element: HTMLElement | null): void;
    setPillElement(id: string, element: HTMLElement | null): void;
    openSubBoard(id: string): void;
    closeSubBoard(id: string): void;
    renameSubBoard(id: string, name: string): void;
    deleteSubBoard(id: string): void;
    setDimensionsAndFrame(
        id: string,
        dimensions: JigsawSubBoardDimensions,
        frame: JigsawSubBoardFrame,
    ): void;
    setFrame(id: string, frame: JigsawSubBoardFrame): void;
    bringToFront(id: string): void;
    updateViewport(
        id: string,
        updater: (current: JigsawSubBoardViewport) => JigsawSubBoardViewport,
    ): void;
}) {
    const dockRef = useRef<HTMLDivElement>(null);
    const latestLocalStateRef = useRef(localState);
    const gestureRef = useRef<SubBoardGesture | null>(null);
    const pillClickSuppressionRef = useRef(new Set<string>());
    const scheduledGestureWorkRef = useRef<(() => void) | null>(null);
    const scheduledGestureFrameRef = useRef<number | null>(null);
    const [dragPreview, setDragPreview] = useState<{id: string; frame: JigsawSubBoardFrame} | null>(
        null,
    );
    const [activeOverlayId, setActiveOverlayId] = useState<string | null>(null);
    const openIds = new Set(localState.openIds);
    latestLocalStateRef.current = localState;

    useEffect(
        () => () => {
            if (scheduledGestureFrameRef.current !== null) {
                cancelAnimationFrame(scheduledGestureFrameRef.current);
            }
        },
        [],
    );

    const scheduleGestureWork = (work: () => void) => {
        scheduledGestureWorkRef.current = work;
        if (scheduledGestureFrameRef.current !== null) return;
        scheduledGestureFrameRef.current = requestAnimationFrame(() => {
            scheduledGestureFrameRef.current = null;
            const pending = scheduledGestureWorkRef.current;
            scheduledGestureWorkRef.current = null;
            pending?.();
        });
    };

    const flushGestureWork = () => {
        if (scheduledGestureFrameRef.current !== null) {
            cancelAnimationFrame(scheduledGestureFrameRef.current);
            scheduledGestureFrameRef.current = null;
        }
        const pending = scheduledGestureWorkRef.current;
        scheduledGestureWorkRef.current = null;
        pending?.();
    };

    const startSubBoardResize = (
        id: string,
        snap: JigsawSubBoardSnap | null | undefined,
        event: PointerEvent<HTMLButtonElement>,
    ) => {
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        const startX = event.clientX;
        const startY = event.clientY;
        const startDimensions = displayedSubBoardDimensionsFor(
            latestLocalStateRef.current,
            id,
            viewportSize,
        );
        const startRect = displayedSubBoardRectFor(
            latestLocalStateRef.current,
            id,
            subBoards,
            viewportSize,
            startDimensions,
        );
        const pointerId = event.pointerId;
        const corner = resizeCornerForSnap(snap);
        const onMove = (moveEvent: globalThis.PointerEvent) => {
            if (moveEvent.pointerId !== pointerId) return;
            const widthDelta = corner.endsWith('left')
                ? startX - moveEvent.clientX
                : moveEvent.clientX - startX;
            const heightDelta = corner.startsWith('top')
                ? startY - moveEvent.clientY
                : moveEvent.clientY - startY;
            const nextDimensions = clampSubBoardDimensions({
                width: startDimensions.width + widthDelta,
                height: startDimensions.height + heightDelta,
            });
            const nextFrame = startRect.snap
                ? cornerSnapFrame(startRect.snap, nextDimensions, viewportSize)
                : clampSubBoardFrame(
                      {x: startRect.x, y: startRect.y, snap: null},
                      nextDimensions,
                      viewportSize,
                  );
            scheduleGestureWork(() => setDimensionsAndFrame(id, nextDimensions, nextFrame));
        };
        const onEnd = (endEvent: globalThis.PointerEvent) => {
            if (endEvent.pointerId !== pointerId) return;
            flushGestureWork();
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onEnd);
            window.removeEventListener('pointercancel', onEnd);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onEnd);
        window.addEventListener('pointercancel', onEnd);
    };

    const startSubBoardOverlayDrag = (
        id: string,
        kind: SubBoardOverlayDragKind,
        dimensions: JigsawSubBoardDimensions,
        event: PointerEvent<HTMLElement>,
    ) => {
        if (event.button !== 0 || !event.isPrimary) return;
        const dock = dockRef.current;
        if (!dock) return;
        event.preventDefault();
        event.stopPropagation();
        setActiveOverlayId(id);
        if (kind === 'panel') bringToFront(id);
        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            // Synthetic pointer events in tests do not always create capturable active pointers.
        }
        const startFrame = displayedSubBoardFrameFor(
            subBoardFrameFor(latestLocalStateRef.current, id, subBoards, viewportSize, dimensions),
            dimensions,
            viewportSize,
        );
        const startPoint = {x: event.clientX, y: event.clientY};
        let moved = false;
        let lastFrame: JigsawSubBoardFrame = {...startFrame, snap: null};
        const pointerId = event.pointerId;
        const onMove = (moveEvent: globalThis.PointerEvent) => {
            if (moveEvent.pointerId !== pointerId) return;
            moveEvent.preventDefault();
            const dx = moveEvent.clientX - startPoint.x;
            const dy = moveEvent.clientY - startPoint.y;
            if (Math.hypot(dx, dy) > tapMoveTolerancePx) moved = true;
            lastFrame = clampSubBoardFrame(
                {
                    x: startFrame.x + dx,
                    y: startFrame.y + dy,
                    snap: null,
                },
                dimensions,
                viewportSize,
            );
            scheduleGestureWork(() => setDragPreview({id, frame: lastFrame}));
        };
        const onEnd = (endEvent: globalThis.PointerEvent) => {
            if (endEvent.pointerId !== pointerId) return;
            endEvent.preventDefault();
            flushGestureWork();
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onEnd);
            window.removeEventListener('pointercancel', onEnd);
            setDragPreview(null);
            setFrame(
                id,
                moved
                    ? snappedOrFreeSubBoardFrame(lastFrame, dimensions, viewportSize)
                    : startFrame,
            );
            if (kind === 'pill' && moved) {
                pillClickSuppressionRef.current.add(id);
                window.setTimeout(() => pillClickSuppressionRef.current.delete(id), 0);
            }
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onEnd);
        window.addEventListener('pointercancel', onEnd);
    };

    const startSubBoardGesture = (id: string, event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            // Synthetic pointer events in tests do not always create capturable active pointers.
        }
        const currentGesture = gestureRef.current;
        const gesture =
            currentGesture?.id === id
                ? currentGesture
                : {
                      id,
                      pointers: new Map<number, Coord>(),
                      startViewport: subBoardViewportFor(latestLocalStateRef.current, id),
                  };
        gesture.pointers.set(event.pointerId, surfacePointerPoint(event));
        gestureRef.current = gesture;
        resetSubBoardGestureStart(gesture);
    };

    const updateSubBoardGesture = (id: string, event: PointerEvent<HTMLDivElement>) => {
        const gesture = gestureRef.current;
        if (!gesture || gesture.id !== id || !gesture.pointers.has(event.pointerId)) return;
        event.preventDefault();
        event.stopPropagation();
        gesture.pointers.set(event.pointerId, surfacePointerPoint(event));
        const points = Array.from(gesture.pointers.values());
        if (points.length >= 2 && gesture.startDistance && gesture.startMidpoint) {
            const [first, second] = points;
            const distance = distanceBetween(first, second);
            if (distance <= 0 || gesture.startDistance <= 0) return;
            const midpoint = midpointBetween(first, second);
            const nextZoom = clampSubBoardZoom(
                gesture.startViewport.zoom * (distance / gesture.startDistance),
            );
            const logicalMidpoint = {
                x:
                    (gesture.startMidpoint.x - gesture.startViewport.panX) /
                    gesture.startViewport.zoom,
                y:
                    (gesture.startMidpoint.y - gesture.startViewport.panY) /
                    gesture.startViewport.zoom,
            };
            const nextViewport = {
                zoom: nextZoom,
                panX: midpoint.x - logicalMidpoint.x * nextZoom,
                panY: midpoint.y - logicalMidpoint.y * nextZoom,
            };
            latestLocalStateRef.current = {
                ...latestLocalStateRef.current,
                viewports: {...latestLocalStateRef.current.viewports, [id]: nextViewport},
            };
            scheduleGestureWork(() => updateViewport(id, () => nextViewport));
            return;
        }
        const point = points[0];
        if (!point || !gesture.startPoint) return;
        const nextViewport = {
            ...gesture.startViewport,
            panX: gesture.startViewport.panX + point.x - gesture.startPoint!.x,
            panY: gesture.startViewport.panY + point.y - gesture.startPoint!.y,
        };
        latestLocalStateRef.current = {
            ...latestLocalStateRef.current,
            viewports: {...latestLocalStateRef.current.viewports, [id]: nextViewport},
        };
        scheduleGestureWork(() => updateViewport(id, () => nextViewport));
    };

    const finishSubBoardGesture = (id: string, event: PointerEvent<HTMLDivElement>) => {
        const gesture = gestureRef.current;
        if (!gesture || gesture.id !== id || !gesture.pointers.has(event.pointerId)) return;
        event.preventDefault();
        event.stopPropagation();
        flushGestureWork();
        gesture.pointers.delete(event.pointerId);
        try {
            event.currentTarget.releasePointerCapture(event.pointerId);
        } catch {
            // Ignore release failures for uncaptured synthetic pointers.
        }
        if (gesture.pointers.size === 0) {
            gestureRef.current = null;
            return;
        }
        resetSubBoardGestureStart(gesture);
    };

    const resetSubBoardGestureStart = (gesture: SubBoardGesture) => {
        const points = Array.from(gesture.pointers.values());
        gesture.startViewport = subBoardViewportFor(latestLocalStateRef.current, gesture.id);
        if (points.length >= 2) {
            const [first, second] = points;
            gesture.startDistance = distanceBetween(first, second);
            gesture.startMidpoint = midpointBetween(first, second);
            gesture.startPoint = undefined;
            return;
        }
        gesture.startPoint = points[0];
        gesture.startDistance = undefined;
        gesture.startMidpoint = undefined;
    };

    const resetSubBoardView = (id: string) => {
        updateViewport(id, () => defaultSubBoardViewport());
        const gesture = gestureRef.current;
        if (gesture?.id === id) {
            resetSubBoardGestureStart(gesture);
        }
    };

    const stopControlPointerDown = (event: PointerEvent<HTMLElement>) => {
        event.stopPropagation();
    };

    function surfacePointerPoint(event: PointerEvent<HTMLDivElement>): Coord {
        const rect = event.currentTarget.getBoundingClientRect();
        return {
            x: event.clientX - rect.left,
            y: event.clientY - rect.top,
        };
    }

    function renderResizeHandle(id: string, snap: JigsawSubBoardSnap | null | undefined) {
        const corner = resizeCornerForSnap(snap);
        return (
            <div className="jigsawSubBoardResizeRow" data-resize-corner={corner}>
                <button
                    type="button"
                    className="jigsawSubBoardResize"
                    data-resize-corner={corner}
                    aria-label="Resize sub-board"
                    title="Resize"
                    onPointerDown={(event) => startSubBoardResize(id, snap, event)}
                />
            </div>
        );
    }

    function renderPanel(id: string, subBoard: JigsawSubBoard) {
        const pieces = sortedProjectedPieces(renderedSubBoards.get(id));
        const subViewport = subBoardViewportFor(localState, id);
        const dimensions = displayedSubBoardDimensionsFor(localState, id, viewportSize);
        const rect =
            dragPreview?.id === id
                ? {
                      ...displayedSubBoardFrameFor(dragPreview.frame, dimensions, viewportSize),
                      width: dimensions.width,
                      height: dimensions.height,
                  }
                : displayedSubBoardRectFor(localState, id, subBoards, viewportSize, dimensions);
        const resizeCorner = resizeCornerForSnap(rect.snap);
        const resizeBeforeHeader = resizeCorner.startsWith('top');
        return (
            <section
                className={`jigsawSubBoardPanel ${resizeBeforeHeader ? 'topResize' : 'bottomResize'}`}
                data-sub-board-snap={rect.snap ?? undefined}
                key={id}
                style={
                    {
                        left: `${rect.x}px`,
                        top: `${rect.y}px`,
                        width: `${dimensions.width}px`,
                        height: `${dimensions.height}px`,
                        zIndex: subBoardZIndex(id),
                    } as CSSProperties
                }
            >
                {resizeBeforeHeader ? renderResizeHandle(id, rect.snap) : null}
                <header className="jigsawSubBoardHeader">
                    <button
                        type="button"
                        className="jigsawSubBoardDragGrip"
                        aria-label={`Move sub-board ${subBoard.name}`}
                        title="Move"
                        onPointerDown={(event) =>
                            startSubBoardOverlayDrag(id, 'panel', dimensions, event)
                        }
                    >
                        <span aria-hidden="true">::</span>
                    </button>
                    <input
                        type="text"
                        value={subBoard.name}
                        disabled={readOnly}
                        aria-label="Sub-board name"
                        onChange={(event) => renameSubBoard(id, event.currentTarget.value)}
                    />
                    <span>{pieces.length}</span>
                    <div
                        className="jigsawSubBoardViewControls"
                        aria-label="Sub-board view controls"
                    >
                        <button
                            type="button"
                            aria-label="Reset sub-board view"
                            title="Reset view"
                            onPointerDown={stopControlPointerDown}
                            onClick={() => resetSubBoardView(id)}
                        >
                            0
                        </button>
                    </div>
                    <button
                        type="button"
                        onClick={() => closeSubBoard(id)}
                        aria-label="Close sub-board"
                    >
                        Close
                    </button>
                    <button
                        type="button"
                        className="jigsawSubBoardDelete"
                        disabled={readOnly}
                        onClick={() => deleteSubBoard(id)}
                        aria-label="Delete sub-board"
                    >
                        Delete
                    </button>
                </header>
                <div
                    ref={(element) => setSurfaceElement(id, element)}
                    className="jigsawSubBoardSurface"
                    data-sub-board-id={id}
                    onPointerDown={(event) => startSubBoardGesture(id, event)}
                    onPointerMove={(event) => updateSubBoardGesture(id, event)}
                    onPointerUp={(event) => finishSubBoardGesture(id, event)}
                    onPointerCancel={(event) => finishSubBoardGesture(id, event)}
                    style={
                        {
                            '--jigsaw-sub-board-grid-x': `${subViewport.panX}px`,
                            '--jigsaw-sub-board-grid-y': `${subViewport.panY}px`,
                        } as CSSProperties
                    }
                >
                    <div
                        className="jigsawSubBoardCanvas"
                        style={{
                            transform: `translate(${subViewport.panX}px, ${subViewport.panY}px) scale(${subViewport.zoom})`,
                        }}
                    >
                        {pieces.map(renderPiece)}
                    </div>
                </div>
                {resizeBeforeHeader ? null : renderResizeHandle(id, rect.snap)}
            </section>
        );
    }

    function renderPill(id: string, subBoard: JigsawSubBoard) {
        const count = renderedSubBoards.get(id)?.size ?? 0;
        const dimensions = displayedSubBoardPillDimensionsFor(viewportSize);
        const rect =
            dragPreview?.id === id
                ? {
                      ...displayedSubBoardFrameFor(dragPreview.frame, dimensions, viewportSize),
                      width: dimensions.width,
                      height: dimensions.height,
                  }
                : displayedSubBoardRectFor(localState, id, subBoards, viewportSize, dimensions);
        return (
            <button
                ref={(element) => setPillElement(id, element)}
                type="button"
                key={id}
                className="jigsawSubBoardPill"
                data-sub-board-id={id}
                data-sub-board-snap={rect.snap ?? undefined}
                title={`${subBoard.name} (${count})`}
                aria-label={`Open sub-board ${subBoard.name}`}
                style={{
                    left: `${rect.x}px`,
                    top: `${rect.y}px`,
                    width: `${dimensions.width}px`,
                    height: `${dimensions.height}px`,
                    zIndex: subBoardZIndex(id),
                }}
                onPointerDown={(event) => startSubBoardOverlayDrag(id, 'pill', dimensions, event)}
                onClick={(event) => {
                    if (pillClickSuppressionRef.current.has(id)) {
                        event.preventDefault();
                        return;
                    }
                    openSubBoard(id);
                }}
            >
                <span>{subBoard.name}</span>
                <small>{count}</small>
            </button>
        );
    }

    function subBoardZIndex(id: string) {
        const openIndex = localState.openIds.indexOf(id);
        const entryIndex = subBoards.findIndex(([entryId]) => entryId === id);
        return (
            (id === activeOverlayId ? 1000 : 0) + (openIndex >= 0 ? 100 + openIndex : entryIndex)
        );
    }

    return (
        <div
            ref={dockRef}
            className="jigsawSubBoardOverlays"
            onPointerDown={(event) => event.stopPropagation()}
        >
            {subBoards.map(([id, subBoard]) =>
                openIds.has(id) ? renderPanel(id, subBoard) : renderPill(id, subBoard),
            )}
        </div>
    );
}

function sortedProjectedPieces(pieces: Map<number, ProjectedPiece> | undefined) {
    return Array.from(pieces?.values() ?? []).sort((left, right) => left.piece - right.piece);
}

function projectedLayerPosition(
    piece: number,
    base: Map<number, Coord>,
    active: Map<number, Coord>,
    activePieces: Set<number>,
) {
    return activePieces.has(piece) ? active.get(piece) : base.get(piece);
}

function overlaySubBoardProjection(
    base: Map<string, Map<number, ProjectedPiece>>,
    active: Map<string, Map<number, ProjectedPiece>> | undefined,
    activePieces: Set<number>,
) {
    if (!activePieces.size) return base;
    const affected = new Set(active?.keys());
    for (const [id, pieces] of base) {
        if (Array.from(activePieces).some((piece) => pieces.has(piece))) affected.add(id);
    }
    const result = new Map(base);
    for (const id of affected) {
        const pieces = new Map(base.get(id));
        for (const piece of activePieces) pieces.delete(piece);
        for (const [piece, projected] of active?.get(id) ?? []) pieces.set(piece, projected);
        if (pieces.size) result.set(id, pieces);
        else result.delete(id);
    }
    return result;
}

function displayedSubBoardFrameFor(
    frame: JigsawSubBoardFrame,
    dimensions: JigsawSubBoardDimensions,
    viewportSize: {width: number; height: number},
): JigsawSubBoardFrame {
    const inset = subBoardResponsiveMetrics(viewportSize.width).edgeInset;
    if (
        viewportSize.width <= subBoardViewportUnmeasuredSize ||
        viewportSize.height <= subBoardViewportUnmeasuredSize
    ) {
        return clampRawSubBoardFrame(frame);
    }
    if (frame.snap && isJigsawSubBoardSnap(frame.snap)) {
        return cornerSnapFrame(frame.snap, dimensions, viewportSize, inset);
    }
    return clampSubBoardFrame(frame, dimensions, viewportSize, inset);
}

function cornerSnapFrame(
    snap: JigsawSubBoardSnap,
    dimensions: JigsawSubBoardDimensions,
    viewportSize: {width: number; height: number},
    inset = subBoardResponsiveMetrics(viewportSize.width).edgeInset,
): JigsawSubBoardFrame {
    const maxX = Math.max(inset, viewportSize.width - dimensions.width - inset);
    const maxY = Math.max(inset, viewportSize.height - dimensions.height - inset);
    return {
        x: snap.endsWith('right') ? maxX : inset,
        y: snap.startsWith('bottom') ? maxY : inset,
        snap,
    };
}

function nearestSubBoardSnap(
    frame: JigsawSubBoardFrame,
    dimensions: JigsawSubBoardDimensions,
    viewportSize: {width: number; height: number},
    threshold = subBoardFrameSnapThreshold,
): JigsawSubBoardSnap | null {
    if (
        viewportSize.width <= subBoardViewportUnmeasuredSize ||
        viewportSize.height <= subBoardViewportUnmeasuredSize
    ) {
        return frame.snap && isJigsawSubBoardSnap(frame.snap) ? frame.snap : null;
    }
    const inset = subBoardResponsiveMetrics(viewportSize.width).edgeInset;
    let nearest: {snap: JigsawSubBoardSnap; distance: number} | null = null;
    for (const snap of jigsawSubBoardSnaps) {
        const corner = cornerSnapFrame(snap, dimensions, viewportSize, inset);
        const distance = Math.hypot(frame.x - corner.x, frame.y - corner.y);
        if (!nearest || distance < nearest.distance) nearest = {snap, distance};
    }
    return nearest && nearest.distance <= threshold ? nearest.snap : null;
}

function snappedOrFreeSubBoardFrame(
    frame: JigsawSubBoardFrame,
    dimensions: JigsawSubBoardDimensions,
    viewportSize: {width: number; height: number},
): JigsawSubBoardFrame {
    const inset = subBoardResponsiveMetrics(viewportSize.width).edgeInset;
    const clamped = clampSubBoardFrame(frame, dimensions, viewportSize, inset);
    const snap = nearestSubBoardSnap(clamped, dimensions, viewportSize);
    return snap ? cornerSnapFrame(snap, dimensions, viewportSize, inset) : {...clamped, snap: null};
}

function clampSubBoardFrame(
    frame: JigsawSubBoardFrame,
    dimensions: JigsawSubBoardDimensions,
    viewportSize: {width: number; height: number},
    inset = subBoardResponsiveMetrics(viewportSize.width).edgeInset,
): JigsawSubBoardFrame {
    const raw = clampRawSubBoardFrame(frame);
    if (
        viewportSize.width <= subBoardViewportUnmeasuredSize ||
        viewportSize.height <= subBoardViewportUnmeasuredSize
    ) {
        return raw;
    }
    const maxX = Math.max(inset, viewportSize.width - dimensions.width - inset);
    const maxY = Math.max(inset, viewportSize.height - dimensions.height - inset);
    return {
        x: clamp(raw.x, inset, maxX),
        y: clamp(raw.y, inset, maxY),
        snap: raw.snap,
    };
}

function clampRawSubBoardFrame(frame: JigsawSubBoardFrame): JigsawSubBoardFrame {
    return {
        x: Number.isFinite(frame.x) ? Math.round(frame.x) : 0,
        y: Number.isFinite(frame.y) ? Math.round(frame.y) : 0,
        snap: frame.snap && isJigsawSubBoardSnap(frame.snap) ? frame.snap : null,
    };
}

function subBoardFrameFor(
    localState: JigsawSubBoardLocalState,
    id: string,
    subBoards: Array<[string, JigsawSubBoard]>,
    viewportSize: {width: number; height: number},
    dimensions: JigsawSubBoardDimensions,
): JigsawSubBoardFrame {
    return (
        localState.frames?.[id] ??
        defaultSubBoardFrame(localState, id, subBoards, viewportSize, dimensions)
    );
}

function displayedSubBoardRectFor(
    localState: JigsawSubBoardLocalState,
    id: string,
    subBoards: Array<[string, JigsawSubBoard]>,
    viewportSize: {width: number; height: number},
    dimensions: JigsawSubBoardDimensions,
): JigsawSubBoardRect {
    const frame = displayedSubBoardFrameFor(
        subBoardFrameFor(localState, id, subBoards, viewportSize, dimensions),
        dimensions,
        viewportSize,
    );
    return {...frame, width: dimensions.width, height: dimensions.height};
}

function defaultSubBoardFrame(
    localState: JigsawSubBoardLocalState,
    id: string,
    subBoards: Array<[string, JigsawSubBoard]>,
    viewportSize: {width: number; height: number},
    dimensions: JigsawSubBoardDimensions,
): JigsawSubBoardFrame {
    const occupied = new Set<JigsawSubBoardSnap>();
    for (const [entryId] of subBoards) {
        if (entryId === id) continue;
        const frame = localState.frames?.[entryId];
        if (frame?.snap && isJigsawSubBoardSnap(frame.snap)) occupied.add(frame.snap);
    }
    const preferred =
        jigsawSubBoardSnaps.find((snap) => !occupied.has(snap)) ?? defaultSubBoardSnap;
    const snapped = cornerSnapFrame(preferred, dimensions, viewportSize);
    if (!occupied.has(preferred)) return snapped;
    const index = Math.max(
        0,
        subBoards.findIndex(([entryId]) => entryId === id),
    );
    return clampSubBoardFrame(
        {
            x: snapped.x + subBoardFrameStagger * (index + 1),
            y: snapped.y - subBoardFrameStagger * (index + 1),
            snap: null,
        },
        dimensions,
        viewportSize,
    );
}

function displayedSubBoardDimensionsFor(
    localState: JigsawSubBoardLocalState,
    id: string,
    viewportSize: {width: number; height: number},
): JigsawSubBoardDimensions {
    const dimensions = subBoardDimensionsFor(localState, id);
    if (
        viewportSize.width <= subBoardViewportUnmeasuredSize ||
        viewportSize.height <= subBoardViewportUnmeasuredSize
    ) {
        return dimensions;
    }
    const metrics = subBoardResponsiveMetrics(viewportSize.width);
    return {
        width: Math.min(
            dimensions.width,
            Math.max(1, Math.floor(viewportSize.width - metrics.horizontalInset)),
        ),
        height: Math.min(
            dimensions.height,
            Math.max(1, Math.floor(viewportSize.height - metrics.edgeInset * 2)),
        ),
    };
}

function displayedSubBoardPillDimensionsFor(viewportSize: {width: number; height: number}) {
    const mobile = viewportSize.width <= subBoardMobileBreakpoint;
    return {
        width: mobile ? subBoardMobilePillWidth : subBoardDesktopPillWidth,
        height: mobile ? subBoardMobilePillHeight : subBoardDesktopPillHeight,
    };
}

function resizeCornerForSnap(snap: JigsawSubBoardSnap | null | undefined) {
    switch (snap) {
        case 'bottom-left':
            return 'top-right';
        case 'bottom-right':
            return 'top-left';
        case 'top-left':
            return 'bottom-right';
        case 'top-right':
            return 'bottom-left';
        default:
            return 'bottom-right';
    }
}

function subBoardOverlayRectsFor(
    subBoards: Array<[string, JigsawSubBoard]>,
    localState: JigsawSubBoardLocalState,
    viewportSize: {width: number; height: number},
): JigsawSubBoardRect[] {
    const openIds = new Set(localState.openIds);
    return subBoards.map(([id]) => {
        const dimensions = openIds.has(id)
            ? displayedSubBoardDimensionsFor(localState, id, viewportSize)
            : displayedSubBoardPillDimensionsFor(viewportSize);
        return displayedSubBoardRectFor(localState, id, subBoards, viewportSize, dimensions);
    });
}

function viewportControlsDimensionsFor(viewportSize: {width: number; height: number}) {
    const mobile = viewportSize.width <= subBoardMobileBreakpoint;
    return {
        width: mobile ? jigsawViewportMobileControlWidth : jigsawViewportDesktopControlWidth,
        height: mobile ? jigsawViewportMobileControlHeight : jigsawViewportDesktopControlHeight,
    };
}

function chooseFloatingOverlayRect({
    preferred,
    size,
    viewportSize,
    occupiedRects,
}: {
    preferred: JigsawSubBoardSnap;
    size: JigsawSubBoardDimensions;
    viewportSize: {width: number; height: number};
    occupiedRects: JigsawSubBoardRect[];
}): JigsawSubBoardRect {
    const inset =
        subBoardResponsiveMetrics(viewportSize.width).edgeInset + jigsawViewportFloatingGap;
    const preferredRect = floatingOverlayRectFor(preferred, size, viewportSize, inset);
    const candidates = [preferred, ...jigsawSubBoardSnaps.filter((snap) => snap !== preferred)].map(
        (snap) => floatingOverlayRectFor(snap, size, viewportSize, inset),
    );
    return (
        candidates.find((candidate) => !rectOverlapsAny(candidate, occupiedRects)) ?? preferredRect
    );
}

function floatingOverlayRectFor(
    snap: JigsawSubBoardSnap,
    size: JigsawSubBoardDimensions,
    viewportSize: {width: number; height: number},
    inset: number,
): JigsawSubBoardRect {
    const frame = cornerSnapFrame(snap, size, viewportSize, inset);
    return {...frame, width: size.width, height: size.height};
}

function rectOverlapsAny(rect: JigsawSubBoardRect, others: JigsawSubBoardRect[]) {
    return others.some((other) => rectsOverlap(rect, other, jigsawViewportFloatingGap));
}

function rectsOverlap(left: JigsawSubBoardRect, right: JigsawSubBoardRect, gap = 0) {
    return !(
        left.x + left.width + gap <= right.x ||
        right.x + right.width + gap <= left.x ||
        left.y + left.height + gap <= right.y ||
        right.y + right.height + gap <= left.y
    );
}

function projectedMainBoardPieces(
    pieces: Map<number, ProjectedPiece>,
): Map<number, ProjectedPiece> {
    const result = new Map<number, ProjectedPiece>();
    for (const [piece, projected] of pieces) {
        if (projected.space !== 'subBoard') result.set(piece, projected);
    }
    return result;
}

function filterRecordByKeys<T>(record: Record<string, T>, keys: Set<string>): Record<string, T> {
    let changed = false;
    const result: Record<string, T> = {};
    for (const [key, value] of Object.entries(record)) {
        if (keys.has(key)) {
            result[key] = value;
        } else {
            changed = true;
        }
    }
    return changed ? result : record;
}

export function createInitialJigsawSubBoardLocalState(
    storageScope?: string,
): JigsawSubBoardLocalState {
    const initial: JigsawSubBoardLocalState = {
        openIds: [],
        dimensions: {},
        viewports: {},
        frames: {},
    };
    const persisted = loadJigsawSubBoardLocalState(storageScope);
    return persisted
        ? {
              ...initial,
              openIds: persisted.openIds,
              frames: persisted.frames,
              dimensions: persisted.dimensions,
          }
        : initial;
}

export function saveJigsawSubBoardLocalState(
    storageScope: string | undefined,
    state: JigsawSubBoardLocalState,
) {
    if (!storageScope || typeof window === 'undefined') return;
    try {
        window.localStorage.setItem(
            jigsawSubBoardUiStorageKey(storageScope),
            JSON.stringify({
                storageVersion: jigsawSubBoardUiStorageVersion,
                openIds: state.openIds,
                frames: state.frames ?? {},
                dimensions: state.dimensions ?? {},
            } satisfies PersistedJigsawSubBoardUi),
        );
    } catch {
        // Local UI persistence is optional; storage can be unavailable or full.
    }
}

function loadJigsawSubBoardLocalState(
    storageScope: string | undefined,
): PersistedJigsawSubBoardUi | null {
    if (!storageScope || typeof window === 'undefined') return null;
    try {
        const current = parsePersistedJigsawSubBoardUi(
            JSON.parse(
                window.localStorage.getItem(jigsawSubBoardUiStorageKey(storageScope)) ?? 'null',
            ),
        );
        if (current) return current;
        const legacy = parseLegacyPersistedJigsawSubBoardUi(
            JSON.parse(
                window.localStorage.getItem(
                    jigsawSubBoardUiStorageKey(storageScope, legacyJigsawSubBoardUiStorageVersion),
                ) ?? 'null',
            ),
        );
        return legacy ? migrateLegacySubBoardUi(legacy) : null;
    } catch {
        return null;
    }
}

function parsePersistedJigsawSubBoardUi(input: unknown): PersistedJigsawSubBoardUi | null {
    if (!isRecord(input) || input.storageVersion !== jigsawSubBoardUiStorageVersion) return null;
    const openIds = Array.isArray(input.openIds)
        ? input.openIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
        : [];
    const frames: Record<string, JigsawSubBoardFrame> = {};
    if (isRecord(input.frames)) {
        for (const [id, value] of Object.entries(input.frames)) {
            const parsed = parseJigsawSubBoardFrame(value);
            if (id && parsed) frames[id] = parsed;
        }
    }
    const dimensions: Record<string, JigsawSubBoardDimensions> = {};
    if (isRecord(input.dimensions)) {
        for (const [id, value] of Object.entries(input.dimensions)) {
            const parsed = parseJigsawSubBoardDimensions(value);
            if (id && parsed) dimensions[id] = parsed;
        }
    }
    return {storageVersion: jigsawSubBoardUiStorageVersion, openIds, frames, dimensions};
}

function parseLegacyPersistedJigsawSubBoardUi(
    input: unknown,
): LegacyPersistedJigsawSubBoardUi | null {
    if (!isRecord(input) || input.storageVersion !== legacyJigsawSubBoardUiStorageVersion)
        return null;
    const openIds = Array.isArray(input.openIds)
        ? input.openIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
        : [];
    const placements: Record<string, LegacyJigsawSubBoardPlacement> = {};
    if (isRecord(input.placements)) {
        for (const [id, placement] of Object.entries(input.placements)) {
            if (id && isLegacyJigsawSubBoardPlacement(placement)) placements[id] = placement;
        }
    }
    const dimensions: Record<string, JigsawSubBoardDimensions> = {};
    if (isRecord(input.dimensions)) {
        for (const [id, value] of Object.entries(input.dimensions)) {
            const parsed = parseJigsawSubBoardDimensions(value);
            if (id && parsed) dimensions[id] = parsed;
        }
    }
    return {storageVersion: legacyJigsawSubBoardUiStorageVersion, openIds, placements, dimensions};
}

function migrateLegacySubBoardUi(
    input: LegacyPersistedJigsawSubBoardUi,
): PersistedJigsawSubBoardUi {
    const frames: Record<string, JigsawSubBoardFrame> = {};
    for (const [id, placement] of Object.entries(input.placements)) {
        frames[id] = {x: 0, y: 0, snap: legacySubBoardPlacementSnap(placement)};
    }
    return {
        storageVersion: jigsawSubBoardUiStorageVersion,
        openIds: input.openIds,
        frames,
        dimensions: input.dimensions,
    };
}

function legacySubBoardPlacementSnap(placement: LegacyJigsawSubBoardPlacement): JigsawSubBoardSnap {
    switch (placement) {
        case 'bottom-right':
            return 'bottom-right';
        case 'top-left':
        case 'top-center':
            return 'top-left';
        case 'top-right':
            return 'top-right';
        case 'bottom-left':
        case 'bottom-center':
            return 'bottom-left';
    }
}

function jigsawSubBoardUiStorageKey(
    storageScope: string,
    version = jigsawSubBoardUiStorageVersion,
) {
    return `umkehr:react-crdt:jigsaw-sub-board-ui:v${version}:${storageScope}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isJigsawSubBoardSnap(value: unknown): value is JigsawSubBoardSnap {
    return jigsawSubBoardSnaps.includes(value as JigsawSubBoardSnap);
}

function isLegacyJigsawSubBoardPlacement(value: unknown): value is LegacyJigsawSubBoardPlacement {
    return legacyJigsawSubBoardPlacements.includes(value as LegacyJigsawSubBoardPlacement);
}

function defaultSubBoardDimensions(): JigsawSubBoardDimensions {
    return {width: defaultSubBoardWidth, height: defaultSubBoardHeight};
}

function subBoardResponsiveMetrics(viewportWidth: number) {
    const mobile = viewportWidth <= subBoardMobileBreakpoint;
    return {
        horizontalInset: mobile ? subBoardMobileHorizontalInset : subBoardDesktopHorizontalInset,
        edgeInset: mobile ? subBoardMobileEdgeInset : subBoardDesktopEdgeInset,
    };
}

function subBoardDimensionsFor(
    localState: JigsawSubBoardLocalState,
    id: string,
): JigsawSubBoardDimensions {
    const legacyHeight = Number((localState as {height?: unknown}).height);
    return clampSubBoardDimensions({
        ...defaultSubBoardDimensions(),
        ...(Number.isFinite(legacyHeight) ? {height: legacyHeight} : {}),
        ...(localState.dimensions?.[id] ?? {}),
    });
}

function parseJigsawSubBoardDimensions(value: unknown): JigsawSubBoardDimensions | null {
    if (!isRecord(value)) return null;
    const width = Number(value.width);
    const height = Number(value.height);
    if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
    return clampSubBoardDimensions({width, height});
}

function parseJigsawSubBoardFrame(value: unknown): JigsawSubBoardFrame | null {
    if (!isRecord(value)) return null;
    const x = Number(value.x);
    const y = Number(value.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const snap = isJigsawSubBoardSnap(value.snap) ? value.snap : null;
    return clampRawSubBoardFrame({x, y, snap});
}

function clampSubBoardDimensions(dimensions: JigsawSubBoardDimensions): JigsawSubBoardDimensions {
    return {
        width: clampSubBoardWidth(dimensions.width),
        height: clampSubBoardHeight(dimensions.height),
    };
}

function clampSubBoardWidth(width: number) {
    if (!Number.isFinite(width)) return defaultSubBoardWidth;
    return Math.max(minSubBoardWidth, Math.min(maxSubBoardWidth, Math.round(width)));
}

function clampSubBoardHeight(height: number) {
    if (!Number.isFinite(height)) return defaultSubBoardHeight;
    return Math.max(minSubBoardHeight, Math.min(maxSubBoardHeight, Math.round(height)));
}

function defaultSubBoardViewport(): JigsawSubBoardViewport {
    return {panX: 0, panY: 0, zoom: defaultSubBoardZoom};
}

function subBoardViewportFor(
    localState: JigsawSubBoardLocalState,
    id: string,
): JigsawSubBoardViewport {
    return clampSubBoardViewport(localState.viewports?.[id] ?? defaultSubBoardViewport());
}

function clampSubBoardViewport(viewport: JigsawSubBoardViewport): JigsawSubBoardViewport {
    return {
        panX: Number.isFinite(viewport.panX) ? viewport.panX : 0,
        panY: Number.isFinite(viewport.panY) ? viewport.panY : 0,
        zoom: clampSubBoardZoom(viewport.zoom),
    };
}

function clampSubBoardZoom(zoom: number) {
    if (!Number.isFinite(zoom)) return defaultSubBoardZoom;
    return clamp(zoom, minSubBoardZoom, maxSubBoardZoom);
}

function distanceBetween(left: Coord, right: Coord) {
    return Math.hypot(right.x - left.x, right.y - left.y);
}

function midpointBetween(left: Coord, right: Coord): Coord {
    return {
        x: (left.x + right.x) / 2,
        y: (left.y + right.y) / 2,
    };
}

function randomId() {
    return (
        globalThis.crypto?.randomUUID?.() ??
        `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
    );
}

function addSubBoardPatch(
    state: JigsawState,
    id: string,
    subBoard: JigsawSubBoard,
): DraftPatch<JigsawState> {
    if (!state.subBoards) {
        return {
            op: 'add',
            path: [{type: 'key', key: 'subBoards'}],
            value: {[id]: subBoard},
        };
    }
    return {
        op: state.subBoards[id] ? 'replace' : 'add',
        path: [
            {type: 'key', key: 'subBoards'},
            {type: 'key', key: id},
        ],
        value: subBoard,
    };
}

function renameSubBoardPatch(id: string, name: string): DraftPatch<JigsawState> {
    return {
        op: 'replace',
        path: [
            {type: 'key', key: 'subBoards'},
            {type: 'key', key: id},
            {type: 'key', key: 'name'},
        ],
        value: name,
    };
}

function deleteSubBoardPatch(id: string): DraftPatch<JigsawState> {
    return {
        op: 'remove',
        path: [
            {type: 'key', key: 'subBoards'},
            {type: 'key', key: id},
        ],
    };
}

function usePieceMoveAnimation(
    positions: Map<number, Coord>,
    refs: RefObject<Map<number, HTMLElement>>,
    {
        disabled,
        durationMs,
        localMoveAnimationNonce,
    }: {
        disabled: boolean;
        durationMs: number;
        localMoveAnimationNonce: number;
    },
) {
    const previousPositions = useRef(new Map<number, Coord>());
    const previousLocalMoveAnimationNonce = useRef(localMoveAnimationNonce);

    useLayoutEffect(() => {
        const skipLocalMoveAnimation =
            previousLocalMoveAnimationNonce.current !== localMoveAnimationNonce;
        const reduceMotion =
            window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

        if (!disabled && !skipLocalMoveAnimation && !reduceMotion) {
            for (const [piece, next] of positions) {
                const previous = previousPositions.current.get(piece);
                const element = refs.current?.get(piece);
                if (!previous || !element) continue;
                const deltaX = previous.x - next.x;
                const deltaY = previous.y - next.y;
                if (Math.hypot(deltaX, deltaY) < 1) continue;
                if (!element.animate) continue;
                element.getAnimations?.().forEach((animation) => animation.cancel());
                element.animate(
                    [
                        {transform: `translate(${deltaX}px, ${deltaY}px)`},
                        {transform: 'translate(0, 0)'},
                    ],
                    {
                        duration: durationMs,
                        easing: 'cubic-bezier(0.2, 0, 0, 1)',
                    },
                );
            }
        }

        previousLocalMoveAnimationNonce.current = localMoveAnimationNonce;
        previousPositions.current = new Map(positions);
    }, [disabled, durationMs, localMoveAnimationNonce, positions, refs]);
}

function logJigsawSnapDiagnostics({
    board,
    drag,
    layout,
    dropTarget,
    snapSpace,
    threshold,
    draggedPieces,
    draggedPositions,
    allPositions,
    renderedSurfacePlacedPositions,
    renderedOuterPlacedPositions,
    renderedUnplacedPositions,
    candidateCount,
    newConnections,
    diagnostics,
}: {
    board: JigsawBoardArtifact;
    drag: DragState;
    layout: ReturnType<typeof buildPuzzleLayout>;
    dropTarget: PlacementTarget;
    snapSpace: ComponentPlacementSpace;
    threshold: number;
    draggedPieces: Set<number>;
    draggedPositions: Map<number, Coord>;
    allPositions: Map<number, Coord>;
    renderedSurfacePlacedPositions: Map<number, Coord>;
    renderedOuterPlacedPositions: Map<number, Coord>;
    renderedUnplacedPositions: Map<number, Coord>;
    candidateCount: number;
    newConnections: Array<{from: number; to: number; key: string; strength: number}>;
    diagnostics: SnapDiagnostic[];
}) {
    if (typeof console === 'undefined') return;
    const reasonCounts = diagnostics.reduce<Record<string, number>>((counts, diagnostic) => {
        counts[diagnostic.reason] = (counts[diagnostic.reason] ?? 0) + 1;
        return counts;
    }, {});
    const closest = diagnostics
        .filter((diagnostic) => diagnostic.distance !== undefined)
        .sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity))
        .slice(0, 24);
    const skipped = diagnostics
        .filter((diagnostic) => diagnostic.distance === undefined)
        .sort(
            (a, b) =>
                a.reason.localeCompare(b.reason) || a.from - b.from || (a.to ?? -1) - (b.to ?? -1),
        )
        .slice(0, 48);
    const label = newConnections.length
        ? `new snap ${newConnections.map((connection) => connection.key).join(', ')}`
        : 'no new snap';

    console.groupCollapsed(
        `[jigsaw snap] ${label} | ${board.title} | drop=${placementTargetLabel(dropTarget)} snap=${snapSpace}`,
    );
    console.log({
        board: {
            title: board.title,
            surface: board.surface ?? 'plane',
            pieceCount: board.pieceCount,
        },
        drag: {
            originTarget: placementTargetLabel(drag.originTarget),
            previewTarget: placementTargetLabel(drag.previewTarget),
            anchor: drag.anchor,
            component: drag.component,
            draggedPieces: Array.from(draggedPieces).sort((a, b) => a - b),
        },
        threshold,
        candidateCount,
        newConnections,
        reasonCounts,
        snapPositionPieces: Array.from(allPositions.keys()).sort((a, b) => a - b),
        renderedSurfacePieces: Array.from(renderedSurfacePlacedPositions.keys()).sort(
            (a, b) => a - b,
        ),
        renderedOuterPieces: Array.from(renderedOuterPlacedPositions.keys()).sort((a, b) => a - b),
        renderedUnplacedPieces: Array.from(renderedUnplacedPositions.keys()).sort((a, b) => a - b),
        layoutComponents: layout.components.map((component, index) => ({
            index,
            pieces: component,
            anchor: layout.anchors.get(index),
            space: layout.componentSpaces.get(index),
            containsPair: component.some((piece) => {
                const paired = pairedPiece(board, piece);
                return paired !== null && component.includes(paired);
            }),
        })),
        draggedPositions: Array.from(draggedPositions, ([piece, position]) => ({
            piece,
            position: formatCoord(position),
        })),
    });
    console.table(
        Array.from(allPositions, ([piece, position]) => ({
            piece,
            position: formatCoord(position),
            space: layout.pieceSpaces.get(piece),
            component: layout.pieceToComponent.get(piece),
            dragged: draggedPieces.has(piece),
        })).sort((a, b) => a.piece - b.piece),
    );
    console.table(
        renderedPositionRows(
            'rendered-surface',
            renderedSurfacePlacedPositions,
            layout,
            draggedPieces,
        ),
    );
    console.table(
        renderedPositionRows('rendered-outer', renderedOuterPlacedPositions, layout, draggedPieces),
    );
    console.table(
        renderedPositionRows('rendered-unplaced', renderedUnplacedPositions, layout, draggedPieces),
    );
    if (closest.length) {
        console.table(
            closest.map((diagnostic) => ({
                reason: diagnostic.reason,
                from: diagnostic.from,
                to: diagnostic.to,
                key: diagnostic.key,
                distance: formatNumber(diagnostic.distance),
                primaryDistance: formatNumber(diagnostic.primaryDistance),
                threshold: formatNumber(diagnostic.threshold),
                delta: formatNumber(
                    diagnostic.distance === undefined
                        ? undefined
                        : diagnostic.distance - diagnostic.threshold,
                ),
                fromVariant: diagnostic.fromVariant,
                neighborVariant: diagnostic.neighborVariant,
                fromAltCount: diagnostic.fromAlternateCount,
                neighborAltCount: diagnostic.neighborAlternateCount,
                fromComponent: diagnostic.fromComponent,
                toComponent: diagnostic.toComponent,
                fromSpace: diagnostic.fromSpace,
                toSpace: diagnostic.toSpace,
                fromPosition: formatCoord(diagnostic.fromPosition),
                expectedPosition: formatCoord(diagnostic.expectedPosition),
                neighborPosition: formatCoord(diagnostic.neighborPosition),
                offset: formatCoord(diagnostic.neighborOffset),
                strength: diagnostic.strength,
            })),
        );
    } else {
        console.log(
            'No distance-bearing snap diagnostics. Check reasonCounts for missing positions or skipped neighbors.',
        );
    }
    if (skipped.length) {
        console.table(
            skipped.map((diagnostic) => ({
                reason: diagnostic.reason,
                from: diagnostic.from,
                to: diagnostic.to,
                key: diagnostic.key,
                fromComponent: diagnostic.fromComponent,
                toComponent: diagnostic.toComponent,
                fromSpace: diagnostic.fromSpace,
                toSpace: diagnostic.toSpace,
                fromAltCount: diagnostic.fromAlternateCount,
                neighborAltCount: diagnostic.neighborAlternateCount,
                fromPosition: formatCoord(diagnostic.fromPosition),
                offset: formatCoord(diagnostic.neighborOffset),
            })),
        );
    }
    console.groupEnd();
}

function placementTargetLabel(target: PlacementTarget) {
    return target.kind === 'subBoard' ? `subBoard:${target.id}` : target.kind;
}

export function downloadJigsawStateSnapshot(
    board: JigsawBoardArtifact,
    state: JigsawState,
    title: string,
    positionVersions?: Map<number, string>,
) {
    const image = currentJigsawImage();
    const serializedPositionVersions = positionVersions
        ? Object.fromEntries(
              Array.from(positionVersions, ([piece, version]) => [String(piece), version]),
          )
        : undefined;
    const snapshot = {
        kind: 'umkehr.react-crdt.jigsaw.state-snapshot',
        version: 2,
        exportedAt: new Date().toISOString(),
        title,
        board,
        image: image
            ? {
                  id: image.id,
                  mimeType: image.mimeType,
                  width: image.width,
                  height: image.height,
                  originalName: image.originalName,
              }
            : null,
        state,
        ...(serializedPositionVersions ? {positionVersions: serializedPositionVersions} : {}),
    };
    const blob = new Blob([`${JSON.stringify(snapshot, null, 2)}\n`], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = jigsawStateSnapshotFileName(board, snapshot.exportedAt);
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

function jigsawStateSnapshotFileName(board: JigsawBoardArtifact, exportedAt: string) {
    const date = exportedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
    const title = board.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80);
    return `jigsaw-state-${title || 'puzzle'}-${date}.json`;
}

function formatCoord(point: Coord | undefined) {
    return point ? `${formatNumber(point.x)}, ${formatNumber(point.y)}` : undefined;
}

function renderedPositionRows(
    source: string,
    map: Map<number, Coord>,
    layout: ReturnType<typeof buildPuzzleLayout>,
    draggedPieces: Set<number>,
) {
    return Array.from(map, ([piece, position]) => ({
        source,
        piece,
        position: formatCoord(position),
        space: layout.pieceSpaces.get(piece),
        component: layout.pieceToComponent.get(piece),
        dragged: draggedPieces.has(piece),
    })).sort((a, b) => a.piece - b.piece);
}

function formatNumber(value: number | undefined) {
    return value === undefined ? undefined : Math.round(value * 1000) / 1000;
}

function setPieceElement(
    refs: Map<number, HTMLElement>,
    piece: number,
    element: HTMLElement | null,
) {
    if (element) {
        refs.set(piece, element);
        return;
    }
    refs.delete(piece);
}

function removeLocalPositions(
    current: JigsawBoardLocalLayout,
    pieces: Set<number>,
): JigsawBoardLocalLayout {
    let changed = false;
    const positions = new Map(current.positions);
    for (const piece of pieces) {
        if (positions.delete(piece)) changed = true;
    }
    return changed ? {...current, positions} : current;
}

type JigsawImageAtlas =
    | {
          kind: 'plane';
          url: string;
          width: number;
          height: number;
          originX: number;
          originY: number;
          backingScale: number;
      }
    | {
          kind: 'torus';
          url: string;
          width: number;
          height: number;
          originX: number;
          originY: number;
          backingScale: number;
          tileWidth: number;
          tileHeight: number;
      }
    | {
          kind: 'mobius';
          url: string;
          width: number;
          height: number;
          originX: number;
          originY: number;
          backingScale: number;
          surfaceWidth: number;
          surfaceHeight: number;
          orientation: 'vertical' | 'horizontal';
      };

type JigsawPieceViewProps = {
    elementRef?: (element: HTMLButtonElement | null) => void;
    piece: number;
    copyKey?: string;
    copyPrimary?: boolean;
    left: number;
    top: number;
    width: number;
    height: number;
    zIndex: number;
    placed: boolean;
    active: boolean;
    snapped: boolean;
    snapPulseId?: number;
    readOnly: boolean;
    atlas: JigsawImageAtlas | null;
    backgroundColor?: string;
    sourceBand?: SourceBand;
    mobiusSurface?: MobiusSurfaceSource;
    mobiusCopy?: MobiusPieceCopy;
    renderScale: number;
    jumpFlight?: JigsawPieceJumpFlight;
    pieceCenterX: number;
    pieceCenterY: number;
    bounds: PieceBounds;
    mask: PathSegment[];
    borderPath?: string;
    onPointerDown: (piece: number, event: PointerEvent<Element>) => void;
};

const JigsawPieceView = memo(function JigsawPieceView({
    elementRef,
    piece,
    copyKey,
    copyPrimary = true,
    left,
    top,
    width,
    height,
    zIndex,
    placed,
    active,
    snapped,
    snapPulseId,
    readOnly,
    atlas,
    backgroundColor,
    sourceBand,
    mobiusSurface,
    mobiusCopy,
    renderScale,
    jumpFlight,
    pieceCenterX,
    pieceCenterY,
    bounds,
    mask,
    borderPath,
    onPointerDown,
}: JigsawPieceViewProps) {
    return (
        <button
            ref={elementRef}
            type="button"
            className={`jigsawPiece ${placed ? 'placed' : 'unplaced'} ${active ? 'dragging' : ''} ${
                snapped ? 'snapped' : ''
            } ${jumpFlight ? 'jigsawPieceJump' : ''}`}
            data-piece={piece}
            data-piece-copy={copyKey}
            data-snap-pulse={snapped ? snapPulseId : undefined}
            data-jump-target={jumpFlight?.targetKind}
            disabled={readOnly}
            tabIndex={copyPrimary ? undefined : -1}
            aria-hidden={copyPrimary ? undefined : true}
            style={
                {
                    '--piece-left': `${left}px`,
                    '--piece-top': `${top}px`,
                    '--piece-width': `${width}px`,
                    '--piece-height': `${height}px`,
                    '--piece-z': zIndex,
                    ...(jumpFlight
                        ? {
                              '--jigsaw-jump-dx': `${jumpFlight.deltaX}px`,
                              '--jigsaw-jump-dy': `${jumpFlight.deltaY}px`,
                              '--jigsaw-jump-start-scale-x': jumpFlight.startScaleX,
                              '--jigsaw-jump-start-scale-y': jumpFlight.startScaleY,
                              '--jigsaw-jump-end-scale': jumpFlight.endScale,
                              '--jigsaw-jump-end-opacity': jumpFlight.endOpacity,
                              '--jigsaw-jump-duration': `${jumpPieceAnimationMs}ms`,
                          }
                        : {}),
                } as CSSProperties
            }
            aria-label={`Piece ${piece + 1}`}
        >
            <JigsawPieceSvg
                piece={piece}
                atlas={atlas}
                backgroundColor={backgroundColor}
                pieceCenter={{x: pieceCenterX, y: pieceCenterY}}
                bounds={bounds}
                mask={mask}
                borderPath={borderPath}
                mobiusCopy={mobiusCopy}
                renderScale={renderScale}
                readOnly={readOnly}
                onPointerDown={onPointerDown}
            />
        </button>
    );
}, areJigsawPieceViewPropsEqual);

function areJigsawPieceViewPropsEqual(previous: JigsawPieceViewProps, next: JigsawPieceViewProps) {
    return (
        previous.elementRef === next.elementRef &&
        previous.piece === next.piece &&
        previous.copyKey === next.copyKey &&
        previous.copyPrimary === next.copyPrimary &&
        previous.left === next.left &&
        previous.top === next.top &&
        previous.width === next.width &&
        previous.height === next.height &&
        previous.zIndex === next.zIndex &&
        previous.placed === next.placed &&
        previous.active === next.active &&
        previous.snapped === next.snapped &&
        previous.snapPulseId === next.snapPulseId &&
        previous.readOnly === next.readOnly &&
        previous.atlas === next.atlas &&
        previous.backgroundColor === next.backgroundColor &&
        previous.sourceBand === next.sourceBand &&
        previous.mobiusSurface === next.mobiusSurface &&
        previous.mobiusCopy === next.mobiusCopy &&
        previous.renderScale === next.renderScale &&
        previous.jumpFlight === next.jumpFlight &&
        previous.pieceCenterX === next.pieceCenterX &&
        previous.pieceCenterY === next.pieceCenterY &&
        previous.bounds === next.bounds &&
        previous.mask === next.mask &&
        previous.borderPath === next.borderPath &&
        previous.onPointerDown === next.onPointerDown
    );
}

type SourceBand = {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
};

type MobiusSurfaceSource = {
    surfaceSize: {width: number; height: number};
    period: number;
    orientation: 'vertical' | 'horizontal';
};

function SolvedImageCanvas({
    source,
    offset,
    size = {width: source.width, height: source.height},
    sourceBand,
    mobiusSurface,
    mirrorX = false,
    mirrorY = false,
}: {
    source: HTMLCanvasElement;
    offset: Coord;
    size?: {width: number; height: number};
    sourceBand?: SourceBand;
    mobiusSurface?: MobiusSurfaceSource;
    mirrorX?: boolean;
    mirrorY?: boolean;
}) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const backingScale = canvasBackingScale();
    const backingWidth = Math.max(1, Math.round(size.width * backingScale));
    const backingHeight = Math.max(1, Math.round(size.height * backingScale));

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = backingWidth;
        canvas.height = backingHeight;
        const context = canvas.getContext('2d');
        if (!context) return;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.scale(backingScale, backingScale);
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'high';
        context.save();
        if (mirrorX) {
            context.translate(size.width, 0);
            context.scale(-1, 1);
        }
        if (mirrorY) {
            context.translate(0, size.height);
            context.scale(1, -1);
        }
        if (mobiusSurface) {
            drawMobiusWrappedImageRegion(
                context,
                source,
                0,
                0,
                size.width,
                size.height,
                mobiusSurface,
            );
        } else {
            drawWrappedImageRegion(context, source, 0, 0, size.width, size.height, sourceBand);
        }
        context.restore();
    }, [
        backingHeight,
        backingScale,
        backingWidth,
        mirrorX,
        mirrorY,
        mobiusSurface,
        size.height,
        size.width,
        source,
        sourceBand,
    ]);
    return (
        <canvas
            ref={canvasRef}
            className="jigsawSolvedImage"
            width={backingWidth}
            height={backingHeight}
            style={{left: offset.x, top: offset.y, width: size.width, height: size.height}}
            aria-hidden="true"
        />
    );
}

function JigsawPieceSvg({
    piece,
    atlas,
    backgroundColor,
    pieceCenter,
    bounds,
    mask,
    borderPath,
    mobiusCopy,
    renderScale,
    readOnly,
    onPointerDown,
}: {
    piece: number;
    atlas: JigsawImageAtlas | null;
    backgroundColor?: string;
    pieceCenter: Coord;
    bounds: PieceBounds;
    mask: PathSegment[];
    borderPath?: string;
    mobiusCopy?: MobiusPieceCopy;
    renderScale: number;
    readOnly: boolean;
    onPointerDown: (piece: number, event: PointerEvent<Element>) => void;
}) {
    const rawClipId = useId();
    const clipId = `jigsaw-piece-clip-${rawClipId.replace(/:/g, '')}`;
    const path = useMemo(() => svgPathForPieceBounds(mask, bounds), [bounds, mask]);
    const visibleBorderPath = borderPath ?? path;
    const image = atlas ? atlasImagePlacement(atlas, pieceCenter, bounds, mobiusCopy) : null;
    const strokeWidth = Math.max(0.75, 1.35 / Math.max(0.1, renderScale));

    return (
        <svg
            className="jigsawPieceSvg"
            viewBox={`0 0 ${formatSvgNumber(bounds.width)} ${formatSvgNumber(bounds.height)}`}
            aria-hidden="true"
            focusable="false"
        >
            <defs>
                <clipPath id={clipId}>
                    <path d={path} />
                </clipPath>
            </defs>
            {backgroundColor ? (
                <rect
                    className="jigsawPieceSvgBackground"
                    x={0}
                    y={0}
                    width={bounds.width}
                    height={bounds.height}
                    fill={backgroundColor}
                    clipPath={`url(#${clipId})`}
                />
            ) : null}
            {image ? (
                <image
                    className="jigsawPieceSvgImage"
                    href={atlas!.url}
                    x={image.x}
                    y={image.y}
                    width={image.width}
                    height={image.height}
                    preserveAspectRatio="none"
                    clipPath={`url(#${clipId})`}
                />
            ) : null}
            {visibleBorderPath ? (
                <path
                    className="jigsawPieceBorder"
                    d={visibleBorderPath}
                    strokeWidth={strokeWidth}
                    vectorEffect="non-scaling-stroke"
                />
            ) : null}
            <path
                className="jigsawPieceHit"
                d={path}
                fill="transparent"
                pointerEvents={readOnly ? 'none' : 'fill'}
                onPointerDown={(event) => onPointerDown(piece, event)}
            />
        </svg>
    );
}

function svgPathForPieceBounds(mask: PathSegment[], bounds: PieceBounds) {
    return svgPathForMask(mask, {x: -bounds.left, y: -bounds.top});
}

function atlasImagePlacement(
    atlas: JigsawImageAtlas,
    pieceCenter: Coord,
    bounds: PieceBounds,
    mobiusCopy: MobiusPieceCopy | undefined,
) {
    const sourceX = pieceCenter.x + bounds.left;
    const sourceY = pieceCenter.y + bounds.top;
    if (atlas.kind === 'torus') {
        return {
            x: atlas.originX - sourceX,
            y: atlas.originY - sourceY,
            width: atlas.width,
            height: atlas.height,
        };
    }
    if (atlas.kind === 'mobius') {
        if (atlas.orientation === 'horizontal') {
            const period = mobiusCopy?.period ?? Math.floor(sourceX / atlas.surfaceWidth);
            const canonicalPeriod = positiveModulo(period, 2);
            const localSourceX = positiveModulo(sourceX, atlas.surfaceWidth);
            return {
                x: -(canonicalPeriod * atlas.surfaceWidth + localSourceX - atlas.originX),
                y: atlas.originY - sourceY,
                width: atlas.width,
                height: atlas.height,
            };
        }
        const period = mobiusCopy?.period ?? Math.floor(sourceY / atlas.surfaceHeight);
        const canonicalPeriod = positiveModulo(period, 2);
        const localSourceY = positiveModulo(sourceY, atlas.surfaceHeight);
        return {
            x: atlas.originX - sourceX,
            y: -(canonicalPeriod * atlas.surfaceHeight + localSourceY - atlas.originY),
            width: atlas.width,
            height: atlas.height,
        };
    }
    return {
        x: atlas.originX - sourceX,
        y: atlas.originY - sourceY,
        width: atlas.width,
        height: atlas.height,
    };
}

function useJigsawImageAtlas({
    board,
    source,
    planeSourceUrl,
    surfaceSize,
    mobiusOrientation,
}: {
    board: JigsawBoardArtifact;
    source: HTMLCanvasElement | null;
    planeSourceUrl?: string;
    surfaceSize: {width: number; height: number};
    mobiusOrientation: 'vertical' | 'horizontal';
}) {
    const atlasDescriptor = useMemo(
        () =>
            source
                ? limitAtlasBackingScaleToSource(
                      atlasDescriptorForBoard(board, surfaceSize, mobiusOrientation),
                      source,
                  )
                : atlasDescriptorForBoard(board, surfaceSize, mobiusOrientation),
        [board, mobiusOrientation, source, surfaceSize],
    );
    const [atlas, setAtlas] = useState<JigsawImageAtlas | null>(null);

    useEffect(() => {
        if (!source) {
            setAtlas(null);
            return;
        }
        let cancelled = false;
        void (async () => {
            const startedAt = performance.now();
            try {
                if (atlasDescriptor.kind === 'plane' && planeSourceUrl) {
                    measureJigsawPerformance(jigsawPerformanceNames.atlas, startedAt, {
                        kind: atlasDescriptor.kind,
                        width: atlasDescriptor.width,
                        height: atlasDescriptor.height,
                        backingScale: 1,
                        reusedSource: true,
                    });
                    if (cancelled) return;
                    setAtlas({...atlasDescriptor, backingScale: 1, url: planeSourceUrl});
                    requestAnimationFrame(() =>
                        measureJigsawPerformance(jigsawPerformanceNames.atlasFirstPaint, startedAt, {
                            kind: atlasDescriptor.kind,
                            reusedSource: true,
                        }),
                    );
                    return;
                }
                const drawStartedAt = performance.now();
                const canvas = createAtlasCanvas(source, atlasDescriptor);
                measureJigsawPerformance(jigsawPerformanceNames.atlasDraw, drawStartedAt, {
                    kind: atlasDescriptor.kind,
                    width: canvas.width,
                    height: canvas.height,
                });
                const url = await canvasToObjectUrl(canvas);
                measureJigsawPerformance(jigsawPerformanceNames.atlas, startedAt, {
                    kind: atlasDescriptor.kind,
                    width: canvas.width,
                    height: canvas.height,
                    backingScale: atlasDescriptor.backingScale,
                });
                if (cancelled) {
                    URL.revokeObjectURL(url);
                    return;
                }
                setAtlas({...atlasDescriptor, url});
                requestAnimationFrame(() =>
                    measureJigsawPerformance(jigsawPerformanceNames.atlasFirstPaint, startedAt, {
                        kind: atlasDescriptor.kind,
                    }),
                );
            } catch {
                if (!cancelled) setAtlas(null);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [atlasDescriptor, planeSourceUrl, source]);

    useEffect(() => {
        return () => {
            if (atlas?.url.startsWith('blob:')) URL.revokeObjectURL(atlas.url);
        };
    }, [atlas]);

    return atlas;
}

type JigsawImageAtlasDescriptor =
    | Omit<Extract<JigsawImageAtlas, {kind: 'plane'}>, 'url'>
    | Omit<Extract<JigsawImageAtlas, {kind: 'torus'}>, 'url'>
    | Omit<Extract<JigsawImageAtlas, {kind: 'mobius'}>, 'url'>;

function limitAtlasBackingScaleToSource(
    descriptor: JigsawImageAtlasDescriptor,
    source: HTMLCanvasElement,
): JigsawImageAtlasDescriptor {
    const usefulWidth =
        descriptor.kind === 'plane'
            ? descriptor.width
            : descriptor.kind === 'torus'
              ? descriptor.tileWidth
              : descriptor.surfaceWidth;
    const usefulHeight =
        descriptor.kind === 'plane'
            ? descriptor.height
            : descriptor.kind === 'torus'
              ? descriptor.tileHeight
              : descriptor.surfaceHeight;
    const usefulScale = Math.min(
        source.width / Math.max(1, usefulWidth),
        source.height / Math.max(1, usefulHeight),
    );
    return {
        ...descriptor,
        backingScale: Math.max(1, Math.min(descriptor.backingScale, usefulScale)),
    };
}

function atlasDescriptorForBoard(
    board: JigsawBoardArtifact,
    surfaceSize: {width: number; height: number},
    mobiusOrientation: 'vertical' | 'horizontal',
): JigsawImageAtlasDescriptor {
    const wrapMargin = atlasWrapMarginForBoard(board, surfaceSize, mobiusOrientation);
    const originX = -wrapMargin.x;
    const originY = -wrapMargin.y;
    if (board.surface === 'torus') {
        const width = surfaceSize.width + wrapMargin.x * 2;
        const height = surfaceSize.height + wrapMargin.y * 2;
        return withAtlasBackingScale({
            kind: 'torus',
            width,
            height,
            originX,
            originY,
            tileWidth: surfaceSize.width,
            tileHeight: surfaceSize.height,
        });
    }
    if (board.surface === 'mobius') {
        return mobiusOrientation === 'horizontal'
            ? withAtlasBackingScale({
                  kind: 'mobius',
                  width: surfaceSize.width * 2 + wrapMargin.x * 2,
                  height: surfaceSize.height + wrapMargin.y * 2,
                  originX,
                  originY,
                  surfaceWidth: surfaceSize.width,
                  surfaceHeight: surfaceSize.height,
                  orientation: mobiusOrientation,
              })
            : withAtlasBackingScale({
                  kind: 'mobius',
                  width: surfaceSize.width + wrapMargin.x * 2,
                  height: surfaceSize.height * 2 + wrapMargin.y * 2,
                  originX,
                  originY,
                  surfaceWidth: surfaceSize.width,
                  surfaceHeight: surfaceSize.height,
                  orientation: mobiusOrientation,
              });
    }
    return withAtlasBackingScale({
        kind: 'plane',
        width: board.imageSize.width,
        height: board.imageSize.height,
        originX: 0,
        originY: 0,
    });
}

function atlasWrapMarginForBoard(
    board: JigsawBoardArtifact,
    surfaceSize: {width: number; height: number},
    mobiusOrientation: 'vertical' | 'horizontal',
): {x: number; y: number} {
    if (board.surface !== 'torus' && board.surface !== 'mobius') return {x: 0, y: 0};
    const mainSize =
        board.surface === 'mobius'
            ? mobiusOrientation === 'horizontal'
                ? {width: surfaceSize.width * 2, height: surfaceSize.height}
                : {width: surfaceSize.width, height: surfaceSize.height * 2}
            : surfaceSize;
    let left = 0;
    let right = 0;
    let top = 0;
    let bottom = 0;
    for (const piece of board.pieces) {
        const pieceLeft = piece.center.x + piece.bounds.left;
        const pieceTop = piece.center.y + piece.bounds.top;
        const pieceRight = pieceLeft + piece.bounds.width;
        const pieceBottom = pieceTop + piece.bounds.height;
        left = Math.max(left, -pieceLeft);
        right = Math.max(right, pieceRight - mainSize.width);
        top = Math.max(top, -pieceTop);
        bottom = Math.max(bottom, pieceBottom - mainSize.height);
    }
    return {
        x: Math.ceil(Math.max(left, right, 0)) + atlasWrapMarginPadding,
        y: Math.ceil(Math.max(top, bottom, 0)) + atlasWrapMarginPadding,
    };
}

function withAtlasBackingScale<T extends Omit<JigsawImageAtlasDescriptor, 'backingScale'>>(
    descriptor: T,
): T & {backingScale: number} {
    return {
        ...descriptor,
        backingScale: atlasBackingScaleForSize(descriptor.width, descriptor.height),
    };
}

function atlasBackingScaleForSize(width: number, height: number) {
    const targetScale = canvasBackingScale();
    const edgeScale = Math.min(
        maxAtlasCanvasEdge / Math.max(1, width),
        maxAtlasCanvasEdge / Math.max(1, height),
    );
    const areaScale = Math.sqrt(maxAtlasCanvasPixelsForDevice() / Math.max(1, width * height));
    return Math.max(1, Math.min(targetScale, edgeScale, areaScale));
}

function createAtlasCanvas(source: HTMLCanvasElement, descriptor: JigsawImageAtlasDescriptor) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(descriptor.width * descriptor.backingScale));
    canvas.height = Math.max(1, Math.round(descriptor.height * descriptor.backingScale));
    const context = canvas.getContext('2d');
    if (!context) return canvas;
    context.scale(descriptor.backingScale, descriptor.backingScale);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    if (descriptor.kind === 'torus') {
        drawWrappedImageRegionAt(
            context,
            source,
            descriptor.originX,
            descriptor.originY,
            0,
            0,
            descriptor.width,
            descriptor.height,
            {width: descriptor.tileWidth, height: descriptor.tileHeight},
        );
        return canvas;
    }
    if (descriptor.kind === 'mobius') {
        drawMobiusWrappedImageRegion(
            context,
            source,
            descriptor.originX,
            descriptor.originY,
            descriptor.width,
            descriptor.height,
            {
                surfaceSize: {
                    width: descriptor.surfaceWidth,
                    height: descriptor.surfaceHeight,
                },
                period: 0,
                orientation: descriptor.orientation,
            },
        );
        return canvas;
    }
    context.drawImage(source, 0, 0, descriptor.width, descriptor.height);
    return canvas;
}

function canvasToObjectUrl(canvas: HTMLCanvasElement): Promise<string> {
    return new Promise((resolve, reject) => {
        const encodeStartedAt = performance.now();
        canvas.toBlob((blob) => {
            measureJigsawPerformance(jigsawPerformanceNames.atlasEncode, encodeStartedAt, {
                width: canvas.width,
                height: canvas.height,
                bytes: blob?.size ?? 0,
            });
            if (!blob) {
                reject(new Error('Could not create jigsaw image atlas.'));
                return;
            }
            const urlStartedAt = performance.now();
            const url = URL.createObjectURL(blob);
            measureJigsawPerformance(jigsawPerformanceNames.atlasObjectUrl, urlStartedAt, {
                bytes: blob.size,
            });
            resolve(url);
        }, 'image/png');
    });
}

function formatSvgNumber(value: number) {
    return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/\.?0+$/, '');
}

function canvasBackingScale() {
    if (typeof window === 'undefined') return 1;
    return Math.max(
        1,
        Math.min(
            maxCanvasBackingScale,
            Math.ceil(window.devicePixelRatio * canvasBackingReferenceZoom),
        ),
    );
}

function maxAtlasCanvasPixelsForDevice() {
    if (typeof navigator === 'undefined') return maxDesktopAtlasCanvasPixels;
    const deviceMemory = (navigator as Navigator & {deviceMemory?: number}).deviceMemory;
    const mobile = /Android|Mobile|iPhone|iPad/i.test(navigator.userAgent);
    return mobile || (deviceMemory !== undefined && deviceMemory <= 4)
        ? maxMobileAtlasCanvasPixels
        : maxDesktopAtlasCanvasPixels;
}

function drawWrappedImageRegion(
    context: CanvasRenderingContext2D,
    source: HTMLCanvasElement,
    sourceX: number,
    sourceY: number,
    width: number,
    height: number,
    sourceBand?: SourceBand,
) {
    drawWrappedImageRegionAt(context, source, sourceX, sourceY, 0, 0, width, height, sourceBand);
}

function drawImageRegion(
    context: CanvasRenderingContext2D,
    source: HTMLCanvasElement,
    sourceX: number,
    sourceY: number,
    width: number,
    height: number,
) {
    if (source.width <= 0 || source.height <= 0 || width <= 0 || height <= 0) return;
    const sx = clamp(sourceX, 0, source.width);
    const sy = clamp(sourceY, 0, source.height);
    const right = clamp(sourceX + width, 0, source.width);
    const bottom = clamp(sourceY + height, 0, source.height);
    const drawWidth = right - sx;
    const drawHeight = bottom - sy;
    if (drawWidth <= 0 || drawHeight <= 0) return;
    context.drawImage(
        source,
        sx,
        sy,
        drawWidth,
        drawHeight,
        sx - sourceX,
        sy - sourceY,
        drawWidth,
        drawHeight,
    );
}

function drawWrappedImageRegionAt(
    context: CanvasRenderingContext2D,
    source: HTMLCanvasElement,
    sourceX: number,
    sourceY: number,
    destX: number,
    destY: number,
    width: number,
    height: number,
    sourceBand?: SourceBand,
) {
    if (source.width <= 0 || source.height <= 0 || width <= 0 || height <= 0) return;
    const bandX = sourceBand?.x ?? 0;
    const bandY = sourceBand?.y ?? 0;
    const bandWidth = sourceBand?.width ?? source.width;
    const bandHeight = sourceBand?.height ?? source.height;

    let drawnX = 0;
    while (drawnX < width - 1e-6) {
        const tileX = positiveModulo(sourceX + drawnX, bandWidth);
        const chunkWidth = Math.min(width - drawnX, bandWidth - tileX);
        let drawnY = 0;
        while (drawnY < height - 1e-6) {
            const tileY = positiveModulo(sourceY + drawnY, bandHeight);
            const chunkHeight = Math.min(height - drawnY, bandHeight - tileY);
            context.drawImage(
                source,
                bandX + tileX,
                bandY + tileY,
                chunkWidth,
                chunkHeight,
                destX + drawnX,
                destY + drawnY,
                chunkWidth,
                chunkHeight,
            );
            drawnY += chunkHeight;
        }
        drawnX += chunkWidth;
    }
}

function drawMobiusWrappedImageRegion(
    context: CanvasRenderingContext2D,
    source: HTMLCanvasElement,
    sourceX: number,
    sourceY: number,
    width: number,
    height: number,
    mobius: MobiusSurfaceSource,
) {
    if (source.width <= 0 || source.height <= 0 || width <= 0 || height <= 0) return;
    const {surfaceSize, period: displayPeriod} = mobius;
    const displayBack = mobiusPeriodBack(displayPeriod);

    if (mobius.orientation === 'horizontal') {
        let drawnX = 0;
        while (drawnX < width - 1e-6) {
            const logicalX = sourceX + drawnX + displayPeriod * surfaceSize.width;
            const period = Math.floor(logicalX / surfaceSize.width);
            const bandBack = mobiusPeriodBack(period);
            const tileX = positiveModulo(logicalX, surfaceSize.width);
            const chunkWidth = Math.min(width - drawnX, surfaceSize.width - tileX);
            const sourceTileX =
                period < 0 && bandBack ? surfaceSize.width - tileX - chunkWidth : tileX;

            context.save();
            if (bandBack !== displayBack) {
                context.translate(0, height);
                context.scale(1, -1);
            }
            if (period < 0 && bandBack) {
                context.translate(2 * drawnX + chunkWidth, 0);
                context.scale(-1, 1);
            }
            drawMobiusWrappedImageRegionY(
                context,
                source,
                sourceTileX,
                sourceY,
                drawnX,
                0,
                chunkWidth,
                height,
                {
                    x: bandBack ? surfaceSize.width : 0,
                    width: surfaceSize.width,
                },
                bandBack,
            );
            context.restore();
            drawnX += chunkWidth;
        }
        return;
    }

    let drawnY = 0;
    while (drawnY < height - 1e-6) {
        const logicalY = sourceY + drawnY + displayPeriod * surfaceSize.height;
        const period = Math.floor(logicalY / surfaceSize.height);
        const bandBack = mobiusPeriodBack(period);
        const tileY = positiveModulo(logicalY, surfaceSize.height);
        const chunkHeight = Math.min(height - drawnY, surfaceSize.height - tileY);
        const sourceTileY =
            period < 0 && bandBack ? surfaceSize.height - tileY - chunkHeight : tileY;

        context.save();
        if (bandBack !== displayBack) {
            context.translate(width, 0);
            context.scale(-1, 1);
        }
        if (period < 0 && bandBack) {
            context.translate(0, 2 * drawnY + chunkHeight);
            context.scale(1, -1);
        }
        drawMobiusWrappedImageRegionX(
            context,
            source,
            sourceX,
            sourceTileY,
            0,
            drawnY,
            width,
            chunkHeight,
            {
                y: bandBack ? surfaceSize.height : 0,
                height: surfaceSize.height,
            },
            bandBack,
        );
        context.restore();
        drawnY += chunkHeight;
    }
}

function drawMobiusWrappedImageRegionY(
    context: CanvasRenderingContext2D,
    source: HTMLCanvasElement,
    sourceX: number,
    sourceY: number,
    destX: number,
    destY: number,
    width: number,
    height: number,
    sourceBand: SourceBand,
    reflectSourceY: boolean,
) {
    if (!reflectSourceY) {
        drawWrappedImageRegionAt(
            context,
            source,
            sourceX,
            sourceY,
            destX,
            destY,
            width,
            height,
            sourceBand,
        );
        return;
    }

    let drawnY = 0;
    while (drawnY < height - 1e-6) {
        const logicalY = sourceY + drawnY;
        const localY = positiveModulo(logicalY, source.height);
        const chunkHeight = Math.min(height - drawnY, localY === 0 ? source.height : localY);
        const tileY = positiveModulo(source.height - localY - chunkHeight, source.height);
        drawWrappedImageRegionAt(
            context,
            source,
            sourceX,
            tileY,
            destX,
            destY + drawnY,
            width,
            chunkHeight,
            sourceBand,
        );
        drawnY += chunkHeight;
    }
}

function drawMobiusWrappedImageRegionX(
    context: CanvasRenderingContext2D,
    source: HTMLCanvasElement,
    sourceX: number,
    sourceY: number,
    destX: number,
    destY: number,
    width: number,
    height: number,
    sourceBand: SourceBand,
    reflectSourceX: boolean,
) {
    if (!reflectSourceX) {
        drawWrappedImageRegionAt(
            context,
            source,
            sourceX,
            sourceY,
            destX,
            destY,
            width,
            height,
            sourceBand,
        );
        return;
    }

    let drawnX = 0;
    while (drawnX < width - 1e-6) {
        const logicalX = sourceX + drawnX;
        const localX = positiveModulo(logicalX, source.width);
        const chunkWidth = Math.min(width - drawnX, localX === 0 ? source.width : localX);
        const tileX = positiveModulo(source.width - localX - chunkWidth, source.width);
        drawWrappedImageRegionAt(
            context,
            source,
            tileX,
            sourceY,
            destX + drawnX,
            destY,
            chunkWidth,
            height,
            sourceBand,
        );
        drawnX += chunkWidth;
    }
}

function useJigsawSourceCanvas(board: JigsawBoardArtifact) {
    const stockSource = useMemo(
        () => (board.image === 'artifact:image' ? null : createStockHueCanvas(board.imageSize)),
        [board.image, board.imageSize],
    );
    const [artifactSource, setArtifactSource] = useState<HTMLCanvasElement | null>(null);
    const imageArtifact = board.image === 'artifact:image' ? currentJigsawImage() : null;
    const imageDataUrl = imageArtifact?.dataUrl;

    useEffect(() => {
        if (board.image !== 'artifact:image' || !imageDataUrl) {
            setArtifactSource(null);
            return;
        }
        let cancelled = false;
        void canvasFromImageDataUrl(imageDataUrl, board.imageSize).then(
            (canvas) => {
                if (!cancelled) setArtifactSource(canvas);
            },
            () => {
                if (!cancelled) setArtifactSource(null);
            },
        );
        return () => {
            cancelled = true;
        };
    }, [board.image, board.imageSize, imageDataUrl]);

    return board.image === 'artifact:image' ? artifactSource : stockSource;
}

function canvasFromImageDataUrl(
    dataUrl: string,
    size: {width: number; height: number},
): Promise<HTMLCanvasElement> {
    return new Promise((resolve, reject) => {
        const decodeStartedAt = performance.now();
        const image = new Image();
        image.onload = () => {
            measureJigsawPerformance(jigsawPerformanceNames.imageDecode, decodeStartedAt, {
                sourceWidth: image.naturalWidth,
                sourceHeight: image.naturalHeight,
            });
            const canvasStartedAt = performance.now();
            const canvas = document.createElement('canvas');
            canvas.width = size.width;
            canvas.height = size.height;
            const context = canvas.getContext('2d');
            if (!context) {
                reject(new Error('Could not render jigsaw image.'));
                return;
            }
            context.imageSmoothingEnabled = true;
            context.imageSmoothingQuality = 'high';
            context.drawImage(image, 0, 0, size.width, size.height);
            measureJigsawPerformance(jigsawPerformanceNames.sourceCanvas, canvasStartedAt, {
                width: canvas.width,
                height: canvas.height,
            });
            resolve(canvas);
        };
        image.onerror = () => reject(new Error('Could not load jigsaw image.'));
        image.src = dataUrl;
    });
}

function createStockHueCanvas(size: {width: number; height: number}) {
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) return canvas;
    const image = context.createImageData(size.width, size.height);
    for (let y = 0; y < size.height; y++) {
        const lightness = 30 + (y / Math.max(1, size.height - 1)) * 40;
        for (let x = 0; x < size.width; x++) {
            const hue = (x / Math.max(1, size.width - 1)) * 360;
            const [r, g, b] = hslToRgb(hue, 78, lightness);
            const offset = (y * size.width + x) * 4;
            image.data[offset] = r;
            image.data[offset + 1] = g;
            image.data[offset + 2] = b;
            image.data[offset + 3] = 255;
        }
    }
    context.putImageData(image, 0, 0);
    return canvas;
}

function drawMaskPath(context: CanvasRenderingContext2D, mask: PathSegment[], bounds: PieceBounds) {
    context.beginPath();
    const [first, ...rest] = mask;
    if (!first) {
        context.rect(0, 0, bounds.width, bounds.height);
        return;
    }
    context.moveTo(first.to.x - bounds.left, first.to.y - bounds.top);
    for (const segment of rest) {
        if (segment.type === 'Quadratic') {
            context.quadraticCurveTo(
                segment.control.x - bounds.left,
                segment.control.y - bounds.top,
                segment.to.x - bounds.left,
                segment.to.y - bounds.top,
            );
        } else if (segment.type === 'Cubic') {
            context.bezierCurveTo(
                segment.control1.x - bounds.left,
                segment.control1.y - bounds.top,
                segment.control2.x - bounds.left,
                segment.control2.y - bounds.top,
                segment.to.x - bounds.left,
                segment.to.y - bounds.top,
            );
        } else {
            context.lineTo(segment.to.x - bounds.left, segment.to.y - bounds.top);
        }
    }
    context.closePath();
}

function hslToRgb(hue: number, saturation: number, lightness: number) {
    const h = (((hue % 360) + 360) % 360) / 360;
    const s = saturation / 100;
    const l = lightness / 100;
    if (s === 0) {
        const value = Math.round(l * 255);
        return [value, value, value] as const;
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [
        Math.round(hueToRgb(p, q, h + 1 / 3) * 255),
        Math.round(hueToRgb(p, q, h) * 255),
        Math.round(hueToRgb(p, q, h - 1 / 3) * 255),
    ] as const;
}

function hueToRgb(p: number, q: number, t: number) {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
}

function snapThresholdForPointer(threshold: number, pointerType: string) {
    return pointerType === 'touch' ? threshold * touchSnapThresholdMultiplier : threshold;
}

function tapMoveToleranceForPointer(pointerType: string) {
    return pointerType === 'touch' ? touchTapMoveTolerancePx : tapMoveTolerancePx;
}

function doubleTapMaxDelayForPointer(pointerType: string) {
    return pointerType === 'touch' ? touchDoubleTapMaxDelayMs : doubleTapMaxDelayMs;
}

function doubleTapDistanceToleranceForPointer(pointerType: string) {
    return pointerType === 'touch'
        ? touchDoubleTapDistanceTolerancePx
        : doubleTapDistanceTolerancePx;
}

function releasePointerCapture(event: PointerEvent<HTMLElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
    }
}

function eventTargetIsInTorusViewport(target: EventTarget | null) {
    return typeof Element !== 'undefined' && target instanceof Element
        ? Boolean(target.closest('.jigsawTorusViewport'))
        : false;
}

function torusPanCoord(pan: TorusViewport): Coord {
    return {x: pan.panX, y: pan.panY};
}

function pairedMobiusLogicalDropPosition(
    visualPosition: Coord,
    pan: Coord,
    surfaceSize: {width: number; height: number},
    orientation: 'vertical' | 'horizontal',
): Coord {
    if (orientation === 'horizontal') {
        return {
            x: positiveModulo(visualPosition.x - pan.x, surfaceSize.width * 2),
            y: clamp(visualPosition.y, 0, surfaceSize.height),
        };
    }
    return {
        x: clamp(visualPosition.x, 0, surfaceSize.width),
        y: positiveModulo(visualPosition.y - pan.y, surfaceSize.height * 2),
    };
}

function nearestEquivalentPairedMobiusPoint(
    point: Coord,
    reference: Coord,
    surfaceSize: {width: number; height: number},
    orientation: 'vertical' | 'horizontal',
): Coord {
    if (orientation === 'horizontal') {
        const period = surfaceSize.width * 2;
        return {
            x: point.x + Math.round((reference.x - point.x) / period) * period,
            y: point.y,
        };
    }
    const period = surfaceSize.height * 2;
    return {
        x: point.x,
        y: point.y + Math.round((reference.y - point.y) / period) * period,
    };
}

function torusImageTiles(pan: TorusViewport, imageSize: {width: number; height: number}): Coord[] {
    const base = {
        x: positiveModulo(pan.panX, imageSize.width),
        y: positiveModulo(pan.panY, imageSize.height),
    };
    return [
        {x: base.x - imageSize.width, y: base.y - imageSize.height},
        {x: base.x, y: base.y - imageSize.height},
        {x: base.x + imageSize.width, y: base.y - imageSize.height},
        {x: base.x - imageSize.width, y: base.y},
        {x: base.x, y: base.y},
        {x: base.x + imageSize.width, y: base.y},
        {x: base.x - imageSize.width, y: base.y + imageSize.height},
        {x: base.x, y: base.y + imageSize.height},
        {x: base.x + imageSize.width, y: base.y + imageSize.height},
    ];
}

function mobiusImageTiles(
    pan: TorusViewport,
    surfaceSize: {width: number; height: number},
    orientation: 'vertical' | 'horizontal',
): Array<{key: string; position: Coord; period: number; back: boolean}> {
    if (orientation === 'horizontal') {
        const basePeriod = Math.floor(pan.panX / surfaceSize.width);
        const localX = pan.panX - basePeriod * surfaceSize.width;
        return [-1, 0, 1].map((tile) => {
            const period = basePeriod + tile;
            const back = mobiusPeriodBack(period);
            return {
                key: String(tile),
                position: {x: localX + tile * surfaceSize.width, y: 0},
                period,
                back,
            };
        });
    }
    const basePeriod = Math.floor(pan.panY / surfaceSize.height);
    const localY = pan.panY - basePeriod * surfaceSize.height;
    return [-1, 0, 1].map((tile) => {
        const period = basePeriod + tile;
        const back = mobiusPeriodBack(period);
        return {
            key: String(tile),
            position: {x: 0, y: localY + tile * surfaceSize.height},
            period,
            back,
        };
    });
}

function boardSpaceFor(
    imageSize: {width: number; height: number},
    pieceSize: {width: number; height: number},
) {
    const padding = Math.max(pieceSize.width, pieceSize.height) * 1.45;
    const imageOffset = {x: padding, y: padding};
    const boardSpace: JigsawBoardSpace = {
        width: imageSize.width + padding * 2,
        height: imageSize.height + padding * 2,
    };
    return {boardSpace, imageOffset};
}

function arrangeLocalUnplacedPieces(
    board: JigsawBoardArtifact,
    pieces: number[],
    surfaceSize: {width: number; height: number},
    seed: number,
) {
    const previewMargin = shufflePreviewMarginForStage(surfaceSize);
    const arranged = arrangeUnplacedPieces(
        board,
        localUnplacedDisplayPieces(board, pieces, seed),
        surfaceSize,
        seed,
        previewMargin,
    );
    const result = new Map<number, Coord>();
    for (const [piece, position] of arranged) {
        result.set(piece, position);
    }
    return result;
}

export function createInitialJigsawBoardLocalLayout(): JigsawBoardLocalLayout {
    const board = currentJigsawBoard();
    const surfaceSize = surfaceSizeForBoard(board);
    const layout = buildPuzzleLayout(board, {positions: {}, connections: {}});
    const pieces = unplacedPieces(board, layout);
    return {
        board,
        seed: initialLocalLayoutSeed,
        positions: arrangeLocalUnplacedPieces(board, pieces, surfaceSize, initialLocalLayoutSeed),
    };
}

export function reshuffleJigsawBoardLocalLayout(
    current: JigsawBoardLocalLayout,
    state: JigsawState,
    positionVersions?: Map<number, string>,
): JigsawBoardLocalLayout {
    const board = currentJigsawBoard();
    const surfaceSize = surfaceSizeForBoard(board);
    const layout = buildPuzzleLayout(board, state, {positionVersions});
    const pieces = unplacedPieces(board, layout);
    const seed = current.seed + 1;
    return {
        board,
        seed,
        positions: arrangeLocalUnplacedPieces(board, pieces, surfaceSize, seed),
    };
}

function stagedUnplacedPiece(
    board: JigsawBoardArtifact,
    positions: Map<number, Coord>,
    representative: number,
) {
    if (positions.has(representative)) return representative;
    const paired = pairedPiece(board, representative);
    return paired !== null && positions.has(paired) ? paired : null;
}

function imageToCanvas(point: Coord, imageOffset: Coord) {
    return add(point, imageOffset);
}

function canvasToImage(point: Coord, imageOffset: Coord) {
    return subtract(point, imageOffset);
}

function screenToCanvas(clientX: number, clientY: number, rect: DOMRect, viewport: JigsawViewport) {
    return {
        x: (clientX - rect.left - viewport.panX) / viewport.zoom,
        y: (clientY - rect.top - viewport.panY) / viewport.zoom,
    };
}

function maxZoomForViewport(
    pieceSize: {width: number; height: number},
    viewportSize: {width: number; height: number},
) {
    const averagePieceWidth = Math.max(1, pieceSize.width);
    const targetPieceWidth = Math.max(1, viewportSize.width * 0.1);
    return clamp(targetPieceWidth / averagePieceWidth, minMaxZoom, absoluteMaxZoom);
}

function clamp(value: number, min: number, max: number) {
    return Math.max(min, Math.min(max, value));
}
