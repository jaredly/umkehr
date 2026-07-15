import type {DraftPatch} from '@umkehr/core';
import type {Coord, JigsawState, JigsawSubBoard} from './schema.js';
import type {JigsawBoardArtifact} from './artifacts.js';

export type ValidConnection = {
    key: string;
    from: number;
    to: number;
    strength: number;
};

export type JigsawCompletionStats = {
    tileCount: number;
    componentCount: number;
    completionRatio: number;
};

export type ComponentPlacementSpace = 'plane' | 'surface' | 'outer' | 'subBoard';

export type PuzzleLayout = {
    connections: ValidConnection[];
    components: number[][];
    pieceToComponent: Map<number, number>;
    depths: Map<number, number>;
    anchors: Map<number, number>;
    positions: Map<number, Coord>;
    componentSpaces: Map<number, ComponentPlacementSpace>;
    pieceSpaces: Map<number, ComponentPlacementSpace>;
    componentSubBoardIds: Map<number, string>;
    pieceSubBoardIds: Map<number, string>;
};

export type PuzzleLayoutOptions = {
    positionVersions?: Map<number, string>;
};

export type ProjectedPieceSpace = ComponentPlacementSpace | 'unplaced';

export type ProjectedPiece = {
    piece: number;
    position: Coord;
    space: ProjectedPieceSpace;
    derived: boolean;
    authorityPiece?: number;
    component?: number;
    subBoardId?: string;
};

export type ProjectionRenderSpace = 'surface' | 'outer' | 'subBoard';

export type JigsawBoardProjection = {
    layout: PuzzleLayout;
    render: {
        surface: Map<number, ProjectedPiece>;
        outerPlaced: Map<number, ProjectedPiece>;
        subBoards: Map<string, Map<number, ProjectedPiece>>;
        unplaced: Map<number, ProjectedPiece>;
        all: Map<number, ProjectedPiece>;
    };
    snap: {
        plane: Map<number, Coord>;
        surface: Map<number, Coord>;
        outer: Map<number, Coord>;
        subBoards: Map<string, Map<number, Coord>>;
    };
    minimap: Map<number, Coord>;
};

export type JigsawBoardProjectionOptions = PuzzleLayoutOptions & {
    layout?: PuzzleLayout;
    activeOnly?: boolean;
    localPositions?: Map<number, Coord>;
    activePieces?: Set<number>;
    activePositions?: Map<number, Coord>;
    activeRenderSpace?: ProjectionRenderSpace | null;
    activeSubBoardId?: string;
};

export type SnapCandidate = {
    from: number;
    to: number;
    key: string;
    strength: number;
};

export type JigsawClueResult = {
    patches: DraftPatch<JigsawState>[];
    connection: SnapCandidate;
    movedPieces: Set<number>;
    snappedPieces: Set<number>;
};

export type SnapDiagnosticReason =
    | 'missing-from-position'
    | 'dragged-neighbor'
    | 'existing-connection'
    | 'missing-neighbor-position'
    | 'outside-threshold'
    | 'candidate';

export type SnapDiagnostic = {
    reason: SnapDiagnosticReason;
    from: number;
    to?: number;
    key?: string;
    distance?: number;
    primaryDistance?: number;
    threshold: number;
    fromPosition?: Coord;
    expectedPosition?: Coord;
    neighborPosition?: Coord;
    neighborOffset?: Coord;
    fromVariant?: string;
    neighborVariant?: string;
    fromAlternateCount?: number;
    neighborAlternateCount?: number;
    fromComponent?: number;
    toComponent?: number;
    fromSpace?: ComponentPlacementSpace;
    toSpace?: ComponentPlacementSpace;
    layoutPosition?: Coord;
    strength?: number;
};

export type StageSize = {
    width: number;
    height: number;
};

export const shufflePreviewMarginRatio = 0.1;

export type PieceRect = {
    left: number;
    top: number;
    right: number;
    bottom: number;
};

export type TorusPieceCopy = {
    key: string;
    position: Coord;
    tileOffset: Coord;
    rect: PieceRect;
    primary: boolean;
};

export type ArrangementResult = {
    positions: Map<number, Coord>;
    attempts: number;
};

export type NonOverlappingComponentPlacementInput = {
    board: JigsawBoardArtifact;
    movingPieces: readonly number[];
    authorityPiece: number;
    pieceOffsets: Map<number, Coord>;
    occupiedPositions: Map<number, Coord>;
    preferredPosition: Coord;
    clearance?: number;
    step?: number;
    maxRings?: number;
};

type PackingSide = 'top' | 'right' | 'bottom' | 'left';

type BorderCandidate = {
    side: PackingSide;
    along: number;
    offsetX: number;
    offsetY: number;
    rank: number;
};

export type AxisFlip = {
    x: boolean;
    y: boolean;
};

export type JigsawDragSpace = 'outer' | 'surface' | 'subBoard';

export type JigsawDragProjectionInput = {
    board: JigsawBoardArtifact;
    connections: ValidConnection[];
    component: number[];
    anchor: number;
    pointer: Coord;
    pointerOffset: Coord;
    pieceOffsets: Map<number, Coord>;
    space: JigsawDragSpace;
    subBoardId?: string;
};

export type JigsawDragProjection = {
    positions: Map<number, Coord>;
    draggedPieces: Set<number>;
    authorityPiece: number;
    renderSpace: JigsawDragSpace;
    snapSpace: ComponentPlacementSpace;
};

export function subBoardsForState(state: JigsawState): Record<string, JigsawSubBoard> {
    return state.subBoards ?? {};
}

export function sortedSubBoardEntries(state: JigsawState): Array<[string, JigsawSubBoard]> {
    return Object.entries(subBoardsForState(state)).sort(
        ([leftId, left], [rightId, right]) =>
            left.createdAt.localeCompare(right.createdAt) || leftId.localeCompare(rightId),
    );
}

export function subBoardPosition(subBoardId: string, point: Coord): Coord {
    return {x: point.x, y: point.y, subBoardId};
}

export function isSubBoardPosition(position: Coord): boolean {
    return typeof position.subBoardId === 'string' && position.subBoardId.length > 0;
}

export function validSubBoardIdForPosition(state: JigsawState, position: Coord): string | null {
    return isSubBoardPosition(position) &&
        subBoardsForState(state)[position.subBoardId!] !== undefined
        ? position.subBoardId!
        : null;
}

export function connectionKey(from: number, to: number) {
    return `${from}:${to}`;
}

export function pieceKey(piece: number) {
    return String(piece);
}

export function parseConnectionKey(key: string): {from: number; to: number} | null {
    const match = /^(\d+):(\d+)$/.exec(key);
    if (!match) return null;
    return {from: Number(match[1]), to: Number(match[2])};
}

export function validConnections(
    board: JigsawBoardArtifact,
    connections: JigsawState['connections'],
): ValidConnection[] {
    return Object.entries(connections).flatMap(([key, strength]) => {
        const parsed = parseConnectionKey(key);
        if (!parsed) return [];
        if (!Number.isFinite(strength) || strength <= 0) return [];
        if (!isPieceIndex(board, parsed.from) || !isPieceIndex(board, parsed.to)) return [];
        if (parsed.from === parsed.to) return [];
        if (!neighborOffset(board, parsed.from, parsed.to)) return [];
        return [{key, from: parsed.from, to: parsed.to, strength}];
    });
}

export function connectedComponents(board: JigsawBoardArtifact, connections: ValidConnection[]) {
    const adjacency = new Map<number, Set<number>>();
    for (let index = 0; index < board.pieces.length; index++) adjacency.set(index, new Set());
    for (const connection of connections) {
        adjacency.get(connection.from)?.add(connection.to);
        adjacency.get(connection.to)?.add(connection.from);
    }

    const visited = new Set<number>();
    const components: number[][] = [];
    for (let index = 0; index < board.pieces.length; index++) {
        if (visited.has(index)) continue;
        const component: number[] = [];
        const stack = [index];
        visited.add(index);
        while (stack.length) {
            const current = stack.pop()!;
            component.push(current);
            for (const next of adjacency.get(current) ?? []) {
                if (visited.has(next)) continue;
                visited.add(next);
                stack.push(next);
            }
        }
        components.push(component.sort((a, b) => a - b));
    }
    return components;
}

export function jigsawCompletionStats(
    board: JigsawBoardArtifact,
    state: JigsawState,
): JigsawCompletionStats {
    const connections = effectiveConnections(board, validConnections(board, state.connections));
    return jigsawCompletionStatsForComponents(
        board.pieces.length,
        connectedComponents(board, connections).length,
    );
}

export function jigsawCompletionStatsForComponents(
    tileCount: number,
    componentCount: number,
): JigsawCompletionStats {
    if (tileCount <= 0) return {tileCount, componentCount: 0, completionRatio: 0};
    const boundedComponentCount = Math.min(tileCount, Math.max(1, componentCount));
    const completionRatio = clamp((tileCount + 1 - boundedComponentCount) / tileCount, 0, 1);
    return {tileCount, componentCount: boundedComponentCount, completionRatio};
}

export function formatJigsawCompletionPercent(completionRatio: number) {
    return `${Math.round(clamp(completionRatio, 0, 1) * 100)}% complete`;
}

export function jigsawLobbyCompletionPercent(completionRatio: number, completed = false) {
    if (completed) return 100;
    return Math.floor(clamp(completionRatio, 0, 1) * 10) * 10;
}

export function isJigsawPuzzleComplete(board: JigsawBoardArtifact, state: JigsawState) {
    if (board.pieces.length === 0) return false;
    const connections = effectiveConnections(board, validConnections(board, state.connections));
    return connectedComponents(board, connections).length === 1;
}

export function pieceDepths(board: JigsawBoardArtifact, connections: ValidConnection[]) {
    const sccs = stronglyConnectedComponents(board.pieces.length, connections);
    const pieceToScc = new Map<number, number>();
    sccs.forEach((scc, index) => {
        for (const piece of scc) pieceToScc.set(piece, index);
    });

    const incomingCount = new Map<number, number>();
    const dag = new Map<number, Array<{to: number; strength: number}>>();
    for (let index = 0; index < sccs.length; index++) {
        incomingCount.set(index, 0);
        dag.set(index, []);
    }
    const edgeStrengths = new Map<string, {from: number; to: number; strength: number}>();
    for (const connection of connections) {
        const from = pieceToScc.get(connection.from);
        const to = pieceToScc.get(connection.to);
        if (from === undefined || to === undefined || from === to) continue;
        const key = `${from}:${to}`;
        const existing = edgeStrengths.get(key);
        if (!existing || connection.strength > existing.strength) {
            edgeStrengths.set(key, {from, to, strength: connection.strength});
        }
    }
    for (const edge of edgeStrengths.values()) {
        dag.get(edge.from)?.push({to: edge.to, strength: edge.strength});
        incomingCount.set(edge.to, (incomingCount.get(edge.to) ?? 0) + 1);
    }

    const depthsByScc = new Map<number, number>();
    for (let index = 0; index < sccs.length; index++) depthsByScc.set(index, 0);
    const queue = Array.from(incomingCount.entries())
        .filter(([, incoming]) => incoming === 0)
        .map(([index]) => index);

    while (queue.length) {
        const current = queue.shift()!;
        for (const edge of dag.get(current) ?? []) {
            const nextDepth = (depthsByScc.get(current) ?? 0) + edge.strength;
            if (nextDepth > (depthsByScc.get(edge.to) ?? 0)) depthsByScc.set(edge.to, nextDepth);
            incomingCount.set(edge.to, (incomingCount.get(edge.to) ?? 0) - 1);
            if (incomingCount.get(edge.to) === 0) queue.push(edge.to);
        }
    }

    const depths = new Map<number, number>();
    for (const [piece, scc] of pieceToScc) depths.set(piece, depthsByScc.get(scc) ?? 0);
    return depths;
}

