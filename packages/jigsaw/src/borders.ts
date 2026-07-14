import type {Coord, JigsawBoard, PathSegment} from './types.js';
import {svgPathForMask} from './svg.js';

type JigsawBorderBoard = Pick<JigsawBoard, 'pieces'>;

type MaskEdge = {
    index: number;
    from: Coord;
    segment: PathSegment;
};

export function componentOuterBorderPaths(
    board: JigsawBorderBoard,
    components: readonly (readonly number[])[],
): Map<number, string> {
    const pieceToComponent = pieceToComponentMap(components);
    const hidden = boardHasEdgeIds(board)
        ? hiddenSegmentsFromEdgeIds(board, pieceToComponent)
        : hiddenSegmentsFromGeometry(board, pieceToComponent);
    const paths = new Map<number, string>();
    for (let pieceIndex = 0; pieceIndex < board.pieces.length; pieceIndex++) {
        const piece = board.pieces[pieceIndex];
        const hiddenSegments = hidden.get(pieceIndex);
        const offset = {x: -piece.bounds.left, y: -piece.bounds.top};
        paths.set(
            pieceIndex,
            hiddenSegments && hiddenSegments.size > 0
                ? svgPathForVisibleMaskEdges(piece.mask, hiddenSegments, offset)
                : svgPathForMask(piece.mask, offset),
        );
    }
    return paths;
}

function pieceToComponentMap(components: readonly (readonly number[])[]) {
    const result = new Map<number, number>();
    components.forEach((component, componentIndex) => {
        for (const piece of component) result.set(piece, componentIndex);
    });
    return result;
}

function boardHasEdgeIds(board: JigsawBorderBoard) {
    return board.pieces.some((piece) => piece.mask.some((segment) => typeof segment.edgeId === 'string'));
}

function hiddenSegmentsFromEdgeIds(board: JigsawBorderBoard, pieceToComponent: Map<number, number>) {
    const edgeOwners = new Map<string, Set<number>>();
    for (let pieceIndex = 0; pieceIndex < board.pieces.length; pieceIndex++) {
        for (const edge of maskEdges(board.pieces[pieceIndex].mask)) {
            if (!edge.segment.edgeId) continue;
            const owners = edgeOwners.get(edge.segment.edgeId) ?? new Set<number>();
            owners.add(pieceIndex);
            edgeOwners.set(edge.segment.edgeId, owners);
        }
    }

    const internalComponentEdges = new Set<string>();
    for (const [edgeId, owners] of edgeOwners) {
        const ownersByComponent = new Map<number, number>();
        for (const owner of owners) {
            const component = pieceToComponent.get(owner);
            if (component === undefined) continue;
            ownersByComponent.set(component, (ownersByComponent.get(component) ?? 0) + 1);
        }
        for (const [component, count] of ownersByComponent) {
            if (count >= 2) internalComponentEdges.add(componentEdgeKey(component, edgeId));
        }
    }

    const hidden = new Map<number, Set<number>>();
    for (let pieceIndex = 0; pieceIndex < board.pieces.length; pieceIndex++) {
        const component = pieceToComponent.get(pieceIndex);
        if (component === undefined) continue;
        for (const edge of maskEdges(board.pieces[pieceIndex].mask)) {
            const edgeId = edge.segment.edgeId;
            if (edgeId && internalComponentEdges.has(componentEdgeKey(component, edgeId))) {
                addHiddenSegment(hidden, pieceIndex, edge.index);
            }
        }
    }
    return hidden;
}

function componentEdgeKey(component: number, edgeId: string) {
    return `${component}:${edgeId}`;
}

function hiddenSegmentsFromGeometry(board: JigsawBorderBoard, pieceToComponent: Map<number, number>) {
    const hidden = new Map<number, Set<number>>();
    const edgesByKey = new Map<string, Array<{piece: number; edge: MaskEdge}>>();

    for (let pieceIndex = 0; pieceIndex < board.pieces.length; pieceIndex++) {
        const piece = board.pieces[pieceIndex];
        for (const edge of maskEdges(piece.mask)) {
            const absolute = absoluteEdgeForMaskEdge(edge, piece.center);
            const key = edgeKey(absolute);
            const entries = edgesByKey.get(key) ?? [];
            entries.push({piece: pieceIndex, edge});
            edgesByKey.set(key, entries);
        }
    }

    for (let pieceIndex = 0; pieceIndex < board.pieces.length; pieceIndex++) {
        const piece = board.pieces[pieceIndex];
        const component = pieceToComponent.get(pieceIndex);
        if (component === undefined) continue;
        for (const edge of maskEdges(piece.mask)) {
            const absolute = absoluteEdgeForMaskEdge(edge, piece.center);
            const reversed = edgeKey(reverseEdge(absolute));
            for (const match of edgesByKey.get(reversed) ?? []) {
                if (match.piece === pieceIndex) continue;
                if (pieceToComponent.get(match.piece) !== component) continue;
                addHiddenSegment(hidden, pieceIndex, edge.index);
                addHiddenSegment(hidden, match.piece, match.edge.index);
            }
        }
    }

    return hidden;
}

