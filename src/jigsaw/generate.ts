import {
    DEFAULT_JIGSAW_PIECE_COUNT,
    JIGSAW_IMAGE_SIZE,
    type Coord,
    type JigsawBoard,
    type JigsawBoardOptions,
    type JigsawGrid,
    type JigsawMobiusOrientation,
    type JigsawPiece,
    type JigsawPieceCount,
    type JigsawSurface,
    type PathSegment,
    type PieceBounds,
} from './types.js';
import {buildHatPatch} from './hat.js';

type RandomSource = () => number;

type SharedEdge = {
    a: number;
    b: number;
    start: Coord;
    end: Coord;
    bStart?: Coord;
    bEnd?: Coord;
    wrap?: Coord;
    flip?: {x: boolean; y: boolean};
};

type TabSpec = {
    edge: SharedEdge;
    center: Coord;
    radius: number;
    outwardPiece: number;
};

type HexCell = {
    col: number;
    row: number;
    polygon: Coord[];
};

export {DEFAULT_JIGSAW_PIECE_COUNT, JIGSAW_IMAGE_SIZE} from './types.js';

export function generateJigsawBoard(options?: JigsawBoardOptions): JigsawBoard;
export function generateJigsawBoard(
    pieceCount: JigsawPieceCount,
    options?: JigsawBoardOptions,
): JigsawBoard;
export function generateJigsawBoard(
    pieceCountOrOptions: JigsawPieceCount | JigsawBoardOptions = DEFAULT_JIGSAW_PIECE_COUNT,
    options: JigsawBoardOptions = {},
): JigsawBoard {
    const input = generationInput(pieceCountOrOptions, options);
    if (input.options.type === 'hat') {
        return generateHatJigsawBoard(input.pieceCount, input.options);
    }
    if (input.options.type === 'hex') {
        return generateHexJigsawBoard(input.pieceCount, input.options);
    }
    if (input.options.type === 'voronoi') {
        return generateVoronoiJigsawBoard(input.pieceCount, input.grid, input.options);
    }
    return generateRectangularJigsawBoard(input.pieceCount, input.grid, input.options);
}

function generateHatJigsawBoard(
    pieceCount: number,
    options: JigsawBoardOptions = {},
): JigsawBoard {
    const surface = surfaceForOptions(options);
    if (surface !== 'plane') {
        throw new Error('Hat monotile jigsaw boards only support the plane surface.');
    }
    const imageSize = normalizedGenerationImageSize(options.imageSize);
    const random = randomSource(options.seed);
    const polygons = buildHatPatch({
        imageSize,
        desiredPieceCount: pieceCount,
        random,
    });
    const centers = polygons.map((polygon) => centerOfBounds(boundsForPolygon(polygon)));
    const sharedEdges = sharedEdgesForAllPolygons(polygons);
    const neighbors = neighborsFromSharedEdges(sharedEdges, centers, imageSize, 'plane');
    const grid = squareishGrid(polygons.length);
    const pieces = piecesFromPolygons({
        polygons,
        centers,
        neighbors,
        sharedEdges,
        grid,
        imageSize,
        tabs: options.tabs === true,
        random,
    });

    return {
        imageSize,
        surfaceSize: {...imageSize},
        pieceCount: pieces.length,
        grid,
        backgroundColor: '#000000',
        pieces,
    };
}

function generateHexJigsawBoard(
    pieceCount: number,
    options: JigsawBoardOptions = {},
): JigsawBoard {
    const surface = surfaceForOptions(options);
    if (surface !== 'plane') {
        throw new Error('Hex jigsaw boards only support the plane surface.');
    }

    const imageSize = normalizedGenerationImageSize(options.imageSize);
    const random = randomSource(options.seed);
    const offsetSeed = {x: random(), y: random()};
    let side = hexSideForPieceCount(imageSize, pieceCount);
    let cells = hexCellsForImage(imageSize, side, offsetSeed);

    for (let attempt = 0; attempt < 4; attempt++) {
        if (cells.length >= pieceCount * 0.75 && cells.length <= pieceCount * 1.35) break;
        side *= Math.sqrt(Math.max(1, cells.length) / Math.max(1, pieceCount));
        cells = hexCellsForImage(imageSize, side, offsetSeed);
    }

    const polygons = cells.map((cell) => cell.polygon);
    const centers = polygons.map((polygon) => centerOfBounds(boundsForPolygon(polygon)));
    const sharedEdges = sharedEdgesForHexCells(cells);
    const neighbors = neighborsFromSharedEdges(sharedEdges, centers, imageSize, 'plane');
    const grid = squareishGrid(polygons.length);
    const pieces = piecesFromPolygons({
        polygons,
        centers,
        neighbors,
        sharedEdges,
        grid,
        imageSize,
        tabs: options.tabs === true,
        random,
    });

    return {
        imageSize,
        surfaceSize: {...imageSize},
        pieceCount: pieces.length,
        grid,
        backgroundColor: '#000000',
        pieces,
    };
}

function generateRectangularJigsawBoard(
    pieceCount: number,
    grid: JigsawGrid,
    options: JigsawBoardOptions = {},
): JigsawBoard {
    const surface = surfaceForOptions(options);
    const surfaceSize = normalizedGenerationImageSize(options.imageSize);
    const mobiusOrientation = surface === 'mobius' ? mobiusOrientationForOptions(options, surfaceSize) : undefined;
    const imageSize = sourceImageSizeForSurface(surfaceSize, surface, mobiusOrientation);
    const random = randomSource(options.seed);
    const fullCols = surface === 'mobius' && mobiusOrientation === 'horizontal' ? grid.cols * 2 : grid.cols;
    const fullRows = surface === 'mobius' && mobiusOrientation !== 'horizontal' ? grid.rows * 2 : grid.rows;
    const pieceWidth = imageSize.width / fullCols;
    const pieceHeight = imageSize.height / fullRows;
    const concreteGrid = surface === 'mobius' ? {cols: fullCols, rows: fullRows} : grid;
    const polygons: Coord[][] = [];
    const centers: Coord[] = [];
    const sharedEdges: SharedEdge[] = [];

    for (let row = 0; row < concreteGrid.rows; row++) {
        for (let col = 0; col < concreteGrid.cols; col++) {
            const index = row * concreteGrid.cols + col;
            const center = {
                x: (col + 0.5) * pieceWidth,
                y: (row + 0.5) * pieceHeight,
            };
            centers.push(center);
            polygons.push([
                {x: col * pieceWidth, y: row * pieceHeight},
                {x: (col + 1) * pieceWidth, y: row * pieceHeight},
                {x: (col + 1) * pieceWidth, y: (row + 1) * pieceHeight},
                {x: col * pieceWidth, y: (row + 1) * pieceHeight},
            ]);
            if (polygons.length !== index + 1) throw new Error('Unexpected jigsaw piece order.');
            if (col < concreteGrid.cols - 1) {
                sharedEdges.push({
                    a: index,
                    b: index + 1,
                    start: {x: (col + 1) * pieceWidth, y: row * pieceHeight},
                    end: {x: (col + 1) * pieceWidth, y: (row + 1) * pieceHeight},
                });
            }
            if (row < concreteGrid.rows - 1) {
                sharedEdges.push({
                    a: index,
                    b: index + concreteGrid.cols,
                    start: {x: (col + 1) * pieceWidth, y: (row + 1) * pieceHeight},
                    end: {x: col * pieceWidth, y: (row + 1) * pieceHeight},
                });
            }
        }
    }
    if (surface === 'torus') {
        for (let row = 0; row < grid.rows; row++) {
            const left = row * grid.cols;
            const right = row * grid.cols + grid.cols - 1;
            sharedEdges.push({
                a: right,
                b: left,
                start: {x: surfaceSize.width, y: row * pieceHeight},
                end: {x: surfaceSize.width, y: (row + 1) * pieceHeight},
                bStart: {x: 0, y: row * pieceHeight},
                bEnd: {x: 0, y: (row + 1) * pieceHeight},
                wrap: {x: surfaceSize.width, y: 0},
            });
        }
        for (let col = 0; col < grid.cols; col++) {
            const top = col;
            const bottom = (grid.rows - 1) * grid.cols + col;
            sharedEdges.push({
                a: bottom,
                b: top,
                start: {x: (col + 1) * pieceWidth, y: surfaceSize.height},
                end: {x: col * pieceWidth, y: surfaceSize.height},
                bStart: {x: (col + 1) * pieceWidth, y: 0},
                bEnd: {x: col * pieceWidth, y: 0},
                wrap: {x: 0, y: surfaceSize.height},
            });
        }
    }
    if (surface === 'mobius' && mobiusOrientation !== 'horizontal') {
        for (let col = 0; col < concreteGrid.cols; col++) {
            const top = col;
            const bottom = (concreteGrid.rows - 1) * concreteGrid.cols + col;
            sharedEdges.push({
                a: bottom,
                b: top,
                start: {x: (col + 1) * pieceWidth, y: imageSize.height},
                end: {x: col * pieceWidth, y: imageSize.height},
                bStart: {x: (col + 1) * pieceWidth, y: 0},
                bEnd: {x: col * pieceWidth, y: 0},
                wrap: {x: 0, y: imageSize.height},
            });
        }
    }
    if (surface === 'mobius' && mobiusOrientation === 'horizontal') {
        for (let row = 0; row < concreteGrid.rows; row++) {
            const left = row * concreteGrid.cols;
            const right = row * concreteGrid.cols + concreteGrid.cols - 1;
            sharedEdges.push({
                a: right,
                b: left,
                start: {x: imageSize.width, y: row * pieceHeight},
                end: {x: imageSize.width, y: (row + 1) * pieceHeight},
                bStart: {x: 0, y: row * pieceHeight},
                bEnd: {x: 0, y: (row + 1) * pieceHeight},
                wrap: {x: imageSize.width, y: 0},
            });
        }
    }

    const neighbors = neighborsFromSharedEdges(sharedEdges, centers, imageSize, surface);
    const mobiusPairs = surface === 'mobius' ? rectangularMobiusPairs(grid, mobiusOrientation) : undefined;
    const pieces = piecesFromPolygons({
        polygons,
        centers,
        neighbors,
        sharedEdges,
        grid: concreteGrid,
        imageSize,
        tabs: options.tabs === true,
        pairedPieces: mobiusPairs,
        random,
    }).map((piece) =>
        options.tabs === true
            ? piece
            : {
                  ...piece,
                  bounds: rectangleBounds(pieceWidth, pieceHeight),
                  mask: rectangleMask(pieceWidth, pieceHeight),
              },
    );

    return {
        imageSize,
        surfaceSize,
        pieceCount: pieces.length,
        grid: concreteGrid,
        ...(surface !== 'plane' ? {surface} : {}),
        ...(surface === 'mobius' && mobiusOrientation ? {mobiusOrientation} : {}),
        ...(mobiusPairs ? {mobiusPairs} : {}),
        pieces,
    };
}

