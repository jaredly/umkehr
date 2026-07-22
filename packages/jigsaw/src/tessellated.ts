import {piecesFromSolvedBoard, solveBoard, type Piece} from 'tessellations';
import {
    JIGSAW_IMAGE_SIZE,
    type Coord,
    type JigsawBoard,
    type JigsawGrid,
    type JigsawPiece,
    type JigsawTessellatedBoardOptions,
    type JigsawTessellatedShape,
    type PathSegment,
    type PieceBounds,
} from './types.js';

const SQRT_3 = Math.sqrt(3);
const SOURCE_GRID_GUARD = 2;
export const JIGSAW_TESSELLATION_MAX_CELL_COUNT = 4_096;

export function generateTessellatedJigsawBoard(input: JigsawTessellatedBoardOptions): JigsawBoard {
    const options = normalizedOptions(input);
    const contentSize = options.imageSize;
    const boardSize = {
        width: contentSize.width + options.margin.width * 2,
        height: contentSize.height + options.margin.width * 2,
    };
    const origin = {
        x: options.initialPosition.x * boardSize.width,
        y: options.initialPosition.y * boardSize.height,
    };
    const sideLength = sideLengthForShape(
        options.tileShape,
        contentSize.width,
        options.shapesAcross,
    );
    const source = sourceGridForBoard(
        options.tileShape,
        boardSize,
        origin,
        sideLength,
        options.rotationDegrees,
        options.rhombusAngleDegrees,
    );
    const cellCount = source.width * source.height;
    if (cellCount > JIGSAW_TESSELLATION_MAX_CELL_COUNT) {
        throw new RangeError(
            `Tessellation requires ${cellCount.toLocaleString()} source cells; the limit is ${JIGSAW_TESSELLATION_MAX_CELL_COUNT.toLocaleString()}.`,
        );
    }
    const solved = solveBoard({
        shape: options.tileShape,
        width: source.width,
        height: source.height,
        seed: options.seed,
        maxCellCount: JIGSAW_TESSELLATION_MAX_CELL_COUNT,
        ...(options.tileShape === 'rhombus'
            ? {rhombusAngleDegrees: options.rhombusAngleDegrees}
            : {}),
    });
    if (solved.status !== 'solved') {
        throw new Error(`Tessellation solver failed with status ${solved.status}.`);
    }
    const pieceSet = piecesFromSolvedBoard(solved.board, {
        sideLength,
        redPathData: options.paths.red,
        ...(options.paths.blue ? {bluePathData: options.paths.blue} : {}),
    });
    const sourceOrigin = pieceSet.pieces[source.originIndex];
    if (!sourceOrigin) throw new Error('Tessellation source lattice has no origin piece.');
    const rotation = rotationRadians(options.rotationDegrees);
    const rotatedSourceOrigin = rotate(sourceOrigin.center, rotation);
    const translation = {x: origin.x - rotatedSourceOrigin.x, y: origin.y - rotatedSourceOrigin.y};
    const transformed = pieceSet.pieces.map((piece) =>
        transformPiece(piece, rotation, translation),
    );
    const pieces = cullAndReindexPieces(transformed, boardSize);
    if (!pieces.length) throw new Error('Tessellation did not intersect the board.');

    return {
        imageSize: boardSize,
        surfaceSize: {...boardSize},
        pieceCount: pieces.length,
        grid: squareishGrid(pieces.length),
        backgroundColor: options.margin.color,
        pieces,
    };
}