export function buildPuzzleLayout(
    board: JigsawBoardArtifact,
    state: JigsawState,
    options: PuzzleLayoutOptions = {},
): PuzzleLayout {
    const explicitConnections = validConnections(board, state.connections);
    const connections = effectiveConnections(board, explicitConnections);
    const explicitComponents = connectedComponents(board, explicitConnections);
    const explicitPieceToComponent = new Map<number, number>();
    explicitComponents.forEach((component, index) => {
        for (const piece of component) explicitPieceToComponent.set(piece, index);
    });
    const components = connectedComponents(board, connections);
    const pieceToComponent = new Map<number, number>();
    components.forEach((component, index) => {
        for (const piece of component) pieceToComponent.set(piece, index);
    });
    const depths = pieceDepths(board, connections);
    const layoutPositions = validLayoutPositionsForState(state);
    const componentVersions = componentPositionVersions(
        components,
        layoutPositions,
        options.positionVersions,
    );
    const anchors = new Map<number, number>();
    const positions = new Map<number, Coord>();
    const componentSpaces = new Map<number, ComponentPlacementSpace>();
    const pieceSpaces = new Map<number, ComponentPlacementSpace>();
    const componentSubBoardIds = new Map<number, string>();
    const pieceSubBoardIds = new Map<number, string>();

    components.forEach((component, componentIndex) => {
        const anchor = anchorPieceForComponent(
            component,
            layoutPositions,
            depths,
            options.positionVersions,
            explicitPieceToComponent,
        );
        if (anchor === null) return;
        anchors.set(componentIndex, anchor);
        const anchorPosition = layoutPositions[pieceKey(anchor)];
        if (!anchorPosition) return;
        const subBoardId = validSubBoardIdForPosition(state, anchorPosition);
        const space = placementSpaceForPosition(board, anchorPosition, state);
        const componentAnchorPosition = subBoardId
            ? subBoardPosition(subBoardId, anchorPosition)
            : anchorPosition;
        componentSpaces.set(componentIndex, space);
        if (subBoardId) componentSubBoardIds.set(componentIndex, subBoardId);
        for (const [piece, position] of positionsForComponent(
            board,
            component,
            anchor,
            componentAnchorPosition,
            connections,
        )) {
            positions.set(piece, position);
            pieceSpaces.set(piece, space);
            if (subBoardId) pieceSubBoardIds.set(piece, subBoardId);
        }
    });

    addDerivedMobiusPairPositions(
        board,
        positions,
        pieceSpaces,
        pieceSubBoardIds,
        pieceToComponent,
        componentVersions,
        options.positionVersions,
    );

    return {
        connections,
        components,
        pieceToComponent,
        depths,
        anchors,
        positions,
        componentSpaces,
        pieceSpaces,
        componentSubBoardIds,
        pieceSubBoardIds,
    };
}

function validLayoutPositionsForState(state: JigsawState): JigsawState['positions'] {
    const result: JigsawState['positions'] = {};
    for (const [key, position] of Object.entries(state.positions)) {
        if (
            isSubBoardPosition(position) &&
            !validSubBoardIdForPosition(state, position) &&
            position.outer !== true
        )
            continue;
        result[key] = position;
    }
    return result;
}

export function projectJigsawBoard(
    board: JigsawBoardArtifact,
    state: JigsawState,
    options: JigsawBoardProjectionOptions = {},
): JigsawBoardProjection {
    const layout = options.layout ?? buildPuzzleLayout(board, state, options);
    const localPositions = options.localPositions ?? new Map<number, Coord>();
    const activePieces = options.activePieces ?? new Set<number>();
    const activePositions = options.activePositions;
    const activeRenderSpace = options.activeRenderSpace ?? null;
    const isSurfaceBoard = board.surface === 'torus' || board.surface === 'mobius';
    const isMobiusBoard = board.surface === 'mobius';
    const surfaceSize = surfaceSizeForBoard(board);
    const unplacedSet = options.activeOnly ? null : new Set(unplacedPieces(board, layout));

    const surface = new Map<number, ProjectedPiece>();
    const outerPlaced = new Map<number, ProjectedPiece>();
    const subBoards = new Map<string, Map<number, ProjectedPiece>>();
    const unplaced = new Map<number, ProjectedPiece>();
    const all = new Map<number, ProjectedPiece>();

    if (!options.activeOnly) {
        for (const [piece, position] of localPositions) {
            all.set(piece, projectedPiece(layout, piece, position, 'unplaced', state.positions));
        }

        for (const [piece, position] of layout.positions) {
            if (activePieces.has(piece)) continue;
            if (
                !shouldRenderLayoutPiece(
                    board,
                    layout,
                    piece,
                    state.positions,
                    options.positionVersions,
                )
            ) {
                continue;
            }

            const space =
                layout.pieceSpaces.get(piece) ?? placementSpaceForPosition(board, position, state);
            const subBoardId = layout.pieceSubBoardIds.get(piece);
            const projected = projectedPiece(
                layout,
                piece,
                position,
                space,
                state.positions,
                subBoardId,
            );
            all.set(piece, projected);
            if (space === 'surface') {
                surface.set(piece, projected);
            }
            if (space === 'subBoard' && subBoardId) {
                getOrCreateSubBoardMap(subBoards, subBoardId).set(piece, projected);
            }
            if (space !== 'subBoard' && (!isSurfaceBoard || space === 'outer')) {
                outerPlaced.set(piece, projected);
            }
        }

        for (const [piece, position] of localPositions) {
            if (
                !activePieces.has(piece) &&
                (unplacedSet!.has(piece) || unplacedPieceIsAvailable(board, layout, piece))
            ) {
                unplaced.set(
                    piece,
                    projectedPiece(layout, piece, position, 'unplaced', state.positions),
                );
            }
        }
    }

    if (activePositions) {
        for (const [piece, position] of activePositions) {
            const activeSpace: ProjectedPieceSpace =
                activeRenderSpace === 'surface'
                    ? 'surface'
                    : activeRenderSpace === 'subBoard' && options.activeSubBoardId
                      ? 'subBoard'
                      : layout.positions.has(piece)
                        ? isSurfaceBoard
                            ? 'outer'
                            : 'plane'
                        : 'unplaced';
            const projected = projectedPiece(
                layout,
                piece,
                position,
                activeSpace,
                state.positions,
                activeSpace === 'subBoard'
                    ? options.activeSubBoardId
                    : layout.pieceSubBoardIds.get(piece),
            );
            all.set(piece, projected);
            if (activeRenderSpace === 'surface') {
                surface.set(piece, projected);
            } else if (activeRenderSpace === 'subBoard' && options.activeSubBoardId) {
                getOrCreateSubBoardMap(subBoards, options.activeSubBoardId).set(piece, projected);
            } else if (activeRenderSpace === 'outer') {
                if (layout.positions.has(piece)) {
                    outerPlaced.set(piece, projected);
                } else {
                    unplaced.set(piece, projected);
                }
            }
        }
    }

    const minimap = new Map<number, Coord>();
    if (!isSurfaceBoard) {
        for (const [piece, projected] of all) {
            if (projected.space !== 'subBoard') minimap.set(piece, projected.position);
        }
    } else {
        for (const [piece, projected] of unplaced) minimap.set(piece, projected.position);
        for (const [piece, projected] of outerPlaced) minimap.set(piece, projected.position);
        for (const [piece, projected] of surface) {
            minimap.set(
                piece,
                isMobiusBoard
                    ? mobiusOrientationForJigsawBoard(board) === 'horizontal'
                        ? {
                              x: positiveModulo(projected.position.x, surfaceSize.width),
                              y: projected.position.y,
                          }
                        : {
                              x: projected.position.x,
                              y: positiveModulo(projected.position.y, surfaceSize.height),
                          }
                    : canonicalTorusPoint(projected.position, surfaceSize),
            );
        }
    }

    return {
        layout,
        render: {
            surface,
            outerPlaced,
            subBoards,
            unplaced,
            all,
        },
        snap: {
            plane: projectedMainBoardPositions(all),
            surface: projectedPositions(unionProjectedPieces(surface, unplaced)),
            outer: projectedPositions(unionProjectedPieces(outerPlaced, unplaced)),
            subBoards: projectedSubBoardPositions(subBoards),
        },
        minimap,
    };
}

function getOrCreateSubBoardMap<T>(maps: Map<string, Map<number, T>>, id: string): Map<number, T> {
    const existing = maps.get(id);
    if (existing) return existing;
    const next = new Map<number, T>();
    maps.set(id, next);
    return next;
}

function projectedPiece(
    layout: PuzzleLayout,
    piece: number,
    position: Coord,
    space: ProjectedPieceSpace,
    persistedPositions: JigsawState['positions'],
    subBoardId?: string,
): ProjectedPiece {
    const component = layout.pieceToComponent.get(piece);
    const anchor = component === undefined ? undefined : layout.anchors.get(component);
    const persisted = persistedPositions[pieceKey(piece)] !== undefined;
    return {
        piece,
        position,
        space,
        derived: space !== 'unplaced' && !persisted,
        ...(anchor !== undefined ? {authorityPiece: anchor} : {}),
        ...(component !== undefined ? {component} : {}),
        ...(subBoardId !== undefined ? {subBoardId} : {}),
    };
}

export function projectedPositions(pieces: Map<number, ProjectedPiece>): Map<number, Coord> {
    return new Map(Array.from(pieces, ([piece, projected]) => [piece, projected.position]));
}

function unionProjectedPieces(
    ...maps: Array<Map<number, ProjectedPiece>>
): Map<number, ProjectedPiece> {
    const result = new Map<number, ProjectedPiece>();
    for (const map of maps) {
        for (const [piece, projected] of map) result.set(piece, projected);
    }
    return result;
}

function projectedSubBoardPositions(
    subBoards: Map<string, Map<number, ProjectedPiece>>,
): Map<string, Map<number, Coord>> {
    return new Map(Array.from(subBoards, ([id, pieces]) => [id, projectedPositions(pieces)]));
}

function projectedMainBoardPositions(pieces: Map<number, ProjectedPiece>): Map<number, Coord> {
    const result = new Map<number, Coord>();
    for (const [piece, projected] of pieces) {
        if (projected.space !== 'subBoard') result.set(piece, projected.position);
    }
    return result;
}

export function effectiveConnections(
    board: JigsawBoardArtifact,
    explicitConnections: ValidConnection[],
): ValidConnection[] {
    if (!isPairedMobiusBoard(board)) return explicitConnections;
    const byKey = new Map(explicitConnections.map((connection) => [connection.key, connection]));
    const connectivity = connectionConnectivity(board.pieces.length, explicitConnections);
    for (const connection of explicitConnections) {
        const pairedFrom = pairedPiece(board, connection.from);
        const pairedTo = pairedPiece(board, connection.to);
        if (pairedFrom === null || pairedTo === null) continue;
        const key = connectionKey(pairedFrom, pairedTo);
        if (byKey.has(key)) continue;
        if (!neighborOffset(board, pairedFrom, pairedTo)) continue;
        if (connectivity.connected(pairedFrom, pairedTo)) continue;
        byKey.set(key, {
            key,
            from: pairedFrom,
            to: pairedTo,
            strength: connection.strength,
        });
        connectivity.union(pairedFrom, pairedTo);
    }
    return Array.from(byKey.values());
}

function connectionConnectivity(pieceCount: number, connections: ValidConnection[]) {
    const parent = Array.from({length: pieceCount}, (_value, index) => index);
    const find = (piece: number): number => {
        const next = parent[piece];
        if (next === piece) return piece;
        const root = find(next);
        parent[piece] = root;
        return root;
    };
    const union = (a: number, b: number) => {
        const rootA = find(a);
        const rootB = find(b);
        if (rootA !== rootB) parent[rootB] = rootA;
    };
    for (const connection of connections) union(connection.from, connection.to);
    return {
        connected: (a: number, b: number) => find(a) === find(b),
        union,
    };
}

export function anchorPieceForComponent(
    component: number[],
    positions: JigsawState['positions'],
    depths: Map<number, number>,
    positionVersions?: Map<number, string>,
    anchorGroups?: Map<number, number>,
) {
    let anchor: number | null = null;
    for (const piece of component) {
        if (!positions[pieceKey(piece)]) continue;
        if (anchor === null) {
            anchor = piece;
            continue;
        }
        if (isBetterAnchorTieBreak(piece, anchor, depths, positionVersions, anchorGroups))
            anchor = piece;
    }
    return anchor;
}