function rectangularMobiusPairs(
    visibleGrid: JigsawGrid,
    orientation: JigsawMobiusOrientation | undefined,
): Record<string, number> {
    const pairs: Record<string, number> = {};
    if (orientation === 'horizontal') {
        const fullCols = visibleGrid.cols * 2;
        for (let row = 0; row < visibleGrid.rows; row++) {
            for (let col = 0; col < visibleGrid.cols; col++) {
                const left = row * fullCols + col;
                const right = (visibleGrid.rows - 1 - row) * fullCols + visibleGrid.cols + col;
                pairs[String(left)] = right;
                pairs[String(right)] = left;
            }
        }
        return pairs;
    }
    for (let row = 0; row < visibleGrid.rows; row++) {
        for (let col = 0; col < visibleGrid.cols; col++) {
            const top = row * visibleGrid.cols + col;
            const bottom = (row + visibleGrid.rows) * visibleGrid.cols + (visibleGrid.cols - 1 - col);
            pairs[String(top)] = bottom;
            pairs[String(bottom)] = top;
        }
    }
    return pairs;
}

function generateVoronoiJigsawBoard(
    pieceCount: number,
    grid: JigsawGrid,
    options: JigsawBoardOptions = {},
): JigsawBoard {
    const surface = surfaceForOptions(options);
    const surfaceSize = normalizedGenerationImageSize(options.imageSize);
    const mobiusOrientation = surface === 'mobius' ? mobiusOrientationForOptions(options, surfaceSize) : undefined;
    if (surface === 'mobius' && mobiusOrientation === 'horizontal') {
        return transposeHorizontalMobiusVoronoiBoard(
            generateVoronoiJigsawBoard(
                pieceCount,
                {cols: grid.rows, rows: grid.cols},
                {
                    ...options,
                    mobiusOrientation: 'vertical',
                    imageSize: {width: surfaceSize.height, height: surfaceSize.width},
                },
            ),
            surfaceSize,
        );
    }
    const imageSize = sourceImageSizeForSurface(surfaceSize, surface, mobiusOrientation);
    const random = randomSource(options.seed);
    const cellWidth = surfaceSize.width / grid.cols;
    const cellHeight = surfaceSize.height / grid.rows;
    const concreteGrid = surface === 'mobius' ? {cols: grid.cols, rows: grid.rows * 2} : grid;
    const baseSites: Coord[] = [];

    for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
            const center = {
                x: (col + 0.5) * cellWidth,
                y: (row + 0.5) * cellHeight,
            };
            const dx = signedPerturbation(cellWidth, random);
            const dy = signedPerturbation(cellHeight, random);
            baseSites.push({
                x: clamp(center.x + dx, 0.001, surfaceSize.width - 0.001),
                y: clamp(center.y + dy, 0.001, surfaceSize.height - 0.001),
            });
        }
    }

    const mobiusGeometry =
        surface === 'mobius' ? mobiusVoronoiGeometry(baseSites, grid, surfaceSize, imageSize) : null;
    const sites = mobiusGeometry?.sites ?? baseSites;
    const polygons =
        surface === 'torus'
            ? sites.map((site, index) => periodicVoronoiCell(site, index, sites, surfaceSize, grid))
            : mobiusGeometry?.polygons ??
              sites.map((site, index) => voronoiCell(site, index, sites, surfaceSize, grid));
    const centers =
        surface === 'torus' || surface === 'mobius'
            ? sites
            : polygons.map((polygon) => centerOfBounds(boundsForPolygon(polygon)));
    const sharedEdges =
        surface === 'torus'
            ? sharedEdgesForPeriodicPolygons(polygons, surfaceSize, grid)
            : surface === 'mobius'
              ? [
                    ...sharedEdgesForPolygons(polygons, concreteGrid),
                    ...(mobiusGeometry?.topBoundaryEdges ?? []),
                    ...sharedEdgesForVerticalPeriodicPolygons(polygons, imageSize, concreteGrid),
                ]
              : sharedEdgesForPolygons(polygons, grid);
    const neighbors = neighborsFromSharedEdges(sharedEdges, centers, imageSize, surface);
    const mobiusPairs = surface === 'mobius' ? rectangularMobiusPairs(grid, mobiusOrientation) : undefined;
    const pieces = mirrorMobiusPieces(
        piecesFromPolygons({
            polygons,
            centers,
            neighbors,
            sharedEdges,
            grid: concreteGrid,
            imageSize,
            tabs: options.tabs === true,
            pairedPieces: mobiusPairs,
            random,
        }),
        mobiusPairs,
        imageSize,
        surfaceSize,
    );

    return {
        imageSize,
        surfaceSize,
        pieceCount: pieces.length,
        grid: concreteGrid,
        ...(surface !== 'plane' ? {surface} : {}),
        ...(surface === 'mobius' && mobiusOrientation ? {mobiusOrientation} : {}),
        ...(mobiusPairs ? {mobiusPairs} : {}),
        pieces,
    };
}

function transposeHorizontalMobiusVoronoiBoard(
    board: JigsawBoard,
    surfaceSize: {width: number; height: number},
): JigsawBoard {
    return {
        ...board,
        imageSize: {width: board.imageSize.height, height: board.imageSize.width},
        surfaceSize,
        grid: {cols: board.grid.rows, rows: board.grid.cols},
        mobiusOrientation: 'horizontal',
        pieces: board.pieces.map(transposePiece),
    };
}

function transposePiece(piece: JigsawPiece): JigsawPiece {
    return {
        center: transposePoint(piece.center),
        bounds: {
            left: piece.bounds.top,
            top: piece.bounds.left,
            width: piece.bounds.height,
            height: piece.bounds.width,
        },
        mask: piece.mask.map(transposePathSegment),
        neighbors: piece.neighbors.map((neighbor) => ({
            piece: neighbor.piece,
            offset: transposePoint(neighbor.offset),
            ...(neighbor.flip ? {flip: {x: neighbor.flip.y, y: neighbor.flip.x}} : {}),
        })),
    };
}

function transposePathSegment(segment: PathSegment): PathSegment {
    if (segment.type === 'Cubic') {
        return {
            type: 'Cubic',
            control1: transposePoint(segment.control1),
            control2: transposePoint(segment.control2),
            to: transposePoint(segment.to),
        };
    }
    if (segment.type === 'Quadratic') {
        return {
            type: 'Quadratic',
            control: transposePoint(segment.control),
            to: transposePoint(segment.to),
        };
    }
    return {type: 'Line', to: transposePoint(segment.to)};
}