function normalizedOptions(input: JigsawTessellatedBoardOptions): JigsawTessellatedBoardOptions {
    const imageSize = isImageSize(input.imageSize) ? {...input.imageSize} : {...JIGSAW_IMAGE_SIZE};
    const margin = {
        width: finite(input.margin?.width) ? Math.max(0, Math.round(input.margin.width)) : 0,
        color: /^#[0-9a-f]{6}$/i.test(input.margin?.color ?? '') ? input.margin.color : '#000000',
    };
    const tileShape = isTessellatedShape(input.tileShape) ? input.tileShape : 'hex';
    const initialPosition = isCoord(input.initialPosition)
        ? {x: clamp(input.initialPosition.x, 0, 1), y: clamp(input.initialPosition.y, 0, 1)}
        : {x: 0.5, y: 0.5};
    const red =
        typeof input.paths?.red === 'string' && input.paths.red.trim()
            ? input.paths.red
            : 'M 0 0 L 1 0';
    const blue =
        typeof input.paths?.blue === 'string' && input.paths.blue.trim()
            ? input.paths.blue
            : undefined;
    return {
        ...input,
        tileShape,
        imageSize,
        shapesAcross: finite(input.shapesAcross) ? clamp(input.shapesAcross, 1, 80) : 10,
        initialPosition,
        rotationDegrees: finite(input.rotationDegrees) ? input.rotationDegrees : 0,
        rhombusAngleDegrees: finite(input.rhombusAngleDegrees)
            ? clamp(input.rhombusAngleDegrees, 1, 179)
            : 60,
        paths: {red, ...(blue ? {blue} : {})},
        seed:
            typeof input.seed === 'string' || typeof input.seed === 'number'
                ? input.seed
                : 'jigsaw',
        margin,
    };
}

function sourceGridForBoard(
    shape: JigsawTessellatedShape,
    boardSize: {width: number; height: number},
    origin: Coord,
    sideLength: number,
    rotationDegrees: number,
    rhombusAngleDegrees: number,
) {
    const inverseRotation = -rotationRadians(rotationDegrees);
    const corners = [
        {x: 0, y: 0},
        {x: boardSize.width, y: 0},
        {x: boardSize.width, y: boardSize.height},
        {x: 0, y: boardSize.height},
    ].map((point) => rotate({x: point.x - origin.x, y: point.y - origin.y}, inverseRotation));
    const spacing = storedGridSpacing(shape, sideLength, rhombusAngleDegrees);
    const columns = corners.map((point) => point.x / spacing.x);
    const rows = corners.map((point) => point.y / spacing.y);
    const minColumn = Math.floor(Math.min(...columns)) - SOURCE_GRID_GUARD;
    const maxColumn = Math.ceil(Math.max(...columns)) + SOURCE_GRID_GUARD;
    const minRow = Math.floor(Math.min(...rows)) - SOURCE_GRID_GUARD;
    const maxRow = Math.ceil(Math.max(...rows)) + SOURCE_GRID_GUARD;
    const width = maxColumn - minColumn + 1;
    const height = maxRow - minRow + 1;
    const originColumn = clamp(-minColumn, 0, width - 1);
    const originRow = clamp(-minRow, 0, height - 1);
    return {width, height, originIndex: Math.round(originRow) * width + Math.round(originColumn)};
}

function storedGridSpacing(
    shape: JigsawTessellatedShape,
    sideLength: number,
    rhombusAngleDegrees: number,
) {
    if (shape === 'hex') return {x: sideLength * 1.5, y: sideLength * SQRT_3};
    if (shape === 'rhombus') {
        return {x: sideLength, y: sideLength * Math.sin((rhombusAngleDegrees * Math.PI) / 180)};
    }
    return {x: sideLength, y: sideLength};
}

function sideLengthForShape(shape: JigsawTessellatedShape, width: number, shapesAcross: number) {
    const horizontalSpacing = width / shapesAcross;
    return shape === 'hex' ? horizontalSpacing / 1.5 : horizontalSpacing;
}