function isBetterAnchorTieBreak(
    piece: number,
    anchor: number,
    depths: Map<number, number>,
    positionVersions?: Map<number, string>,
    anchorGroups?: Map<number, number>,
) {
    if (positionVersions && !sameAnchorGroup(piece, anchor, anchorGroups)) {
        const versionComparison = compareAnchorVersions(piece, anchor, positionVersions);
        if (versionComparison !== 0) return versionComparison > 0;
    }
    const depth = depths.get(piece) ?? 0;
    const anchorDepth = depths.get(anchor) ?? 0;
    if (depth !== anchorDepth) return depth > anchorDepth;
    if (positionVersions) {
        const versionComparison = compareAnchorVersions(piece, anchor, positionVersions);
        if (versionComparison !== 0) return versionComparison > 0;
    }
    return piece > anchor;
}

function sameAnchorGroup(
    piece: number,
    anchor: number,
    anchorGroups: Map<number, number> | undefined,
) {
    if (!anchorGroups) return true;
    const group = anchorGroups.get(piece);
    const anchorGroup = anchorGroups.get(anchor);
    return group === undefined || anchorGroup === undefined || group === anchorGroup;
}

function compareAnchorVersions(
    piece: number,
    anchor: number,
    positionVersions: Map<number, string>,
) {
    const version = positionVersions?.get(piece);
    const anchorVersion = positionVersions?.get(anchor);
    if (version === undefined && anchorVersion === undefined) return 0;
    if (version === undefined) return -1;
    if (anchorVersion === undefined) return 1;
    return version > anchorVersion ? 1 : version < anchorVersion ? -1 : 0;
}

export function positionsForComponent(
    board: JigsawBoardArtifact,
    component: number[],
    anchor: number,
    anchorPosition: Coord,
    connections: ValidConnection[] = [],
) {
    const neighborsByPiece = connectedNeighborsForComponent(board, component, connections);
    const keepFlip = anchorPosition.outer === true;
    const positions = new Map<number, Coord>([
        [
            anchor,
            layoutPositionFor(
                positionPoint(anchorPosition),
                orientationForPosition(board, anchorPosition),
                keepFlip,
            ),
        ],
    ]);
    const orientations = new Map<number, AxisFlip>([
        [anchor, orientationForPosition(board, anchorPosition)],
    ]);
    const queue = [anchor];
    while (queue.length) {
        const current = queue.shift()!;
        const currentPosition = positions.get(current)!;
        const currentOrientation = orientations.get(current) ?? noFlip();
        const neighbors = neighborsByPiece.get(current) ?? [];
        for (const neighbor of neighbors) {
            if (positions.has(neighbor.piece)) continue;
            const nextOrientation = xorFlip(currentOrientation, neighbor.flip);
            positions.set(
                neighbor.piece,
                layoutPositionFor(
                    add(currentPosition, applyFlipToOffset(neighbor.offset, currentOrientation)),
                    nextOrientation,
                    keepFlip,
                ),
            );
            orientations.set(neighbor.piece, nextOrientation);
            queue.push(neighbor.piece);
        }
    }
    if (isPairedMobiusBoard(board) && !keepFlip) {
        return lockedMobiusLoopPositions(board, positions);
    }
    return positions;
}

export function horizontallyLockedMobiusLoopPositions(
    board: JigsawBoardArtifact & {mobiusPairs: Record<string, number>},
    positions: Map<number, Coord>,
) {
    return lockedMobiusLoopPositions(board, positions);
}

function lockedMobiusLoopPositions(
    board: JigsawBoardArtifact & {mobiusPairs: Record<string, number>},
    positions: Map<number, Coord>,
) {
    const orientation = mobiusOrientationForJigsawBoard(board);
    const corrections: number[] = [];
    for (const [piece, paired] of mobiusPairEntries(board)) {
        if (piece > paired) continue;
        const position = positions.get(piece);
        const pairedPosition = positions.get(paired);
        if (!position || !pairedPosition) continue;
        corrections.push(
            orientation === 'horizontal'
                ? (board.imageSize.height - position.y - pairedPosition.y) / 2
                : (board.imageSize.width - position.x - pairedPosition.x) / 2,
        );
    }
    if (!corrections.length) return positions;
    const correction = corrections.reduce((sum, value) => sum + value, 0) / corrections.length;
    if (Math.abs(correction) < 0.000001) return positions;
    return new Map(
        Array.from(positions, ([piece, position]) => [
            piece,
            orientation === 'horizontal'
                ? {
                      ...position,
                      y: position.y + correction,
                  }
                : {
                      ...position,
                      x: position.x + correction,
                  },
        ]),
    );
}

function addDerivedMobiusPairPositions(
    board: JigsawBoardArtifact,
    positions: Map<number, Coord>,
    pieceSpaces: Map<number, ComponentPlacementSpace>,
    pieceSubBoardIds: Map<number, string>,
    pieceToComponent: Map<number, number>,
    componentVersions: Map<number, string>,
    positionVersions: Map<number, string> | undefined,
) {
    if (!isPairedMobiusBoard(board)) return;
    const additions: Array<{piece: number; position: Coord; space: ComponentPlacementSpace}> = [];
    const visited = new Set<number>();

    for (const [piece, paired] of mobiusPairEntries(board)) {
        if (visited.has(piece) || visited.has(paired)) continue;
        visited.add(piece);
        visited.add(paired);

        const position = positions.get(piece);
        const pairedPosition = positions.get(paired);
        const authority = authoritativeMobiusPairPiece(
            piece,
            paired,
            positionVersions,
            pieceToComponent,
            componentVersions,
        );
        if (position && pairedPosition && authority !== null) {
            const other = authority === piece ? paired : piece;
            const authorityPosition = positions.get(authority);
            const authoritySpace = pieceSpaces.get(authority) ?? 'surface';
            const sameComponent = pairedMobiusPiecesShareComponent(piece, paired, pieceToComponent);
            if (!authorityPosition) continue;
            if (authoritySpace === 'subBoard') continue;
            if ((authorityPosition.outer === true || authoritySpace === 'outer') && sameComponent) {
                continue;
            }
            if (
                (authorityPosition.outer === true || authoritySpace === 'outer') &&
                !sameComponent
            ) {
                positions.delete(other);
                pieceSpaces.delete(other);
                pieceSubBoardIds.delete(other);
            } else {
                positions.set(other, mobiusPairPosition(board, authority, authorityPosition));
                pieceSpaces.set(other, authoritySpace);
            }
        } else if (
            position &&
            !pairedPosition &&
            position.outer !== true &&
            pieceSpaces.get(piece) !== 'outer' &&
            pieceSpaces.get(piece) !== 'subBoard'
        ) {
            additions.push({
                piece: paired,
                position: mobiusPairPosition(board, piece, position),
                space: pieceSpaces.get(piece) ?? 'surface',
            });
        } else if (
            pairedPosition &&
            !position &&
            pairedPosition.outer !== true &&
            pieceSpaces.get(paired) !== 'outer' &&
            pieceSpaces.get(paired) !== 'subBoard'
        ) {
            additions.push({
                piece,
                position: mobiusPairPosition(board, paired, pairedPosition),
                space: pieceSpaces.get(paired) ?? 'surface',
            });
        }
    }

    for (const addition of additions) {
        positions.set(addition.piece, addition.position);
        pieceSpaces.set(addition.piece, addition.space);
    }
}

function authoritativeMobiusPairPiece(
    piece: number,
    paired: number,
    positionVersions: Map<number, string> | undefined,
    pieceToComponent?: Map<number, number>,
    componentVersions?: Map<number, string>,
) {
    const component = pieceToComponent?.get(piece);
    const pairedComponent = pieceToComponent?.get(paired);
    if (component !== undefined && pairedComponent !== undefined && component !== pairedComponent) {
        const version = componentVersions?.get(component);
        const pairedVersion = componentVersions?.get(pairedComponent);
        if (version && pairedVersion && version !== pairedVersion) {
            return version > pairedVersion ? piece : paired;
        }
        if (version && pairedVersion) return Math.max(piece, paired);
    }

    const version = positionVersions?.get(piece);
    const pairedVersion = positionVersions?.get(paired);
    if (!version || !pairedVersion) return Math.max(piece, paired);
    return version > pairedVersion
        ? piece
        : version < pairedVersion
          ? paired
          : Math.max(piece, paired);
}

function componentPositionVersions(
    components: number[][],
    positions: JigsawState['positions'],
    positionVersions: Map<number, string> | undefined,
) {
    const result = new Map<number, string>();
    if (!positionVersions) return result;
    components.forEach((component, index) => {
        let latest: string | undefined;
        for (const piece of component) {
            if (!positions[pieceKey(piece)]) continue;
            const version = positionVersions.get(piece);
            if (version && (!latest || version > latest)) latest = version;
        }
        if (latest) result.set(index, latest);
    });
    return result;
}

export function unplacedPieces(board: JigsawBoardArtifact, layout: PuzzleLayout) {
    if (isPairedMobiusBoard(board)) return unplacedMobiusPairRepresentatives(board, layout);
    const result: number[] = [];
    for (let index = 0; index < board.pieces.length; index++) {
        if (!layout.positions.has(index)) result.push(index);
    }
    return result;
}

export function unplacedPieceIsAvailable(
    board: JigsawBoardArtifact,
    layout: PuzzleLayout,
    piece: number,
) {
    if (!isPieceIndex(board, piece)) return false;
    if (!isPairedMobiusBoard(board)) return !layout.positions.has(piece);
    const paired = pairedPiece(board, piece);
    return paired === null
        ? !layout.positions.has(piece)
        : !layout.positions.has(piece) && !layout.positions.has(paired);
}

export function localUnplacedDisplayPieces(
    board: JigsawBoardArtifact,
    representatives: number[],
    seed = 0,
) {
    if (!isPairedMobiusBoard(board)) return representatives;
    const result: number[] = [];
    const visited = new Set<number>();
    for (const piece of representatives) {
        if (!isPieceIndex(board, piece) || visited.has(piece)) continue;
        const paired = pairedPiece(board, piece);
        if (paired === null || visited.has(paired)) {
            visited.add(piece);
            result.push(piece);
            continue;
        }
        visited.add(piece);
        visited.add(paired);
        const representative = mobiusPairRepresentative(board, piece, paired);
        const mirror = representative === piece ? paired : piece;
        result.push(seededUnitRandom(representative, seed) < 0.5 ? mirror : representative);
    }
    return result.sort((a, b) => a - b);
}

function unplacedMobiusPairRepresentatives(
    board: JigsawBoardArtifact & {mobiusPairs: Record<string, number>},
    layout: PuzzleLayout,
) {
    const result: number[] = [];
    const visited = new Set<number>();
    for (const [piece, paired] of mobiusPairEntries(board)) {
        if (visited.has(piece) || visited.has(paired)) continue;
        visited.add(piece);
        visited.add(paired);
        if (layout.positions.has(piece) || layout.positions.has(paired)) continue;
        result.push(mobiusPairRepresentative(board, piece, paired));
    }
    return result.sort((a, b) => a - b);
}

function mobiusPairRepresentative(board: JigsawBoardArtifact, a: number, b: number) {
    const aCenter = board.pieces[a]?.center;
    const bCenter = board.pieces[b]?.center;
    if (aCenter && bCenter && aCenter.y !== bCenter.y) return aCenter.y < bCenter.y ? a : b;
    return Math.min(a, b);
}

export function arrangeUnplacedPieces(
    board: JigsawBoardArtifact,
    pieces: number[],
    stage: StageSize,
    seed = 0,
    stageMargin = 0,
) {
    if (!validStageSize(stage)) {
        return arrangeUnplacedPiecesForStage(board, pieces, stage, seed);
    }

    const margin = Number.isFinite(stageMargin) ? Math.max(0, stageMargin) : 0;
    if (margin <= 0) return arrangeUnplacedPiecesForStage(board, pieces, stage, seed);

    const expandedStage = {
        width: stage.width + margin * 2,
        height: stage.height + margin * 2,
    };
    return translatePositions(arrangeUnplacedPiecesForStage(board, pieces, expandedStage, seed), {
        x: -margin,
        y: -margin,
    });
}

export function shufflePreviewMarginForStage(stage: StageSize) {
    if (!validStageSize(stage)) return 0;
    return Math.min(stage.width, stage.height) * shufflePreviewMarginRatio;
}

function validStageSize(stage: StageSize) {
    return (
        Number.isFinite(stage.width) &&
        Number.isFinite(stage.height) &&
        stage.width > 0 &&
        stage.height > 0
    );
}

