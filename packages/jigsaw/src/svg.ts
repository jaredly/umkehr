import type {Coord, JigsawBoard, PathSegment} from './types.js';

export type JigsawBoardSvgOptions = {
    layers?: JigsawBoardSvgLayers;
    stroke?: string;
    strokeWidth?: number;
    showBounds?: boolean;
    title?: string;
    debug?: JigsawBoardSvgDebug;
};

export type JigsawBoardSvgDebug = {
    centers?: Coord[];
    tabCircles?: Array<{center: Coord; radius: number}>;
};

export type JigsawBoardSvgLayers = 'both' | 'pieces' | 'deduplicated-edges';

export function jigsawBoardToSvg(board: JigsawBoard, options: JigsawBoardSvgOptions = {}) {
    const stroke = options.stroke ?? '#111827';
    const strokeWidth =
        typeof options.strokeWidth === 'number' && Number.isFinite(options.strokeWidth) && options.strokeWidth > 0
            ? options.strokeWidth
            : 1;
    const layers = options.layers ?? 'both';
    const includePieces = layers === 'both' || layers === 'pieces';
    const includeDeduplicatedEdges = layers === 'both' || layers === 'deduplicated-edges';
    const showBounds = options.showBounds === true;
    const title = options.title ?? `${board.pieceCount} piece jigsaw puzzle`;
    const viewBox = viewBoxForBoard(board);
    const groups = [
        includeDeduplicatedEdges ? deduplicatedEdgesGroup(board, stroke, strokeWidth) : null,
        includePieces ? piecesGroup(board, stroke, strokeWidth, showBounds) : null,
        options.debug ? debugGroup(board, options.debug, strokeWidth) : null,
    ]
        .filter((group): group is string => group !== null)
        .join('\n');

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${format(viewBox.left)} ${format(viewBox.top)} ${format(viewBox.width)} ${format(viewBox.height)}" width="${format(viewBox.width)}" height="${format(viewBox.height)}" role="img" aria-label="${escapeAttribute(title)} outlines">
  <title>${escapeText(title)} outlines</title>
${groups}
</svg>
`;
}

function debugGroup(board: JigsawBoard, debug: JigsawBoardSvgDebug, strokeWidth: number) {
    const markerRadius = Math.max(1.5, Math.min(board.imageSize.width, board.imageSize.height) / 240);
    const centers = (debug.centers ?? [])
        .map(
            (center) =>
                `    <circle cx="${format(center.x)}" cy="${format(center.y)}" r="${format(markerRadius)}" fill="#15803d" stroke="#ffffff" stroke-width="${format(strokeWidth)}" vector-effect="non-scaling-stroke" />`,
        )
        .join('\n');
    const tabCircles = (debug.tabCircles ?? [])
        .map(
            (circle) =>
                `    <circle cx="${format(circle.center.x)}" cy="${format(circle.center.y)}" r="${format(circle.radius)}" fill="none" stroke="#e11d48" stroke-width="${format(strokeWidth)}" stroke-dasharray="5 4" opacity="0.75" vector-effect="non-scaling-stroke" />`,
        )
        .join('\n');
    return `  <g id="jigsaw-debug" data-layer="debug" pointer-events="none">
  <g data-debug="tab-circles">
${tabCircles}
  </g>
  <g data-debug="voronoi-centers">
${centers}
  </g>
  </g>`;
}

function piecesGroup(board: JigsawBoard, stroke: string, strokeWidth: number, showBounds: boolean) {
    const paths = board.pieces
        .map((piece, index) => {
            const d = svgPathForMask(piece.mask, piece.center);
            const bounds = showBounds
                ? `\n    <rect x="${format(piece.center.x + piece.bounds.left)}" y="${format(piece.center.y + piece.bounds.top)}" width="${format(piece.bounds.width)}" height="${format(piece.bounds.height)}" fill="none" stroke="#ef4444" stroke-width="${format(strokeWidth)}" opacity="0.45" />`
                : '';
            return `    <path data-piece="${index}" d="${d}" fill="none" stroke="${escapeAttribute(stroke)}" stroke-width="${format(strokeWidth)}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />${bounds}`;
        })
        .join('\n');
    return `  <g id="jigsaw-pieces" data-layer="pieces">
${paths}
  </g>`;
}