function transposePoint(point: Coord): Coord {
    return {x: point.y, y: point.x};
}

export function gridForPieceCount(pieceCount: JigsawPieceCount) {
    switch (pieceCount) {
        case 9:
            return {cols: 3, rows: 3};
        case 12:
            return {cols: 4, rows: 3};
        case 30:
            return {cols: 6, rows: 5};
        case 60:
            return {cols: 10, rows: 6};
        case 120:
            return {cols: 15, rows: 8};
        case 600:
            return {cols: 30, rows: 20};
        case 1000:
            return {cols: 40, rows: 25};
    }
}

function squareishGrid(pieceCount: number): JigsawGrid {
    const cols = Math.max(1, Math.ceil(Math.sqrt((pieceCount * 4) / 3)));
    const rows = Math.max(1, Math.ceil(pieceCount / cols));
    return {cols, rows};
}

function generationInput(
    pieceCountOrOptions: JigsawPieceCount | JigsawBoardOptions,
    options: JigsawBoardOptions,
): {pieceCount: number; grid: JigsawGrid; options: JigsawBoardOptions} {
    if (typeof pieceCountOrOptions === 'number') {
        const grid = normalizedGenerationGrid(options.grid, pieceCountOrOptions);
        return {pieceCount: grid.cols * grid.rows, grid, options};
    }
    const grid = normalizedGenerationGrid(pieceCountOrOptions.grid, DEFAULT_JIGSAW_PIECE_COUNT);
    return {
        pieceCount: grid.cols * grid.rows,
        grid,
        options: pieceCountOrOptions,
    };
}

function normalizedGenerationGrid(input: unknown, fallbackPieceCount: JigsawPieceCount): JigsawGrid {
    return isGrid(input) ? {cols: input.cols, rows: input.rows} : gridForPieceCount(fallbackPieceCount);
}

function normalizedGenerationImageSize(input: unknown): JigsawBoard['imageSize'] {
    return isImageSize(input) ? {width: input.width, height: input.height} : {...JIGSAW_IMAGE_SIZE};
}

function surfaceForOptions(options: JigsawBoardOptions): JigsawSurface {
    return options.surface === 'torus' || options.surface === 'mobius' ? options.surface : 'plane';
}

export function surfaceForBoard(board: Pick<JigsawBoard, 'surface'>): JigsawSurface {
    return board.surface === 'torus' || board.surface === 'mobius' ? board.surface : 'plane';
}

function mobiusOrientationForOptions(
    options: JigsawBoardOptions,
    surfaceSize: {width: number; height: number},
): JigsawMobiusOrientation {
    if (isJigsawMobiusOrientation(options.mobiusOrientation)) return options.mobiusOrientation;
    return surfaceSize.width >= surfaceSize.height ? 'horizontal' : 'vertical';
}

export function mobiusOrientationForBoard(
    board: Pick<JigsawBoard, 'surface' | 'mobiusOrientation' | 'imageSize' | 'surfaceSize'>,
): JigsawMobiusOrientation {
    if (board.surface !== 'mobius') return 'vertical';
    if (isJigsawMobiusOrientation(board.mobiusOrientation)) return board.mobiusOrientation;
    if (Math.abs(board.imageSize.width - board.surfaceSize.width * 2) <= 1e-6) return 'horizontal';
    return 'vertical';
}

function sourceImageSizeForSurface(
    surfaceSize: {width: number; height: number},
    surface: JigsawSurface,
    mobiusOrientation: JigsawMobiusOrientation | undefined,
): {width: number; height: number} {
    if (surface !== 'mobius') return {...surfaceSize};
    return mobiusOrientation === 'horizontal'
        ? {width: surfaceSize.width * 2, height: surfaceSize.height}
        : {width: surfaceSize.width, height: surfaceSize.height * 2};
}

function rectangleMask(width: number, height: number): PathSegment[] {
    const left = -width / 2;
    const right = width / 2;
    const top = -height / 2;
    const bottom = height / 2;
    return [
        {type: 'Line', to: {x: right, y: top}},
        {type: 'Line', to: {x: right, y: bottom}},
        {type: 'Line', to: {x: left, y: bottom}},
        {type: 'Line', to: {x: left, y: top}},
    ];
}

function rectangleBounds(width: number, height: number): PieceBounds {
    return {left: -width / 2, top: -height / 2, width, height};
}

function hexSideForPieceCount(imageSize: {width: number; height: number}, pieceCount: number) {
    const hexAreaFactor = (3 * Math.sqrt(3)) / 2;
    const targetArea = (imageSize.width * imageSize.height) / Math.max(1, pieceCount);
    return Math.sqrt(targetArea / hexAreaFactor);
}

function hexCellsForImage(
    imageSize: {width: number; height: number},
    side: number,
    offsetSeed: Coord,
): HexCell[] {
    const hexHeight = Math.sqrt(3) * side;
    const colStep = 1.5 * side;
    const rowStep = hexHeight;
    const offset = {
        x: (offsetSeed.x - 0.5) * colStep,
        y: (offsetSeed.y - 0.5) * rowStep,
    };
    const rect = {left: 0, top: 0, right: imageSize.width, bottom: imageSize.height};
    const minCol = Math.floor((-2 * side - offset.x) / colStep) - 1;
    const maxCol = Math.ceil((imageSize.width + 2 * side - offset.x) / colStep) + 1;
    const minRow = Math.floor((-2 * hexHeight - offset.y) / rowStep) - 2;
    const maxRow = Math.ceil((imageSize.height + 2 * hexHeight - offset.y) / rowStep) + 2;
    const cells: HexCell[] = [];

    for (let col = minCol; col <= maxCol; col++) {
        for (let row = minRow; row <= maxRow; row++) {
            const center = {
                x: col * colStep + offset.x,
                y: (row + (modulo(col, 2) === 0 ? 0 : 0.5)) * rowStep + offset.y,
            };
            const polygon = hexPolygon(center, side);
            if (polygonIntersectsRect(polygon, rect)) cells.push({col, row, polygon});
        }
    }

    return cells;
}

function hexPolygon(center: Coord, side: number): Coord[] {
    const half = side / 2;
    const vertical = (Math.sqrt(3) / 2) * side;
    return [
        {x: center.x + side, y: center.y},
        {x: center.x + half, y: center.y + vertical},
        {x: center.x - half, y: center.y + vertical},
        {x: center.x - side, y: center.y},
        {x: center.x - half, y: center.y - vertical},
        {x: center.x + half, y: center.y - vertical},
    ];
}

function sharedEdgesForHexCells(cells: HexCell[]) {
    const indexes = new Map<string, number>();
    for (let index = 0; index < cells.length; index++) {
        indexes.set(hexCellKey(cells[index].col, cells[index].row), index);
    }

    const edges: SharedEdge[] = [];
    for (let a = 0; a < cells.length; a++) {
        const cell = cells[a];
        for (const delta of hexNeighborDeltas(cell.col)) {
            const b = indexes.get(hexCellKey(cell.col + delta.col, cell.row + delta.row));
            if (b === undefined || b <= a) continue;
            const edge = sharedEdgeForPolygons(a, cell.polygon, b, cells[b].polygon);
            if (edge) edges.push(edge);
        }
    }
    return edges;
}

function hexNeighborDeltas(col: number) {
    const diagonalRow = modulo(col, 2) === 0 ? -1 : 1;
    return [
        {col: 0, row: -1},
        {col: 1, row: 0},
        {col: 1, row: diagonalRow},
        {col: 0, row: 1},
        {col: -1, row: 0},
        {col: -1, row: diagonalRow},
    ];
}

function hexCellKey(col: number, row: number) {
    return `${col}:${row}`;
}

function polygonIntersectsRect(
    polygon: Coord[],
    rect: {left: number; top: number; right: number; bottom: number},
) {
    if (polygon.some((point) => pointInRect(point, rect))) return true;
    const corners = [
        {x: rect.left, y: rect.top},
        {x: rect.right, y: rect.top},
        {x: rect.right, y: rect.bottom},
        {x: rect.left, y: rect.bottom},
    ];
    if (corners.some((point) => pointInPolygon(point, polygon))) return true;
    for (let index = 0; index < polygon.length; index++) {
        const a = polygon[index];
        const b = polygon[(index + 1) % polygon.length];
        for (let corner = 0; corner < corners.length; corner++) {
            const c = corners[corner];
            const d = corners[(corner + 1) % corners.length];
            if (segmentsIntersect(a, b, c, d)) return true;
        }
    }
    return false;
}