function arrangeUnplacedPiecesForStage(
    board: JigsawBoardArtifact,
    pieces: number[],
    stage: StageSize,
    seed = 0,
) {
    return shouldUsePerimeterShelves(board)
        ? arrangeUnplacedPiecesPerimeterShelves(board, pieces, stage, seed)
        : arrangeUnplacedPiecesBestFirstGrid(board, pieces, stage, seed);
}

function translatePositions(positions: Map<number, Coord>, offset: Coord) {
    const result = new Map<number, Coord>();
    for (const [piece, position] of positions) {
        result.set(piece, add(position, offset));
    }
    return result;
}

export function arrangeUnplacedPiecesRingLane(
    board: JigsawBoardArtifact,
    pieces: number[],
    stage: StageSize,
    seed = 0,
) {
    if (!pieces.length || stage.width <= 0 || stage.height <= 0) return new Map<number, Coord>();
    const positions = new Map<number, Coord>();
    const rects: PieceRect[] = [];
    const pieceSize = maxPieceSize(board);
    const padding = pieceCollisionPadding(board);
    const gap = padding * 2;
    const baseOffset = Math.max(pieceSize.width, pieceSize.height) * 0.72 + padding;
    const ringGap = Math.max(pieceSize.width, pieceSize.height) + gap;
    const laneRotation = normalizedSeed(seed) % 4;
    const slotRotation = normalizedSeed(seed) % Math.max(1, pieces.length);
    const maxRings = Math.max(8, Math.ceil(pieces.length / 12) + 4);

    for (let index = 0; index < pieces.length; index++) {
        const piece = pieces[index];
        const position = findNonOverlappingPiecePosition({
            board,
            piece,
            stage,
            placed: rects,
            padding,
            gap,
            baseOffset,
            ringGap,
            maxRings,
            laneRotation,
            slotRotation: slotRotation + index,
        });
        positions.set(piece, position);
        rects.push(rectForPiece(board, piece, position, padding));
    }
    return positions;
}

export function arrangeUnplacedPiecesPerimeterShelves(
    board: JigsawBoardArtifact,
    pieces: number[],
    stage: StageSize,
    seed = 0,
) {
    return arrangeUnplacedPiecesPerimeterShelvesWithStats(board, pieces, stage, seed).positions;
}

export function arrangeUnplacedPiecesPerimeterShelvesWithStats(
    board: JigsawBoardArtifact,
    pieces: number[],
    stage: StageSize,
    seed = 0,
): ArrangementResult {
    if (!pieces.length || stage.width <= 0 || stage.height <= 0) {
        return {positions: new Map(), attempts: 0};
    }

    const sorted = sortedPackingPieces(board, pieces, seed);
    const positions = new Map<number, Coord>();
    const gap = piecePackingGap(board);
    const maxSize = maxPieceSize(board);
    const rowStepX = Math.max(1, maxSize.width + gap);
    const rowStepY = Math.max(1, maxSize.height + gap);
    const sideOrder = rotatedPackingSides(seed);
    let nextPiece = 0;
    let attempts = 0;
    const maxRows = Math.max(8, sorted.length + 4);

    for (let row = 0; nextPiece < sorted.length && row < maxRows; row++) {
        const offsetX = row * rowStepX;
        const offsetY = row * rowStepY;
        for (const side of sideOrder) {
            const result = fillPackingShelf({
                board,
                sorted,
                positions,
                stage,
                side,
                offsetX,
                offsetY,
                gap,
                nextPiece,
            });
            nextPiece = result.nextPiece;
            attempts += result.attempts;
            if (nextPiece >= sorted.length) break;
        }
    }

    return {positions, attempts};
}

export function arrangeUnplacedPiecesBestFirstGrid(
    board: JigsawBoardArtifact,
    pieces: number[],
    stage: StageSize,
    seed = 0,
) {
    return arrangeUnplacedPiecesBestFirstGridWithStats(board, pieces, stage, seed).positions;
}

export function arrangeUnplacedPiecesBestFirstGridWithStats(
    board: JigsawBoardArtifact,
    pieces: number[],
    stage: StageSize,
    seed = 0,
): ArrangementResult {
    if (!pieces.length || stage.width <= 0 || stage.height <= 0) {
        return {positions: new Map(), attempts: 0};
    }

    const sorted = sortedPackingPieces(board, pieces, seed);
    const candidates = borderGridCandidates(board, sorted.length, stage, seed);
    const positions = new Map<number, Coord>();
    const rects: PieceRect[] = [];
    const index = new RectSpatialIndex(
        Math.max(12, Math.max(maxPieceSize(board).width, maxPieceSize(board).height)),
    );
    let attempts = 0;

    for (const piece of sorted) {
        let fallback: {position: Coord; overlapCount: number} | null = null;
        for (const candidate of candidates) {
            attempts++;
            const position = positionForBorderCandidate(board, piece, stage, candidate);
            const rect = rectForPiece(board, piece, position);
            if (!rectOutsideStage(rect, stage)) continue;
            const overlapping = index
                .query(rect)
                .filter((rectIndex) => rectsOverlap(rect, rects[rectIndex]));
            if (!overlapping.length) {
                positions.set(piece, position);
                rects.push(rect);
                index.add(rect, rects.length - 1);
                fallback = null;
                break;
            }
            if (!fallback || overlapping.length < fallback.overlapCount) {
                fallback = {position, overlapCount: overlapping.length};
            }
        }
        if (!positions.has(piece) && fallback) {
            const rect = rectForPiece(board, piece, fallback.position);
            positions.set(piece, fallback.position);
            rects.push(rect);
            index.add(rect, rects.length - 1);
        }
    }

    return {positions, attempts};
}

function fillPackingShelf({
    board,
    sorted,
    positions,
    stage,
    side,
    offsetX,
    offsetY,
    gap,
    nextPiece,
}: {
    board: JigsawBoardArtifact;
    sorted: number[];
    positions: Map<number, Coord>;
    stage: StageSize;
    side: PackingSide;
    offsetX: number;
    offsetY: number;
    gap: number;
    nextPiece: number;
}) {
    let attempts = 0;
    let cursor = (side === 'top' || side === 'bottom' ? -offsetX : -offsetY) + gap;
    const limit =
        (side === 'top' || side === 'bottom' ? stage.width + offsetX : stage.height + offsetY) -
        gap;

    while (nextPiece < sorted.length) {
        const piece = sorted[nextPiece];
        const bounds = board.pieces[piece]?.bounds;
        if (!bounds) {
            nextPiece++;
            continue;
        }
        attempts++;
        const footprint = side === 'top' || side === 'bottom' ? bounds.width : bounds.height;
        if (cursor + footprint > limit + 1e-6) break;
        positions.set(
            piece,
            positionForShelfPiece({
                bounds,
                side,
                cursor,
                stage,
                offsetX,
                offsetY,
            }),
        );
        cursor += footprint + gap;
        nextPiece++;
    }

    return {nextPiece, attempts};
}

function positionForShelfPiece({
    bounds,
    side,
    cursor,
    stage,
    offsetX,
    offsetY,
}: {
    bounds: {left: number; top: number; width: number; height: number};
    side: PackingSide;
    cursor: number;
    stage: StageSize;
    offsetX: number;
    offsetY: number;
}): Coord {
    switch (side) {
        case 'top':
            return {x: cursor - bounds.left, y: -offsetY - bounds.height - bounds.top};
        case 'right':
            return {x: stage.width + offsetX - bounds.left, y: cursor - bounds.top};
        case 'bottom':
            return {x: cursor - bounds.left, y: stage.height + offsetY - bounds.top};
        case 'left':
            return {x: -offsetX - bounds.width - bounds.left, y: cursor - bounds.top};
    }
}

function borderGridCandidates(
    board: JigsawBoardArtifact,
    pieceCount: number,
    stage: StageSize,
    seed: number,
) {
    const average = averagePieceSize(board);
    const maxSize = maxPieceSize(board);
    const stepX = Math.max(4, average.width * 0.65);
    const stepY = Math.max(4, average.height * 0.65);
    const rowStepX = Math.max(1, maxSize.width * 0.72);
    const rowStepY = Math.max(1, maxSize.height * 0.72);
    const target = Math.max(pieceCount * 12, 64);
    const candidates: BorderCandidate[] = [];
    const sides = rotatedPackingSides(seed);

    for (let row = 0; candidates.length < target && row < pieceCount + 24; row++) {
        const offsetX = row * rowStepX;
        const offsetY = row * rowStepY;
        for (const side of sides) {
            const horizontal = side === 'top' || side === 'bottom';
            const start = horizontal ? -offsetX : -offsetY;
            const end = horizontal ? stage.width + offsetX : stage.height + offsetY;
            const step = horizontal ? stepX : stepY;
            let slot = 0;
            for (let along = start; along <= end; along += step) {
                candidates.push({
                    side,
                    along,
                    offsetX,
                    offsetY,
                    rank: row * 1_000_000 + slot * 10 + seededPieceRank(slot, seed),
                });
                slot++;
            }
        }
    }

    return candidates.sort(
        (a, b) => candidateDistance(a) - candidateDistance(b) || a.rank - b.rank,
    );
}

function positionForBorderCandidate(
    board: JigsawBoardArtifact,
    piece: number,
    stage: StageSize,
    candidate: BorderCandidate,
) {
    const bounds = board.pieces[piece]?.bounds ?? {left: 0, top: 0, width: 0, height: 0};
    return positionForShelfPiece({
        bounds,
        side: candidate.side,
        cursor: candidate.along,
        stage,
        offsetX: candidate.offsetX,
        offsetY: candidate.offsetY,
    });
}

function candidateDistance(candidate: BorderCandidate) {
    return Math.hypot(candidate.offsetX, candidate.offsetY);
}

function sortedPackingPieces(board: JigsawBoardArtifact, pieces: number[], seed: number) {
    const seen = new Set<number>();
    const normalized = normalizedSeed(seed);
    return pieces
        .filter((piece) => {
            if (!isPieceIndex(board, piece) || seen.has(piece)) return false;
            seen.add(piece);
            return true;
        })
        .sort((a, b) => {
            const areaDelta = pieceAreaEstimate(board, b) - pieceAreaEstimate(board, a);
            if (Math.abs(areaDelta) > 1e-6) return areaDelta;
            return seededPieceRank(a, normalized) - seededPieceRank(b, normalized) || a - b;
        });
}

function shouldUsePerimeterShelves(board: JigsawBoardArtifact) {
    return board.pieceCount >= 120;
}

function pieceAreaEstimate(board: JigsawBoardArtifact, piece: number) {
    const bounds = board.pieces[piece]?.bounds;
    return bounds ? bounds.width * bounds.height : 0;
}

function piecePackingGap(board: JigsawBoardArtifact) {
    return pieceCollisionPadding(board) * 2 + 0.5;
}

function rotatedPackingSides(seed: number): PackingSide[] {
    const sides: PackingSide[] = ['top', 'right', 'bottom', 'left'];
    const rotation = normalizedSeed(seed) % sides.length;
    return sides.slice(rotation).concat(sides.slice(0, rotation));
}

function seededPieceRank(piece: number, seed: number) {
    let state = (piece + 1) * 0x9e3779b1 + seed * 0x85ebca6b;
    state ^= state >>> 16;
    state = Math.imul(state, 0x7feb352d);
    state ^= state >>> 15;
    state = Math.imul(state, 0x846ca68b);
    state ^= state >>> 16;
    return state >>> 0;
}

function seededUnitRandom(piece: number, seed: number) {
    return seededPieceRank(piece, normalizedSeed(seed)) / 0x1_0000_0000;
}

function rectOutsideStage(rect: PieceRect, stage: StageSize) {
    return (
        rect.right <= 0 || rect.left >= stage.width || rect.bottom <= 0 || rect.top >= stage.height
    );
}

class RectSpatialIndex {
    private cells = new Map<string, number[]>();

    constructor(private readonly cellSize: number) {}

    add(rect: PieceRect, index: number) {
        for (const key of this.keysForRect(rect)) {
            const cell = this.cells.get(key);
            if (cell) {
                cell.push(index);
            } else {
                this.cells.set(key, [index]);
            }
        }
    }

