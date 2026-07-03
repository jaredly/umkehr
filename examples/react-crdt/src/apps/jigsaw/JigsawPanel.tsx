import {
    memo,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type RefObject,
    type PointerEvent,
} from 'react';
import {useValue} from 'umkehr/react';
import type {AppEditorContext, GridSlot} from '../../lib/crdtApp';
import type {CrdtMeta} from 'umkehr/crdt';
import {currentJigsawBoard, currentJigsawImage, type JigsawBoardArtifact, type PieceBounds} from './artifacts';
import type {Coord, JigsawEphemeralData, JigsawState, PathSegment} from './model';
import {
    add,
    arrangeUnplacedPieces,
    buildPuzzleLayout,
    canonicalMobiusPoint,
    canonicalTorusPoint,
    connectionPatch,
    distance,
    draggedMobiusPairsOutsideSurface,
    estimatedPieceSize,
    horizontallyLockedMobiusLoopPositions,
    isPairedMobiusBoard,
    isInsideTorusViewport,
    mobiusDisplayPoint,
    mobiusDistance,
    mobiusLogicalDropPosition,
    mobiusPairPosition,
    outerPosition,
    pairedPiece,
    nearestEquivalentPoint,
    nearestEquivalentMobiusPoint,
    positionPatch,
    positionsForComponent,
    positionsForSnap,
    positiveModulo,
    rectForPiece,
    rectsOverlap,
    shouldRenderLayoutPiece,
    snapCandidates,
    snapThreshold,
    subtract,
    surfacePosition,
    surfaceSizeForBoard,
    torusPieceCopies,
    unplacedPieces,
    validConnections,
    wrappedDistance,
    type ComponentPlacementSpace,
    type SnapDiagnostic,
} from './jigsaw';
import {JigsawMinimap, type JigsawBoardSpace, type JigsawViewport} from './JigsawMinimap';

type DragState = {
    board: JigsawBoardArtifact;
    connections: ReturnType<typeof validConnections>;
    visualFlip: {x: boolean; y: boolean};
    pointerId: number;
    component: number[];
    anchor: number;
    currentPointer: Coord;
    pointerOffset: Coord;
    pieceOffsets: Map<number, Coord>;
    originSpace: DragSpace;
    previewSpace: DragSpace;
};

type DragSpace = 'outer' | 'surface';

type PanState = {
    pointerId: number;
    mode: 'outer' | 'surface';
    startX: number;
    startY: number;
    panX: number;
    panY: number;
};

type TorusViewport = {
    panX: number;
    panY: number;
};

type LocalLayoutState = {
    board: JigsawBoardArtifact;
    seed: number;
    positions: Map<number, Coord>;
};

type SnapPulse = {
    id: number;
    pieces: Set<number>;
};

const minZoom = 0.1;
const maxZoom = 2.5;
const wheelZoomInFactor = 1.08;
const wheelZoomOutFactor = 0.92;
const remoteMoveAnimationMs = 240;
const maxCanvasBackingScale = 4;
const initialLocalLayoutSeed = 1;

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