function pointInRect(point: Coord, rect: {left: number; top: number; right: number; bottom: number}) {
    const epsilon = 1e-7;
    return (
        point.x >= rect.left - epsilon &&
        point.x <= rect.right + epsilon &&
        point.y >= rect.top - epsilon &&
        point.y <= rect.bottom + epsilon
    );
}

function pointInPolygon(point: Coord, polygon: Coord[]) {
    let inside = false;
    for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
        const a = polygon[index];
        const b = polygon[previous];
        if (pointOnSegment(point, a, b)) return true;
        if (a.y > point.y !== b.y > point.y) {
            const x = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
            if (point.x < x) inside = !inside;
        }
    }
    return inside;
}

function segmentsIntersect(a: Coord, b: Coord, c: Coord, d: Coord) {
    const o1 = orientation(a, b, c);
    const o2 = orientation(a, b, d);
    const o3 = orientation(c, d, a);
    const o4 = orientation(c, d, b);
    if (o1 !== o2 && o3 !== o4) return true;
    return (
        (o1 === 0 && pointOnSegment(c, a, b)) ||
        (o2 === 0 && pointOnSegment(d, a, b)) ||
        (o3 === 0 && pointOnSegment(a, c, d)) ||
        (o4 === 0 && pointOnSegment(b, c, d))
    );
}

function orientation(a: Coord, b: Coord, c: Coord) {
    const value = (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
    if (Math.abs(value) <= 1e-7) return 0;
    return value > 0 ? 1 : 2;
}

function pointOnSegment(point: Coord, start: Coord, end: Coord) {
    const epsilon = 1e-7;
    const cross = (point.y - start.y) * (end.x - start.x) - (point.x - start.x) * (end.y - start.y);
    if (Math.abs(cross) > epsilon) return false;
    return (
        point.x >= Math.min(start.x, end.x) - epsilon &&
        point.x <= Math.max(start.x, end.x) + epsilon &&
        point.y >= Math.min(start.y, end.y) - epsilon &&
        point.y <= Math.max(start.y, end.y) + epsilon
    );
}

function signedPerturbation(size: number, random: RandomSource) {
    const magnitude = size * (0.25 + random() * 0.25);
    return magnitude * (random() < 0.5 ? -1 : 1);
}

function voronoiCell(
    site: Coord,
    siteIndex: number,
    sites: Coord[],
    size: {width: number; height: number},
    grid: {cols: number; rows: number},
) {
    let polygon: Coord[] = [
        {x: 0, y: 0},
        {x: size.width, y: 0},
        {x: size.width, y: size.height},
        {x: 0, y: size.height},
    ];
    for (const index of nearbyGridIndexes(siteIndex, grid, 3)) {
        polygon = clipToCloserSite(polygon, site, sites[index]);
        if (polygon.length === 0) break;
    }
    return polygon;
}

function periodicVoronoiCell(
    site: Coord,
    siteIndex: number,
    sites: Coord[],
    size: {width: number; height: number},
    grid: {cols: number; rows: number},
) {
    let polygon: Coord[] = [
        {x: site.x - size.width / 2, y: site.y - size.height / 2},
        {x: site.x + size.width / 2, y: site.y - size.height / 2},
        {x: site.x + size.width / 2, y: site.y + size.height / 2},
        {x: site.x - size.width / 2, y: site.y + size.height / 2},
    ];
    for (const copy of nearbyPeriodicSiteCopies(siteIndex, grid, size, 3)) {
        if (copy.index === siteIndex && copy.shift.x === 0 && copy.shift.y === 0) continue;
        polygon = clipToCloserSite(polygon, site, add(sites[copy.index], copy.shift));
        if (polygon.length === 0) break;
    }
    return polygon;
}

function mobiusVoronoiGeometry(
    baseSites: Coord[],
    grid: JigsawGrid,
    surfaceSize: {width: number; height: number},
    imageSize: {width: number; height: number},
): {sites: Coord[]; polygons: Coord[][]; topBoundaryEdges: SharedEdge[]} {
    const coverBands = [-1, 0, 1, 2];
    const coverGrid = {cols: grid.cols, rows: grid.rows * coverBands.length};
    const coverSites: Coord[] = [];

    for (const band of coverBands) {
        for (let row = 0; row < grid.rows; row++) {
            for (let col = 0; col < grid.cols; col++) {
                coverSites.push(
                    mobiusCoverSite(baseSites, grid, row, col, band, imageSize.width, surfaceSize.height),
                );
            }
        }
    }

    const coverRect = {
        left: 0,
        top: -surfaceSize.height,
        right: imageSize.width,
        bottom: surfaceSize.height * 3,
    };
    const coverPolygons = coverSites.map((site, index) =>
        voronoiCellInRect(site, index, coverSites, coverRect, coverGrid),
    );
    const sites: Coord[] = [];
    const polygons: Coord[][] = [];
    const topBoundaryEdges: SharedEdge[] = [];

    const previousBandOffset = coverBands.indexOf(-1);
    const topBandOffset = coverBands.indexOf(0);
    for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
            const coverIndex = (topBandOffset * grid.rows + row) * grid.cols + col;
            sites.push(coverSites[coverIndex]);
            polygons.push(coverPolygons[coverIndex]);
            for (const copyIndex of nearbyGridIndexes(coverIndex, coverGrid, 3)) {
                const copyBandOffset = Math.floor(copyIndex / (grid.rows * grid.cols));
                if (copyBandOffset !== previousBandOffset) continue;
                const edge = sharedEdgeForPolygons(
                    row * grid.cols + col,
                    coverPolygons[coverIndex],
                    grid.rows * grid.cols + copyIndex - previousBandOffset * grid.rows * grid.cols,
                    coverPolygons[copyIndex],
                );
                if (edge) topBoundaryEdges.push(edge);
            }
        }
    }
    for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
            const sourceIndex = row * grid.cols + (grid.cols - 1 - col);
            const coverIndex = topBandOffset * grid.rows * grid.cols + sourceIndex;
            sites.push(mirrorMobiusPoint(coverSites[coverIndex], imageSize, surfaceSize));
            polygons.push(mirrorMobiusPolygon(coverPolygons[coverIndex], imageSize, surfaceSize));
        }
    }

    return {sites, polygons, topBoundaryEdges};
}

function mirrorMobiusPolygon(
    polygon: Coord[],
    imageSize: {width: number; height: number},
    surfaceSize: {width: number; height: number},
) {
    return polygon.map((point) => mirrorMobiusPoint(point, imageSize, surfaceSize)).reverse();
}

function mirrorMobiusPoint(
    point: Coord,
    imageSize: {width: number; height: number},
    surfaceSize: {width: number; height: number},
) {
    return {
        x: imageSize.width - point.x,
        y: point.y + surfaceSize.height,
    };
}

function mobiusCoverSite(
    baseSites: Coord[],
    grid: JigsawGrid,
    row: number,
    col: number,
    band: number,
    width: number,
    height: number,
) {
    const mirrored = modulo(band, 2) === 1;
    const sourceCol = mirrored ? grid.cols - 1 - col : col;
    const source = baseSites[row * grid.cols + sourceCol];
    return {
        x: mirrored ? width - source.x : source.x,
        y: source.y + band * height,
    };
}

function voronoiCellInRect(
    site: Coord,
    siteIndex: number,
    sites: Coord[],
    rect: {left: number; top: number; right: number; bottom: number},
    grid: {cols: number; rows: number},
) {
    let polygon: Coord[] = [
        {x: rect.left, y: rect.top},
        {x: rect.right, y: rect.top},
        {x: rect.right, y: rect.bottom},
        {x: rect.left, y: rect.bottom},
    ];
    for (const index of nearbyGridIndexes(siteIndex, grid, 3)) {
        polygon = clipToCloserSite(polygon, site, sites[index]);
        if (polygon.length === 0) break;
    }
    return polygon;
}

function clipToCloserSite(polygon: Coord[], site: Coord, other: Coord) {
    const result: Coord[] = [];
    const epsilon = 1e-7;
    for (let index = 0; index < polygon.length; index++) {
        const current = polygon[index];
        const previous = polygon[(index + polygon.length - 1) % polygon.length];
        const currentValue = distanceSquared(current, site) - distanceSquared(current, other);
        const previousValue = distanceSquared(previous, site) - distanceSquared(previous, other);
        const currentInside = currentValue <= epsilon;
        const previousInside = previousValue <= epsilon;

        if (currentInside !== previousInside) {
            const denominator = previousValue - currentValue;
            const t = Math.abs(denominator) < 1e-12 ? 0 : previousValue / denominator;
            result.push({
                x: previous.x + (current.x - previous.x) * t,
                y: previous.y + (current.y - previous.y) * t,
            });
        }
        if (currentInside) result.push(current);
    }
    return dedupePolygon(result);
}