    query(rect: PieceRect) {
        const result = new Set<number>();
        for (const key of this.keysForRect(rect)) {
            for (const index of this.cells.get(key) ?? []) result.add(index);
        }
        return Array.from(result);
    }

    private keysForRect(rect: PieceRect) {
        const minX = Math.floor(rect.left / this.cellSize);
        const maxX = Math.floor((rect.right - 1e-6) / this.cellSize);
        const minY = Math.floor(rect.top / this.cellSize);
        const maxY = Math.floor((rect.bottom - 1e-6) / this.cellSize);
        const keys: string[] = [];
        for (let x = minX; x <= maxX; x++) {
            for (let y = minY; y <= maxY; y++) keys.push(`${x}:${y}`);
        }
        return keys;
    }
}

export function rectForPiece(
    board: JigsawBoardArtifact,
    piece: number,
    position: Coord,
    padding = 0,
    flip: AxisFlip = noFlip(),
): PieceRect {
    const bounds = board.pieces[piece]?.bounds;
    if (!bounds) {
        return {
            left: position.x - padding,
            top: position.y - padding,
            right: position.x + padding,
            bottom: position.y + padding,
        };
    }
    const left = flip.x ? position.x - bounds.left - bounds.width : position.x + bounds.left;
    const top = flip.y ? position.y - bounds.top - bounds.height : position.y + bounds.top;
    return {
        left: left - padding,
        top: top - padding,
        right: left + bounds.width + padding,
        bottom: top + bounds.height + padding,
    };
}

export function rectsOverlap(a: PieceRect, b: PieceRect) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

export function findNonOverlappingComponentPlacement({
    board,
    movingPieces,
    authorityPiece,
    pieceOffsets,
    occupiedPositions,
    preferredPosition,
    clearance,
    step,
    maxRings,
}: NonOverlappingComponentPlacementInput): Coord | null {
    if (!board.pieces[authorityPiece]) return null;
    const movingSet = new Set(movingPieces);
    if (!movingSet.has(authorityPiece)) return null;

    const offsets = new Map<number, Coord>();
    for (const piece of movingPieces) {
        if (!board.pieces[piece]) return null;
        const offset = pieceOffsets.get(piece);
        if (offset) {
            offsets.set(piece, offset);
        } else if (piece === authorityPiece) {
            offsets.set(piece, {x: 0, y: 0});
        } else {
            return null;
        }
    }

    const rectPadding = Math.max(0, clearance ?? 0) / 2;
    const occupiedRects = Array.from(occupiedPositions)
        .filter(([piece]) => board.pieces[piece] && !movingSet.has(piece))
        .map(([piece, position]) => rectForPiece(board, piece, position, rectPadding));
    const maxSize = maxPieceSize(board);
    const searchStep = Math.max(
        1,
        step ??
            Math.max(maxSize.width, maxSize.height) +
                Math.max(8, Math.min(maxSize.width, maxSize.height) * 0.08),
    );
    const searchRings =
        maxRings ??
        Math.max(16, Math.ceil(Math.sqrt(occupiedRects.length + movingPieces.length)) + 8);

    const candidateIsOpen = (candidate: Coord) => {
        for (const [piece, offset] of offsets) {
            const rect = rectForPiece(board, piece, add(candidate, offset), rectPadding);
            if (occupiedRects.some((occupied) => rectsOverlap(rect, occupied))) return false;
        }
        return true;
    };

    if (candidateIsOpen(preferredPosition)) return positionPoint(preferredPosition);

    for (let ring = 1; ring <= searchRings; ring++) {
        for (const candidate of componentPlacementRingCandidates(
            preferredPosition,
            searchStep,
            ring,
        )) {
            if (candidateIsOpen(candidate)) return candidate;
        }
    }

    const fallbackAttempts = Math.max(64, occupiedRects.length + movingPieces.length + searchRings);
    for (let index = searchRings + 1; index <= searchRings + fallbackAttempts; index++) {
        const candidate = {x: preferredPosition.x + index * searchStep, y: preferredPosition.y};
        if (candidateIsOpen(candidate)) return candidate;
    }
    return null;
}

function componentPlacementRingCandidates(center: Coord, step: number, ring: number): Coord[] {
    const candidates: Coord[] = [];
    for (let y = -ring; y <= ring; y++) {
        for (let x = -ring; x <= ring; x++) {
            if (Math.max(Math.abs(x), Math.abs(y)) !== ring) continue;
            candidates.push({x: center.x + x * step, y: center.y + y * step});
        }
    }
    return candidates.sort(
        (a, b) => distance(a, center) - distance(b, center) || a.y - b.y || a.x - b.x,
    );
}

export function pieceCollisionPadding(board: JigsawBoardArtifact) {
    const size = averagePieceSize(board);
    return Math.max(6, Math.min(size.width, size.height) * 0.08);
}

export function overlapArea(a: PieceRect, b: PieceRect) {
    const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return width * height;
}

function findNonOverlappingPiecePosition({
    board,
    piece,
    stage,
    placed,
    padding,
    gap,
    baseOffset,
    ringGap,
    maxRings,
    laneRotation,
    slotRotation,
}: {
    board: JigsawBoardArtifact;
    piece: number;
    stage: StageSize;
    placed: PieceRect[];
    padding: number;
    gap: number;
    baseOffset: number;
    ringGap: number;
    maxRings: number;
    laneRotation: number;
    slotRotation: number;
}) {
    let fallback: {position: Coord; score: number} | null = null;
    for (let ring = 0; ring < maxRings; ring++) {
        for (let laneIndex = 0; laneIndex < 4; laneIndex++) {
            const lane = (laneIndex + laneRotation) % 4;
            const slots = slotsForLane(board, piece, stage, lane, padding, gap);
            for (let slotIndex = 0; slotIndex < slots; slotIndex++) {
                const slot = (slotIndex + slotRotation) % slots;
                const position = positionForLaneSlot({
                    lane,
                    slot,
                    slots,
                    stage,
                    offset: baseOffset + ring * ringGap,
                });
                const rect = rectForPiece(board, piece, position, padding);
                const score = totalOverlapArea(rect, placed);
                if (score === 0) return position;
                if (!fallback || score < fallback.score) fallback = {position, score};
            }
        }
    }
    return fallback?.position ?? {x: -baseOffset, y: -baseOffset};
}

function slotsForLane(
    board: JigsawBoardArtifact,
    piece: number,
    stage: StageSize,
    lane: number,
    padding: number,
    gap: number,
) {
    const bounds = board.pieces[piece]?.bounds;
    const projectedSize = lane === 0 || lane === 2 ? (bounds?.width ?? 1) : (bounds?.height ?? 1);
    const laneLength = lane === 0 || lane === 2 ? stage.width : stage.height;
    const footprint = Math.max(1, projectedSize + padding * 2 + gap);
    return Math.max(1, Math.floor(laneLength / footprint));
}

function positionForLaneSlot({
    lane,
    slot,
    slots,
    stage,
    offset,
}: {
    lane: number;
    slot: number;
    slots: number;
    stage: StageSize;
    offset: number;
}) {
    const horizontal = lane === 0 || lane === 2;
    const laneLength = (horizontal ? stage.width : stage.height) + offset * 2;
    const distance = slots === 1 ? laneLength / 2 : (slot / (slots - 1)) * laneLength;
    switch (lane) {
        case 0:
            return {x: distance - offset, y: -offset};
        case 1:
            return {x: stage.width + offset, y: distance - offset};
        case 2:
            return {x: stage.width + offset - distance, y: stage.height + offset};
        default:
            return {x: -offset, y: stage.height + offset - distance};
    }
}

function totalOverlapArea(rect: PieceRect, placed: PieceRect[]) {
    return placed.reduce((total, placedRect) => total + overlapArea(rect, placedRect), 0);
}

function normalizedSeed(seed: number) {
    return Math.abs(Math.trunc(seed || 0));
}

export function snapCandidates({
    board,
    layout,
    draggedPieces,
    draggedPositions,
    allPositions,
    snapThreshold,
    distanceBetween = defaultSnapDistance(board),
    onDiagnostic,
}: {
    board: JigsawBoardArtifact;
    layout: PuzzleLayout;
    draggedPieces: Set<number>;
    draggedPositions: Map<number, Coord>;
    allPositions: Map<number, Coord>;
    snapThreshold: number;
    distanceBetween?: (a: Coord, b: Coord) => number;
    onDiagnostic?: (diagnostic: SnapDiagnostic) => void;
}): SnapCandidate[] {
    const candidates = new Map<string, {candidate: SnapCandidate; distance: number}>();
    const existing = new Set(layout.connections.map((connection) => connection.key));
    const draggedMaxDepth = maxDepth(draggedPieces, layout.depths);

    for (const from of draggedPieces) {
        const fromPosition = draggedPositions.get(from);
        if (!fromPosition) {
            onDiagnostic?.({reason: 'missing-from-position', from, threshold: snapThreshold});
            continue;
        }
        for (const neighbor of board.pieces[from]?.neighbors ?? []) {
            if (
                draggedPieces.has(neighbor.piece) &&
                !isDraggedMobiusCrossComponentSnap(board, layout, from, neighbor.piece)
            ) {
                onDiagnostic?.({
                    reason: 'dragged-neighbor',
                    from,
                    to: neighbor.piece,
                    fromPosition,
                    neighborOffset: neighbor.offset,
                    threshold: snapThreshold,
                    ...snapDiagnosticContext(layout, from, neighbor.piece),
                });
                continue;
            }
            const key = canonicalMobiusConnectionKey(board, from, neighbor.piece);
            if (existing.has(key)) {
                onDiagnostic?.({
                    reason: 'existing-connection',
                    from,
                    to: neighbor.piece,
                    key,
                    fromPosition,
                    neighborOffset: neighbor.offset,
                    threshold: snapThreshold,
                    ...snapDiagnosticContext(layout, from, neighbor.piece),
                });
                continue;
            }
            const neighborPosition = allPositions.get(neighbor.piece);
            if (!neighborPosition) {
                onDiagnostic?.({
                    reason: 'missing-neighbor-position',
                    from,
                    to: neighbor.piece,
                    key,
                    fromPosition,
                    neighborOffset: neighbor.offset,
                    threshold: snapThreshold,
                    ...snapDiagnosticContext(layout, from, neighbor.piece),
                });
                continue;
            }
            const expected = add(
                fromPosition,
                applyFlipToOffset(neighbor.offset, orientationForPosition(board, fromPosition)),
            );
            const snapDistance = distanceBetween(expected, neighborPosition);
            if (snapDistance > snapThreshold) {
                onDiagnostic?.({
                    reason: 'outside-threshold',
                    from,
                    to: neighbor.piece,
                    key,
                    distance: snapDistance,
                    primaryDistance: snapDistance,
                    threshold: snapThreshold,
                    fromPosition,
                    expectedPosition: expected,
                    neighborPosition,
                    neighborOffset: neighbor.offset,
                    fromVariant: 'primary',
                    neighborVariant: 'primary',
                    ...snapDiagnosticContext(layout, from, neighbor.piece),
                });
                continue;
            }
            const strength = snapStrength({
                draggedMaxDepth,
                draggedEndpointDepth: layout.depths.get(from) ?? 0,
            });
            const candidate = {from, to: neighbor.piece, key, strength};
            onDiagnostic?.({
                reason: 'candidate',
                from,
                to: neighbor.piece,
                key,
                distance: snapDistance,
                primaryDistance: snapDistance,
                threshold: snapThreshold,
                fromPosition,
                expectedPosition: expected,
                neighborPosition,
                neighborOffset: neighbor.offset,
                fromVariant: 'primary',
                neighborVariant: 'primary',
                ...snapDiagnosticContext(layout, from, neighbor.piece),
                strength,
            });
            const previous = candidates.get(key);
            if (
                !previous ||
                candidate.strength > previous.candidate.strength ||
                (candidate.strength === previous.candidate.strength &&
                    snapDistance < previous.distance)
            ) {
                candidates.set(key, {candidate, distance: snapDistance});
            }
        }
    }

    return Array.from(candidates.values()).map((entry) => entry.candidate);
}

function defaultSnapDistance(board: JigsawBoardArtifact): (a: Coord, b: Coord) => number {
    return snapDistanceForBoard(board, 'plane');
}

