import type {Coord, JigsawBoard, PathSegment} from './types.js';

export type JigsawTabCircle = {
    edgeId: string;
    center: Coord;
    radius: number;
    edgeStart: Coord;
    edgeEnd: Coord;
};

export function jigsawBoardTabCircles(board: Pick<JigsawBoard, 'pieces'>): JigsawTabCircle[] {
    const circles = new Map<string, JigsawTabCircle>();
    for (const piece of board.pieces) {
        for (let index = 1; index < piece.mask.length; index++) {
            const first = piece.mask[index];
            if (first.type !== 'Cubic' || !first.edgeId || circles.has(first.edgeId)) continue;
            const run = piece.mask.slice(index, index + 6);
            if (!isTabRun(run, first.edgeId)) continue;
            const edgeStart = absolutePoint(piece.mask[index - 1].to, piece.center);
            const edgeEnd = absolutePoint(run[5].to, piece.center);
            const edge = subtract(edgeEnd, edgeStart);
            const edgeLength = Math.hypot(edge.x, edge.y);
            if (edgeLength <= 1e-9) continue;
            const tangent = {x: edge.x / edgeLength, y: edge.y / edgeLength};
            const leftNeck = absolutePoint(run[0].to, piece.center);
            const rightNeck = absolutePoint(run[4].to, piece.center);
            const leftT = dot(subtract(leftNeck, edgeStart), tangent);
            const rightT = dot(subtract(rightNeck, edgeStart), tangent);
            const centerT = (leftT + rightT) / 2;
            circles.set(first.edgeId, {
                edgeId: first.edgeId,
                center: {
                    x: edgeStart.x + tangent.x * centerT,
                    y: edgeStart.y + tangent.y * centerT,
                },
                radius: Math.abs(rightT - leftT) / 1.16,
                edgeStart,
                edgeEnd,
            });
        }
    }
    return [...circles.values()];
}

function isTabRun(segments: PathSegment[], edgeId: string): segments is Extract<PathSegment, {type: 'Cubic'}>[] {
    return (
        segments.length === 6 &&
        segments.every((segment) => segment.type === 'Cubic' && segment.edgeId === edgeId)
    );
}

function absolutePoint(point: Coord, center: Coord) {
    return {x: point.x + center.x, y: point.y + center.y};
}

function subtract(a: Coord, b: Coord) {
    return {x: a.x - b.x, y: a.y - b.y};
}

function dot(a: Coord, b: Coord) {
    return a.x * b.x + a.y * b.y;
}
