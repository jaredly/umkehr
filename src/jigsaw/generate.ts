import {
    JIGSAW_IMAGE_SIZE,
    type Coord,
    type JigsawBoard,
    type JigsawLegacyBoardOptions,
    type JigsawBoardOptions,
    type JigsawGrid,
    type JigsawPieceCount,
    type JigsawMobiusOrientation,
    type JigsawMonotileBoardOptions,
    type JigsawPiece,
    type JigsawSurface,
    type JigsawVoronoiBoardOptions,
    type JigsawVoronoiFundamentalShape,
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

type VoronoiSourceCell = {
    center: Coord;
    polygon: Coord[];
    row: number;
    col: number;
};

type ResolvedRectangularJigsawBoardOptions = {
    grid: JigsawGrid;
    tabs: boolean;
    seed: string | number;
    imageSize: {width: number; height: number};
    margin: {width: number; color: string};
    surface: JigsawSurface;
    mobiusOrientation?: JigsawMobiusOrientation;
};

type ResolvedJigsawBoardOptions =
    | {type: 'rectangular'; options: ResolvedRectangularJigsawBoardOptions}
    | {type: 'generated'; options: JigsawBoardOptions};

const DEFAULT_JIGSAW_PIECE_COUNT: JigsawPieceCount = 12;
const DEFAULT_MARGIN = {width: 0, color: '#000000'} as const;
const DEFAULT_SEED = 'jigsaw';

export {JIGSAW_IMAGE_SIZE} from './types.js';

export function generateJigsawBoard(options?: JigsawBoardOptions | JigsawLegacyBoardOptions): JigsawBoard;
export function generateJigsawBoard(
    pieceCount: JigsawPieceCount,
    options?: JigsawLegacyBoardOptions,
): JigsawBoard;
export function generateJigsawBoard(
    input: JigsawBoardOptions | JigsawLegacyBoardOptions | JigsawPieceCount = DEFAULT_JIGSAW_PIECE_COUNT,
    options: JigsawLegacyBoardOptions = {},
): JigsawBoard {
    const resolved = resolveJigsawBoardOptions(input, options);
    if (resolved.type === 'rectangular') return generateRectangularJigsawBoard(resolved.options);
    return generateResolvedJigsawBoard(resolved.options);
}

function generateResolvedJigsawBoard(options: JigsawBoardOptions): JigsawBoard {
    return options.type === 'monotile' ? generateMonotileJigsawBoard(options) : generateVoronoiJigsawBoard(options);
}

export function isJigsawPieceCount(input: unknown): input is JigsawPieceCount {
    return input === 9 || input === 12 || input === 30 || input === 60 || input === 120 || input === 600 || input === 1000;
}

export function gridForPieceCount(pieceCount: JigsawPieceCount): JigsawGrid {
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

function resolveJigsawBoardOptions(
    input: JigsawBoardOptions | JigsawLegacyBoardOptions | JigsawPieceCount,
    options: JigsawLegacyBoardOptions,
): ResolvedJigsawBoardOptions {
    if (typeof input === 'number') return resolveLegacyJigsawBoardOptions(input, options);
    if (isCompleteMonotileOptions(input)) return {type: 'generated', options: normalizedMonotileOptions(input)};
    if (isCompleteVoronoiOptions(input)) return {type: 'generated', options: normalizedVoronoiOptions(input)};
    return resolveLegacyJigsawBoardOptions(undefined, input);
}

function resolveLegacyJigsawBoardOptions(
    inputPieceCount: number | undefined,
    input: JigsawLegacyBoardOptions,
): ResolvedJigsawBoardOptions {
    const pieceCount = positiveInteger(inputPieceCount ?? input.pieceCount) ?? DEFAULT_JIGSAW_PIECE_COUNT;
    const grid = isGrid(input.grid)
        ? input.grid
        : isJigsawPieceCount(pieceCount)
          ? gridForPieceCount(pieceCount)
          : squareishGrid(pieceCount);
    const imageSize = normalizedGenerationImageSize(input.imageSize);
    const common = {
        imageSize,
        grid,
        shapesAcross: normalizedShapesAcross(input.shapesAcross ?? legacyShapesAcross(pieceCount, grid, input.type)),
        tabs: input.tabs === true,
        seed: normalizedSeed(input.seed),
        margin: normalizedInputMargin(input.margin),
    };
    const requestedSurface = input.surface === 'torus' || input.surface === 'mobius' ? input.surface : 'plane';
    if (input.type === 'hat') {
        if (requestedSurface !== 'plane') throw new Error('Hat monotile jigsaw boards only support the plane surface.');
        return {
            type: 'generated',
            options: {
                type: 'monotile',
                imageSize: common.imageSize,
                shapesAcross: normalizedShapesAcross(input.shapesAcross ?? 4),
                monotileOrigin: isCoord(input.monotileOrigin) ? input.monotileOrigin : {x: 0.5, y: 0.5},
                clipToBoard: typeof input.clipToBoard === 'boolean' ? input.clipToBoard : false,
                tabs: common.tabs,
                seed: common.seed,
                margin: common.margin,
            },
        };
    }
    if (input.type === 'monotile') {
        return {
            type: 'generated',
            options: {
                type: 'monotile',
                imageSize: common.imageSize,
                shapesAcross: common.shapesAcross,
                monotileOrigin: isCoord(input.monotileOrigin) ? input.monotileOrigin : {x: 0.5, y: 0.5},
                clipToBoard: typeof input.clipToBoard === 'boolean' ? input.clipToBoard : true,
                tabs: common.tabs,
                seed: common.seed,
                margin: common.margin,
            },
        };
    }
    if (input.type === 'hex') {
        if (requestedSurface !== 'plane') throw new Error('Hex jigsaw boards only support the plane surface.');
        return {
            type: 'generated',
            options: voronoiOptionsFromLegacy({
                ...common,
                shapesAcross: normalizedShapesAcross(
                    input.shapesAcross ?? (imageSize.width / hexSideForPieceCount(imageSize, pieceCount)) * 0.9,
                ),
                fundamentalShape: 'hex',
                jitterRatio: 0,
                surface: 'plane',
                mobiusOrientation: null,
                dropAreaRatio: input.dropAreaRatio,
                suppressTabsBelowEdgeLengthRatio: input.suppressTabsBelowEdgeLengthRatio,
            }),
        };
    }
    if (input.type === 'voronoi') {
        const surface = requestedSurface;
        return {
            type: 'generated',
            options: voronoiOptionsFromLegacy({
                ...common,
                fundamentalShape: isJigsawVoronoiFundamentalShape(input.fundamentalShape)
                    ? input.fundamentalShape
                    : 'square',
                grid: common.grid,
                jitterRatio: finiteNumber(input.jitterRatio) ? input.jitterRatio : 0.18,
                surface,
                mobiusOrientation:
                    surface === 'mobius'
                        ? isJigsawMobiusOrientation(input.mobiusOrientation)
                            ? input.mobiusOrientation
                            : 'horizontal'
                        : null,
                dropAreaRatio: input.dropAreaRatio,
                suppressTabsBelowEdgeLengthRatio: input.suppressTabsBelowEdgeLengthRatio,
            }),
        };
    }
    return {
        type: 'rectangular',
        options: {
            grid: common.grid,
            imageSize: common.imageSize,
            tabs: common.tabs,
            seed: common.seed,
            margin: common.margin,
            surface: requestedSurface,
            ...(requestedSurface === 'mobius'
                ? {
                      mobiusOrientation: isJigsawMobiusOrientation(input.mobiusOrientation)
                          ? input.mobiusOrientation
                          : 'horizontal',
                  }
                : {}),
        },
    };
}

function normalizedMonotileOptions(input: JigsawMonotileBoardOptions): JigsawMonotileBoardOptions {
    return {
        type: 'monotile',
        imageSize: normalizedGenerationImageSize(input.imageSize),
        shapesAcross: normalizedShapesAcross(input.shapesAcross),
        monotileOrigin: isCoord(input.monotileOrigin) ? input.monotileOrigin : {x: 0.5, y: 0.5},
        clipToBoard: input.clipToBoard === true,
        tabs: input.tabs === true,
        seed: normalizedSeed(input.seed),
        margin: normalizedInputMargin(input.margin),
    };
}

function normalizedVoronoiOptions(input: JigsawVoronoiBoardOptions): JigsawVoronoiBoardOptions {
    return voronoiOptionsFromLegacy({
        imageSize: normalizedGenerationImageSize(input.imageSize),
        shapesAcross: normalizedShapesAcross(input.shapesAcross),
        tabs: input.tabs === true,
        seed: normalizedSeed(input.seed),
        margin: normalizedInputMargin(input.margin),
        fundamentalShape: isJigsawVoronoiFundamentalShape(input.fundamentalShape) ? input.fundamentalShape : 'square',
        ...(isGrid(input.grid) ? {grid: input.grid} : {}),
        jitterRatio: finiteNumber(input.jitterRatio) ? input.jitterRatio : 0,
        surface: input.surface === 'torus' || input.surface === 'mobius' ? input.surface : 'plane',
        mobiusOrientation:
            input.surface === 'mobius'
                ? isJigsawMobiusOrientation(input.mobiusOrientation)
                    ? input.mobiusOrientation
                    : 'horizontal'
                : null,
        dropAreaRatio: input.dropAreaRatio,
        suppressTabsBelowEdgeLengthRatio: input.suppressTabsBelowEdgeLengthRatio,
    });
}

function voronoiOptionsFromLegacy(input: {
    imageSize: {width: number; height: number};
    shapesAcross: number;
    tabs: boolean;
    seed: string | number;
    margin: {width: number; color: string};
    fundamentalShape: JigsawVoronoiFundamentalShape;
    grid?: JigsawGrid;
    jitterRatio: number;
    surface: JigsawSurface;
    mobiusOrientation: JigsawMobiusOrientation | null;
    dropAreaRatio?: number;
    suppressTabsBelowEdgeLengthRatio?: number;
}): JigsawVoronoiBoardOptions {
    const common = {
        type: 'voronoi' as const,
        imageSize: input.imageSize,
        shapesAcross: input.shapesAcross,
        tabs: input.tabs,
        seed: input.seed,
        margin: input.margin,
        fundamentalShape: input.fundamentalShape,
        ...(input.grid ? {grid: input.grid} : {}),
        jitterRatio: input.jitterRatio,
        dropAreaRatio: finiteNumber(input.dropAreaRatio) ? input.dropAreaRatio : 0,
        suppressTabsBelowEdgeLengthRatio: finiteNumber(input.suppressTabsBelowEdgeLengthRatio)
            ? input.suppressTabsBelowEdgeLengthRatio
            : 0.2,
    };
    if (input.surface === 'mobius') {
        return {
            ...common,
            surface: 'mobius',
            mobiusOrientation: input.mobiusOrientation ?? 'horizontal',
        };
    }
    return {
        ...common,
        surface: input.surface,
        mobiusOrientation: null,
    };
}

function generateRectangularJigsawBoard(options: ResolvedRectangularJigsawBoardOptions): JigsawBoard {
    const contentSize = normalizedGenerationImageSize(options.imageSize);
    const margin = normalizedMargin(options.margin, options.surface);
    const surfaceSize = imageSizeWithMargin(contentSize, margin, options.surface);
    const mobiusOrientation = options.surface === 'mobius' ? options.mobiusOrientation ?? 'horizontal' : undefined;
    const imageSize = sourceImageSizeForSurface(surfaceSize, options.surface, mobiusOrientation);
    const grid = rectangularGridForSurface(options.grid, options.surface, mobiusOrientation);
    const polygons = rectangularPolygons(grid, imageSize);
    const centers = rectangularCenters(grid, imageSize);
    const mobiusPairs =
        options.surface === 'mobius' && mobiusOrientation
            ? rectangularMobiusPairs(options.grid, mobiusOrientation)
            : undefined;
    const sharedEdges =
        options.surface === 'torus'
            ? sharedEdgesForPeriodicPolygonsAll(polygons, imageSize)
            : options.surface === 'mobius' && mobiusOrientation === 'horizontal'
              ? [
                    ...sharedEdgesForAllPolygons(polygons),
                    ...sharedEdgesForHorizontalPeriodicPolygonsAll(polygons, imageSize),
                ]
              : options.surface === 'mobius'
                ? [
                      ...sharedEdgesForAllPolygons(polygons),
                      ...sharedEdgesForVerticalPeriodicPolygonsAll(polygons, imageSize),
                  ]
                : sharedEdgesForAllPolygons(polygons);
    const neighbors = neighborsFromSharedEdges(sharedEdges, centers, imageSize, options.surface);
    const pieces = options.tabs
        ? mirrorMobiusPieces(
              piecesFromPolygons({
                  polygons,
                  centers,
                  neighbors,
                  sharedEdges,
                  grid,
                  imageSize,
                  tabs: true,
                  suppressTabsBelowLength: Math.min(imageSize.width / grid.cols, imageSize.height / grid.rows) * 0.08,
                  pairedPieces: mobiusPairs,
                  random: randomSource(options.seed),
              }),
              mobiusPairs,
              imageSize,
              surfaceSize,
          )
        : centers.map((center, index): JigsawPiece => {
              const width = imageSize.width / grid.cols;
              const height = imageSize.height / grid.rows;
              return {
                  center,
                  bounds: rectangleBounds(width, height),
                  mask: rectangleMask(width, height),
                  neighbors: neighbors.get(index) ?? [],
              };
          });

    return {
        imageSize,
        surfaceSize,
        pieceCount: pieces.length,
        grid,
        ...(margin.width > 0 ? {backgroundColor: margin.color} : {}),
        ...(options.surface !== 'plane' ? {surface: options.surface} : {}),
        ...(options.surface === 'mobius' && mobiusOrientation ? {mobiusOrientation} : {}),
        ...(mobiusPairs ? {mobiusPairs} : {}),
        pieces,
    };
}

function rectangularGridForSurface(
    grid: JigsawGrid,
    surface: JigsawSurface,
    mobiusOrientation: JigsawMobiusOrientation | undefined,
): JigsawGrid {
    if (surface !== 'mobius') return grid;
    return mobiusOrientation === 'horizontal'
        ? {cols: grid.cols * 2, rows: grid.rows}
        : {cols: grid.cols, rows: grid.rows * 2};
}

function rectangularPolygons(grid: JigsawGrid, imageSize: {width: number; height: number}) {
    const cellWidth = imageSize.width / grid.cols;
    const cellHeight = imageSize.height / grid.rows;
    const polygons: Coord[][] = [];
    for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
            const left = col * cellWidth;
            const top = row * cellHeight;
            polygons.push([
                {x: left, y: top},
                {x: left + cellWidth, y: top},
                {x: left + cellWidth, y: top + cellHeight},
                {x: left, y: top + cellHeight},
            ]);
        }
    }
    return polygons;
}