export function snapDistanceForBoard(
    board: JigsawBoardArtifact,
    space: ComponentPlacementSpace,
): (a: Coord, b: Coord) => number {
    if (space === 'subBoard') return distance;
    const surfaceSize = surfaceSizeForBoard(board);
    if (board.surface === 'mobius') {
        const orientation = mobiusOrientationForJigsawBoard(board);
        return (a, b) => mobiusEquivalentDistance(a, b, surfaceSize, orientation);
    }
    if (board.surface === 'torus' && space === 'surface')
        return (a, b) => wrappedDistance(a, b, surfaceSize);
    return distance;
}

function isDraggedMobiusCrossComponentSnap(
    board: JigsawBoardArtifact,
    layout: PuzzleLayout,
    from: number,
    to: number,
) {
    if (!isPairedMobiusBoard(board)) return false;
    const fromComponent = layout.pieceToComponent.get(from);
    const toComponent = layout.pieceToComponent.get(to);
    return (
        fromComponent !== undefined && toComponent !== undefined && fromComponent !== toComponent
    );
}

function snapDiagnosticContext(
    layout: PuzzleLayout,
    from: number,
    to: number,
): Pick<
    SnapDiagnostic,
    | 'fromAlternateCount'
    | 'neighborAlternateCount'
    | 'fromComponent'
    | 'toComponent'
    | 'fromSpace'
    | 'toSpace'
    | 'layoutPosition'
> {
    return {
        fromAlternateCount: 0,
        neighborAlternateCount: 0,
        fromComponent: layout.pieceToComponent.get(from),
        toComponent: layout.pieceToComponent.get(to),
        fromSpace: layout.pieceSpaces.get(from),
        toSpace: layout.pieceSpaces.get(to),
        layoutPosition: layout.positions.get(to),
    };
}

export function snapStrength({
    draggedMaxDepth,
    draggedEndpointDepth,
}: {
    draggedMaxDepth: number;
    draggedEndpointDepth: number;
}) {
    return Math.max(1, draggedMaxDepth - draggedEndpointDepth + 1);
}

export function positionsForSnap({
    board,
    layout,
    localPositions,
    space,
    persistedPositions,
    positionVersions,
    subBoardId,
}: {
    board: JigsawBoardArtifact;
    layout: PuzzleLayout;
    localPositions: Map<number, Coord>;
    space: ComponentPlacementSpace;
    persistedPositions: JigsawState['positions'];
    positionVersions?: Map<number, string>;
    subBoardId?: string;
}) {
    const result = new Map<number, Coord>();
    if (space === 'plane') {
        for (const [piece, position] of localPositions) result.set(piece, position);
        for (const [piece, position] of layout.positions) {
            if (layout.pieceSpaces.get(piece) === 'plane') result.set(piece, position);
        }
        return result;
    }
    if (space === 'subBoard') {
        if (!subBoardId) return result;
        for (const [piece, position] of layout.positions) {
            if (layout.pieceSubBoardIds.get(piece) === subBoardId) result.set(piece, position);
        }
        return result;
    }
    if (space === 'outer') {
        for (const [piece, position] of layout.positions) {
            if (layout.pieceSpaces.get(piece) === 'outer') result.set(piece, position);
        }
        for (const component of layout.components) {
            const anchor = persistedOuterAnchorForComponent(
                component,
                persistedPositions,
                layout.depths,
            );
            if (anchor === null) continue;
            const anchorPosition = persistedPositions[pieceKey(anchor)];
            if (!anchorPosition) continue;
            for (const [piece, position] of positionsForComponent(
                board,
                component,
                anchor,
                anchorPosition,
                layout.connections,
            )) {
                result.set(piece, position);
            }
        }
        for (const [piece, position] of localPositions) result.set(piece, position);
        return result;
    }
    for (const [piece, position] of layout.positions) {
        if (layout.pieceSpaces.get(piece) === space) result.set(piece, position);
    }
    for (const component of layout.components) {
        if (component.length <= 1) continue;
        const anchor = persistedSurfaceAnchorForComponent(
            component,
            persistedPositions,
            positionVersions,
        );
        if (anchor === null) continue;
        const anchorPosition = persistedPositions[pieceKey(anchor)];
        if (!anchorPosition) continue;
        for (const [piece, position] of positionsForComponent(
            board,
            component,
            anchor,
            anchorPosition,
            layout.connections,
        )) {
            result.set(piece, position);
        }
    }
    for (const [piece, position] of localPositions) result.set(piece, position);
    return result;
}

type JigsawClueCandidate = {
    connection: SnapCandidate;
    space: ComponentPlacementSpace;
    fromComponent: number[];
    toComponent: number[];
    fromPosition: Coord;
    toPosition: Coord;
    fromPersisted: boolean;
    toPersisted: boolean;
    surfacePreferred: boolean;
};

export function jigsawCluePatch({
    board,
    state,
    localPositions,
    positionVersions,
    rng = Math.random,
}: {
    board: JigsawBoardArtifact;
    state: JigsawState;
    localPositions: Map<number, Coord>;
    positionVersions?: Map<number, string>;
    rng?: () => number;
}): JigsawClueResult | null {
    const layout = buildPuzzleLayout(board, state, {positionVersions});
    const candidates = jigsawClueCandidates({
        board,
        state,
        layout,
        localPositions,
        positionVersions,
    });
    const candidate = candidates[Math.floor(clamp(rng(), 0, 0.999999999) * candidates.length)];
    if (!candidate) return null;
    const connection = candidate.connection;
    const connectionPatchOnly = connectionPatch(connection);
    if (candidate.fromPersisted && candidate.toPersisted) {
        return {
            patches: [connectionPatchOnly],
            connection,
            movedPieces: new Set(),
            snappedPieces: new Set([connection.from, connection.to]),
        };
    }

    const moveFrom = candidate.fromPersisted ? false : candidate.toPersisted ? true : rng() < 0.5;
    const movedComponent = moveFrom ? candidate.fromComponent : candidate.toComponent;
    const targetComponent = moveFrom ? candidate.toComponent : candidate.fromComponent;
    const movedEndpoint = moveFrom ? connection.from : connection.to;
    const targetEndpoint = moveFrom ? connection.to : connection.from;
    const targetPosition = anchorPositionForClueSpace(
        candidate.space,
        moveFrom ? candidate.toPosition : candidate.fromPosition,
    );
    const nextConnections = [...layout.connections, connection];
    const combined = uniquePieces([...targetComponent, ...movedComponent]);
    const snapped = positionsForComponent(
        board,
        combined,
        targetEndpoint,
        targetPosition,
        nextConnections,
    );
    const authorityPiece = clueAuthorityPiece(layout, movedComponent, movedEndpoint);
    const authorityPosition = snapped.get(authorityPiece);
    if (!authorityPosition) return null;

    return {
        patches: [
            positionPatch(
                state,
                authorityPiece,
                storedCluePosition(board, candidate.space, authorityPosition),
            ),
            connectionPatchOnly,
        ],
        connection,
        movedPieces: new Set(movedComponent),
        snappedPieces: new Set([...movedComponent, connection.from, connection.to]),
    };
}

function jigsawClueCandidates({
    board,
    state,
    layout,
    localPositions,
    positionVersions,
}: {
    board: JigsawBoardArtifact;
    state: JigsawState;
    layout: PuzzleLayout;
    localPositions: Map<number, Coord>;
    positionVersions?: Map<number, string>;
}) {
    const existing = new Set([
        ...Object.keys(state.connections),
        ...layout.connections.map((connection) => connection.key),
    ]);
    const spaces: ComponentPlacementSpace[] =
        board.surface === 'torus' || board.surface === 'mobius' ? ['surface', 'outer'] : ['plane'];
    const positionsBySpace = new Map<ComponentPlacementSpace, Map<number, Coord>>();
    for (const space of spaces) {
        positionsBySpace.set(
            space,
            positionsForSnap({
                board,
                layout,
                localPositions,
                space,
                persistedPositions: state.positions,
                positionVersions,
            }),
        );
    }

    const surfacePreferred: JigsawClueCandidate[] = [];
    const outer: JigsawClueCandidate[] = [];
    const fallbackSurface: JigsawClueCandidate[] = [];
    const plane: JigsawClueCandidate[] = [];

    for (let from = 0; from < board.pieces.length; from++) {
        const fromComponentIndex = layout.pieceToComponent.get(from);
        if (fromComponentIndex === undefined) continue;
        const fromComponent = layout.components[fromComponentIndex];
        if (!fromComponent) continue;
        for (const neighbor of board.pieces[from]?.neighbors ?? []) {
            const to = neighbor.piece;
            const toComponentIndex = layout.pieceToComponent.get(to);
            if (toComponentIndex === undefined || toComponentIndex === fromComponentIndex) continue;
            const toComponent = layout.components[toComponentIndex];
            if (!toComponent) continue;
            const key = canonicalMobiusConnectionKey(board, from, to);
            if (existing.has(key)) continue;
            for (const space of spaces) {
                const positions = positionsBySpace.get(space);
                const fromPosition = positions?.get(from);
                const toPosition = positions?.get(to);
                if (!fromPosition || !toPosition) continue;
                const fromPersisted = componentHasPersistedPositionInSpace(
                    board,
                    state,
                    fromComponent,
                    space,
                );
                const toPersisted = componentHasPersistedPositionInSpace(
                    board,
                    state,
                    toComponent,
                    space,
                );
                const candidate = {
                    connection: {from, to, key, strength: 1},
                    space,
                    fromComponent,
                    toComponent,
                    fromPosition,
                    toPosition,
                    fromPersisted,
                    toPersisted,
                    surfacePreferred: space === 'surface' && fromPersisted && toPersisted,
                };
                if (space === 'plane') {
                    plane.push(candidate);
                } else if (candidate.surfacePreferred) {
                    surfacePreferred.push(candidate);
                } else if (space === 'outer') {
                    outer.push(candidate);
                } else {
                    fallbackSurface.push(candidate);
                }
            }
        }
    }

    if (plane.length) return plane;
    if (surfacePreferred.length) return surfacePreferred;
    if (outer.length) return outer;
    return fallbackSurface;
}

function componentHasPersistedPositionInSpace(
    board: JigsawBoardArtifact,
    state: JigsawState,
    component: number[],
    space: ComponentPlacementSpace,
) {
    for (const piece of component) {
        const position = state.positions[pieceKey(piece)];
        if (position && placementSpaceForPosition(board, position, state) === space) return true;
    }
    return false;
}

function clueAuthorityPiece(layout: PuzzleLayout, component: number[], fallback: number) {
    const componentIndex = layout.pieceToComponent.get(fallback);
    const anchor = componentIndex === undefined ? undefined : layout.anchors.get(componentIndex);
    return anchor !== undefined && component.includes(anchor) ? anchor : fallback;
}

function anchorPositionForClueSpace(space: ComponentPlacementSpace, position: Coord): Coord {
    return space === 'outer' ? outerPosition(position) : positionPoint(position);
}

function storedCluePosition(
    board: JigsawBoardArtifact,
    space: ComponentPlacementSpace,
    position: Coord,
): Coord {
    if (space === 'outer') return outerPosition(position);
    if (space === 'surface') {
        const surfaceSize = surfaceSizeForBoard(board);
        return surfacePosition(
            board.surface === 'mobius'
                ? canonicalMobiusPoint(
                      position,
                      surfaceSize,
                      mobiusOrientationForJigsawBoard(board),
                  )
                : canonicalTorusPoint(position, surfaceSize),
        );
    }
    return positionPoint(position);
}

function uniquePieces(pieces: number[]) {
    return Array.from(new Set(pieces)).sort((a, b) => a - b);
}

function persistedSurfaceAnchorForComponent(
    component: number[],
    persistedPositions: JigsawState['positions'],
    positionVersions: Map<number, string> | undefined,
) {
    let anchor: number | null = null;
    let anchorVersion: string | undefined;
    for (const piece of component) {
        const position = persistedPositions[pieceKey(piece)];
        if (!position || position.outer === true || isSubBoardPosition(position)) continue;
        const version = positionVersions?.get(piece);
        if (
            anchor === null ||
            (version !== undefined && (anchorVersion === undefined || version > anchorVersion))
        ) {
            anchor = piece;
            anchorVersion = version;
        }
    }
    return anchor;
}