function transformPiece(piece: Piece, rotation: number, translation: Coord): JigsawPiece {
    const center = add(rotate(piece.center, rotation), translation);
    const mask: PathSegment[] = [];
    const firstEdge = piece.edges[0];
    if (!firstEdge) throw new Error(`Tessellation piece ${piece.index} has no edges.`);
    mask.push({type: 'Line', to: rotate(firstEdge.start, rotation)});
    for (const edge of piece.edges) {
        for (const command of edge.commands) {
            if (command.type === 'Cubic') {
                mask.push({
                    type: 'Cubic',
                    control1: rotate(command.control1, rotation),
                    control2: rotate(command.control2, rotation),
                    to: rotate(command.to, rotation),
                    edgeId: edge.edgeId,
                });
            } else {
                mask.push({type: 'Line', to: rotate(command.to, rotation), edgeId: edge.edgeId});
            }
        }
    }
    return {
        center,
        bounds: boundsForMask(mask),
        mask,
        neighbors: piece.neighbors.map((neighbor) => ({
            piece: neighbor.piece,
            offset: rotate(neighbor.offset, rotation),
        })),
    };
}

function cullAndReindexPieces(pieces: JigsawPiece[], size: {width: number; height: number}) {
    const retained = pieces
        .map((piece, oldIndex) => ({piece, oldIndex}))
        .filter(({piece}) => boundsIntersectBoard(piece, size));
    const newIndex = new Map(retained.map(({oldIndex}, index) => [oldIndex, index]));
    return retained.map(({piece}) => ({
        ...piece,
        neighbors: piece.neighbors.flatMap((neighbor) => {
            const piece = newIndex.get(neighbor.piece);
            return piece === undefined ? [] : [{...neighbor, piece}];
        }),
    }));
}

function boundsIntersectBoard(piece: JigsawPiece, size: {width: number; height: number}) {
    const left = piece.center.x + piece.bounds.left;
    const top = piece.center.y + piece.bounds.top;
    return (
        left + piece.bounds.width >= 0 &&
        top + piece.bounds.height >= 0 &&
        left <= size.width &&
        top <= size.height
    );
}

function boundsForMask(mask: PathSegment[]): PieceBounds {
    const points = mask.flatMap((segment) => [
        segment.to,
        ...(segment.type === 'Quadratic' ? [segment.control] : []),
        ...(segment.type === 'Cubic' ? [segment.control1, segment.control2] : []),
    ]);
    const left = Math.min(...points.map((point) => point.x));
    const right = Math.max(...points.map((point) => point.x));
    const top = Math.min(...points.map((point) => point.y));
    const bottom = Math.max(...points.map((point) => point.y));
    return {left, top, width: Math.max(1e-6, right - left), height: Math.max(1e-6, bottom - top)};
}

function squareishGrid(pieceCount: number): JigsawGrid {
    const cols = Math.max(1, Math.ceil(Math.sqrt((pieceCount * 4) / 3)));
    return {cols, rows: Math.max(1, Math.ceil(pieceCount / cols))};
}

function rotationRadians(degrees: number) {
    return ((degrees % 360) * Math.PI) / 180;
}

function rotate(point: Coord, radians: number): Coord {
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);
    return {x: point.x * cosine - point.y * sine, y: point.x * sine + point.y * cosine};
}

function add(a: Coord, b: Coord): Coord {
    return {x: a.x + b.x, y: a.y + b.y};
}

function isCoord(input: unknown): input is Coord {
    return (
        typeof input === 'object' &&
        input !== null &&
        finite((input as Coord).x) &&
        finite((input as Coord).y)
    );
}

function isImageSize(input: unknown): input is {width: number; height: number} {
    return (
        typeof input === 'object' &&
        input !== null &&
        finite((input as {width: number}).width) &&
        finite((input as {height: number}).height) &&
        (input as {width: number}).width > 0 &&
        (input as {height: number}).height > 0
    );
}

function isTessellatedShape(input: unknown): input is JigsawTessellatedShape {
    return input === 'hex' || input === 'square' || input === 'rhombus';
}

function finite(input: unknown): input is number {
    return typeof input === 'number' && Number.isFinite(input);
}

function clamp(value: number, min: number, max: number) {
    return Math.max(min, Math.min(max, value));
}