function rectangularCenters(grid: JigsawGrid, imageSize: {width: number; height: number}) {
    const cellWidth = imageSize.width / grid.cols;
    const cellHeight = imageSize.height / grid.rows;
    const centers: Coord[] = [];
    for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
            centers.push({x: col * cellWidth + cellWidth / 2, y: row * cellHeight + cellHeight / 2});
        }
    }
    return centers;
}

function rectangularMobiusPairs(grid: JigsawGrid, orientation: JigsawMobiusOrientation) {
    const pairs: Record<string, number> = {};
    if (orientation === 'horizontal') {
        const combinedCols = grid.cols * 2;
        for (let row = 0; row < grid.rows; row++) {
            for (let col = 0; col < grid.cols; col++) {
                const front = row * combinedCols + col;
                const back = (grid.rows - 1 - row) * combinedCols + col + grid.cols;
                pairs[String(front)] = back;
                pairs[String(back)] = front;
            }
        }
        return pairs;
    }
    for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
            const front = row * grid.cols + col;
            const back = (row + grid.rows) * grid.cols + (grid.cols - 1 - col);
            pairs[String(front)] = back;
            pairs[String(back)] = front;
        }
    }
    return pairs;
}

function generateMonotileJigsawBoard(options: JigsawMonotileBoardOptions): JigsawBoard {
    const contentSize = normalizedGenerationImageSize(options.imageSize);
    const margin = normalizedMargin(options.margin);
    const imageSize = imageSizeWithMargin(contentSize, margin, 'plane');
    const random = randomSource(options.seed);
    let polygons = buildHatPatch({
        imageSize,
        shapesAcross: normalizedShapesAcross(options.shapesAcross),
        origin: options.monotileOrigin,
        random,
    });
    if (options.clipToBoard) {
        polygons = polygons
            .map((polygon) => clipPolygonToRect(polygon, imageSize))
            .filter((polygon) => polygon.length >= 3 && Math.abs(signedPolygonArea(polygon)) > 1e-6);
    }
    const centers = polygons.map((polygon) => centerOfBounds(boundsForPolygon(polygon)));
    const sharedEdges = sharedEdgesForAllPolygons(polygons);
    const neighbors = neighborsFromSharedEdges(sharedEdges, centers, imageSize, 'plane');
    const grid = squareishGrid(polygons.length);
    const referenceLength = contentSize.width / normalizedShapesAcross(options.shapesAcross);
    const pieces = piecesFromPolygons({
        polygons,
        centers,
        neighbors,
        sharedEdges,
        grid,
        imageSize,
        tabs: options.tabs,
        suppressTabsBelowLength: referenceLength * 0.08,
        random,
    });

    return {
        imageSize,
        surfaceSize: {...imageSize},
        pieceCount: pieces.length,
        grid,
        backgroundColor: margin.color,
        pieces,
    };
}