function persistedOuterAnchorForComponent(
    component: number[],
    persistedPositions: JigsawState['positions'],
    depths: Map<number, number>,
) {
    let anchor: number | null = null;
    for (const piece of component) {
        const position = persistedPositions[pieceKey(piece)];
        if (!position || isSubBoardPosition(position) || position.outer !== true) continue;
        if (anchor === null || isBetterAnchorTieBreak(piece, anchor, depths)) anchor = piece;
    }
    return anchor;
}

export function positionPatch(
    state: JigsawState,
    piece: number,
    position: Coord,
): DraftPatch<JigsawState> {
    return {
        op: state.positions[pieceKey(piece)] ? 'replace' : 'add',
        path: [
            {type: 'key', key: 'positions'},
            {type: 'key', key: pieceKey(piece)},
        ],
        value: position,
    };
}

export function placementSpaceForPosition(
    board: JigsawBoardArtifact,
    position: Coord,
    state?: JigsawState,
): ComponentPlacementSpace {
    if (state ? validSubBoardIdForPosition(state, position) : isSubBoardPosition(position))
        return 'subBoard';
    if (board.surface !== 'torus' && board.surface !== 'mobius') return 'plane';
    return position.outer === true ? 'outer' : 'surface';
}

export function isOuterPosition(board: JigsawBoardArtifact, position: Coord) {
    return placementSpaceForPosition(board, position) === 'outer';
}

export function positionPoint(position: Coord): Coord {
    return {x: position.x, y: position.y};
}

export function surfacePosition(point: Coord): Coord {
    return {x: point.x, y: point.y};
}

export function outerPosition(point: Coord): Coord {
    return {x: point.x, y: point.y, outer: true};
}

export function isPairedMobiusBoard(
    board: JigsawBoardArtifact,
): board is JigsawBoardArtifact & {mobiusPairs: Record<string, number>} {
    return board.surface === 'mobius' && board.mobiusPairs !== undefined;
}

export function pairedPiece(board: JigsawBoardArtifact, piece: number): number | null {
    if (!isPairedMobiusBoard(board)) return null;
    const paired = board.mobiusPairs[pieceKey(piece)];
    return Number.isInteger(paired) ? paired : null;
}

export function shouldRenderLayoutPiece(
    board: JigsawBoardArtifact,
    layout: PuzzleLayout,
    piece: number,
    persistedPositions: JigsawState['positions'],
    positionVersions: Map<number, string> | undefined,
) {
    if (!isPairedMobiusBoard(board)) return true;
    if (!layout.positions.has(piece)) return false;
    const paired = pairedPiece(board, piece);
    if (paired === null) return true;
    const position = persistedPositions[pieceKey(piece)];
    const pairedPosition = persistedPositions[pieceKey(paired)];

    if (layout.positions.has(paired)) {
        const authority = authoritativeMobiusPairPiece(
            piece,
            paired,
            positionVersions,
            layout.pieceToComponent,
            componentPositionVersions(layout.components, persistedPositions, positionVersions),
        );
        if (authority !== null) {
            const authorityPosition = layout.positions.get(authority);
            const authoritySpace = layout.pieceSpaces.get(authority);
            const sameComponent = pairedMobiusPiecesShareComponent(
                piece,
                paired,
                layout.pieceToComponent,
            );
            return authorityPosition?.outer === true || authoritySpace === 'outer'
                ? sameComponent || piece === authority
                : true;
        }
    }

    const source = position ?? pairedPosition;
    if (source?.outer === true) return position !== undefined;
    return true;
}

export function draggedMobiusPairsOutsideSurface(
    board: JigsawBoardArtifact,
    draggedPieces: Set<number>,
    draggedPositions: Map<number, Coord>,
    surfaceSize: {width: number; height: number},
) {
    const result = new Set<number>();
    if (!isPairedMobiusBoard(board)) return result;
    const surfaceBounds = {
        left: 0,
        top: 0,
        right: surfaceSize.width,
        bottom: surfaceSize.height,
    };
    for (const piece of draggedPieces) {
        const position = draggedPositions.get(piece);
        if (!position) continue;
        if (rectsOverlap(rectForPiece(board, piece, position), surfaceBounds)) continue;
        const paired = pairedPiece(board, piece);
        if (paired !== null && !draggedPieces.has(paired)) result.add(paired);
    }
    return result;
}

export function jigsawDragRenderSpace(
    originSpace: JigsawDragSpace,
    previewSpace: JigsawDragSpace,
): JigsawDragSpace {
    if (previewSpace === 'subBoard') return 'subBoard';
    if (originSpace === 'subBoard') return previewSpace === 'surface' ? 'surface' : 'outer';
    return originSpace === 'outer' ? 'outer' : previewSpace;
}

export function projectJigsawDrag(input: JigsawDragProjectionInput): JigsawDragProjection {
    const positions = positionsForJigsawDrag(input);
    const draggedPieces =
        input.space === 'surface' && isPairedMobiusBoard(input.board)
            ? new Set(positions.keys())
            : new Set(input.component);
    return {
        positions,
        draggedPieces,
        authorityPiece: input.anchor,
        renderSpace: input.space,
        snapSpace:
            input.space === 'subBoard'
                ? 'subBoard'
                : input.board.surface !== 'torus' && input.board.surface !== 'mobius'
                  ? 'plane'
                  : input.space === 'surface'
                    ? 'surface'
                    : 'outer',
    };
}

export function dropAuthorityPiece({
    fallback,
    draggedPositions,
    connections,
}: {
    fallback: number;
    draggedPositions: Map<number, Coord>;
    connections: Array<{from: number}>;
}) {
    const snapped = connections.find((connection) => draggedPositions.has(connection.from));
    return snapped?.from ?? fallback;
}

function positionsForJigsawDrag(input: JigsawDragProjectionInput) {
    const anchorPosition = subtract(input.pointer, input.pointerOffset);
    if (input.space === 'surface') {
        const result = new Map<number, Coord>();
        for (const [piece, offset] of input.pieceOffsets) {
            result.set(piece, add(anchorPosition, offset));
        }
        return withPairedDragPositions(
            input.board,
            lockedSurfaceDragPositions(input.board, result),
            input.space,
        );
    }
    const anchorForLayout =
        input.space === 'subBoard' && input.subBoardId
            ? subBoardPosition(input.subBoardId, anchorPosition)
            : outerPosition(anchorPosition);
    if (input.component.length > 1) {
        return withPairedDragPositions(
            input.board,
            positionsForComponent(
                input.board,
                input.component,
                input.anchor,
                anchorForLayout,
                input.connections,
            ),
            input.space,
        );
    }
    const result = new Map<number, Coord>();
    for (const [piece, offset] of input.pieceOffsets) {
        const position = add(anchorPosition, offset);
        result.set(
            piece,
            input.space === 'subBoard' && input.subBoardId
                ? subBoardPosition(input.subBoardId, position)
                : outerPosition(position),
        );
    }
    return withPairedDragPositions(input.board, result, input.space);
}

function lockedSurfaceDragPositions(board: JigsawBoardArtifact, positions: Map<number, Coord>) {
    return isPairedMobiusBoard(board) ? lockedMobiusLoopPositions(board, positions) : positions;
}