function hasCrdtMeta(
    editor: AppEditorContext<JigsawState, 'type', JigsawEphemeralData>,
): editor is EditorWithCrdtMeta {
    return 'useCrdtMeta' in editor && typeof (editor as {useCrdtMeta?: unknown}).useCrdtMeta === 'function';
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

function latestMetaTimestamp(meta: CrdtMeta | undefined): string | undefined {
    if (!meta) return undefined;
    switch (meta.kind) {
        case 'primitive':
            return meta.ts;
        case 'object':
            return maxTimestamp([meta.created, ...Object.values(meta.fields).map(latestMetaTimestamp)]);
        case 'record':
            return maxTimestamp([meta.created, ...Object.values(meta.entries).map(latestMetaTimestamp)]);
        case 'array':
            return maxTimestamp([
                meta.created,
                ...Object.values(meta.items).map((item) =>
                    item.kind === 'live'
                        ? maxTimestamp([item.order.ts, latestMetaTimestamp(item.value)])
                        : item.deleted,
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
    return values.filter((value): value is string => value !== undefined).sort().at(-1);
}

export function JigsawPanel({
    editor,
    title,
    gridSlot = 'full',
    readOnly = false,
}: {
    editor: AppEditorContext<JigsawState, 'type', JigsawEphemeralData>;
    actor: string;
    title: string;
    gridSlot?: GridSlot | 'full';
    readOnly?: boolean;
}) {
    const board = currentJigsawBoard();
    const positions = useValue(editor.$.positions);
    const connections = useValue(editor.$.connections);
    const sourceImage = useJigsawSourceCanvas(board);
    const isTorusBoard = board.surface === 'torus';
    const isMobiusBoard = board.surface === 'mobius';
    const isPairedMobius = isPairedMobiusBoard(board);
    const isSurfaceBoard = isTorusBoard || isMobiusBoard;
    const surfaceSize = useMemo(() => surfaceSizeForBoard(board), [board]);
    const state = useMemo(() => ({positions, connections}), [connections, positions]);
    const positionVersions = useJigsawPositionVersions(editor);
    const layout = useMemo(
        () => buildPuzzleLayout(board, state, {positionVersions}),
        [board, positionVersions, state],
    );
    const pieceSize = useMemo(() => estimatedPieceSize(board), [board]);
    const boardGeometry = useMemo(() => boardSpaceFor(surfaceSize, pieceSize), [pieceSize, surfaceSize]);
    const threshold = useMemo(() => snapThreshold(board), [board]);
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const pieceRefs = useRef(new Map<number, HTMLElement>());
    const pieceElementRefs = useMemo(
        () =>
            board.pieces.map(
                (_piece, index) => (element: HTMLButtonElement | null) =>
                    setPieceElement(pieceRefs.current, index, element),
            ),
        [board],
    );
    const [viewportSize, setViewportSize] = useState({width: 1, height: 1});
    const [viewport, setViewport] = useState<JigsawViewport>({panX: 0, panY: 0, zoom: 1});
    const [torusViewport, setTorusViewport] = useState<TorusViewport>({panX: 0, panY: 0});
    const [viewportInitialized, setViewportInitialized] = useState(false);
    const unplaced = useMemo(() => unplacedPieces(board, layout), [board, layout]);
    const [localLayout, setLocalLayout] = useState<LocalLayoutState>(() => ({
        board,
        seed: initialLocalLayoutSeed,
        positions: arrangeLocalUnplacedPieces(board, unplaced, surfaceSize, initialLocalLayoutSeed),
    }));
    const [drag, setDrag] = useState<DragState | null>(null);
    const [pan, setPan] = useState<PanState | null>(null);
    const [draggingMinimap, setDraggingMinimap] = useState(false);
    const [snapPulse, setSnapPulse] = useState<SnapPulse | null>(null);
    const [localMoveAnimationNonce, setLocalMoveAnimationNonce] = useState(0);
    const [showPreviewImage, setShowPreviewImage] = useState(false);
    const localPositions = localLayout.positions;

    useEffect(() => {
        setTorusViewport({panX: 0, panY: 0});
    }, [isSurfaceBoard, surfaceSize.height, surfaceSize.width]);

    useEffect(() => {
        const element = viewportRef.current;
        if (!element) return;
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
    }, [boardGeometry.boardSpace.height, boardGeometry.boardSpace.width, viewportInitialized, viewportSize]);

    useEffect(() => {
        const element = viewportRef.current;
        if (!element) return;
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            if (event.ctrlKey || event.metaKey) {
                const rect = element.getBoundingClientRect();
                const before = screenToCanvas(event.clientX, event.clientY, rect, viewport);
                const nextZoom = clamp(
                    viewport.zoom * (event.deltaY > 0 ? wheelZoomOutFactor : wheelZoomInFactor),
                    minZoom,
                    maxZoom,
                );
                setViewport({
                    zoom: nextZoom,
                    panX: event.clientX - rect.left - before.x * nextZoom,
                    panY: event.clientY - rect.top - before.y * nextZoom,
                });
                return;
            }
            setViewport((current) => ({
                ...current,
                panX: current.panX - event.deltaX,
                panY: current.panY - event.deltaY,
            }));
        };
        element.addEventListener('wheel', onWheel, {passive: false});
        return () => element.removeEventListener('wheel', onWheel);
    }, [isSurfaceBoard, surfaceSize.height, surfaceSize.width, viewport]);

    useEffect(() => {
        setLocalLayout((current) => {
            if (current.board !== board) {
                return {
                    board,
                    seed: current.seed,
                    positions: arrangeLocalUnplacedPieces(board, unplaced, surfaceSize, current.seed),
                };
            }

            const unplacedSet = new Set(unplaced);
            const nextPositions = new Map<number, Coord>();
            let changed = false;

            for (const piece of unplaced) {
                const existing = current.positions.get(piece);
                if (existing) nextPositions.set(piece, existing);
            }
            if (nextPositions.size !== current.positions.size) changed = true;

            const missing = unplaced.filter((piece) => !nextPositions.has(piece));
            if (missing.length) {
                const generated = arrangeLocalUnplacedPieces(
                    board,
                    unplaced,
                    surfaceSize,
                    current.seed,
                );
                for (const piece of missing) {
                    const position = generated.get(piece);
                    if (position) nextPositions.set(piece, position);
                }
                changed = true;
            }

            for (const piece of current.positions.keys()) {
                if (!unplacedSet.has(piece)) changed = true;
            }

            return changed ? {...current, board, positions: nextPositions} : current;
        });
    }, [board, surfaceSize, unplaced]);

    useEffect(() => {
        if (!snapPulse) return;
        const timeout = window.setTimeout(() => setSnapPulse(null), 200);
        return () => window.clearTimeout(timeout);
    }, [snapPulse]);

    const dragRenderSpace = drag ? dragRenderSpaceFor(drag) : null;
    const dragPositions = useMemo(
        () => (drag ? positionsForDrag(drag, undefined, dragRenderSpaceFor(drag)) : null),
        [drag],
    );
    const activeComponent = useMemo(() => {
        const active = new Set(drag?.component ?? []);
        if (
            drag &&
            drag.originSpace === 'surface' &&
            dragRenderSpace === 'outer' &&
            dragPositions
        ) {
            for (const piece of draggedMobiusPairsOutsideSurface(board, active, dragPositions, surfaceSize)) {
                active.add(piece);
            }
        }
        return active;
    }, [board, drag, dragPositions, dragRenderSpace, surfaceSize]);
    const renderedSurfacePlacedPositions = useMemo(() => {
        const result = new Map<number, Coord>();
        for (const [piece, position] of layout.positions) {
            if (activeComponent.has(piece)) continue;
            if (!shouldRenderLayoutPiece(board, layout, piece, positions, positionVersions)) continue;
            if (layout.pieceSpaces.get(piece) === 'surface') result.set(piece, position);
        }
        if (dragRenderSpace === 'surface' && dragPositions) {
            for (const [piece, position] of dragPositions) result.set(piece, position);
        }
        return result;
    }, [
        activeComponent,
        board,
        dragPositions,
        dragRenderSpace,
        layout.pieceSpaces,
        layout.positions,
        positionVersions,
        positions,
    ]);
    const renderedOuterPlacedPositions = useMemo(() => {
        const result = new Map<number, Coord>();
        for (const [piece, position] of layout.positions) {
            if (activeComponent.has(piece)) continue;
            if (!shouldRenderLayoutPiece(board, layout, piece, positions, positionVersions)) continue;
            if (!isSurfaceBoard || layout.pieceSpaces.get(piece) === 'outer') result.set(piece, position);
        }
        if (dragRenderSpace === 'outer' && dragPositions) {
            for (const [piece, position] of dragPositions) {
                if (layout.positions.has(piece)) result.set(piece, position);
            }
        }
        return result;
    }, [
        activeComponent,
        board,
        dragPositions,
        dragRenderSpace,
        isSurfaceBoard,
        layout.pieceSpaces,
        layout.positions,
        positionVersions,
        positions,
    ]);
    const renderedUnplacedPositions = useMemo(() => {
        const result = new Map<number, Coord>();
        const unplacedSet = new Set(unplaced);
        for (const [piece, position] of localPositions) {
            if (unplacedSet.has(piece) && !activeComponent.has(piece)) result.set(piece, position);
        }
        if (dragRenderSpace === 'outer' && dragPositions) {
            for (const [piece, position] of dragPositions) {
                if (!layout.positions.has(piece)) result.set(piece, position);
            }
        }
        return result;
    }, [activeComponent, dragPositions, dragRenderSpace, layout.positions, localPositions, unplaced]);
    const renderedPositions = useMemo(() => {
        const result = new Map<number, Coord>(localPositions);
        for (const [piece, position] of layout.positions) {
            if (shouldRenderLayoutPiece(board, layout, piece, positions, positionVersions)) result.set(piece, position);
        }
        if (dragPositions) {
            for (const [piece, position] of dragPositions) {
                result.set(piece, position);
            }
        }
        return result;
    }, [board, dragPositions, layout.positions, localPositions, positionVersions, positions]);
    const minimapPositions = useMemo(() => {
        if (!isSurfaceBoard) return renderedPositions;
        const result = new Map<number, Coord>(renderedUnplacedPositions);
        for (const [piece, position] of renderedOuterPlacedPositions) {
            result.set(piece, position);
        }
        for (const [piece, position] of renderedSurfacePlacedPositions) {
            result.set(
                piece,
                isPairedMobius
                    ? {x: position.x, y: positiveModulo(position.y, surfaceSize.height)}
                    : isMobiusBoard
                      ? mobiusDisplayPoint(position, surfaceSize)
                      : canonicalTorusPoint(position, surfaceSize),
            );
        }
        return result;
    }, [
        isMobiusBoard,
        isPairedMobius,
        isSurfaceBoard,
        renderedOuterPlacedPositions,
        renderedPositions,
        renderedSurfacePlacedPositions,
        renderedUnplacedPositions,
        surfaceSize,
    ]);
    usePieceMoveAnimation(renderedPositions, pieceRefs, {
        disabled: Boolean(drag) || isSurfaceBoard,
        durationMs: remoteMoveAnimationMs,
        localMoveAnimationNonce,
    });
    const placedPieces = useMemo(
        () =>
            new Set(
                Array.from(layout.positions.keys()).filter((piece) =>
                    shouldRenderLayoutPiece(board, layout, piece, positions, positionVersions),
                ),
            ),
        [board, layout.positions, positionVersions, positions],
    );
    const totalConnections = board.pieces.reduce((sum, piece) => sum + piece.neighbors.length, 0) / 2;
    const solvedConnections = validConnections(board, connections).length;

    const startDrag = (piece: number, event: PointerEvent<HTMLButtonElement>, visualFlip = {x: false, y: false}) => {
        if (readOnly) return;
        event.preventDefault();
        event.stopPropagation();
        const placed = layout.positions.has(piece);
        const originSpace: DragSpace =
            isSurfaceBoard && placed && layout.pieceSpaces.get(piece) === 'surface' ? 'surface' : 'outer';
        const componentIndex = layout.pieceToComponent.get(piece);
        const component = componentIndex === undefined ? [piece] : layout.components[componentIndex] ?? [piece];
        const anchor = componentIndex === undefined ? piece : layout.anchors.get(componentIndex) ?? piece;
        const initialPositions = new Map<number, Coord>();
        for (const componentPiece of component) {
            const position = renderedPositions.get(componentPiece);
            if (position) initialPositions.set(componentPiece, position);
        }
        if (!initialPositions.has(anchor)) {
            const fallback = renderedPositions.get(piece);
            if (fallback) initialPositions.set(anchor, fallback);
        }
        const anchorPosition = initialPositions.get(anchor);
        if (!anchorPosition) return;
        const pointer = pointerForDragSpace(event, originSpace, anchorPosition);
        if (!pointer) return;
        const pieceOffsets = new Map<number, Coord>();
        for (const [componentPiece, position] of initialPositions) {
            pieceOffsets.set(componentPiece, subtract(position, anchorPosition));
        }
        viewportRef.current?.setPointerCapture(event.pointerId);
        setDrag({
            pointerId: event.pointerId,
            board,
            connections: layout.connections,
            visualFlip,
            component,
            anchor,
            currentPointer: pointer,
            pointerOffset: subtract(pointer, anchorPosition),
            pieceOffsets,
            originSpace,
            previewSpace: originSpace,
        });
    };
    const startDragRef = useRef(startDrag);
    startDragRef.current = startDrag;
    const handlePiecePointerDown = useCallback((event: PointerEvent<HTMLButtonElement>) => {
        const piece = Number(event.currentTarget.dataset.piece);
        if (!Number.isInteger(piece)) return;
        startDragRef.current(piece, event, {
            x: event.currentTarget.dataset.pieceFlipX === 'true',
            y: false,
        });
    }, []);

    const startPan = (event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0 || !event.isPrimary || drag) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const mode = isSurfaceBoard && eventTargetIsInTorusViewport(event.target) ? 'surface' : 'outer';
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
        if (pan && event.pointerId === pan.pointerId) {
            event.preventDefault();
            if (pan.mode === 'surface') {
                setTorusViewport({
                    panX: isMobiusBoard
                        ? 0
                        : positiveModulo(pan.panX + (event.clientX - pan.startX) / viewport.zoom, surfaceSize.width),
                    panY: positiveModulo(
                        pan.panY + (event.clientY - pan.startY) / viewport.zoom,
                        isMobiusBoard ? surfaceSize.height * 2 : surfaceSize.height,
                    ),
                });
                return;
            }
            setViewport((current) => ({
                ...current,
                panX: pan.panX + event.clientX - pan.startX,
                panY: pan.panY + event.clientY - pan.startY,
            }));
            return;
        }
        if (!drag || event.pointerId !== drag.pointerId) return;
        event.preventDefault();
        const previewSpace = torusPointerIsInside(event) ? 'surface' : 'outer';
        const renderSpace = drag.originSpace === 'outer' ? 'outer' : previewSpace;
        const pointer = pointerForDragSpace(event, renderSpace, drag.currentPointer);
        if (!pointer) return;
        setDrag({
            ...drag,
            currentPointer: pointer,
            previewSpace,
        });
    };

    const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
        if (pan && event.pointerId === pan.pointerId) {
            event.preventDefault();
            releasePointerCapture(event);
            setPan(null);
            return;
        }
        if (!drag || event.pointerId !== drag.pointerId) return;
        event.preventDefault();
        releasePointerCapture(event);
        const latest = editor.latest();
        const latestLayout = buildPuzzleLayout(board, latest, positionVersions ? {positionVersions} : {});
        const torusDropInside = torusPointerIsInside(event);
        const dropSpace: DragSpace = torusDropInside ? 'surface' : 'outer';
        const dropPointer = pointerForDragSpace(event, dropSpace, drag.currentPointer);
        const draggedPositions = dropPointer
            ? positionsForDrag(drag, dropPointer, dropSpace)
            : positionsForDrag(drag, undefined, dropSpace);
        const draggedPieces = draggedPiecesForDrop(drag, draggedPositions, dropSpace);
        if (!draggedPositions.has(drag.anchor)) {
            setDrag(null);
            return;
        }

        const snapSpace: ComponentPlacementSpace = !isSurfaceBoard
            ? 'plane'
            : dropSpace === 'surface'
                ? 'surface'
                : 'outer';
        const allPositions = positionsForSnap({
            board,
            layout: latestLayout,
            localPositions,
            space: snapSpace,
            persistedPositions: latest.positions,
            positionVersions,
        });
        for (const [piece, position] of draggedPositions) allPositions.set(piece, position);
        const distanceBetween =
            isMobiusBoard && dropSpace === 'surface'
                ? (a: Coord, b: Coord) => mobiusDistance(a, b, surfaceSize)
                : isTorusBoard && dropSpace === 'surface'
                  ? (a: Coord, b: Coord) => wrappedDistance(a, b, surfaceSize)
                  : distance;
        const snapDiagnostics: SnapDiagnostic[] = [];
        const candidates = snapCandidates({
            board,
            layout: latestLayout,
            draggedPieces,
            draggedPositions,
            allPositions,
            snapThreshold: threshold,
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
            dropSpace,
            snapSpace,
            threshold,
            draggedPieces,
            draggedPositions,
            allPositions,
            renderedSurfacePlacedPositions,
            renderedOuterPlacedPositions,
            renderedUnplacedPositions,
            candidateCount: candidates.length,
            newConnections,
            diagnostics: snapDiagnostics,
        });
        const authorityPiece = dropAuthorityPiece(drag, draggedPositions, newConnections);
        const authorityPosition = draggedPositions.get(authorityPiece);
        if (!authorityPosition) {
            setDrag(null);
            return;
        }
        const storedAnchorPosition = isSurfaceBoard
            ? dropSpace === 'surface'
                ? surfacePosition(
                      isMobiusBoard
                          ? canonicalMobiusPoint(authorityPosition, surfaceSize)
                          : canonicalTorusPoint(authorityPosition, surfaceSize),
                  )
                : outerPosition(authorityPosition, drag.visualFlip)
            : authorityPosition;
        const patches = [
            positionPatch(latest, authorityPiece, storedAnchorPosition),
            ...newConnections.map(connectionPatch),
        ];
        suppressLocalMoveAnimation();
        editor.dispatch(patches);
        if (drag.originSpace === 'outer' && dropSpace === 'surface') {
            setLocalLayout((current) => removeLocalPositions(current, draggedPieces));
        }
        if (newConnections.length) {
            setSnapPulse({
                id: window.performance.now(),
                pieces: new Set(newConnections.flatMap((connection) => [connection.from, connection.to])),
            });
        }
        setDrag(null);
    };

    const cancelDrag = (event: PointerEvent<HTMLDivElement>) => {
        releasePointerCapture(event);
        setDrag(null);
        setPan(null);
    };

    const recenterFromMinimap = (point: Coord) => {
        setViewport((current) => ({
            ...current,
            panX: viewportSize.width / 2 - point.x * current.zoom,
            panY: viewportSize.height / 2 - point.y * current.zoom,
        }));
    };

    const renderPiece = ({
        index,
        position,
        placed,
        layer,
        keyPrefix,
        copyKey,
        copyPrimary = true,
        elementRef = pieceElementRefs[index],
        mirrorX = false,
        sourceBand,
        mobiusSurface,
    }: {
        index: number;
        position: Coord;
        placed: boolean;
        layer: 'outer' | 'torus';
        keyPrefix: string;
        copyKey?: string;
        copyPrimary?: boolean;
        elementRef?: (element: HTMLButtonElement | null) => void;
        mirrorX?: boolean;
        sourceBand?: SourceBand;
        mobiusSurface?: MobiusSurfaceSource;
    }) => {
        const piece = board.pieces[index];
        if (!piece) return null;
        const canvasPosition = layer === 'outer' ? imageToCanvas(position, boardGeometry.imageOffset) : position;
        const componentIndex = layout.pieceToComponent.get(index);
        const component =
            componentIndex === undefined
                ? [index]
                : layout.components[componentIndex] ?? [index];
        const anchor =
            componentIndex === undefined ? undefined : layout.anchors.get(componentIndex);
        const active = activeComponent.has(index);
        const snapped = snapPulse?.pieces.has(index) ?? false;
        const renderRect = rectForPiece(board, index, canvasPosition, 0, {x: mirrorX, y: false});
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
                source={sourceImage}
                pieceCenterX={piece.center.x}
                pieceCenterY={piece.center.y}
                bounds={piece.bounds}
                mask={piece.mask}
                mirrorX={mirrorX}
                sourceBand={sourceBand}
                mobiusSurface={mobiusSurface}
                onPointerDown={handlePiecePointerDown}
            />
        );
    };

    return (
        <section
            className={`jigsawPanel ${
                gridSlot === 'left' ? 'leftPanel' : gridSlot === 'right' ? 'rightPanel' : ''
            }`}
            data-testid="jigsaw-panel"
        >
            <header className="jigsawHeader">
                <div>
                    <h1>{title}</h1>
                    <p>
                        {board.title} · {solvedConnections}/{totalConnections} joins
                    </p>
                </div>
                <div className="jigsawActions">
                    <button
                        type="button"
                        className={showPreviewImage ? 'active' : undefined}
                        aria-pressed={showPreviewImage}
                        onClick={() => setShowPreviewImage((current) => !current)}
                    >
                        {showPreviewImage ? 'Hide preview' : 'Show preview'}
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            suppressLocalMoveAnimation();
                            setLocalLayout((current) => {
                                const seed = current.seed + 1;
                                return {
                                    board,
                                    seed,
                                    positions: arrangeLocalUnplacedPieces(
                                        board,
                                        unplaced,
                                        surfaceSize,
                                        seed,
                                    ),
                                };
                            });
                        }}
                    >
                        Reshuffle
                    </button>
                    <button
                        type="button"
                        onClick={() =>
                            downloadJigsawStateSnapshot(board, editor.latest(), title, positionVersions)
                        }
                    >
                        Download state
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            suppressLocalMoveAnimation();
                            editor.undo();
                        }}
                        disabled={readOnly || !editor.canUndo()}
                    >
                        Undo
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            suppressLocalMoveAnimation();
                            editor.redo();
                        }}
                        disabled={readOnly || !editor.canRedo()}
                    >
                        Redo
                    </button>
                </div>
            </header>

            <div
                ref={viewportRef}
                className="jigsawViewport"
                data-testid="jigsaw-viewport"
                onPointerDown={startPan}
                onPointerMove={updateDrag}
                onPointerUp={finishDrag}
                onPointerCancel={cancelDrag}
            >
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
                                data-testid={isMobiusBoard ? 'jigsaw-mobius-viewport' : 'jigsaw-torus-viewport'}
                                style={{
                                    left: boardGeometry.imageOffset.x,
                                    top: boardGeometry.imageOffset.y,
                                    width: surfaceSize.width,
                                    height: surfaceSize.height,
                                }}
                            >
                                <div
                                    className={`jigsawTorusCanvas ${isMobiusBoard ? 'jigsawMobiusCanvas' : ''}`}
                                    data-testid={isMobiusBoard ? 'jigsaw-mobius-canvas' : 'jigsaw-torus-canvas'}
                                    style={{
                                        width: surfaceSize.width,
                                        height: surfaceSize.height,
                                    }}
                                >
                                    {showPreviewImage && isTorusBoard
                                        ? torusImageTiles(torusViewport, surfaceSize).map((offset) => (
                                            <SolvedImageCanvas
                                                key={`${offset.x}:${offset.y}`}
                                                source={sourceImage}
                                                offset={offset}
                                            />
                                        ))
                                        : null}
                                    {showPreviewImage && isMobiusBoard
                                        ? mobiusImageTiles(torusViewport, surfaceSize).map((tile) => (
                                            <SolvedImageCanvas
                                                key={tile.key}
                                                source={sourceImage}
                                                offset={tile.position}
                                                size={surfaceSize}
                                                mobiusSurface={{surfaceSize, period: tile.period}}
                                                mirrorX={tile.back}
                                            />
                                        ))
                                        : null}
                                    {board.pieces.flatMap((_piece, index) => {
                                        const position = renderedSurfacePlacedPositions.get(index);
                                        if (!position) return [];
                                        if (isMobiusBoard) {
                                            const copies = isPairedMobius
                                                ? pairedMobiusPieceCopiesForRender({
                                                      board,
                                                      piece: index,
                                                      position,
                                                      panY: torusViewport.panY,
                                                      surfaceSize,
                                                  })
                                                : mobiusPieceCopiesForRender({
                                                      board,
                                                      piece: index,
                                                      position,
                                                      panY: torusViewport.panY,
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
                                                    elementRef: copy.primary ? pieceElementRefs[index] : undefined,
                                                    mirrorX: !isPairedMobius && copy.back,
                                                    mobiusSurface: isPairedMobius
                                                        ? undefined
                                                        : {surfaceSize, period: copy.period},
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
                                                elementRef: copy.primary ? pieceElementRefs[index] : undefined,
                                            }),
                                        );
                                    })}
                                </div>
                            </div>
                            {board.pieces.map((_piece, index) => {
                                const position = renderedOuterPlacedPositions.get(index);
                                if (!position) return null;
                                return renderPiece({
                                    index,
                                    position,
                                    placed: true,
                                    layer: 'outer',
                                    keyPrefix: 'outer-placed',
                                    mirrorX: position.flip?.x === true,
                                    mobiusSurface: mobiusSurfaceForOuterPosition(isMobiusBoard && !isPairedMobius, surfaceSize, position),
                                });
                            })}
                            {board.pieces.map((_piece, index) => {
                                const position = renderedUnplacedPositions.get(index);
                                if (!position) return null;
                                return renderPiece({
                                    index,
                                    position,
                                    placed: false,
                                    layer: 'outer',
                                    keyPrefix: 'outer',
                                    mirrorX: position.flip?.x === true,
                                    mobiusSurface: mobiusSurfaceForOuterPosition(isMobiusBoard && !isPairedMobius, surfaceSize, position),
                                });
                            })}
                        </>
                    ) : (
                        <>
                            {showPreviewImage ? (
                                <SolvedImageCanvas source={sourceImage} offset={boardGeometry.imageOffset} />
                            ) : null}
                            {board.pieces.map((_piece, index) => {
                                const position = renderedPositions.get(index);
                                if (!position) return null;
                                return renderPiece({
                                    index,
                                    position,
                                    placed: layout.positions.has(index),
                                    layer: 'outer',
                                    keyPrefix: 'plane',
                                    mirrorX: position.flip?.x === true,
                                });
                            })}
                        </>
                    )}
                </div>
                <JigsawMinimap
                    board={board}
                    boardSpace={boardGeometry.boardSpace}
                    imageOffset={boardGeometry.imageOffset}
                    imageSize={surfaceSize}
                    renderedPositions={minimapPositions}
                    placedPieces={placedPieces}
                    viewport={viewport}
                    viewportSize={viewportSize}
                    torus={
                        isSurfaceBoard
                            ? {
                                  panX: torusViewport.panX,
                                  panY: torusViewport.panY,
                                  imageSize: surfaceSize,
                                  mobius: isMobiusBoard,
                              }
                            : undefined
                    }
                    dragging={draggingMinimap}
                    setDragging={setDraggingMinimap}
                    recenter={recenterFromMinimap}
                />
            </div>
        </section>
    );

    function pointerToBoard(event: PointerEvent<HTMLElement>): Coord | null {
        const viewportElement = viewportRef.current;
        if (!viewportElement) return null;
        const rect = viewportElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        return canvasToImage(
            screenToCanvas(event.clientX, event.clientY, rect, viewport),
            boardGeometry.imageOffset,
        );
    }

    function pointerToTorusLocal(event: PointerEvent<HTMLElement>): Coord | null {
        const viewportElement = viewportRef.current;
        if (!viewportElement) return null;
        const rect = viewportElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        return subtract(
            screenToCanvas(event.clientX, event.clientY, rect, viewport),
            boardGeometry.imageOffset,
        );
    }

    function pointerToTorusImage(
        event: PointerEvent<HTMLElement>,
        reference?: Coord,
    ): Coord | null {
        const local = pointerToTorusLocal(event);
        if (!local) return null;
        if (isMobiusBoard) {
            if (isPairedMobius) {
                const canonical = pairedMobiusLogicalDropPosition(local, torusPanCoord(torusViewport), surfaceSize);
                return reference ? nearestEquivalentPairedMobiusPoint(canonical, reference, surfaceSize) : canonical;
            }
            const canonical = mobiusLogicalDropPosition(local, torusPanCoord(torusViewport), surfaceSize);
            return reference ? nearestEquivalentMobiusPoint(canonical, reference, surfaceSize) : canonical;
        }
        const raw = subtract(local, torusPanCoord(torusViewport));
        const canonical = canonicalTorusPoint(raw, surfaceSize);
        return reference ? nearestEquivalentPoint(canonical, reference, surfaceSize) : canonical;
    }

    function torusPointerIsInside(event: PointerEvent<HTMLElement>) {
        if (!isSurfaceBoard) return false;
        const local = pointerToTorusLocal(event);
        return local ? isInsideTorusViewport(local, surfaceSize) : false;
    }

    function pointerForDragSpace(
        event: PointerEvent<HTMLElement>,
        space: DragSpace,
        reference?: Coord,
    ) {
        return space === 'surface' ? pointerToTorusImage(event, reference) : pointerToBoard(event);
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
        const skipLocalMoveAnimation = previousLocalMoveAnimationNonce.current !== localMoveAnimationNonce;
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        if (!disabled && !skipLocalMoveAnimation && !reduceMotion) {
            for (const [piece, next] of positions) {
                const previous = previousPositions.current.get(piece);
                const element = refs.current?.get(piece);
                if (!previous || !element) continue;
                const deltaX = previous.x - next.x;
                const deltaY = previous.y - next.y;
                if (Math.hypot(deltaX, deltaY) < 1) continue;
                element.getAnimations().forEach((animation) => animation.cancel());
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
    dropSpace,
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
    dropSpace: DragSpace;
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
        .sort((a, b) => a.reason.localeCompare(b.reason) || a.from - b.from || (a.to ?? -1) - (b.to ?? -1))
        .slice(0, 48);
    const label = newConnections.length
        ? `new snap ${newConnections.map((connection) => connection.key).join(', ')}`
        : 'no new snap';

    console.groupCollapsed(
        `[jigsaw snap] ${label} | ${board.title} | drop=${dropSpace} snap=${snapSpace}`,
    );
    console.log({
        board: {
            title: board.title,
            surface: board.surface ?? 'plane',
            pieceCount: board.pieceCount,
        },
        drag: {
            originSpace: drag.originSpace,
            previewSpace: drag.previewSpace,
            anchor: drag.anchor,
            component: drag.component,
            draggedPieces: Array.from(draggedPieces).sort((a, b) => a - b),
        },
        threshold,
        candidateCount,
        newConnections,
        reasonCounts,
        snapPositionPieces: Array.from(allPositions.keys()).sort((a, b) => a - b),
        renderedSurfacePieces: Array.from(renderedSurfacePlacedPositions.keys()).sort((a, b) => a - b),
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
    console.table(renderedPositionRows('rendered-surface', renderedSurfacePlacedPositions, layout, draggedPieces));
    console.table(renderedPositionRows('rendered-outer', renderedOuterPlacedPositions, layout, draggedPieces));
    console.table(renderedPositionRows('rendered-unplaced', renderedUnplacedPositions, layout, draggedPieces));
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
                    diagnostic.distance === undefined ? undefined : diagnostic.distance - diagnostic.threshold,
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
        console.log('No distance-bearing snap diagnostics. Check reasonCounts for missing positions or skipped neighbors.');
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

function downloadJigsawStateSnapshot(
    board: JigsawBoardArtifact,
    state: JigsawState,
    title: string,
    positionVersions: Map<number, string> | undefined,
) {
    const image = currentJigsawImage();
    const serializedPositionVersions = positionVersions
        ? Object.fromEntries(Array.from(positionVersions, ([piece, version]) => [String(piece), version]))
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

function removeLocalPositions(current: LocalLayoutState, pieces: Set<number>): LocalLayoutState {
    let changed = false;
    const positions = new Map(current.positions);
    for (const piece of pieces) {
        if (positions.delete(piece)) changed = true;
    }
    return changed ? {...current, positions} : current;
}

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
    source: HTMLCanvasElement;
    sourceBand?: SourceBand;
    mobiusSurface?: MobiusSurfaceSource;
    pieceCenterX: number;
    pieceCenterY: number;
    bounds: PieceBounds;
    mask: PathSegment[];
    mirrorX?: boolean;
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void;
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
    source,
    sourceBand,
    mobiusSurface,
    pieceCenterX,
    pieceCenterY,
    bounds,
    mask,
    mirrorX = false,
    onPointerDown,
}: JigsawPieceViewProps) {
    return (
        <button
            ref={elementRef}
            type="button"
            className={`jigsawPiece ${placed ? 'placed' : 'unplaced'} ${active ? 'dragging' : ''} ${
                snapped ? 'snapped' : ''
            }`}
            data-piece={piece}
            data-piece-copy={copyKey}
            data-piece-flip-x={mirrorX ? 'true' : undefined}
            data-snap-pulse={snapped ? snapPulseId : undefined}
            disabled={readOnly}
            tabIndex={copyPrimary ? undefined : -1}
            aria-hidden={copyPrimary ? undefined : true}
            onPointerDown={onPointerDown}
            style={
                {
                    '--piece-left': `${left}px`,
                    '--piece-top': `${top}px`,
                    '--piece-width': `${width}px`,
                    '--piece-height': `${height}px`,
                    '--piece-z': zIndex,
                } as CSSProperties
            }
            aria-label={`Piece ${piece + 1}`}
        >
            <PieceCanvas
                source={source}
                pieceCenter={{x: pieceCenterX, y: pieceCenterY}}
                bounds={bounds}
                mask={mask}
                mirrorX={mirrorX}
                sourceBand={sourceBand}
                mobiusSurface={mobiusSurface}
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
        previous.source === next.source &&
        previous.sourceBand === next.sourceBand &&
        previous.mobiusSurface === next.mobiusSurface &&
        previous.pieceCenterX === next.pieceCenterX &&
        previous.pieceCenterY === next.pieceCenterY &&
        previous.bounds === next.bounds &&
        previous.mask === next.mask &&
        previous.mirrorX === next.mirrorX &&
        previous.onPointerDown === next.onPointerDown
    );
}

type SourceBand = {
    y: number;
    height: number;
};

type MobiusSurfaceSource = {
    surfaceSize: {width: number; height: number};
    period: number;
};

function SolvedImageCanvas({
    source,
    offset,
    size = {width: source.width, height: source.height},
    sourceBand,
    mobiusSurface,
    mirrorX = false,
}: {
    source: HTMLCanvasElement;
    offset: Coord;
    size?: {width: number; height: number};
    sourceBand?: SourceBand;
    mobiusSurface?: MobiusSurfaceSource;
    mirrorX?: boolean;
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
        if (mobiusSurface) {
            drawMobiusWrappedImageRegion(context, source, 0, 0, size.width, size.height, mobiusSurface);
        } else {
            drawWrappedImageRegion(context, source, 0, 0, size.width, size.height, sourceBand);
        }
        context.restore();
    }, [backingHeight, backingScale, backingWidth, mirrorX, mobiusSurface, size.height, size.width, source, sourceBand]);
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

function PieceCanvas({
    source,
    pieceCenter,
    bounds,
    mask,
    mirrorX = false,
    sourceBand,
    mobiusSurface,
    className = 'jigsawPieceCanvas',
}: {
    source: HTMLCanvasElement;
    pieceCenter: Coord;
    bounds: PieceBounds;
    mask: PathSegment[];
    mirrorX?: boolean;
    sourceBand?: SourceBand;
    mobiusSurface?: MobiusSurfaceSource;
    className?: string;
}) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const backingScale = canvasBackingScale();
    const logicalWidth = Math.max(1, Math.round(bounds.width));
    const logicalHeight = Math.max(1, Math.round(bounds.height));
    const backingWidth = Math.max(1, Math.round(bounds.width * backingScale));
    const backingHeight = Math.max(1, Math.round(bounds.height * backingScale));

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
            context.translate(bounds.width, 0);
            context.scale(-1, 1);
        }
        drawMaskPath(context, mask, bounds);
        context.clip();
        const sourceX = pieceCenter.x + bounds.left;
        const sourceY = pieceCenter.y + bounds.top;
        if (mobiusSurface) {
            drawMobiusWrappedImageRegion(context, source, sourceX, sourceY, bounds.width, bounds.height, mobiusSurface);
        } else {
            drawWrappedImageRegion(context, source, sourceX, sourceY, bounds.width, bounds.height, sourceBand);
        }
        context.restore();

    }, [
        backingHeight,
        backingScale,
        backingWidth,
        bounds,
        mask,
        mirrorX,
        mobiusSurface,
        pieceCenter.x,
        pieceCenter.y,
        source,
        sourceBand,
    ]);

    return (
        <canvas
            ref={canvasRef}
            className={className}
            width={backingWidth}
            height={backingHeight}
            style={{width: logicalWidth, height: logicalHeight}}
            aria-hidden="true"
        />
    );
}