function dedupePolygon(polygon: Coord[]) {
    const result: Coord[] = [];
    for (const point of polygon) {
        const previous = result[result.length - 1];
        if (!previous || distance(point, previous) > 1e-6) result.push(point);
    }
    if (result.length > 1 && distance(result[0], result[result.length - 1]) <= 1e-6) result.pop();
    return result;
}

function boundsForPolygon(polygon: Coord[]): {
    left: number;
    top: number;
    width: number;
    height: number;
} {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (const point of polygon) {
        left = Math.min(left, point.x);
        right = Math.max(right, point.x);
        top = Math.min(top, point.y);
        bottom = Math.max(bottom, point.y);
    }
    return {left, top, width: right - left, height: bottom - top};
}

function centerOfBounds(bounds: {left: number; top: number; width: number; height: number}): Coord {
    return {x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2};
}

function polygonToMask(polygon: Coord[], center: Coord): PathSegment[] {
    return polygon.map((point) => ({type: 'Line', to: subtract(point, center)}));
}

function piecesFromPolygons({
    polygons,
    centers,
    neighbors,
    sharedEdges,
    grid,
    imageSize,
    tabs,
    pairedPieces,
    random,
}: {
    polygons: Coord[][];
    centers: Coord[];
    neighbors: Map<number, Array<{piece: number; offset: Coord}>>;
    sharedEdges: SharedEdge[];
    grid: {cols: number; rows: number};
    imageSize: {width: number; height: number};
    tabs: boolean;
    pairedPieces?: Record<string, number>;
    random: RandomSource;
}) {
    const tabSpecs = tabs
        ? tabSpecsForSharedEdges(sharedEdges, imageSize, grid, random, pairedPieces)
        : new Map<string, TabSpec>();
    return polygons.map((polygon, index): JigsawPiece => {
        const center = centers[index];
        const mask = tabs
            ? tabbedPolygonToMask(polygon, center, index, tabSpecs)
            : polygonToMask(polygon, center);
        const imageBounds = tabs ? boundsForMask(mask) : localBoundsForPolygon(polygon, center);
        return {
            center,
            bounds: {
                left: imageBounds.left,
                top: imageBounds.top,
                width: imageBounds.width,
                height: imageBounds.height,
            },
            mask,
            neighbors: neighbors.get(index) ?? [],
        };
    });
}

function mirrorMobiusPieces(
    pieces: JigsawPiece[],
    mobiusPairs: Record<string, number> | undefined,
    imageSize: {width: number; height: number},
    surfaceSize: {width: number; height: number},
) {
    if (!mobiusPairs) return pieces;
    const result = pieces.map((piece) => ({...piece, mask: [...piece.mask], bounds: {...piece.bounds}}));
    for (const [pieceKey, paired] of Object.entries(mobiusPairs)) {
        const pieceIndex = Number(pieceKey);
        if (!Number.isInteger(pieceIndex) || pieceIndex > paired) continue;
        const source = result[pieceIndex];
        const target = result[paired];
        const mask = mirrorMobiusMask(source.mask, source.center, target.center, imageSize, surfaceSize);
        result[paired] = {
            ...target,
            mask,
            bounds: boundsForMask(mask),
        };
    }
    return result;
}

type DrawablePathSegment =
    | {type: 'Line'; from: Coord; to: Coord}
    | {type: 'Cubic'; from: Coord; control1: Coord; control2: Coord; to: Coord}
    | {type: 'Quadratic'; from: Coord; control: Coord; to: Coord};

function mirrorMobiusMask(
    mask: PathSegment[],
    sourceCenter: Coord,
    targetCenter: Coord,
    imageSize: {width: number; height: number},
    surfaceSize: {width: number; height: number},
) {
    const segments = drawablePathSegments(mask, sourceCenter)
        .map((segment) => mirrorMobiusSegment(segment, imageSize, surfaceSize))
        .reverse()
        .map(reverseDrawableSegment);
    return pathSegmentsFromDrawableSegments(segments, targetCenter);
}

function drawablePathSegments(mask: PathSegment[], center: Coord): DrawablePathSegment[] {
    return mask.slice(1).map((segment, index) => {
        const from = add(mask[index].to, center);
        if (segment.type === 'Cubic') {
            return {
                type: 'Cubic',
                from,
                control1: add(segment.control1, center),
                control2: add(segment.control2, center),
                to: add(segment.to, center),
            };
        }
        if (segment.type === 'Quadratic') {
            return {
                type: 'Quadratic',
                from,
                control: add(segment.control, center),
                to: add(segment.to, center),
            };
        }
        return {
            type: 'Line',
            from,
            to: add(segment.to, center),
        };
    });
}

function mirrorMobiusSegment(
    segment: DrawablePathSegment,
    imageSize: {width: number; height: number},
    surfaceSize: {width: number; height: number},
): DrawablePathSegment {
    if (segment.type === 'Cubic') {
        return {
            type: 'Cubic',
            from: mirrorMobiusPoint(segment.from, imageSize, surfaceSize),
            control1: mirrorMobiusPoint(segment.control1, imageSize, surfaceSize),
            control2: mirrorMobiusPoint(segment.control2, imageSize, surfaceSize),
            to: mirrorMobiusPoint(segment.to, imageSize, surfaceSize),
        };
    }
    if (segment.type === 'Quadratic') {
        return {
            type: 'Quadratic',
            from: mirrorMobiusPoint(segment.from, imageSize, surfaceSize),
            control: mirrorMobiusPoint(segment.control, imageSize, surfaceSize),
            to: mirrorMobiusPoint(segment.to, imageSize, surfaceSize),
        };
    }
    return {
        type: 'Line',
        from: mirrorMobiusPoint(segment.from, imageSize, surfaceSize),
        to: mirrorMobiusPoint(segment.to, imageSize, surfaceSize),
    };
}

function reverseDrawableSegment(segment: DrawablePathSegment): DrawablePathSegment {
    if (segment.type === 'Cubic') {
        return {
            type: 'Cubic',
            from: segment.to,
            control1: segment.control2,
            control2: segment.control1,
            to: segment.from,
        };
    }
    if (segment.type === 'Quadratic') {
        return {
            type: 'Quadratic',
            from: segment.to,
            control: segment.control,
            to: segment.from,
        };
    }
    return {type: 'Line', from: segment.to, to: segment.from};
}

function pathSegmentsFromDrawableSegments(segments: DrawablePathSegment[], center: Coord): PathSegment[] {
    const first = segments[0];
    if (!first) return [];
    return [
        {type: 'Line', to: subtract(first.from, center)},
        ...segments.map((segment): PathSegment => {
            if (segment.type === 'Cubic') {
                return {
                    type: 'Cubic',
                    control1: subtract(segment.control1, center),
                    control2: subtract(segment.control2, center),
                    to: subtract(segment.to, center),
                };
            }
            if (segment.type === 'Quadratic') {
                return {
                    type: 'Quadratic',
                    control: subtract(segment.control, center),
                    to: subtract(segment.to, center),
                };
            }
            return {type: 'Line', to: subtract(segment.to, center)};
        }),
    ];
}

function localBoundsForPolygon(polygon: Coord[], center: Coord): PieceBounds {
    const imageBounds = boundsForPolygon(polygon);
    return {
        left: imageBounds.left - center.x,
        top: imageBounds.top - center.y,
        width: imageBounds.width,
        height: imageBounds.height,
    };
}

function neighborsFromSharedEdges(
    sharedEdges: SharedEdge[],
    centers: Coord[],
    imageSize: {width: number; height: number},
    surface: JigsawSurface,
) {
    const neighbors = new Map<number, Array<{piece: number; offset: Coord; flip?: {x: boolean; y: boolean}}>>();
    for (let index = 0; index < centers.length; index++) neighbors.set(index, []);
    for (const edge of sharedEdges) {
        const flip = normalizedFlip(edge.flip);
        const offset =
            surface === 'torus'
                ? shortestWrappedDelta(centers[edge.a], centers[edge.b], imageSize)
                : flip.x || flip.y || edge.wrap
                  ? subtract(transformedEdgePoint(centers[edge.b], edge, imageSize), centers[edge.a])
                  : subtract(centers[edge.b], centers[edge.a]);
        neighbors.get(edge.a)?.push(neighborEntry(edge.b, offset, flip));
        neighbors.get(edge.b)?.push(neighborEntry(edge.a, reverseOffsetForFlip(offset, flip), flip));
    }
    return neighbors;
}