function withPairedDragPositions(
    board: JigsawBoardArtifact,
    positions: Map<number, Coord>,
    space: JigsawDragSpace,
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

function pairedMobiusPiecesShareComponent(
    piece: number,
    paired: number,
    pieceToComponent: Map<number, number>,
) {
    const component = pieceToComponent.get(piece);
    return component !== undefined && component === pieceToComponent.get(paired);
}

export function canonicalMobiusConnectionKey(board: JigsawBoardArtifact, from: number, to: number) {
    const key = connectionKey(from, to);
    const pairedFrom = pairedPiece(board, from);
    const pairedTo = pairedPiece(board, to);
    if (pairedFrom === null || pairedTo === null) return key;
    const pairedKey = connectionKey(pairedFrom, pairedTo);
    return compareConnectionKeys(key, pairedKey) <= 0 ? key : pairedKey;
}

export function mobiusPairPosition(
    board: JigsawBoardArtifact,
    sourcePiece: number,
    sourcePosition: Coord,
): Coord {
    const paired = pairedPiece(board, sourcePiece);
    if (paired === null) return positionPoint(sourcePosition);
    const sourceCenter = board.pieces[sourcePiece]?.center;
    const pairedCenter = board.pieces[paired]?.center;
    if (!sourceCenter || !pairedCenter) return positionPoint(sourcePosition);
    if (mobiusOrientationForJigsawBoard(board) === 'horizontal') {
        return {
            x: sourcePosition.x + (pairedCenter.x - sourceCenter.x),
            y: board.imageSize.height - sourcePosition.y,
        };
    }
    return {
        x: board.imageSize.width - sourcePosition.x,
        y: sourcePosition.y + (pairedCenter.y - sourceCenter.y),
    };
}

function mobiusOrientationForJigsawBoard(board: JigsawBoardArtifact) {
    return board.surface === 'mobius' && board.mobiusOrientation === 'horizontal'
        ? 'horizontal'
        : 'vertical';
}

function mobiusPairEntries(board: JigsawBoardArtifact & {mobiusPairs: Record<string, number>}) {
    return Object.entries(board.mobiusPairs).flatMap(([piece, paired]): Array<[number, number]> => {
        const parsed = Number(piece);
        return Number.isInteger(parsed) ? [[parsed, paired]] : [];
    });
}

function compareConnectionKeys(a: string, b: string) {
    const parsedA = parseConnectionKey(a);
    const parsedB = parseConnectionKey(b);
    if (!parsedA || !parsedB) return a.localeCompare(b);
    return parsedA.from - parsedB.from || parsedA.to - parsedB.to;
}

export function connectionPatch(candidate: SnapCandidate): DraftPatch<JigsawState> {
    return {
        op: 'add',
        path: [
            {type: 'key', key: 'connections'},
            {type: 'key', key: candidate.key},
        ],
        value: candidate.strength,
    };
}

export function estimatedPieceSize(board: JigsawBoardArtifact) {
    return maxPieceSize(board);
}

export function snapThreshold(board: JigsawBoardArtifact) {
    const size = averagePieceSize(board);
    return Math.max(8, Math.min(size.width, size.height) * 0.12);
}

export function maxPieceSize(board: JigsawBoardArtifact) {
    return board.pieces.reduce(
        (size, piece) => ({
            width: Math.max(size.width, piece.bounds.width),
            height: Math.max(size.height, piece.bounds.height),
        }),
        {width: 0, height: 0},
    );
}

function averagePieceSize(board: JigsawBoardArtifact) {
    if (!board.pieces.length) return {width: 0, height: 0};
    const total = board.pieces.reduce(
        (size, piece) => ({
            width: size.width + piece.bounds.width,
            height: size.height + piece.bounds.height,
        }),
        {width: 0, height: 0},
    );
    return {
        width: total.width / board.pieces.length,
        height: total.height / board.pieces.length,
    };
}

export function add(a: Coord, b: Coord): Coord {
    return {x: a.x + b.x, y: a.y + b.y};
}

export function subtract(a: Coord, b: Coord): Coord {
    return {x: a.x - b.x, y: a.y - b.y};
}

export function distance(a: Coord, b: Coord) {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

export function positiveModulo(value: number, size: number) {
    if (size <= 0) return value;
    return ((value % size) + size) % size;
}

function clamp(value: number, min: number, max: number) {
    return Math.max(min, Math.min(max, value));
}

function orientationForPosition(_board: JigsawBoardArtifact, _position: Coord): AxisFlip {
    return noFlip();
}

function layoutPositionFor(point: Coord, _flip: AxisFlip, _keepFlip: boolean): Coord {
    return positionPoint(point);
}

function applyFlipToOffset(offset: Coord, flip: AxisFlip): Coord {
    return {
        x: flip.x ? -offset.x : offset.x,
        y: flip.y ? -offset.y : offset.y,
    };
}

function xorFlip(a: AxisFlip, b: AxisFlip): AxisFlip {
    return {x: a.x !== b.x, y: a.y !== b.y};
}

function normalizedAxisFlip(flip: AxisFlip | undefined): AxisFlip {
    return flip ? {x: flip.x === true, y: flip.y === true} : noFlip();
}

function noFlip(): AxisFlip {
    return {x: false, y: false};
}

export function canonicalTorusPoint(point: Coord, size: {width: number; height: number}): Coord {
    return {
        x: positiveModulo(point.x, size.width),
        y: positiveModulo(point.y, size.height),
    };
}

export function surfaceSizeForBoard(board: JigsawBoardArtifact): {width: number; height: number} {
    return board.surfaceSize ?? board.imageSize;
}

export function canonicalMobiusPoint(
    point: Coord,
    surfaceSize: {width: number; height: number},
    orientation: 'vertical' | 'horizontal' = 'vertical',
): Coord {
    if (orientation === 'horizontal') {
        return {
            x: positiveModulo(point.x, surfaceSize.width * 2),
            y: clamp(point.y, 0, surfaceSize.height),
        };
    }
    return {
        x: clamp(point.x, 0, surfaceSize.width),
        y: positiveModulo(point.y, surfaceSize.height * 2),
    };
}

export function mobiusDistance(
    a: Coord,
    b: Coord,
    surfaceSize: {width: number; height: number},
    orientation: 'vertical' | 'horizontal' = 'vertical',
) {
    return mobiusEquivalentDistance(
        a,
        canonicalMobiusPoint(b, surfaceSize, orientation),
        surfaceSize,
        orientation,
    );
}

export function mobiusEquivalentDistance(
    a: Coord,
    b: Coord,
    surfaceSize: {width: number; height: number},
    orientation: 'vertical' | 'horizontal' = 'vertical',
) {
    if (orientation === 'horizontal') {
        const even = {
            x: nearestEquivalentAxis(b.x, a.x, surfaceSize.width * 2),
            y: b.y,
        };
        const odd = {
            x: nearestEquivalentAxis(b.x + surfaceSize.width, a.x, surfaceSize.width * 2),
            y: surfaceSize.height - b.y,
        };
        return Math.min(distance(a, even), distance(a, odd));
    }
    const even = {
        x: b.x,
        y: nearestEquivalentAxis(b.y, a.y, surfaceSize.height * 2),
    };
    const odd = {
        x: surfaceSize.width - b.x,
        y: nearestEquivalentAxis(b.y + surfaceSize.height, a.y, surfaceSize.height * 2),
    };
    return Math.min(distance(a, even), distance(a, odd));
}

export function torusLogicalDropPosition(
    visualPosition: Coord,
    pan: Coord,
    size: {width: number; height: number},
): Coord {
    return canonicalTorusPoint(subtract(visualPosition, pan), size);
}

export function shortestWrappedDelta(
    from: Coord,
    to: Coord,
    size: {width: number; height: number},
): Coord {
    return {
        x: shortestAxisDelta(from.x, to.x, size.width),
        y: shortestAxisDelta(from.y, to.y, size.height),
    };
}

export function wrappedDistance(a: Coord, b: Coord, size: {width: number; height: number}) {
    const delta = shortestWrappedDelta(a, b, size);
    return Math.hypot(delta.x, delta.y);
}

export function nearestEquivalentPoint(
    point: Coord,
    reference: Coord,
    size: {width: number; height: number},
): Coord {
    return {
        x: nearestEquivalentAxis(point.x, reference.x, size.width),
        y: nearestEquivalentAxis(point.y, reference.y, size.height),
    };
}

function mobiusEquivalentPoint(
    point: Coord,
    period: number,
    surfaceSize: {width: number; height: number},
    orientation: 'vertical' | 'horizontal' = 'vertical',
): Coord {
    if (orientation === 'horizontal') {
        return {
            x: point.x + period * surfaceSize.width,
            y: Math.abs(period) % 2 === 1 ? surfaceSize.height - point.y : point.y,
        };
    }
    return {
        x: Math.abs(period) % 2 === 1 ? surfaceSize.width - point.x : point.x,
        y: point.y + period * surfaceSize.height,
    };
}

export function torusPieceCopies({
    board,
    piece,
    position,
    pan,
    viewport,
}: {
    board: JigsawBoardArtifact;
    piece: number;
    position: Coord;
    pan: Coord;
    viewport?: PieceRect;
}): TorusPieceCopy[] {
    const imageSize = board.imageSize;
    const base = canonicalTorusPoint(add(position, pan), imageSize);
    const tileOffsets = [
        {x: -imageSize.width, y: -imageSize.height},
        {x: 0, y: -imageSize.height},
        {x: imageSize.width, y: -imageSize.height},
        {x: -imageSize.width, y: 0},
        {x: 0, y: 0},
        {x: imageSize.width, y: 0},
        {x: -imageSize.width, y: imageSize.height},
        {x: 0, y: imageSize.height},
        {x: imageSize.width, y: imageSize.height},
    ];
    const bounds = viewport ?? {
        left: 0,
        top: 0,
        right: imageSize.width,
        bottom: imageSize.height,
    };

    return tileOffsets.flatMap((tileOffset): TorusPieceCopy[] => {
        const copyPosition = add(base, tileOffset);
        const rect = rectForPiece(board, piece, copyPosition);
        if (!rectsOverlap(rect, bounds)) return [];
        return [
            {
                key: `${tileOffset.x}:${tileOffset.y}`,
                position: copyPosition,
                tileOffset,
                rect,
                primary: tileOffset.x === 0 && tileOffset.y === 0,
            },
        ];
    });
}

export type MobiusPieceCopy = {
    key: string;
    position: Coord;
    rect: {left: number; top: number; right: number; bottom: number};
    period: number;
    back: boolean;
    primary: boolean;
};

export function mobiusPeriodBack(period: number) {
    return Math.abs(period) % 2 === 1;
}

export function mobiusPieceCopiesForRender({
    board,
    piece,
    position,
    pan,
    panX,
    panY,
    surfaceSize,
}: {
    board: JigsawBoardArtifact;
    piece: number;
    position: Coord;
    pan?: Coord;
    panX?: number;
    panY?: number;
    surfaceSize: {width: number; height: number};
}): MobiusPieceCopy[] {
    const bounds = {
        left: 0,
        top: 0,
        right: surfaceSize.width,
        bottom: surfaceSize.height,
    };
    if (mobiusOrientationForJigsawBoard(board) === 'horizontal') {
        const fullWidth = surfaceSize.width * 2;
        const rawX = position.x + (pan?.x ?? panX ?? 0);
        const baseCycle = Math.floor(rawX / fullWidth);
        const localX = rawX - baseCycle * fullWidth;
        return [-1, 0, 1].flatMap((cycle) => {
            const cycleOffset = cycle * fullWidth;
            const period = Math.floor((rawX + cycleOffset) / surfaceSize.width);
            const copyPosition = {
                x: localX + cycleOffset,
                y: position.y,
            };
            const rect = rectForPiece(board, piece, copyPosition);
            if (!rectsOverlap(rect, bounds)) return [];
            return [
                {
                    key: String(cycle),
                    position: copyPosition,
                    rect,
                    period,
                    back: mobiusPeriodBack(period),
                    primary: cycle === 0,
                },
            ];
        });
    }
    const fullHeight = surfaceSize.height * 2;
    const rawY = position.y + (pan?.y ?? panY ?? 0);
    const baseCycle = Math.floor(rawY / fullHeight);
    const localY = rawY - baseCycle * fullHeight;
    return [-1, 0, 1].flatMap((cycle) => {
        const cycleOffset = cycle * fullHeight;
        const period = Math.floor((rawY + cycleOffset) / surfaceSize.height);
        const copyPosition = {
            x: position.x,
            y: localY + cycleOffset,
        };
        const rect = rectForPiece(board, piece, copyPosition);
        if (!rectsOverlap(rect, bounds)) return [];
        return [
            {
                key: String(cycle),
                position: copyPosition,
                rect,
                period,
                back: mobiusPeriodBack(period),
                primary: cycle === 0,
            },
        ];
    });
}

export function isInsideTorusViewport(point: Coord, imageSize: {width: number; height: number}) {
    return (
        point.x >= 0 && point.x <= imageSize.width && point.y >= 0 && point.y <= imageSize.height
    );
}

function shortestAxisDelta(from: number, to: number, size: number) {
    const delta = to - from;
    if (size <= 0) return delta;
    return delta - Math.round(delta / size) * size;
}

function nearestEquivalentAxis(value: number, reference: number, size: number) {
    if (size <= 0) return value;
    return value + Math.round((reference - value) / size) * size;
}

function stronglyConnectedComponents(pieceCount: number, connections: ValidConnection[]) {
    const adjacency = new Map<number, number[]>();
    for (let index = 0; index < pieceCount; index++) adjacency.set(index, []);
    for (const connection of connections) adjacency.get(connection.from)?.push(connection.to);

    let nextIndex = 0;
    const stack: number[] = [];
    const onStack = new Set<number>();
    const indexes = new Map<number, number>();
    const lowLinks = new Map<number, number>();
    const components: number[][] = [];

    const visit = (piece: number) => {
        indexes.set(piece, nextIndex);
        lowLinks.set(piece, nextIndex);
        nextIndex++;
        stack.push(piece);
        onStack.add(piece);

        for (const next of adjacency.get(piece) ?? []) {
            if (!indexes.has(next)) {
                visit(next);
                lowLinks.set(piece, Math.min(lowLinks.get(piece)!, lowLinks.get(next)!));
            } else if (onStack.has(next)) {
                lowLinks.set(piece, Math.min(lowLinks.get(piece)!, indexes.get(next)!));
            }
        }

        if (lowLinks.get(piece) !== indexes.get(piece)) return;
        const component: number[] = [];
        while (stack.length) {
            const current = stack.pop()!;
            onStack.delete(current);
            component.push(current);
            if (current === piece) break;
        }
        components.push(component.sort((a, b) => a - b));
    };

    for (let piece = 0; piece < pieceCount; piece++) {
        if (!indexes.has(piece)) visit(piece);
    }
    return components;
}

function connectedNeighborsForComponent(
    board: JigsawBoardArtifact,
    component: number[],
    connections: ValidConnection[],
) {
    const componentSet = new Set(component);
    const neighbors = new Map<number, Array<{piece: number; offset: Coord; flip: AxisFlip}>>();
    const seenEdges = new Set<string>();
    for (const piece of component) neighbors.set(piece, []);

    for (const connection of connections) {
        if (!componentSet.has(connection.from) || !componentSet.has(connection.to)) continue;
        const edgeKey = undirectedConnectionKey(connection.from, connection.to);
        if (seenEdges.has(edgeKey)) continue;
        seenEdges.add(edgeKey);
        const relation = neighborRelation(board, connection.from, connection.to);
        if (!relation) continue;
        const flip = normalizedAxisFlip(relation.flip);
        neighbors.get(connection.from)?.push({piece: connection.to, offset: relation.offset, flip});
        neighbors
            .get(connection.to)
            ?.push({
                piece: connection.from,
                offset: reverseOffsetForFlip(relation.offset, flip),
                flip,
            });
    }
    return neighbors;
}

function undirectedConnectionKey(a: number, b: number) {
    return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function reverseOffsetForFlip(offset: Coord, flip: AxisFlip): Coord {
    return {
        x: flip.x ? offset.x : -offset.x,
        y: flip.y ? offset.y : -offset.y,
    };
}

function neighborOffset(board: JigsawBoardArtifact, from: number, to: number) {
    return neighborRelation(board, from, to)?.offset ?? null;
}

function neighborRelation(board: JigsawBoardArtifact, from: number, to: number) {
    return board.pieces[from]?.neighbors.find((neighbor) => neighbor.piece === to) ?? null;
}

function maxDepth(pieces: Set<number>, depths: Map<number, number>) {
    let max = 0;
    for (const piece of pieces) max = Math.max(max, depths.get(piece) ?? 0);
    return max;
}

function isPieceIndex(board: JigsawBoardArtifact, piece: number) {
    return Number.isInteger(piece) && piece >= 0 && piece < board.pieces.length;
}

export {
    endpointPolygonForPiece,
    isPlacedPieceOutsideStage,
    maxAllowedPieceOverlapRatio,
    packingMetricsForPositions,
    pieceBorderDistanceFromStage,
    placedPieceOverlapRatio,
    polygonArea as packingPolygonArea,
    polygonOverlapArea,
    polygonOverlapRatio,
} from './jigsawPacking.js';