function deduplicatedEdgesGroup(board: JigsawBoard, stroke: string, strokeWidth: number) {
    const edgePaths = deduplicatedEdgePathsForBoard(board)
        .map(
            (edge, index) =>
                `    <path data-edge="${index}" d="${edge}" fill="none" stroke="${escapeAttribute(stroke)}" stroke-width="${format(strokeWidth)}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />`,
        )
        .join('\n');
    return `  <g id="jigsaw-deduplicated-edges" data-layer="deduplicated-edges">
${edgePaths}
  </g>`;
}

type AbsolutePathSegment =
    | {type: 'Line'; from: Coord; to: Coord}
    | {type: 'Quadratic'; from: Coord; control: Coord; to: Coord}
    | {type: 'Cubic'; from: Coord; control1: Coord; control2: Coord; to: Coord};

function deduplicatedEdgePathsForBoard(board: JigsawBoard) {
    const pieceEdges = board.pieces.map((piece) => absoluteEdgesForMask(piece.mask, piece.center));
    const consumed = pieceEdges.map(() => new Set<number>());
    const paths: string[] = [];

    for (let pieceIndex = 0; pieceIndex < board.pieces.length; pieceIndex++) {
        for (const neighbor of board.pieces[pieceIndex].neighbors) {
            if (neighbor.piece <= pieceIndex) continue;
            const runs = matchingEdgeRuns(
                pieceEdges[pieceIndex],
                pieceEdges[neighbor.piece],
                consumed[pieceIndex],
                consumed[neighbor.piece],
            );
            for (const run of runs) {
                paths.push(svgPathForEdgeRun(run));
            }
        }
    }

    for (let pieceIndex = 0; pieceIndex < pieceEdges.length; pieceIndex++) {
        const edges = pieceEdges[pieceIndex];
        for (let edgeIndex = 0; edgeIndex < edges.length; edgeIndex++) {
            if (!consumed[pieceIndex].has(edgeIndex)) {
                paths.push(svgPathForEdgeRun([edges[edgeIndex]]));
            }
        }
    }

    return paths;
}

function matchingEdgeRuns(
    aEdges: AbsolutePathSegment[],
    bEdges: AbsolutePathSegment[],
    consumedA: Set<number>,
    consumedB: Set<number>,
) {
    const runs: AbsolutePathSegment[][] = [];
    for (let aStart = 0; aStart < aEdges.length; aStart++) {
        if (consumedA.has(aStart)) continue;
        for (let bStart = bEdges.length - 1; bStart >= 0; bStart--) {
            if (consumedB.has(bStart) || !edgesMatchReversed(aEdges[aStart], bEdges[bStart])) continue;
            if (
                aStart > 0 &&
                bStart < bEdges.length - 1 &&
                !consumedA.has(aStart - 1) &&
                !consumedB.has(bStart + 1) &&
                edgesMatchReversed(aEdges[aStart - 1], bEdges[bStart + 1])
            ) {
                continue;
            }

            const edges: AbsolutePathSegment[] = [];
            let length = 0;
            while (
                aStart + length < aEdges.length &&
                bStart - length >= 0 &&
                !consumedA.has(aStart + length) &&
                !consumedB.has(bStart - length) &&
                edgesMatchReversed(aEdges[aStart + length], bEdges[bStart - length])
            ) {
                edges.push(aEdges[aStart + length]);
                length++;
            }
            if (length > 0) runs.push(edges);
            for (let offset = 0; offset < length; offset++) {
                consumedA.add(aStart + offset);
                consumedB.add(bStart - offset);
            }
            break;
        }
    }
    return runs;
}

function absoluteEdgesForMask(mask: PathSegment[], center: Coord) {
    const [first, ...rest] = mask;
    if (!first) return [];
    const start = offsetPoint(first.to, center);
    const edges: AbsolutePathSegment[] = [];
    let from = start;
    for (const segment of rest) {
        const edge = absoluteEdgeForSegment(from, segment, center);
        if (!pointsClose(edge.from, edge.to)) edges.push(edge);
        from = edge.to;
    }
    if (!pointsClose(from, start)) {
        edges.push({type: 'Line', from, to: start});
    }
    return edges;
}

function absoluteEdgeForSegment(from: Coord, segment: PathSegment, center: Coord): AbsolutePathSegment {
    if (segment.type === 'Quadratic') {
        return {
            type: 'Quadratic',
            from,
            control: offsetPoint(segment.control, center),
            to: offsetPoint(segment.to, center),
        };
    }
    if (segment.type === 'Cubic') {
        return {
            type: 'Cubic',
            from,
            control1: offsetPoint(segment.control1, center),
            control2: offsetPoint(segment.control2, center),
            to: offsetPoint(segment.to, center),
        };
    }
    return {type: 'Line', from, to: offsetPoint(segment.to, center)};
}