function reverseOffsetForFlip(offset: Coord, flip: {x: boolean; y: boolean}) {
    return multiply(
        {
            x: flip.x ? -offset.x : offset.x,
            y: flip.y ? -offset.y : offset.y,
        },
        -1,
    );
}

function transformedEdgePoint(point: Coord, edge: SharedEdge, imageSize: {width: number; height: number}) {
    const flip = normalizedFlip(edge.flip);
    return add(
        {
            x: flip.x ? imageSize.width - point.x : point.x,
            y: flip.y ? imageSize.height - point.y : point.y,
        },
        edge.wrap ?? {x: 0, y: 0},
    );
}

function neighborEntry(
    piece: number,
    offset: Coord,
    flip: {x: boolean; y: boolean},
): {piece: number; offset: Coord; flip?: {x: boolean; y: boolean}} {
    return flip.x || flip.y ? {piece, offset, flip} : {piece, offset};
}

function normalizedFlip(input: SharedEdge['flip']): {x: boolean; y: boolean} {
    return input ? {x: input.x === true, y: input.y === true} : {x: false, y: false};
}

function sharedEdgesForPolygons(polygons: Coord[][], grid: {cols: number; rows: number}) {
    const edges: SharedEdge[] = [];
    for (let a = 0; a < polygons.length; a++) {
        for (const b of nearbyGridIndexes(a, grid, 3)) {
            if (b <= a) continue;
            const edge = sharedEdgeForPolygons(a, polygons[a], b, polygons[b]);
            if (!edge) continue;
            edges.push(edge);
        }
    }
    return edges;
}

function sharedEdgesForAllPolygons(polygons: Coord[][]) {
    const edges: SharedEdge[] = [];
    const bounds = polygons.map(boundsForPolygon);
    for (let a = 0; a < polygons.length; a++) {
        for (let b = a + 1; b < polygons.length; b++) {
            if (!boundsMayTouch(bounds[a], bounds[b])) continue;
            const edge = sharedEdgeForPolygons(a, polygons[a], b, polygons[b]);
            if (!edge) continue;
            edges.push(edge);
        }
    }
    return edges;
}

function boundsMayTouch(
    a: {left: number; top: number; width: number; height: number},
    b: {left: number; top: number; width: number; height: number},
) {
    const epsilon = 1e-4;
    return (
        a.left <= b.left + b.width + epsilon &&
        a.left + a.width + epsilon >= b.left &&
        a.top <= b.top + b.height + epsilon &&
        a.top + a.height + epsilon >= b.top
    );
}

function sharedEdgesForPeriodicPolygons(
    polygons: Coord[][],
    imageSize: {width: number; height: number},
    grid: {cols: number; rows: number},
) {
    const edges: SharedEdge[] = [];
    const seen = new Set<string>();
    for (let a = 0; a < polygons.length; a++) {
        for (const copy of nearbyPeriodicSiteCopies(a, grid, imageSize, 3)) {
            const b = copy.index;
            if (a === b) continue;
            const key = periodicEdgeKey(a, b, copy.shift, imageSize);
            if (seen.has(key)) continue;
            const bPolygon = shiftPolygon(polygons[b], copy.shift);
            const edge = sharedEdgeForPolygons(a, polygons[a], b, bPolygon);
            if (!edge) continue;
            seen.add(key);
            edges.push({
                ...edge,
                bStart: subtract(edge.start, copy.shift),
                bEnd: subtract(edge.end, copy.shift),
                wrap: copy.shift.x === 0 && copy.shift.y === 0 ? undefined : copy.shift,
            });
        }
    }
    return edges;
}

function sharedEdgesForVerticalPeriodicPolygons(
    polygons: Coord[][],
    imageSize: {width: number; height: number},
    grid: {cols: number; rows: number},
) {
    const edges: SharedEdge[] = [];
    const seen = new Set<string>();
    for (let a = 0; a < polygons.length; a++) {
        for (const copy of nearbyVerticalPeriodicSiteCopies(a, grid, imageSize, 3)) {
            const b = copy.index;
            if (copy.shift.y === 0) continue;
            const key = periodicEdgeKey(a, b, copy.shift, imageSize);
            if (seen.has(key)) continue;
            const bPolygon = shiftPolygon(polygons[b], copy.shift);
            const edge = sharedEdgeForPolygons(a, polygons[a], b, bPolygon);
            if (!edge) continue;
            if (!edgeIsOnVerticalPeriodBoundary(edge, imageSize.height)) continue;
            seen.add(key);
            edges.push({
                ...edge,
                bStart: subtract(edge.start, copy.shift),
                bEnd: subtract(edge.end, copy.shift),
                wrap: copy.shift.y === 0 ? undefined : copy.shift,
            });
        }
    }
    return edges;
}

function edgeIsOnVerticalPeriodBoundary(edge: SharedEdge, height: number) {
    return (
        (Math.abs(edge.start.y) <= 1e-4 && Math.abs(edge.end.y) <= 1e-4) ||
        (Math.abs(edge.start.y - height) <= 1e-4 && Math.abs(edge.end.y - height) <= 1e-4)
    );
}

function periodicEdgeKey(a: number, b: number, shift: Coord, imageSize: {width: number; height: number}) {
    const shiftX = Math.round(shift.x / imageSize.width);
    const shiftY = Math.round(shift.y / imageSize.height);
    if (a < b) return `${a}:${b}:${shiftX}:${shiftY}`;
    return `${b}:${a}:${-shiftX}:${-shiftY}`;
}

function sharedEdgeForPolygons(
    a: number,
    aPolygon: Coord[],
    b: number,
    bPolygon: Coord[],
): SharedEdge | null {
    for (let i = 0; i < aPolygon.length; i++) {
        const a1 = aPolygon[i];
        const a2 = aPolygon[(i + 1) % aPolygon.length];
        for (let j = 0; j < bPolygon.length; j++) {
            const b1 = bPolygon[j];
            const b2 = bPolygon[(j + 1) % bPolygon.length];
            const overlap = segmentOverlap(a1, a2, b1, b2);
            if (overlap && distance(overlap.start, overlap.end) > 1e-4) {
                return {a, b, start: overlap.start, end: overlap.end};
            }
        }
    }
    return null;
}

function nearbyGridIndexes(index: number, grid: {cols: number; rows: number}, radius: number) {
    const row = Math.floor(index / grid.cols);
    const col = index % grid.cols;
    const result: number[] = [];
    for (
        let nextRow = Math.max(0, row - radius);
        nextRow <= Math.min(grid.rows - 1, row + radius);
        nextRow++
    ) {
        for (
            let nextCol = Math.max(0, col - radius);
            nextCol <= Math.min(grid.cols - 1, col + radius);
            nextCol++
        ) {
            const next = nextRow * grid.cols + nextCol;
            if (next !== index) result.push(next);
        }
    }
    return result;
}

function nearbyPeriodicSiteCopies(
    index: number,
    grid: {cols: number; rows: number},
    imageSize: {width: number; height: number},
    radius: number,
) {
    const row = Math.floor(index / grid.cols);
    const col = index % grid.cols;
    const result: Array<{index: number; shift: Coord}> = [];
    const seen = new Set<string>();

    for (let nextRow = row - radius; nextRow <= row + radius; nextRow++) {
        for (let nextCol = col - radius; nextCol <= col + radius; nextCol++) {
            const wrappedRow = modulo(nextRow, grid.rows);
            const wrappedCol = modulo(nextCol, grid.cols);
            const shiftRows = Math.floor(nextRow / grid.rows);
            const shiftCols = Math.floor(nextCol / grid.cols);
            const next = wrappedRow * grid.cols + wrappedCol;
            const key = `${next}:${shiftCols}:${shiftRows}`;
            if (seen.has(key)) continue;
            seen.add(key);
            result.push({
                index: next,
                shift: {x: shiftCols * imageSize.width, y: shiftRows * imageSize.height},
            });
        }
    }

    return result;
}

function nearbyVerticalPeriodicSiteCopies(
    index: number,
    grid: {cols: number; rows: number},
    imageSize: {width: number; height: number},
    radius: number,
) {
    const row = Math.floor(index / grid.cols);
    const col = index % grid.cols;
    const result: Array<{index: number; shift: Coord}> = [];
    const seen = new Set<string>();

    for (let nextRow = row - radius; nextRow <= row + radius; nextRow++) {
        for (
            let nextCol = Math.max(0, col - radius);
            nextCol <= Math.min(grid.cols - 1, col + radius);
            nextCol++
        ) {
            const wrappedRow = modulo(nextRow, grid.rows);
            const shiftRows = Math.floor(nextRow / grid.rows);
            const next = wrappedRow * grid.cols + nextCol;
            const key = `${next}:0:${shiftRows}`;
            if (seen.has(key)) continue;
            seen.add(key);
            result.push({
                index: next,
                shift: {x: 0, y: shiftRows * imageSize.height},
            });
        }
    }

    return result;
}