function addHiddenSegment(hidden: Map<number, Set<number>>, piece: number, segmentIndex: number) {
    const segments = hidden.get(piece) ?? new Set<number>();
    segments.add(segmentIndex);
    hidden.set(piece, segments);
}

function svgPathForVisibleMaskEdges(mask: PathSegment[], hiddenSegments: Set<number>, offset: Coord) {
    const edges = maskEdges(mask);
    if (!edges.length) return '';
    const visible = edges.map((edge) => !hiddenSegments.has(edge.index));
    if (!visible.some(Boolean)) return '';
    if (visible.every(Boolean)) return svgPathForMask(mask, offset);

    const commands: string[] = [];
    for (let start = 0; start < edges.length; start++) {
        const previous = (start + edges.length - 1) % edges.length;
        if (!visible[start] || visible[previous]) continue;
        commands.push(`M ${point(edges[start].from, offset)}`);
        let index = start;
        while (visible[index]) {
            commands.push(edgeCommand(edges[index], offset));
            index = (index + 1) % edges.length;
            if (index === start) break;
        }
    }
    return commands.join(' ');
}

function maskEdges(mask: PathSegment[]): MaskEdge[] {
    const [first] = mask;
    if (!first) return [];
    const edges: MaskEdge[] = [];
    for (let index = 1; index < mask.length; index++) {
        edges.push({index, from: mask[index - 1].to, segment: mask[index]});
    }
    const last = mask[mask.length - 1];
    if (last && !pointsClose(last.to, first.to)) {
        edges.push({
            index: 0,
            from: last.to,
            segment: {type: 'Line', to: first.to, ...(first.edgeId ? {edgeId: first.edgeId} : {})},
        });
    }
    return edges;
}

type AbsoluteEdge =
    | {type: 'Line'; from: Coord; to: Coord}
    | {type: 'Quadratic'; from: Coord; control: Coord; to: Coord}
    | {type: 'Cubic'; from: Coord; control1: Coord; control2: Coord; to: Coord};

function absoluteEdgeForMaskEdge(edge: MaskEdge, center: Coord): AbsoluteEdge {
    const from = add(edge.from, center);
    const to = add(edge.segment.to, center);
    if (edge.index !== 0 && edge.segment.type === 'Quadratic') {
        return {type: 'Quadratic', from, control: add(edge.segment.control, center), to};
    }
    if (edge.index !== 0 && edge.segment.type === 'Cubic') {
        return {
            type: 'Cubic',
            from,
            control1: add(edge.segment.control1, center),
            control2: add(edge.segment.control2, center),
            to,
        };
    }
    return {type: 'Line', from, to};
}

function reverseEdge(edge: AbsoluteEdge): AbsoluteEdge {
    if (edge.type === 'Quadratic') return {type: 'Quadratic', from: edge.to, control: edge.control, to: edge.from};
    if (edge.type === 'Cubic') {
        return {
            type: 'Cubic',
            from: edge.to,
            control1: edge.control2,
            control2: edge.control1,
            to: edge.from,
        };
    }
    return {type: 'Line', from: edge.to, to: edge.from};
}

function edgeKey(edge: AbsoluteEdge) {
    if (edge.type === 'Quadratic') {
        return `${edge.type}:${keyPoint(edge.from)}:${keyPoint(edge.control)}:${keyPoint(edge.to)}`;
    }
    if (edge.type === 'Cubic') {
        return `${edge.type}:${keyPoint(edge.from)}:${keyPoint(edge.control1)}:${keyPoint(edge.control2)}:${keyPoint(edge.to)}`;
    }
    return `${edge.type}:${keyPoint(edge.from)}:${keyPoint(edge.to)}`;
}

function edgeCommand(edge: MaskEdge, offset: Coord) {
    if (edge.index !== 0 && edge.segment.type === 'Quadratic') {
        return `Q ${point(edge.segment.control, offset)} ${point(edge.segment.to, offset)}`;
    }
    if (edge.index !== 0 && edge.segment.type === 'Cubic') {
        return `C ${point(edge.segment.control1, offset)} ${point(edge.segment.control2, offset)} ${point(edge.segment.to, offset)}`;
    }
    return `L ${point(edge.segment.to, offset)}`;
}

function add(a: Coord, b: Coord): Coord {
    return {x: a.x + b.x, y: a.y + b.y};
}

function point(point: Coord, offset: Coord = {x: 0, y: 0}) {
    return `${format(point.x + offset.x)} ${format(point.y + offset.y)}`;
}

function keyPoint(point: Coord) {
    return `${format(point.x)},${format(point.y)}`;
}

function pointsClose(a: Coord, b: Coord) {
    return Math.abs(a.x - b.x) <= 1e-9 && Math.abs(a.y - b.y) <= 1e-9;
}

function format(value: number) {
    return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/\.?0+$/, '');
}