function edgesMatchReversed(a: AbsolutePathSegment, b: AbsolutePathSegment) {
    return edgeKey(a) === edgeKey(reverseEdge(b));
}

function edgeKey(edge: AbsolutePathSegment) {
    if (edge.type === 'Quadratic') {
        return `${edge.type}:${keyPoint(edge.from)}:${keyPoint(edge.control)}:${keyPoint(edge.to)}`;
    }
    if (edge.type === 'Cubic') {
        return `${edge.type}:${keyPoint(edge.from)}:${keyPoint(edge.control1)}:${keyPoint(edge.control2)}:${keyPoint(edge.to)}`;
    }
    return `${edge.type}:${keyPoint(edge.from)}:${keyPoint(edge.to)}`;
}

function reverseEdge(edge: AbsolutePathSegment): AbsolutePathSegment {
    if (edge.type === 'Quadratic') {
        return {type: 'Quadratic', from: edge.to, control: edge.control, to: edge.from};
    }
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

function svgPathForEdgeRun(edges: AbsolutePathSegment[]) {
    const [first, ...rest] = edges;
    if (!first) return '';
    return [`M ${point(first.from)}`, edgeCommand(first), ...rest.map(edgeCommand)].join(' ');
}

function edgeCommand(edge: AbsolutePathSegment) {
    if (edge.type === 'Quadratic') {
        return `Q ${point(edge.control)} ${point(edge.to)}`;
    }
    if (edge.type === 'Cubic') {
        return `C ${point(edge.control1)} ${point(edge.control2)} ${point(edge.to)}`;
    }
    return `L ${point(edge.to)}`;
}

function viewBoxForBoard(board: JigsawBoard) {
    const imageBounds = {left: 0, top: 0, width: board.imageSize.width, height: board.imageSize.height};
    let bounds = imageBounds;
    for (const piece of board.pieces) {
        bounds = unionBounds(bounds, {
            left: piece.center.x + piece.bounds.left,
            top: piece.center.y + piece.bounds.top,
            width: piece.bounds.width,
            height: piece.bounds.height,
        });
    }
    return boundsClose(bounds, imageBounds) ? imageBounds : bounds;
}

function unionBounds(
    a: {left: number; top: number; width: number; height: number},
    b: {left: number; top: number; width: number; height: number},
) {
    const left = Math.min(a.left, b.left);
    const top = Math.min(a.top, b.top);
    const right = Math.max(a.left + a.width, b.left + b.width);
    const bottom = Math.max(a.top + a.height, b.top + b.height);
    return {left, top, width: right - left, height: bottom - top};
}

function boundsClose(
    a: {left: number; top: number; width: number; height: number},
    b: {left: number; top: number; width: number; height: number},
) {
    return (
        Math.abs(a.left - b.left) <= 1e-6 &&
        Math.abs(a.top - b.top) <= 1e-6 &&
        Math.abs(a.width - b.width) <= 1e-6 &&
        Math.abs(a.height - b.height) <= 1e-6
    );
}

export function svgPathForMask(mask: PathSegment[], center: Coord = {x: 0, y: 0}) {
    const [first, ...rest] = mask;
    if (!first) return '';
    const commands = [`M ${point(first.to, center)}`];
    for (const segment of rest) {
        if (segment.type === 'Quadratic') {
            commands.push(`Q ${point(segment.control, center)} ${point(segment.to, center)}`);
        } else if (segment.type === 'Cubic') {
            commands.push(`C ${point(segment.control1, center)} ${point(segment.control2, center)} ${point(segment.to, center)}`);
        } else {
            commands.push(`L ${point(segment.to, center)}`);
        }
    }
    commands.push('Z');
    return commands.join(' ');
}

function point(point: Coord, offset: Coord = {x: 0, y: 0}) {
    return `${format(point.x + offset.x)} ${format(point.y + offset.y)}`;
}

function offsetPoint(point: Coord, offset: Coord) {
    return {x: point.x + offset.x, y: point.y + offset.y};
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

function escapeAttribute(value: string) {
    return escapeText(value).replace(/"/g, '&quot;');
}

function escapeText(value: string) {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