function polygonsShareEdge(a: Coord[], b: Coord[]) {
    for (let i = 0; i < a.length; i++) {
        const a1 = a[i];
        const a2 = a[(i + 1) % a.length];
        for (let j = 0; j < b.length; j++) {
            const b1 = b[j];
            const b2 = b[(j + 1) % b.length];
            if (segmentOverlapLength(a1, a2, b1, b2) > 1e-4) return true;
        }
    }
    return false;
}

function segmentOverlap(
    a1: Coord,
    a2: Coord,
    b1: Coord,
    b2: Coord,
): {start: Coord; end: Coord} | null {
    const ax = a2.x - a1.x;
    const ay = a2.y - a1.y;
    const bx = b2.x - b1.x;
    const by = b2.y - b1.y;
    const aLength = Math.hypot(ax, ay);
    const bLength = Math.hypot(bx, by);
    if (aLength <= 1e-8 || bLength <= 1e-8) return null;
    const crossDirections = Math.abs(ax * by - ay * bx);
    if (crossDirections > 1e-5 * aLength * bLength) return null;
    const crossOffset = Math.abs(ax * (b1.y - a1.y) - ay * (b1.x - a1.x));
    if (crossOffset > 1e-5 * aLength) return null;

    const axis = Math.abs(ax) >= Math.abs(ay) ? 'x' : 'y';
    const aMin = Math.min(a1[axis], a2[axis]);
    const aMax = Math.max(a1[axis], a2[axis]);
    const bMin = Math.min(b1[axis], b2[axis]);
    const bMax = Math.max(b1[axis], b2[axis]);
    const overlapStart = Math.max(aMin, bMin);
    const overlapEnd = Math.min(aMax, bMax);
    if (overlapEnd - overlapStart <= 1e-5) return null;

    return {
        start: pointOnSegmentAtAxis(a1, a2, axis, overlapStart),
        end: pointOnSegmentAtAxis(a1, a2, axis, overlapEnd),
    };
}

function segmentOverlapLength(a1: Coord, a2: Coord, b1: Coord, b2: Coord) {
    const overlap = segmentOverlap(a1, a2, b1, b2);
    return overlap ? distance(overlap.start, overlap.end) : 0;
}

function pointOnSegmentAtAxis(a: Coord, b: Coord, axis: 'x' | 'y', value: number): Coord {
    const denominator = b[axis] - a[axis];
    const t = Math.abs(denominator) < 1e-12 ? 0 : (value - a[axis]) / denominator;
    return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
    };
}

function tabSpecsForSharedEdges(
    sharedEdges: SharedEdge[],
    imageSize: {width: number; height: number},
    grid: {cols: number; rows: number},
    random: RandomSource,
    pairedPieces?: Record<string, number>,
) {
    const cellSize = Math.min(imageSize.width / grid.cols, imageSize.height / grid.rows);
    const margin = cellSize / 10;
    const minRadius = margin * 0.7;
    const centers = sharedEdges.map((edge) => midpoint(edge.start, edge.end));
    const specs = new Map<string, TabSpec>();
    const edgeIndexes = new Map<string, number>();
    const visited = new Set<string>();

    for (let index = 0; index < sharedEdges.length; index++) {
        const edge = sharedEdges[index];
        edgeIndexes.set(edgeKey(edge.a, edge.b), index);
    }

    const radiusForEdge = (index: number) => {
        const edge = sharedEdges[index];
        const edgeLength = distance(edge.start, edge.end);
        let radius = edgeLength * 0.48;
        for (let other = 0; other < centers.length; other++) {
            if (other === index) continue;
            radius = Math.min(radius, (distance(centers[index], centers[other]) - margin) / 2);
        }
        return radius;
    };

    for (let index = 0; index < sharedEdges.length; index++) {
        const edge = sharedEdges[index];
        const key = edgeKey(edge.a, edge.b);
        if (visited.has(key)) continue;

        const pairedIndex = pairedEdgeIndex(edge, pairedPieces, edgeIndexes);
        const pairedEdge = pairedIndex === null ? null : sharedEdges[pairedIndex];
        const pairedKey = pairedEdge ? edgeKey(pairedEdge.a, pairedEdge.b) : null;
        let radius = radiusForEdge(index);
        if (pairedIndex !== null && pairedIndex !== index) {
            radius = Math.min(radius, radiusForEdge(pairedIndex));
        }
        if (radius < minRadius) {
            visited.add(key);
            if (pairedKey) visited.add(pairedKey);
            continue;
        }
        const rootOutwardPiece = random() < 0.5 ? edge.a : edge.b;
        specs.set(key, {
            edge,
            center: centers[index],
            radius,
            outwardPiece: rootOutwardPiece,
        });
        visited.add(key);
        if (pairedIndex !== null && pairedEdge && pairedKey && pairedKey !== key) {
            const pairedOutward = pairedPieceIndex(pairedPieces, rootOutwardPiece);
            specs.set(pairedKey, {
                edge: pairedEdge,
                center: centers[pairedIndex],
                radius,
                outwardPiece: pairedOutward ?? (rootOutwardPiece === edge.a ? pairedEdge.a : pairedEdge.b),
            });
            visited.add(pairedKey);
        }
    }
    return specs;
}

function pairedEdgeIndex(
    edge: SharedEdge,
    pairedPieces: Record<string, number> | undefined,
    edgeIndexes: Map<string, number>,
) {
    const pairedA = pairedPieceIndex(pairedPieces, edge.a);
    const pairedB = pairedPieceIndex(pairedPieces, edge.b);
    if (pairedA === null || pairedB === null) return null;
    return edgeIndexes.get(edgeKey(pairedA, pairedB)) ?? null;
}

function pairedPieceIndex(pairedPieces: Record<string, number> | undefined, piece: number) {
    const paired = pairedPieces?.[String(piece)];
    return typeof paired === 'number' && Number.isInteger(paired) ? paired : null;
}