function generateVoronoiJigsawBoard(options: JigsawVoronoiBoardOptions): JigsawBoard {
    const contentSize = normalizedGenerationImageSize(options.imageSize);
    const margin = normalizedMargin(options.margin, options.surface);
    const surfaceSize = imageSizeWithMargin(contentSize, margin, options.surface);
    const mobiusOrientation = options.surface === 'mobius' ? options.mobiusOrientation : undefined;
    if (options.surface === 'mobius' && mobiusOrientation === 'horizontal') {
        const edgeLength = fundamentalEdgeLength(options.fundamentalShape, contentSize.width, options.shapesAcross);
        return transposeHorizontalMobiusVoronoiBoard(
            generateVoronoiJigsawBoard(
                {
                    ...options,
                    mobiusOrientation: 'vertical',
                    imageSize: {width: surfaceSize.height, height: surfaceSize.width},
                    ...(options.grid ? {grid: {cols: options.grid.rows, rows: options.grid.cols}} : {}),
                    shapesAcross: surfaceSize.height / edgeLength,
                },
            ),
            surfaceSize,
        );
    }
    const imageSize = sourceImageSizeForSurface(surfaceSize, options.surface, mobiusOrientation);
    const random = randomSource(options.seed);
    const edgeLength = fundamentalEdgeLength(options.fundamentalShape, contentSize.width, options.shapesAcross);
    let sourceCells =
        options.grid && options.fundamentalShape === 'square'
            ? squareSourceCellsForGrid(surfaceSize, options.grid)
            : sourceCellsForFundamentalShape(options.fundamentalShape, surfaceSize, edgeLength, random);
    if (options.surface !== 'plane') {
        const surfaceRect = {left: 0, top: 0, right: surfaceSize.width, bottom: surfaceSize.height};
        sourceCells = sourceCells.filter((cell) => pointInRect(cell.center, surfaceRect));
    }
    let baseSites = sourceCells.map((cell) =>
        jitterSite(cell.center, edgeLength * options.jitterRatio, surfaceSize, options.surface, random),
    );
    const effectiveDropAreaRatio = scaledDropAreaRatio(options.dropAreaRatio, options.shapesAcross);
    const directPolygons =
        options.surface === 'plane' && options.jitterRatio === 0 && effectiveDropAreaRatio === 0
            ? sourceCells.map((cell) => cell.polygon)
            : null;

    if (!directPolygons && effectiveDropAreaRatio > 0) {
        const minArea = surfaceSize.width * surfaceSize.height * effectiveDropAreaRatio;
        for (let attempt = 0; attempt < 32; attempt++) {
            const polygons = baseVoronoiPolygons(baseSites, surfaceSize, options.surface);
            const drop = new Set<number>();
            polygons.forEach((polygon, index) => {
                if (Math.abs(signedPolygonArea(polygon)) < minArea) drop.add(index);
            });
            if (!drop.size || drop.size >= baseSites.length) break;
            sourceCells = sourceCells.filter((_cell, index) => !drop.has(index));
            baseSites = baseSites.filter((_site, index) => !drop.has(index));
        }
    }

    const concreteGrid = squareishGrid(options.surface === 'mobius' ? baseSites.length * 2 : baseSites.length);
    const polygons = directPolygons ?? baseVoronoiPolygons(baseSites, surfaceSize, options.surface);
    const geometry =
        options.surface === 'mobius'
            ? mobiusVoronoiGeometryAll(baseSites, surfaceSize, imageSize, mirrorOrderForSourceCells(sourceCells))
            : {
                  sites: baseSites,
                  polygons,
                  sharedEdges:
                      options.surface === 'torus'
                          ? sharedEdgesForPeriodicPolygonsAll(polygons, surfaceSize)
                          : sharedEdgesForAllPolygons(polygons),
                  mobiusPairs: undefined,
              };
    const sites = geometry.sites;
    const piecePolygons = geometry.polygons;
    const sharedEdges = geometry.sharedEdges;
    const centers = sites;
    const neighbors = neighborsFromSharedEdges(sharedEdges, centers, imageSize, options.surface);
    const mobiusPairs = geometry.mobiusPairs;
    const pieces = mirrorMobiusPieces(
        piecesFromPolygons({
            polygons: piecePolygons,
            centers,
            neighbors,
            sharedEdges,
            grid: concreteGrid,
            imageSize,
            tabs: options.tabs,
            suppressTabsBelowLength: edgeLength * options.suppressTabsBelowEdgeLengthRatio,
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
        ...(margin.width > 0 || options.fundamentalShape === 'hex' ? {backgroundColor: margin.color} : {}),
        ...(options.surface !== 'plane' ? {surface: options.surface} : {}),
        ...(options.surface === 'mobius' && mobiusOrientation ? {mobiusOrientation} : {}),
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

function squareishGrid(pieceCount: number): JigsawGrid {
    const cols = Math.max(1, Math.ceil(Math.sqrt((pieceCount * 4) / 3)));
    const rows = Math.max(1, Math.ceil(pieceCount / cols));
    return {cols, rows};
}

function normalizedGenerationImageSize(input: unknown): JigsawBoard['imageSize'] {
    return isImageSize(input) ? {width: input.width, height: input.height} : {...JIGSAW_IMAGE_SIZE};
}

export function surfaceForBoard(board: Pick<JigsawBoard, 'surface'>): JigsawSurface {
    return board.surface === 'torus' || board.surface === 'mobius' ? board.surface : 'plane';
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

function normalizedShapesAcross(input: unknown) {
    return typeof input === 'number' && Number.isFinite(input) ? clamp(input, 1, 80) : 4;
}

function scaledDropAreaRatio(dropAreaRatio: number, shapesAcross: number) {
    if (!Number.isFinite(dropAreaRatio) || dropAreaRatio <= 0) return 0;
    const normalized = normalizedShapesAcross(shapesAcross);
    return dropAreaRatio / (normalized * normalized);
}

function legacyShapesAcross(
    pieceCount: number,
    grid: JigsawGrid,
    type: JigsawLegacyBoardOptions['type'],
) {
    if (type === 'hat') return 4;
    if (type === 'hex') return JIGSAW_IMAGE_SIZE.width / hexSideForPieceCount(JIGSAW_IMAGE_SIZE, pieceCount);
    return grid.cols;
}

function normalizedMargin(
    margin: JigsawBoardOptions['margin'],
    surface: JigsawSurface = 'plane',
) {
    if (surface === 'torus') return {width: 0, color: margin.color};
    return {
        width: Number.isFinite(margin.width) ? Math.max(0, Math.round(margin.width)) : 0,
        color: normalizedColor(margin.color),
    };
}

function normalizedColor(input: string) {
    return /^#[0-9a-f]{6}$/i.test(input) ? input : '#000000';
}

function imageSizeWithMargin(
    imageSize: {width: number; height: number},
    margin: {width: number; color: string},
    surface: JigsawSurface,
) {
    if (margin.width <= 0 || surface === 'torus') return {...imageSize};
    if (surface === 'mobius') {
        return {width: imageSize.width, height: imageSize.height + margin.width * 2};
    }
    return {width: imageSize.width + margin.width * 2, height: imageSize.height + margin.width * 2};
}

function fundamentalEdgeLength(
    _shape: JigsawVoronoiFundamentalShape,
    imageWidth: number,
    shapesAcross: number,
) {
    return imageWidth / normalizedShapesAcross(shapesAcross);
}

function sourceCellsForFundamentalShape(
    shape: JigsawVoronoiFundamentalShape,
    size: {width: number; height: number},
    edgeLength: number,
    random: RandomSource,
): VoronoiSourceCell[] {
    switch (shape) {
        case 'hex':
            return hexSourceCells(size, edgeLength, random);
        case 'triangle':
            return triangleSourceCells(size, edgeLength);
        case 'square':
            return squareSourceCells(size, edgeLength);
    }
}

function mirrorOrderForSourceCells(sourceCells: VoronoiSourceCell[]) {
    const byRow = new Map<number, Array<{index: number; col: number}>>();
    sourceCells.forEach((cell, index) => {
        const row = byRow.get(cell.row) ?? [];
        row.push({index, col: cell.col});
        byRow.set(cell.row, row);
    });
    return [...byRow.entries()]
        .sort(([a], [b]) => a - b)
        .flatMap(([_row, row]) => row.sort((a, b) => b.col - a.col).map((entry) => entry.index));
}

function squareSourceCells(size: {width: number; height: number}, edgeLength: number): VoronoiSourceCell[] {
    const cols = Math.max(1, Math.ceil(size.width / edgeLength));
    const rows = Math.max(1, Math.ceil(size.height / edgeLength));
    const cells: VoronoiSourceCell[] = [];
    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
            const left = col * edgeLength;
            const top = row * edgeLength;
            const polygon = clipPolygonToRect(
                [
                    {x: left, y: top},
                    {x: left + edgeLength, y: top},
                    {x: left + edgeLength, y: top + edgeLength},
                    {x: left, y: top + edgeLength},
                ],
                size,
            );
            if (polygon.length >= 3 && Math.abs(signedPolygonArea(polygon)) > 1e-6) {
                cells.push({center: centerOfBounds(boundsForPolygon(polygon)), polygon, row, col});
            }
        }
    }
    return cells;
}

function squareSourceCellsForGrid(size: {width: number; height: number}, grid: JigsawGrid): VoronoiSourceCell[] {
    const cellWidth = size.width / grid.cols;
    const cellHeight = size.height / grid.rows;
    const cells: VoronoiSourceCell[] = [];
    for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
            const left = col * cellWidth;
            const top = row * cellHeight;
            const polygon = [
                {x: left, y: top},
                {x: left + cellWidth, y: top},
                {x: left + cellWidth, y: top + cellHeight},
                {x: left, y: top + cellHeight},
            ];
            cells.push({center: centerOfBounds(boundsForPolygon(polygon)), polygon, row, col});
        }
    }
    return cells;
}

function hexSourceCells(size: {width: number; height: number}, edgeLength: number, random: RandomSource): VoronoiSourceCell[] {
    return hexCellsForImage(size, edgeLength, {x: random(), y: random()}).flatMap((cell) => {
        if (Math.abs(signedPolygonArea(cell.polygon)) <= 1e-6) return [];
        return [{center: centerOfBounds(boundsForPolygon(cell.polygon)), polygon: cell.polygon, row: cell.row, col: cell.col}];
    });
}

function triangleSourceCells(size: {width: number; height: number}, edgeLength: number): VoronoiSourceCell[] {
    const height = (Math.sqrt(3) / 2) * edgeLength;
    const cells: VoronoiSourceCell[] = [];
    let index = 0;
    const minRow = -2;
    const maxRow = Math.ceil(size.height / height) + 2;
    const minCol = -2;
    const maxCol = Math.ceil(size.width / edgeLength) + 2;

    for (let row = minRow; row <= maxRow; row++) {
        const offsetX = modulo(row, 2) === 0 ? 0 : edgeLength / 2;
        for (let col = minCol; col <= maxCol; col++) {
            const x = col * edgeLength + offsetX;
            const y = row * height;
            const up = [
                {x, y},
                {x: x + edgeLength, y},
                {x: x + edgeLength / 2, y: y + height},
            ];
            const down = [
                {x: x + edgeLength, y},
                {x: x + edgeLength * 1.5, y: y + height},
                {x: x + edgeLength / 2, y: y + height},
            ];
            for (const polygon of [up, down]) {
                const clipped = clipPolygonToRect(polygon, size);
                if (clipped.length < 3 || Math.abs(signedPolygonArea(clipped)) <= 1e-6) continue;
                cells.push({
                    center: averagePoint(polygon),
                    polygon: clipped,
                    row,
                    col: index++,
                });
            }
        }
    }
    return cells;
}

function jitterSite(
    site: Coord,
    radius: number,
    size: {width: number; height: number},
    surface: JigsawSurface,
    random: RandomSource,
) {
    const angle = random() * Math.PI * 2;
    const distance = random() * radius;
    const jittered = {
        x: site.x + Math.cos(angle) * distance,
        y: site.y + Math.sin(angle) * distance,
    };
    if (surface === 'torus') return {x: modulo(jittered.x, size.width), y: modulo(jittered.y, size.height)};
    return {x: clamp(jittered.x, 0, size.width), y: clamp(jittered.y, 0, size.height)};
}

function baseVoronoiPolygons(
    sites: Coord[],
    size: {width: number; height: number},
    surface: JigsawSurface,
) {
    if (surface === 'torus') {
        return sites.map((site, index) => periodicVoronoiCellAll(site, index, sites, size));
    }
    return sites.map((site, index) =>
        voronoiCellAll(site, index, sites, {left: 0, top: 0, right: size.width, bottom: size.height}),
    );
}

function voronoiCellAll(
    site: Coord,
    siteIndex: number,
    sites: Coord[],
    rect: {left: number; top: number; right: number; bottom: number},
) {
    let polygon: Coord[] = [
        {x: rect.left, y: rect.top},
        {x: rect.right, y: rect.top},
        {x: rect.right, y: rect.bottom},
        {x: rect.left, y: rect.bottom},
    ];
    for (let index = 0; index < sites.length; index++) {
        if (index === siteIndex) continue;
        polygon = clipToCloserSite(polygon, site, sites[index]);
        if (polygon.length === 0) break;
    }
    return polygon;
}

function periodicVoronoiCellAll(
    site: Coord,
    siteIndex: number,
    sites: Coord[],
    size: {width: number; height: number},
) {
    let polygon: Coord[] = [
        {x: site.x - size.width / 2, y: site.y - size.height / 2},
        {x: site.x + size.width / 2, y: site.y - size.height / 2},
        {x: site.x + size.width / 2, y: site.y + size.height / 2},
        {x: site.x - size.width / 2, y: site.y + size.height / 2},
    ];
    for (let index = 0; index < sites.length; index++) {
        for (let row = -1; row <= 1; row++) {
            for (let col = -1; col <= 1; col++) {
                if (index === siteIndex && row === 0 && col === 0) continue;
                polygon = clipToCloserSite(polygon, site, {
                    x: sites[index].x + col * size.width,
                    y: sites[index].y + row * size.height,
                });
                if (polygon.length === 0) return polygon;
            }
        }
    }
    return polygon;
}

function mobiusVoronoiGeometryAll(
    baseSites: Coord[],
    surfaceSize: {width: number; height: number},
    imageSize: {width: number; height: number},
    mirrorOrder: number[] = baseSites.map((_site, index) => index),
): {sites: Coord[]; polygons: Coord[][]; sharedEdges: SharedEdge[]; mobiusPairs: Record<string, number>} {
    const coverBands = [-1, 0, 1, 2];
    const coverSites: Array<{site: Coord; source: number; band: number}> = [];
    for (const band of coverBands) {
        const mirrored = modulo(band, 2) === 1;
        for (let source = 0; source < baseSites.length; source++) {
            const site = baseSites[source];
            coverSites.push({
                source,
                band,
                site: {
                    x: mirrored ? imageSize.width - site.x : site.x,
                    y: site.y + band * surfaceSize.height,
                },
            });
        }
    }

    const coverRect = {
        left: 0,
        top: -surfaceSize.height,
        right: imageSize.width,
        bottom: surfaceSize.height * 3,
    };
    const coverPolygons = coverSites.map((site, index) =>
        voronoiCellAll(site.site, index, coverSites.map((entry) => entry.site), coverRect),
    );
    const band0Offset = coverBands.indexOf(0) * baseSites.length;
    const previousBandOffset = coverBands.indexOf(-1) * baseSites.length;
    const sites: Coord[] = [];
    const polygons: Coord[][] = [];
    const topBoundaryEdges: SharedEdge[] = [];
    const sourceToMirrorIndex = new Map<number, number>();

    for (let source = 0; source < baseSites.length; source++) {
        const coverIndex = band0Offset + source;
        sites.push(coverSites[coverIndex].site);
        polygons.push(coverPolygons[coverIndex]);
    }

    for (const source of mirrorOrder) {
        const coverIndex = band0Offset + source;
        sourceToMirrorIndex.set(source, sites.length);
        sites.push(mirrorMobiusPoint(coverSites[coverIndex].site, imageSize, surfaceSize));
        polygons.push(mirrorMobiusPolygon(coverPolygons[coverIndex], imageSize, surfaceSize));
    }

    for (let source = 0; source < baseSites.length; source++) {
        const coverIndex = band0Offset + source;
        for (let previous = 0; previous < baseSites.length; previous++) {
            const previousCoverIndex = previousBandOffset + previous;
            const mirroredPrevious = sourceToMirrorIndex.get(previous);
            if (mirroredPrevious === undefined) continue;
            const edge = sharedEdgeForPolygons(
                source,
                coverPolygons[coverIndex],
                mirroredPrevious,
                coverPolygons[previousCoverIndex],
            );
            if (edge) topBoundaryEdges.push(edge);
        }
    }

    const sharedEdges = [
        ...sharedEdgesForAllPolygons(polygons),
        ...topBoundaryEdges,
        ...sharedEdgesForVerticalPeriodicPolygonsAll(polygons, imageSize),
    ];

    return {
        sites,
        polygons,
        sharedEdges,
        mobiusPairs: mobiusPairsForMirrorOrder(mirrorOrder),
    };
}

function mobiusPairsForMirrorOrder(mirrorOrder: number[]) {
    const pairs: Record<string, number> = {};
    for (let index = 0; index < mirrorOrder.length; index++) {
        const source = mirrorOrder[index];
        const mirrored = mirrorOrder.length + index;
        pairs[String(source)] = mirrored;
        pairs[String(mirrored)] = source;
    }
    return pairs;
}

function sharedEdgesForPeriodicPolygonsAll(
    polygons: Coord[][],
    imageSize: {width: number; height: number},
) {
    const edges: SharedEdge[] = [];
    const seen = new Set<string>();
    for (let a = 0; a < polygons.length; a++) {
        for (let b = 0; b < polygons.length; b++) {
            if (a === b) continue;
            for (let row = -1; row <= 1; row++) {
                for (let col = -1; col <= 1; col++) {
                    const shift = {x: col * imageSize.width, y: row * imageSize.height};
                    const key = periodicEdgeKey(a, b, shift, imageSize);
                    if (seen.has(key)) continue;
                    const edge = sharedEdgeForPolygons(a, polygons[a], b, shiftPolygon(polygons[b], shift));
                    if (!edge) continue;
                    seen.add(key);
                    edges.push({
                        ...edge,
                        bStart: subtract(edge.start, shift),
                        bEnd: subtract(edge.end, shift),
                        wrap: shift.x === 0 && shift.y === 0 ? undefined : shift,
                    });
                }
            }
        }
    }
    return edges;
}

function sharedEdgesForVerticalPeriodicPolygonsAll(
    polygons: Coord[][],
    imageSize: {width: number; height: number},
) {
    const edges: SharedEdge[] = [];
    const seen = new Set<string>();
    for (let a = 0; a < polygons.length; a++) {
        for (let b = 0; b < polygons.length; b++) {
            if (a === b) continue;
            for (const shift of [
                {x: 0, y: -imageSize.height},
                {x: 0, y: imageSize.height},
            ]) {
                const key = periodicEdgeKey(a, b, shift, imageSize);
                if (seen.has(key)) continue;
                const edge = sharedEdgeForPolygons(a, polygons[a], b, shiftPolygon(polygons[b], shift));
                if (!edge || !edgeIsOnVerticalPeriodBoundary(edge, imageSize.height)) continue;
                seen.add(key);
                edges.push({
                    ...edge,
                    bStart: subtract(edge.start, shift),
                    bEnd: subtract(edge.end, shift),
                    wrap: shift,
                });
            }
        }
    }
    return edges;
}

function sharedEdgesForHorizontalPeriodicPolygonsAll(
    polygons: Coord[][],
    imageSize: {width: number; height: number},
) {
    const edges: SharedEdge[] = [];
    const seen = new Set<string>();
    for (let a = 0; a < polygons.length; a++) {
        for (let b = 0; b < polygons.length; b++) {
            if (a === b) continue;
            for (const shift of [
                {x: -imageSize.width, y: 0},
                {x: imageSize.width, y: 0},
            ]) {
                const key = periodicEdgeKey(a, b, shift, imageSize);
                if (seen.has(key)) continue;
                const edge = sharedEdgeForPolygons(a, polygons[a], b, shiftPolygon(polygons[b], shift));
                if (!edge || !edgeIsOnHorizontalPeriodBoundary(edge, imageSize.width)) continue;
                seen.add(key);
                edges.push({
                    ...edge,
                    bStart: subtract(edge.start, shift),
                    bEnd: subtract(edge.end, shift),
                    wrap: shift,
                });
            }
        }
    }
    return edges;
}

function clipPolygonToRect(polygon: Coord[], size: {width: number; height: number}) {
    return clipRight(
        clipBottom(clipLeft(clipTop(polygon, 0), 0), size.height),
        size.width,
    );
}

function clipTop(polygon: Coord[], top: number) {
    return clipToBoundary(polygon, (point) => point.y >= top, (a, b) => {
        const t = (top - a.y) / (b.y - a.y);
        return {x: a.x + (b.x - a.x) * t, y: top};
    });
}

function clipBottom(polygon: Coord[], bottom: number) {
    return clipToBoundary(polygon, (point) => point.y <= bottom, (a, b) => {
        const t = (bottom - a.y) / (b.y - a.y);
        return {x: a.x + (b.x - a.x) * t, y: bottom};
    });
}

function clipLeft(polygon: Coord[], left: number) {
    return clipToBoundary(polygon, (point) => point.x >= left, (a, b) => {
        const t = (left - a.x) / (b.x - a.x);
        return {x: left, y: a.y + (b.y - a.y) * t};
    });
}

function clipRight(polygon: Coord[], right: number) {
    return clipToBoundary(polygon, (point) => point.x <= right, (a, b) => {
        const t = (right - a.x) / (b.x - a.x);
        return {x: right, y: a.y + (b.y - a.y) * t};
    });
}

function clipToBoundary(
    polygon: Coord[],
    inside: (point: Coord) => boolean,
    intersection: (a: Coord, b: Coord) => Coord,
) {
    const result: Coord[] = [];
    for (let index = 0; index < polygon.length; index++) {
        const current = polygon[index];
        const previous = polygon[(index + polygon.length - 1) % polygon.length];
        const currentInside = inside(current);
        const previousInside = inside(previous);
        if (currentInside !== previousInside) result.push(intersection(previous, current));
        if (currentInside) result.push(current);
    }
    return dedupePolygon(result);
}

function averagePoint(points: Coord[]) {
    const sum = points.reduce((total, point) => add(total, point), {x: 0, y: 0});
    return {x: sum.x / points.length, y: sum.y / points.length};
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
    suppressTabsBelowLength,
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
    suppressTabsBelowLength: number;
    pairedPieces?: Record<string, number>;
    random: RandomSource;
}) {
    const tabSpecs = tabs
        ? tabSpecsForSharedEdges(sharedEdges, imageSize, grid, random, suppressTabsBelowLength, pairedPieces)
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
    const reversed = multiply(
        {
            x: flip.x ? -offset.x : offset.x,
            y: flip.y ? -offset.y : offset.y,
        },
        -1,
    );
    return {x: zeroToPositiveZero(reversed.x), y: zeroToPositiveZero(reversed.y)};
}