function canvasBackingScale() {
    if (typeof window === 'undefined') return 1;
    return Math.max(1, Math.min(maxCanvasBackingScale, Math.ceil(window.devicePixelRatio * maxZoom)));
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
    const bandY = sourceBand?.y ?? 0;
    const bandHeight = sourceBand?.height ?? source.height;

    let drawnX = 0;
    while (drawnX < width - 1e-6) {
        const tileX = positiveModulo(sourceX + drawnX, source.width);
        const chunkWidth = Math.min(width - drawnX, source.width - tileX);
        let drawnY = 0;
        while (drawnY < height - 1e-6) {
            const tileY = positiveModulo(sourceY + drawnY, bandHeight);
            const chunkHeight = Math.min(height - drawnY, bandHeight - tileY);
            context.drawImage(
                source,
                tileX,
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

    let drawnY = 0;
    while (drawnY < height - 1e-6) {
        const logicalY = sourceY + drawnY + displayPeriod * surfaceSize.height;
        const period = Math.floor(logicalY / surfaceSize.height);
        const bandBack = mobiusPeriodBack(period);
        const tileY = positiveModulo(logicalY, surfaceSize.height);
        const chunkHeight = Math.min(height - drawnY, surfaceSize.height - tileY);
        const sourceTileY = period < 0 && bandBack
            ? surfaceSize.height - tileY - chunkHeight
            : tileY;

        context.save();
        if (bandBack !== displayBack) {
            context.translate(width, 0);
            context.scale(-1, 1);
        }
        if (period < 0 && bandBack) {
            context.translate(0, 2 * drawnY + chunkHeight);
            context.scale(1, -1);
        }
        drawMobiusWrappedImageRegionX(context, source, sourceX, sourceTileY, 0, drawnY, width, chunkHeight, {
            y: bandBack ? surfaceSize.height : 0,
            height: surfaceSize.height,
        }, bandBack);
        context.restore();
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
        drawWrappedImageRegionAt(context, source, sourceX, sourceY, destX, destY, width, height, sourceBand);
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
    const stockSource = useMemo(() => createStockHueCanvas(board.imageSize), [board.imageSize]);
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

    return board.image === 'artifact:image' ? artifactSource ?? stockSource : stockSource;
}

function canvasFromImageDataUrl(
    dataUrl: string,
    size: {width: number; height: number},
): Promise<HTMLCanvasElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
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

function drawMaskPath(
    context: CanvasRenderingContext2D,
    mask: PathSegment[],
    bounds: PieceBounds,
) {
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
): Coord {
    return {
        x: clamp(visualPosition.x, 0, surfaceSize.width),
        y: positiveModulo(visualPosition.y - pan.y, surfaceSize.height * 2),
    };
}

function nearestEquivalentPairedMobiusPoint(
    point: Coord,
    reference: Coord,
    surfaceSize: {height: number},
): Coord {
    const period = surfaceSize.height * 2;
    return {
        x: point.x,
        y: point.y + Math.round((reference.y - point.y) / period) * period,
    };
}

function dragRenderSpaceFor(drag: DragState): DragSpace {
    return drag.originSpace === 'outer' ? 'outer' : drag.previewSpace;
}

function positionsForDrag(drag: DragState, pointer = drag.currentPointer, space = drag.previewSpace) {
    const anchorPosition = subtract(pointer, drag.pointerOffset);
    if (space === 'surface') {
        const result = new Map<number, Coord>();
        for (const [piece, offset] of drag.pieceOffsets) {
            result.set(piece, add(anchorPosition, offset));
        }
        return withPairedDragPositions(drag.board, lockedSurfaceDragPositions(drag.board, result), space);
    }
    const anchorForLayout = outerPosition(anchorPosition, drag.visualFlip);
    if (drag.component.length > 1) {
        return withPairedDragPositions(
            drag.board,
            positionsForComponent(drag.board, drag.component, drag.anchor, anchorForLayout, drag.connections),
            space,
        );
    }
    const result = new Map<number, Coord>();
    for (const [piece, offset] of drag.pieceOffsets) {
        const position = add(anchorPosition, offset);
        result.set(piece, space === 'outer' ? outerPosition(position, drag.visualFlip) : position);
    }
    return withPairedDragPositions(drag.board, result, space);
}

function lockedSurfaceDragPositions(board: JigsawBoardArtifact, positions: Map<number, Coord>) {
    return isPairedMobiusBoard(board) ? horizontallyLockedMobiusLoopPositions(board, positions) : positions;
}

function withPairedDragPositions(
    board: JigsawBoardArtifact,
    positions: Map<number, Coord>,
    space: DragSpace,
) {
    if (space !== 'surface' || !isPairedMobiusBoard(board)) return positions;
    const next = new Map(positions);
    for (const [piece, position] of positions) {
        if (position.outer === true) continue;
        const paired = pairedPiece(board, piece);
        if (paired === null || next.has(paired)) continue;
        next.set(paired, mobiusPairPosition(board, piece, position));
    }
    return next;
}

function draggedPiecesForDrop(
    drag: DragState,
    draggedPositions: Map<number, Coord>,
    space: DragSpace,
) {
    if (space === 'surface' && isPairedMobiusBoard(drag.board)) {
        return new Set(draggedPositions.keys());
    }
    return new Set(drag.component);
}

function dropAuthorityPiece(
    drag: DragState,
    draggedPositions: Map<number, Coord>,
    connections: Array<{from: number}>,
) {
    if (isPairedMobiusBoard(drag.board)) {
        const snapped = connections.find((connection) => draggedPositions.has(connection.from));
        if (snapped) return snapped.from;
    }
    return drag.anchor;
}

function torusImageTiles(
    pan: TorusViewport,
    imageSize: {width: number; height: number},
): Coord[] {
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

function mobiusSourceBand(surfaceSize: {height: number}, back: boolean): SourceBand {
    return {y: back ? surfaceSize.height : 0, height: surfaceSize.height};
}

function mobiusSurfaceForOuterPosition(
    isMobiusBoard: boolean,
    surfaceSize: {width: number; height: number},
    position: Coord,
): MobiusSurfaceSource | undefined {
    return isMobiusBoard
        ? {surfaceSize, period: position.flip?.x === true ? 1 : 0}
        : undefined;
}

function mobiusPeriodBack(period: number) {
    return Math.abs(period) % 2 === 1;
}

function mobiusImageTiles(
    pan: TorusViewport,
    surfaceSize: {width: number; height: number},
): Array<{key: string; position: Coord; period: number; back: boolean}> {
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

function mobiusPieceCopiesForRender({
    board,
    piece,
    position,
    panY,
    surfaceSize,
}: {
    board: JigsawBoardArtifact;
    piece: number;
    position: Coord;
    panY: number;
    surfaceSize: {width: number; height: number};
}): Array<{key: string; position: Coord; rect: {left: number; top: number; right: number; bottom: number}; period: number; back: boolean; primary: boolean}> {
    const bounds = {
        left: 0,
        top: 0,
        right: surfaceSize.width,
        bottom: surfaceSize.height,
    };
    const rawY = position.y + panY;
    const basePeriod = Math.floor(rawY / surfaceSize.height);
    const localY = rawY - basePeriod * surfaceSize.height;
    return [-1, 0, 1].flatMap((tile) => {
        const period = basePeriod + tile;
        const back = mobiusPeriodBack(period);
        const display = {
            x: back ? surfaceSize.width - position.x : position.x,
            y: localY + tile * surfaceSize.height,
        };
        const rect = rectForPiece(board, piece, display, 0, {x: back, y: false});
        if (!rectsOverlap(rect, bounds)) return [];
        return [
            {
                key: String(tile),
                position: display,
                rect,
                period,
                back,
                primary: tile === 0,
            },
        ];
    });
}

function pairedMobiusPieceCopiesForRender({
    board,
    piece,
    position,
    panY,
    surfaceSize,
}: {
    board: JigsawBoardArtifact;
    piece: number;
    position: Coord;
    panY: number;
    surfaceSize: {width: number; height: number};
}): Array<{key: string; position: Coord; rect: {left: number; top: number; right: number; bottom: number}; period: number; back: boolean; primary: boolean}> {
    const bounds = {
        left: 0,
        top: 0,
        right: surfaceSize.width,
        bottom: surfaceSize.height,
    };
    const fullHeight = surfaceSize.height * 2;
    const rawY = position.y + panY;
    const basePeriod = Math.floor(rawY / fullHeight);
    const localY = rawY - basePeriod * fullHeight;
    return [-1, 0, 1].flatMap((tile) => {
        const period = basePeriod + tile;
        const copyPosition = {
            x: position.x,
            y: localY + tile * fullHeight,
        };
        const rect = rectForPiece(board, piece, copyPosition);
        if (!rectsOverlap(rect, bounds)) return [];
        return [
            {
                key: String(tile),
                position: copyPosition,
                rect,
                period,
                back: position.y >= surfaceSize.height,
                primary: tile === 0,
            },
        ];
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
    const arranged = arrangeUnplacedPieces(board, pieces, surfaceSize, seed);
    const result = new Map<number, Coord>();
    for (const [piece, position] of arranged) {
        result.set(piece, position);
    }
    return result;
}

function imageToCanvas(point: Coord, imageOffset: Coord) {
    return add(point, imageOffset);
}

function canvasToImage(point: Coord, imageOffset: Coord) {
    return subtract(point, imageOffset);
}

function screenToCanvas(
    clientX: number,
    clientY: number,
    rect: DOMRect,
    viewport: JigsawViewport,
) {
    return {
        x: (clientX - rect.left - viewport.panX) / viewport.zoom,
        y: (clientY - rect.top - viewport.panY) / viewport.zoom,
    };
}

function clamp(value: number, min: number, max: number) {
    return Math.max(min, Math.min(max, value));
}