function randomSource(seed: string | number | undefined): RandomSource {
    if (seed === undefined) return Math.random;
    let state = hashSeed(String(seed));
    return () => {
        state |= 0;
        state = (state + 0x6d2b79f5) | 0;
        let value = Math.imul(state ^ (state >>> 15), 1 | state);
        value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

function hashSeed(seed: string) {
    let hash = 2166136261;
    for (let index = 0; index < seed.length; index++) {
        hash ^= seed.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

function tabbedPolygonToMask(
    polygon: Coord[],
    center: Coord,
    piece: number,
    tabSpecs: Map<string, TabSpec>,
): PathSegment[] {
    if (!polygon.length) return [];
    const mask: PathSegment[] = [{type: 'Line', to: subtract(polygon[0], center)}];
    const clockwise = signedPolygonArea(polygon) >= 0;

    for (let index = 0; index < polygon.length; index++) {
        const from = polygon[index];
        const to = polygon[(index + 1) % polygon.length];
        const tab = tabSpecForEdge(piece, from, to, tabSpecs);
        if (!tab) {
            mask.push({type: 'Line', to: subtract(to, center)});
            continue;
        }
        const tangent = normalize(subtract(to, from));
        const normal = outwardNormal(tangent, clockwise);
        const bulge = tab.outwardPiece === piece ? normal : multiply(normal, -1);
        const tabCenter = midpoint(from, to);
        const tabStart = add(tabCenter, multiply(tangent, -tab.radius));
        const tabEnd = add(tabCenter, multiply(tangent, tab.radius));
        const orientedStart =
            distance(from, tabStart) <= distance(from, tabEnd) ? tabStart : tabEnd;
        const orientedEnd = orientedStart === tabStart ? tabEnd : tabStart;
        const orientedTangent = normalize(subtract(orientedEnd, orientedStart));
        const neckDepth = Math.max(tab.radius * 0.2, distance(from, tabStart) / 3);
        const shoulderDepth = tab.radius * 0.1;
        const tabDepth = tab.radius * 0.82;
        const neckOffset = tab.radius * 0.58;
        const shoulderOffset = tab.radius * 0.34;
        const tabHandle = tab.radius * 0.22;
        const bulgeSize = tabHandle * 1.5;
        const bulgeOffset = tab.radius * 0.4;

        const leftNeck = add(
            tabCenter,
            add(multiply(orientedTangent, -neckOffset), multiply(bulge, -neckDepth)),
        );
        const leftShoulder = add(
            tabCenter,
            add(multiply(orientedTangent, -shoulderOffset), multiply(bulge, shoulderDepth)),
        );
        const apex = add(tabCenter, multiply(bulge, tabDepth));
        const rightShoulder = add(
            tabCenter,
            add(multiply(orientedTangent, shoulderOffset), multiply(bulge, shoulderDepth)),
        );
        const rightNeck = add(
            tabCenter,
            add(multiply(orientedTangent, neckOffset), multiply(bulge, -neckDepth)),
        );
        const leftDipHandle = Math.max(tab.radius * 0.2, distance(from, leftNeck) * 0.38);
        const rightDipHandle = Math.max(tab.radius * 0.2, distance(rightNeck, to) * 0.38);

        mask.push({
            type: 'Cubic',
            control1: subtract(add(from, multiply(orientedTangent, leftDipHandle)), center),
            control2: subtract(add(leftNeck, multiply(orientedTangent, -leftDipHandle)), center),
            to: subtract(leftNeck, center),
        });
        mask.push({
            type: 'Cubic',
            control1: subtract(add(leftNeck, multiply(orientedTangent, tabHandle)), center),
            control2: subtract(
                add(
                    add(leftShoulder, multiply(orientedTangent, bulgeSize)),
                    multiply(bulge, -bulgeOffset),
                ),
                center,
            ),
            to: subtract(leftShoulder, center),
        });
        mask.push({
            type: 'Cubic',
            control1: subtract(
                add(
                    add(leftShoulder, multiply(orientedTangent, -bulgeSize)),
                    multiply(bulge, bulgeOffset),
                ),
                center,
            ),
            control2: subtract(add(apex, multiply(orientedTangent, -bulgeSize)), center),
            to: subtract(apex, center),
        });
        mask.push({
            type: 'Cubic',
            control1: subtract(add(apex, multiply(orientedTangent, bulgeSize)), center),
            control2: subtract(
                add(
                    add(rightShoulder, multiply(orientedTangent, bulgeSize)),
                    multiply(bulge, bulgeOffset),
                ),
                center,
            ),
            to: subtract(rightShoulder, center),
        });
        mask.push({
            type: 'Cubic',
            control1: subtract(
                add(
                    add(rightShoulder, multiply(orientedTangent, -bulgeSize)),
                    multiply(bulge, -bulgeOffset),
                ),
                center,
            ),
            control2: subtract(add(rightNeck, multiply(orientedTangent, -tabHandle)), center),
            to: subtract(rightNeck, center),
        });
        mask.push({
            type: 'Cubic',
            control1: subtract(add(rightNeck, multiply(orientedTangent, rightDipHandle)), center),
            control2: subtract(add(to, multiply(orientedTangent, -rightDipHandle)), center),
            to: subtract(to, center),
        });
    }
    return mask;
}

function tabSpecForEdge(piece: number, from: Coord, to: Coord, tabSpecs: Map<string, TabSpec>) {
    for (const tab of tabSpecs.values()) {
        if (piece !== tab.edge.a && piece !== tab.edge.b) continue;
        const edge = edgeEndpointsForPiece(tab.edge, piece);
        if (pointsMatchUnordered(from, to, edge.start, edge.end)) return tab;
    }
    return null;
}

function edgeEndpointsForPiece(edge: SharedEdge, piece: number) {
    if (piece === edge.b) {
        return {
            start: edge.bStart ?? edge.start,
            end: edge.bEnd ?? edge.end,
        };
    }
    return {start: edge.start, end: edge.end};
}

function pointsMatchUnordered(a1: Coord, a2: Coord, b1: Coord, b2: Coord) {
    return (
        (distance(a1, b1) <= 1e-4 && distance(a2, b2) <= 1e-4) ||
        (distance(a1, b2) <= 1e-4 && distance(a2, b1) <= 1e-4)
    );
}

function boundsForMask(mask: PathSegment[]) {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    const visit = (point: Coord) => {
        left = Math.min(left, point.x);
        right = Math.max(right, point.x);
        top = Math.min(top, point.y);
        bottom = Math.max(bottom, point.y);
    };
    for (const segment of mask) {
        visit(segment.to);
        if (segment.type === 'Quadratic') visit(segment.control);
        if (segment.type === 'Cubic') {
            visit(segment.control1);
            visit(segment.control2);
        }
    }
    if (
        !Number.isFinite(left) ||
        !Number.isFinite(right) ||
        !Number.isFinite(top) ||
        !Number.isFinite(bottom)
    ) {
        return {left: -0.5, top: -0.5, width: 1, height: 1};
    }
    return {left, top, width: Math.max(1e-6, right - left), height: Math.max(1e-6, bottom - top)};
}

function edgeKey(a: number, b: number) {
    return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function signedPolygonArea(points: Coord[]) {
    let area = 0;
    for (let index = 0; index < points.length; index++) {
        const current = points[index];
        const next = points[(index + 1) % points.length];
        area += current.x * next.y - next.x * current.y;
    }
    return area / 2;
}

function outwardNormal(tangent: Coord, clockwise: boolean) {
    return clockwise ? {x: tangent.y, y: -tangent.x} : {x: -tangent.y, y: tangent.x};
}

function normalize(vector: Coord) {
    const length = Math.hypot(vector.x, vector.y);
    return length <= 1e-8 ? {x: 0, y: 0} : {x: vector.x / length, y: vector.y / length};
}

function add(a: Coord, b: Coord): Coord {
    return {x: a.x + b.x, y: a.y + b.y};
}

function multiply(point: Coord, scale: number): Coord {
    return {x: point.x * scale, y: point.y * scale};
}

function midpoint(a: Coord, b: Coord): Coord {
    return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
}

function shiftPolygon(polygon: Coord[], shift: Coord) {
    if (shift.x === 0 && shift.y === 0) return polygon;
    return polygon.map((point) => add(point, shift));
}

function neighborIndexes({
    row,
    col,
    cols,
    rows,
}: {
    row: number;
    col: number;
    cols: number;
    rows: number;
}) {
    return [
        {row: row - 1, col},
        {row, col: col + 1},
        {row: row + 1, col},
        {row, col: col - 1},
    ].filter((point) => point.row >= 0 && point.row < rows && point.col >= 0 && point.col < cols);
}

function subtract(a: Coord, b: Coord): Coord {
    return {x: a.x - b.x, y: a.y - b.y};
}

function shortestWrappedDelta(from: Coord, to: Coord, imageSize: {width: number; height: number}) {
    return {
        x: shortestWrappedAxisDelta(to.x - from.x, imageSize.width),
        y: shortestWrappedAxisDelta(to.y - from.y, imageSize.height),
    };
}

function shortestWrappedAxisDelta(delta: number, size: number) {
    if (!Number.isFinite(size) || size <= 0) return delta;
    let wrapped = delta;
    if (wrapped > size / 2) wrapped -= size;
    if (wrapped < -size / 2) wrapped += size;
    return wrapped;
}

function distanceSquared(a: Coord, b: Coord) {
    return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

function distance(a: Coord, b: Coord) {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

function clamp(value: number, min: number, max: number) {
    return Math.max(min, Math.min(max, value));
}

function modulo(value: number, size: number) {
    return ((value % size) + size) % size;
}

export function isJigsawSurface(input: unknown): input is JigsawSurface {
    return input === 'plane' || input === 'torus' || input === 'mobius';
}

export function isJigsawMobiusOrientation(input: unknown): input is JigsawMobiusOrientation {
    return input === 'vertical' || input === 'horizontal';
}

function isImageSize(input: unknown): input is JigsawBoard['imageSize'] {
    return (
        isRecord(input) &&
        typeof input.width === 'number' &&
        Number.isFinite(input.width) &&
        input.width > 0 &&
        typeof input.height === 'number' &&
        Number.isFinite(input.height) &&
        input.height > 0
    );
}

function isGrid(input: unknown): input is JigsawGrid {
    return (
        isRecord(input) &&
        typeof input.cols === 'number' &&
        Number.isInteger(input.cols) &&
        input.cols > 0 &&
        typeof input.rows === 'number' &&
        Number.isInteger(input.rows) &&
        input.rows > 0
    );
}

function isPieceCount(input: unknown): input is JigsawPieceCount {
    return (
        input === 9 ||
        input === 12 ||
        input === 30 ||
        input === 60 ||
        input === 120 ||
        input === 600 ||
        input === 1000
    );
}

export function isJigsawPieceCount(input: unknown): input is JigsawPieceCount {
    return isPieceCount(input);
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