function zeroToPositiveZero(value: number) {
    return Object.is(value, -0) ? 0 : value;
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
    const normalized = signedPerpendicularZeros(offset);
    return flip.x || flip.y ? {piece, offset: normalized, flip} : {piece, offset: normalized};
}

function signedPerpendicularZeros(offset: Coord): Coord {
    return {
        x: offset.x === 0 && offset.y < 0 ? -0 : offset.x,
        y: offset.y === 0 && offset.x < 0 ? -0 : offset.y,
    };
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

function edgeIsOnHorizontalPeriodBoundary(edge: SharedEdge, width: number) {
    return (
        (Math.abs(edge.start.x) <= 1e-4 && Math.abs(edge.end.x) <= 1e-4) ||
        (Math.abs(edge.start.x - width) <= 1e-4 && Math.abs(edge.end.x - width) <= 1e-4)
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
    suppressTabsBelowLength: number,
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
        const rootOutwardPiece = random() < 0.5 ? edge.a : edge.b;
        if (radius < minRadius || distance(edge.start, edge.end) < suppressTabsBelowLength) {
            visited.add(key);
            if (pairedKey) visited.add(pairedKey);
            continue;
        }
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

function isJigsawVoronoiFundamentalShape(input: unknown): input is JigsawVoronoiFundamentalShape {
    return input === 'square' || input === 'hex' || input === 'triangle';
}

function isCompleteMonotileOptions(input: unknown): input is JigsawMonotileBoardOptions {
    return isRecord(input) && input.type === 'monotile' && input.pieceCount === undefined && input.grid === undefined;
}

function isCompleteVoronoiOptions(input: unknown): input is JigsawVoronoiBoardOptions {
    return (
        isRecord(input) &&
        input.type === 'voronoi' &&
        input.pieceCount === undefined &&
        input.grid === undefined &&
        input.fundamentalShape !== undefined
    );
}

function isCoord(input: unknown): input is Coord {
    return (
        isRecord(input) &&
        typeof input.x === 'number' &&
        Number.isFinite(input.x) &&
        typeof input.y === 'number' &&
        Number.isFinite(input.y)
    );
}

function normalizedSeed(input: unknown) {
    return typeof input === 'string' || typeof input === 'number' ? input : DEFAULT_SEED;
}

function normalizedInputMargin(input: unknown) {
    if (!isRecord(input)) return {...DEFAULT_MARGIN};
    return {
        width: typeof input.width === 'number' && Number.isFinite(input.width) ? Math.max(0, Math.round(input.width)) : 0,
        color: typeof input.color === 'string' ? normalizedColor(input.color) : DEFAULT_MARGIN.color,
    };
}

function positiveInteger(input: unknown) {
    return typeof input === 'number' && Number.isInteger(input) && input > 0 ? input : null;
}

function finiteNumber(input: unknown): input is number {
    return typeof input === 'number' && Number.isFinite(input);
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

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
