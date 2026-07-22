import {
    JIGSAW_IMAGE_SIZE,
    type Coord,
    type JigsawBoard,
    type JigsawBoardOptions,
    type JigsawGrid,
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
import {generateTessellatedJigsawBoard} from './tessellated.js';

type RandomSource = () => number;

type SharedEdge = {
    id?: string;
    a: number;
    b: number;
    aSide: number;
    bSide: number;
    start: Coord;
    end: Coord;
    bStart?: Coord;
    bEnd?: Coord;
    wrap?: Coord;
    flip?: {x: boolean; y: boolean};
};

type TabSpec = {
    edge: SharedEdge;
    centerT: number;
    radius: number;
    outwardPiece: number;
    startScale: number;
    endScale: number;
    profileScale: number;
    pairedEdgeId?: string;
};

type BoundaryFragment = {
    from: Coord;
    to: Coord;
    source: number;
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

const DEFAULT_SEED = 'jigsaw';

export {JIGSAW_IMAGE_SIZE} from './types.js';

export function generateJigsawBoard(options: JigsawBoardOptions): JigsawBoard {
    if (options.type === 'tessellated') return generateTessellatedJigsawBoard(options);
    const normalized =
        options.type === 'monotile'
            ? normalizedMonotileOptions(options)
            : normalizedVoronoiOptions(options);
    return normalized.type === 'monotile'
        ? generateMonotileJigsawBoard(normalized)
        : generateVoronoiJigsawBoard(normalized);
}

function normalizedMonotileOptions(input: JigsawMonotileBoardOptions): JigsawMonotileBoardOptions {
    return {
        type: 'monotile',
        imageSize: normalizedGenerationImageSize(input.imageSize),
        shapesAcross: normalizedShapesAcross(input.shapesAcross),
        monotileOrigin: isCoord(input.monotileOrigin) ? input.monotileOrigin : {x: 0.5, y: 0.5},
        clipToBoard: input.clipToBoard === true,
        tabs: input.tabs === true,
        tabOffset: normalizedTabOffset(input.tabOffset),
        dropAreaRatio: finiteNumber(input.dropAreaRatio) ? input.dropAreaRatio : 0,
        suppressTabsBelowEdgeLengthRatio: finiteNumber(input.suppressTabsBelowEdgeLengthRatio)
            ? input.suppressTabsBelowEdgeLengthRatio
            : 0.08,
        seed: normalizedSeed(input.seed),
        margin: normalizedMargin(input.margin),
    };
}

function normalizedVoronoiOptions(input: JigsawVoronoiBoardOptions): JigsawVoronoiBoardOptions {
    const shapesAcross = normalizedShapesAcross(input.shapesAcross);
    const common = {
        type: 'voronoi' as const,
        imageSize: normalizedGenerationImageSize(input.imageSize),
        shapesAcross,
        shapesDown: normalizedShapesAcross(input.shapesDown ?? shapesAcross),
        tabs: input.tabs === true,
        tabOffset: normalizedTabOffset(input.tabOffset),
        seed: normalizedSeed(input.seed),
        margin: normalizedMargin(input.margin, input.surface),
        fundamentalShape: isJigsawVoronoiFundamentalShape(input.fundamentalShape)
            ? input.fundamentalShape
            : 'square',
        jitterRatio: finiteNumber(input.jitterRatio) ? input.jitterRatio : 0,
        dropAreaRatio: finiteNumber(input.dropAreaRatio) ? input.dropAreaRatio : 0,
        suppressTabsBelowEdgeLengthRatio: finiteNumber(input.suppressTabsBelowEdgeLengthRatio)
            ? input.suppressTabsBelowEdgeLengthRatio
            : 0.2,
    };
    if (input.surface === 'mobius') {
        return {
            ...common,
            surface: 'mobius',
            mobiusOrientation: isJigsawMobiusOrientation(input.mobiusOrientation)
                ? input.mobiusOrientation
                : 'horizontal',
        };
    }
    return {
        ...common,
        surface: input.surface === 'torus' ? 'torus' : 'plane',
        mobiusOrientation: null,
    };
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
            .map(simplifyCollinearPolygon)
            .filter(
                (polygon) => polygon.length >= 3 && Math.abs(signedPolygonArea(polygon)) > 1e-6,
            );
        polygons = joinSmallMonotilePolygons(
            polygons,
            imageSize,
            options.dropAreaRatio,
            options.shapesAcross,
            random,
        );
    } else {
        polygons = polygons.map(simplifyCollinearPolygon);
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
        tabOffset: options.tabOffset,
        suppressTabsBelowLength: referenceLength * options.suppressTabsBelowEdgeLengthRatio,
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
    const shapesAcross = normalizedShapesAcross(options.shapesAcross);
    const shapesDown = normalizedShapesAcross(options.shapesDown ?? shapesAcross);
    const margin = normalizedMargin(options.margin, options.surface);
    const surfaceSize = imageSizeWithMargin(contentSize, margin, options.surface);
    const mobiusOrientation = options.surface === 'mobius' ? options.mobiusOrientation : undefined;
    if (options.surface === 'mobius' && mobiusOrientation === 'horizontal') {
        return transposeHorizontalMobiusVoronoiBoard(
            generateVoronoiJigsawBoard({
                ...options,
                mobiusOrientation: 'vertical',
                imageSize: {width: surfaceSize.height, height: surfaceSize.width},
                shapesAcross: shapesDown,
                shapesDown: shapesAcross,
            }),
            surfaceSize,
        );
    }
    const imageSize = sourceImageSizeForSurface(surfaceSize, options.surface, mobiusOrientation);
    const random = randomSource(options.seed);
    const shapeScale = {
        x: contentSize.width / shapesAcross,
        y: contentSize.height / shapesDown,
    };
    const logicalSurfaceSize = {
        width: surfaceSize.width / shapeScale.x,
        height: surfaceSize.height / shapeScale.y,
    };
    let sourceCells = sourceCellsForFundamentalShape(
        options.fundamentalShape,
        logicalSurfaceSize,
        1,
        random,
    );
    if (options.surface !== 'plane') {
        const surfaceRect = {
            left: 0,
            top: 0,
            right: logicalSurfaceSize.width,
            bottom: logicalSurfaceSize.height,
        };
        sourceCells = sourceCells.filter((cell) => pointInRect(cell.center, surfaceRect));
    }
    let baseSites = sourceCells.map((cell) =>
        scaleCoord(
            jitterSite(
                cell.center,
                options.jitterRatio,
                logicalSurfaceSize,
                options.surface,
                random,
            ),
            shapeScale,
        ),
    );
    sourceCells = sourceCells.map((cell) => ({
        ...cell,
        center: scaleCoord(cell.center, shapeScale),
        polygon: cell.polygon.map((point) => scaleCoord(point, shapeScale)),
    }));
    const effectiveDropAreaRatio = scaledDropAreaRatio(
        options.dropAreaRatio,
        shapesAcross,
        shapesDown,
    );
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

    const concreteGrid = squareishGrid(
        options.surface === 'mobius' ? baseSites.length * 2 : baseSites.length,
    );
    const polygons = directPolygons ?? baseVoronoiPolygons(baseSites, surfaceSize, options.surface);
    const geometry =
        options.surface === 'mobius'
            ? mobiusVoronoiGeometryAll(
                  baseSites,
                  surfaceSize,
                  imageSize,
                  mirrorOrderForSourceCells(sourceCells),
              )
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
            tabOffset: options.tabOffset,
            tabRadiusScale: lowJitterTabRadiusScale(options.jitterRatio, options.tabOffset),
            suppressTabsBelowLength:
                Math.min(shapeScale.x, shapeScale.y) * options.suppressTabsBelowEdgeLengthRatio,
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
        ...(margin.width > 0 || options.fundamentalShape === 'hex'
            ? {backgroundColor: margin.color}
            : {}),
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
            ...edgeIdField(segment.edgeId),
        };
    }
    if (segment.type === 'Quadratic') {
        return {
            type: 'Quadratic',
            control: transposePoint(segment.control),
            to: transposePoint(segment.to),
            ...edgeIdField(segment.edgeId),
        };
    }
    return {type: 'Line', to: transposePoint(segment.to), ...edgeIdField(segment.edgeId)};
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

function normalizedTabOffset(input: unknown) {
    return finiteNumber(input) ? clamp(input, 0, 1) : 0;
}

function lowJitterTabRadiusScale(jitterRatio: number, tabOffset: number) {
    return jitterRatio < 0.2 && tabOffset > 0 ? 1 - tabOffset * 0.15 : 1;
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

function scaledDropAreaRatio(
    dropAreaRatio: number,
    shapesAcross: number,
    shapesDown = shapesAcross,
) {
    if (!Number.isFinite(dropAreaRatio) || dropAreaRatio <= 0) return 0;
    const normalizedAcross = normalizedShapesAcross(shapesAcross);
    const normalizedDown = normalizedShapesAcross(shapesDown);
    return dropAreaRatio / (normalizedAcross * normalizedDown);
}

function normalizedMargin(margin: JigsawBoardOptions['margin'], surface: JigsawSurface = 'plane') {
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

function scaleCoord(coord: Coord, scale: Coord): Coord {
    return {x: coord.x * scale.x, y: coord.y * scale.y};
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

function squareSourceCells(
    size: {width: number; height: number},
    edgeLength: number,
): VoronoiSourceCell[] {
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

function hexSourceCells(
    size: {width: number; height: number},
    edgeLength: number,
    random: RandomSource,
): VoronoiSourceCell[] {
    return hexCellsForImage(size, edgeLength, {x: random(), y: random()}).flatMap((cell) => {
        if (Math.abs(signedPolygonArea(cell.polygon)) <= 1e-6) return [];
        return [
            {
                center: centerOfBounds(boundsForPolygon(cell.polygon)),
                polygon: cell.polygon,
                row: cell.row,
                col: cell.col,
            },
        ];
    });
}

function triangleSourceCells(
    size: {width: number; height: number},
    edgeLength: number,
): VoronoiSourceCell[] {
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
    if (surface === 'torus')
        return {x: modulo(jittered.x, size.width), y: modulo(jittered.y, size.height)};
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
        voronoiCellAll(site, index, sites, {
            left: 0,
            top: 0,
            right: size.width,
            bottom: size.height,
        }),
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
): {
    sites: Coord[];
    polygons: Coord[][];
    sharedEdges: SharedEdge[];
    mobiusPairs: Record<string, number>;
} {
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
        voronoiCellAll(
            site.site,
            index,
            coverSites.map((entry) => entry.site),
            coverRect,
        ),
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
                    const edge = sharedEdgeForPolygons(
                        a,
                        polygons[a],
                        b,
                        shiftPolygon(polygons[b], shift),
                    );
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
                const edge = sharedEdgeForPolygons(
                    a,
                    polygons[a],
                    b,
                    shiftPolygon(polygons[b], shift),
                );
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

function clipPolygonToRect(polygon: Coord[], size: {width: number; height: number}) {
    return clipRight(clipBottom(clipLeft(clipTop(polygon, 0), 0), size.height), size.width);
}

function joinSmallMonotilePolygons(
    input: Coord[][],
    imageSize: {width: number; height: number},
    dropAreaRatio: number,
    shapesAcross: number,
    random: RandomSource,
) {
    const effectiveDropAreaRatio = scaledDropAreaRatio(dropAreaRatio, shapesAcross);
    if (effectiveDropAreaRatio <= 0 || input.length < 2) return input;
    const minArea = imageSize.width * imageSize.height * effectiveDropAreaRatio;
    let polygons = input;
    const failedPairs = new Set<string>();

    for (let attempt = 0; attempt < input.length * 4 && polygons.length > 1; attempt++) {
        const sharedEdges = sharedEdgesForAllPolygons(polygons);
        const neighbors = polygonNeighborsFromSharedEdges(sharedEdges, polygons.length);
        const candidates = polygons
            .map((polygon, index) => ({
                index,
                area: Math.abs(signedPolygonArea(polygon)),
                neighbors: [...(neighbors.get(index) ?? [])].sort((a, b) => a - b),
            }))
            .filter(
                (candidate) =>
                    candidate.area < minArea &&
                    candidate.neighbors.some(
                        (neighbor) => !failedPairs.has(edgeKey(candidate.index, neighbor)),
                    ),
            );
        if (!candidates.length) break;

        const candidate = candidates[randomIndex(candidates.length, random)];
        const availableNeighbors = candidate.neighbors.filter(
            (neighbor) => !failedPairs.has(edgeKey(candidate.index, neighbor)),
        );
        const neighbor = availableNeighbors[randomIndex(availableNeighbors.length, random)];
        const merged = mergeAdjacentPolygons(polygons[candidate.index], polygons[neighbor]);
        if (!merged) {
            failedPairs.add(edgeKey(candidate.index, neighbor));
            continue;
        }
        polygons = replaceMergedPolygons(polygons, candidate.index, neighbor, merged);
        failedPairs.clear();
    }

    return polygons;
}

function randomIndex(length: number, random: RandomSource) {
    return Math.min(length - 1, Math.floor(random() * length));
}

function polygonNeighborsFromSharedEdges(sharedEdges: SharedEdge[], pieceCount: number) {
    const neighbors = new Map<number, Set<number>>();
    for (let index = 0; index < pieceCount; index++) neighbors.set(index, new Set<number>());
    for (const edge of sharedEdges) {
        neighbors.get(edge.a)?.add(edge.b);
        neighbors.get(edge.b)?.add(edge.a);
    }
    return neighbors;
}

function mergeAdjacentPolygons(a: Coord[], b: Coord[]) {
    const fragments = [
        ...splitPolygonBoundaryFragments(a, b, 0),
        ...splitPolygonBoundaryFragments(b, a, 1),
    ];
    const grouped = new Map<string, BoundaryFragment[]>();
    for (const fragment of fragments) {
        const key = undirectedFragmentKey(fragment);
        const group = grouped.get(key) ?? [];
        group.push(fragment);
        grouped.set(key, group);
    }

    const boundary = fragments.filter((fragment) => {
        const group = grouped.get(undirectedFragmentKey(fragment)) ?? [];
        const sources = new Set(group.map((entry) => entry.source));
        return sources.size < 2;
    });
    return stitchBoundaryFragments(boundary);
}

function splitPolygonBoundaryFragments(
    polygon: Coord[],
    other: Coord[],
    source: number,
): BoundaryFragment[] {
    const fragments: BoundaryFragment[] = [];
    for (let index = 0; index < polygon.length; index++) {
        const from = polygon[index];
        const to = polygon[(index + 1) % polygon.length];
        const points = [from, to];
        for (let otherIndex = 0; otherIndex < other.length; otherIndex++) {
            const overlap = segmentOverlap(
                from,
                to,
                other[otherIndex],
                other[(otherIndex + 1) % other.length],
            );
            if (!overlap) continue;
            points.push(overlap.start, overlap.end);
        }
        const sorted = dedupePolygon(
            points.sort(
                (left, right) =>
                    segmentParameter(from, to, left) - segmentParameter(from, to, right),
            ),
        );
        for (let pointIndex = 0; pointIndex < sorted.length - 1; pointIndex++) {
            const fragment = {from: sorted[pointIndex], to: sorted[pointIndex + 1], source};
            if (distance(fragment.from, fragment.to) > 1e-5) fragments.push(fragment);
        }
    }
    return fragments;
}

function stitchBoundaryFragments(fragments: BoundaryFragment[]) {
    const unused = new Set(fragments.map((_fragment, index) => index));
    const rings: Coord[][] = [];

    while (unused.size) {
        const firstIndex = unused.values().next().value as number | undefined;
        if (firstIndex === undefined) break;
        unused.delete(firstIndex);
        const first = fragments[firstIndex];
        const ring = [first.from, first.to];
        const startKey = coordKey(first.from);
        let currentKey = coordKey(first.to);

        for (let guard = 0; guard < fragments.length && currentKey !== startKey; guard++) {
            const nextIndex = [...unused].find(
                (index) => coordKey(fragments[index].from) === currentKey,
            );
            if (nextIndex === undefined) break;
            unused.delete(nextIndex);
            const next = fragments[nextIndex];
            ring.push(next.to);
            currentKey = coordKey(next.to);
        }

        if (currentKey !== startKey) return null;
        ring.pop();
        const simplified = simplifyCollinearPolygon(dedupePolygon(ring));
        if (simplified.length >= 3 && Math.abs(signedPolygonArea(simplified)) > 1e-6)
            rings.push(simplified);
    }

    if (!rings.length) return null;
    return rings.sort((a, b) => Math.abs(signedPolygonArea(b)) - Math.abs(signedPolygonArea(a)))[0];
}

function replaceMergedPolygons(polygons: Coord[][], a: number, b: number, merged: Coord[]) {
    const target = Math.min(a, b);
    const removed = Math.max(a, b);
    return polygons.flatMap((polygon, index) => {
        if (index === target) return [merged];
        if (index === removed) return [];
        return [polygon];
    });
}

function undirectedFragmentKey(fragment: BoundaryFragment) {
    return comparePoints(fragment.from, fragment.to) <= 0
        ? `${coordKey(fragment.from)}:${coordKey(fragment.to)}`
        : `${coordKey(fragment.to)}:${coordKey(fragment.from)}`;
}

function clipTop(polygon: Coord[], top: number) {
    return clipToBoundary(
        polygon,
        (point) => point.y >= top,
        (a, b) => {
            const t = (top - a.y) / (b.y - a.y);
            return {x: a.x + (b.x - a.x) * t, y: top};
        },
    );
}

function clipBottom(polygon: Coord[], bottom: number) {
    return clipToBoundary(
        polygon,
        (point) => point.y <= bottom,
        (a, b) => {
            const t = (bottom - a.y) / (b.y - a.y);
            return {x: a.x + (b.x - a.x) * t, y: bottom};
        },
    );
}

function clipLeft(polygon: Coord[], left: number) {
    return clipToBoundary(
        polygon,
        (point) => point.x >= left,
        (a, b) => {
            const t = (left - a.x) / (b.x - a.x);
            return {x: left, y: a.y + (b.y - a.y) * t};
        },
    );
}

function clipRight(polygon: Coord[], right: number) {
    return clipToBoundary(
        polygon,
        (point) => point.x <= right,
        (a, b) => {
            const t = (right - a.x) / (b.x - a.x);
            return {x: right, y: a.y + (b.y - a.y) * t};
        },
    );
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

function pointInRect(
    point: Coord,
    rect: {left: number; top: number; right: number; bottom: number},
) {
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

function pointOnSegmentWithTolerance(point: Coord, start: Coord, end: Coord) {
    const epsilon = 1e-4;
    const segment = subtract(end, start);
    const relative = subtract(point, start);
    const length = Math.hypot(segment.x, segment.y);
    if (length <= 1e-8) return distance(point, start) <= epsilon;
    if (Math.abs(cross(segment, relative)) > epsilon * length) return false;
    const t = segmentParameter(start, end, point);
    return t >= -1e-4 && t <= 1 + 1e-4;
}

function segmentParameter(start: Coord, end: Coord, point: Coord) {
    const segment = subtract(end, start);
    const lengthSquared = dot(segment, segment);
    if (lengthSquared <= 1e-12) return 0;
    return dot(subtract(point, start), segment) / lengthSquared;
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
                    mobiusCoverSite(
                        baseSites,
                        grid,
                        row,
                        col,
                        band,
                        imageSize.width,
                        surfaceSize.height,
                    ),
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

function simplifyCollinearPolygon(polygon: Coord[]) {
    let current = dedupePolygon(polygon);
    if (current.length <= 3) return current;

    let changed = true;
    while (changed && current.length > 3) {
        changed = false;
        const next: Coord[] = [];
        for (let index = 0; index < current.length; index++) {
            const previous = current[(index + current.length - 1) % current.length];
            const point = current[index];
            const following = current[(index + 1) % current.length];
            if (pointIsCollinearBetween(previous, point, following)) {
                changed = true;
                continue;
            }
            next.push(point);
        }
        current = next.length >= 3 ? next : current;
    }

    return current;
}

function pointIsCollinearBetween(previous: Coord, point: Coord, following: Coord) {
    const a = subtract(point, previous);
    const b = subtract(following, point);
    const lengthProduct = Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y);
    if (lengthProduct <= 1e-10) return true;
    if (Math.abs(cross(a, b)) > 1e-7 * lengthProduct) return false;
    return (
        distance(previous, point) + distance(point, following) - distance(previous, following) <=
        1e-5
    );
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

type SharedEdgeSpan = {
    edgeId: string;
    start: Coord;
    end: Coord;
};

type OrientedEdgeSpan = SharedEdgeSpan & {
    startT: number;
    endT: number;
};

function polygonToMask(
    polygon: Coord[],
    center: Coord,
    piece: number,
    edgeSpansBySide: Map<string, SharedEdgeSpan[]>,
): PathSegment[] {
    const mask: PathSegment[] = polygon.map((point) => ({
        type: 'Line',
        to: subtract(point, center),
    }));
    for (let index = 0; index < polygon.length; index++) {
        const from = polygon[index];
        const to = polygon[(index + 1) % polygon.length];
        const spans = orientedEdgeSpansForSide(
            edgeSpansBySide.get(pieceSideKey(piece, index)) ?? [],
            from,
            to,
        );
        if (spans.length !== 1 || spans[0].startT > 1e-6 || spans[0].endT < 1 - 1e-6) {
            continue;
        }
        const segmentIndex = index === polygon.length - 1 ? 0 : index + 1;
        mask[segmentIndex] = {...mask[segmentIndex], edgeId: spans[0].edgeId};
    }
    return mask;
}

function sharedEdgesWithIds(sharedEdges: SharedEdge[]): SharedEdge[] {
    const counts = new Map<string, number>();
    return sharedEdges.map((edge) => {
        if (edge.id) return edge;
        const base = contactKey(edge);
        const count = counts.get(base) ?? 0;
        counts.set(base, count + 1);
        return {...edge, id: count === 0 ? base : `${base}:${count}`};
    });
}

function sharedEdgeSpansByPieceSide(sharedEdges: SharedEdge[]) {
    const result = new Map<string, SharedEdgeSpan[]>();
    for (const edge of sharedEdges) {
        if (!edge.id) continue;
        addSharedEdgeSpan(result, edge.a, edge.aSide, {
            edgeId: edge.id,
            start: edge.start,
            end: edge.end,
        });
        const bEndpoints = edgeEndpointsForPiece(edge, edge.b);
        addSharedEdgeSpan(result, edge.b, edge.bSide, {
            edgeId: edge.id,
            start: bEndpoints.start,
            end: bEndpoints.end,
        });
    }
    return result;
}

function addSharedEdgeSpan(
    spansBySide: Map<string, SharedEdgeSpan[]>,
    piece: number,
    side: number,
    span: SharedEdgeSpan,
) {
    const key = pieceSideKey(piece, side);
    const spans = spansBySide.get(key) ?? [];
    spans.push(span);
    spansBySide.set(key, spans);
}

function pieceSideKey(piece: number, side: number) {
    return `${piece}:${side}`;
}

function orientedEdgeSpansForSide(
    spans: SharedEdgeSpan[],
    from: Coord,
    to: Coord,
): OrientedEdgeSpan[] {
    return spans
        .flatMap((span) => {
            const startT = segmentParameter(from, to, span.start);
            const endT = segmentParameter(from, to, span.end);
            if (
                !Number.isFinite(startT) ||
                !Number.isFinite(endT) ||
                Math.abs(startT - endT) <= 1e-6
            ) {
                return [];
            }
            return startT <= endT
                ? [{...span, startT, endT}]
                : [
                      {
                          edgeId: span.edgeId,
                          start: span.end,
                          end: span.start,
                          startT: endT,
                          endT: startT,
                      },
                  ];
        })
        .sort((a, b) => a.startT - b.startT || a.endT - b.endT || a.edgeId.localeCompare(b.edgeId));
}

function piecesFromPolygons({
    polygons,
    centers,
    neighbors,
    sharedEdges,
    grid,
    imageSize,
    tabs,
    tabOffset,
    tabRadiusScale = 1,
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
    tabOffset: number;
    tabRadiusScale?: number;
    suppressTabsBelowLength: number;
    pairedPieces?: Record<string, number>;
    random: RandomSource;
}) {
    const identifiedSharedEdges = sharedEdgesWithIds(sharedEdges);
    const edgeSpansBySide = sharedEdgeSpansByPieceSide(identifiedSharedEdges);
    const tabSpecs = tabs
        ? tabSpecsForSharedEdges(
              identifiedSharedEdges,
              polygons,
              imageSize,
              grid,
              random,
              suppressTabsBelowLength,
              tabOffset,
              tabRadiusScale,
              pairedPieces,
          )
        : new Map<string, TabSpec>();
    const masks = tabs
        ? tabbedMasksForPolygons(polygons, centers, tabSpecs, edgeSpansBySide)
        : polygons.map((polygon, index) =>
              polygonToMask(polygon, centers[index], index, edgeSpansBySide),
          );
    return polygons.map((polygon, index): JigsawPiece => {
        const center = centers[index];
        const mask = masks[index];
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
    const result = pieces.map((piece) => ({
        ...piece,
        mask: [...piece.mask],
        bounds: {...piece.bounds},
    }));
    for (const [pieceKey, paired] of Object.entries(mobiusPairs)) {
        const pieceIndex = Number(pieceKey);
        if (!Number.isInteger(pieceIndex) || pieceIndex > paired) continue;
        const source = result[pieceIndex];
        const target = result[paired];
        const mask = copyEdgeIdsFromMatchingMaskEdges(
            mirrorMobiusMask(source.mask, source.center, target.center, imageSize, surfaceSize),
            target.mask,
            target.center,
        );
        result[paired] = {
            ...target,
            mask,
            bounds: boundsForMask(mask),
        };
    }
    return result;
}

type DrawablePathSegment =
    | {type: 'Line'; from: Coord; to: Coord; edgeId?: string}
    | {type: 'Cubic'; from: Coord; control1: Coord; control2: Coord; to: Coord; edgeId?: string}
    | {type: 'Quadratic'; from: Coord; control: Coord; to: Coord; edgeId?: string};

function mirrorMobiusMask(
    mask: PathSegment[],
    sourceCenter: Coord,
    targetCenter: Coord,
    imageSize: {width: number; height: number},
    surfaceSize: {width: number; height: number},
) {
    const closingEdgeId = mask[0]?.edgeId;
    const segments = drawablePathSegments(mask, sourceCenter)
        .map((segment) => mirrorMobiusSegment(segment, imageSize, surfaceSize))
        .reverse()
        .map(reverseDrawableSegment);
    const mirrored = pathSegmentsFromDrawableSegments(segments, targetCenter);
    if (closingEdgeId && mirrored[0]) mirrored[0] = {...mirrored[0], edgeId: closingEdgeId};
    return mirrored;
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
                ...edgeIdField(segment.edgeId),
            };
        }
        if (segment.type === 'Quadratic') {
            return {
                type: 'Quadratic',
                from,
                control: add(segment.control, center),
                to: add(segment.to, center),
                ...edgeIdField(segment.edgeId),
            };
        }
        return {
            type: 'Line',
            from,
            to: add(segment.to, center),
            ...edgeIdField(segment.edgeId),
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
            ...edgeIdField(segment.edgeId),
        };
    }
    if (segment.type === 'Quadratic') {
        return {
            type: 'Quadratic',
            from: mirrorMobiusPoint(segment.from, imageSize, surfaceSize),
            control: mirrorMobiusPoint(segment.control, imageSize, surfaceSize),
            to: mirrorMobiusPoint(segment.to, imageSize, surfaceSize),
            ...edgeIdField(segment.edgeId),
        };
    }
    return {
        type: 'Line',
        from: mirrorMobiusPoint(segment.from, imageSize, surfaceSize),
        to: mirrorMobiusPoint(segment.to, imageSize, surfaceSize),
        ...edgeIdField(segment.edgeId),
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
            ...edgeIdField(segment.edgeId),
        };
    }
    if (segment.type === 'Quadratic') {
        return {
            type: 'Quadratic',
            from: segment.to,
            control: segment.control,
            to: segment.from,
            ...edgeIdField(segment.edgeId),
        };
    }
    return {type: 'Line', from: segment.to, to: segment.from, ...edgeIdField(segment.edgeId)};
}

function pathSegmentsFromDrawableSegments(
    segments: DrawablePathSegment[],
    center: Coord,
): PathSegment[] {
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
                    ...edgeIdField(segment.edgeId),
                };
            }
            if (segment.type === 'Quadratic') {
                return {
                    type: 'Quadratic',
                    control: subtract(segment.control, center),
                    to: subtract(segment.to, center),
                    ...edgeIdField(segment.edgeId),
                };
            }
            return {type: 'Line', to: subtract(segment.to, center), ...edgeIdField(segment.edgeId)};
        }),
    ];
}

type IndexedDrawablePathSegment = DrawablePathSegment & {index: number};

function copyEdgeIdsFromMatchingMaskEdges(
    mask: PathSegment[],
    referenceMask: PathSegment[],
    center: Coord,
): PathSegment[] {
    const referenceEdgeIds = new Map<string, string>();
    for (const edge of drawablePathEdges(referenceMask, center)) {
        if (!edge.edgeId) continue;
        referenceEdgeIds.set(drawablePathEdgeKey(edge), edge.edgeId);
    }
    const result = mask.map(pathSegmentWithoutEdgeId);
    for (const edge of drawablePathEdges(mask, center)) {
        const edgeId =
            referenceEdgeIds.get(drawablePathEdgeKey(edge)) ??
            referenceEdgeIds.get(drawablePathEdgeKey(reverseDrawableSegment(edge)));
        if (edgeId) result[edge.index] = {...result[edge.index], edgeId};
    }
    return result;
}

function pathSegmentWithoutEdgeId(segment: PathSegment): PathSegment {
    if (segment.type === 'Cubic') {
        const {edgeId: _edgeId, ...rest} = segment;
        return rest;
    }
    if (segment.type === 'Quadratic') {
        const {edgeId: _edgeId, ...rest} = segment;
        return rest;
    }
    const {edgeId: _edgeId, ...rest} = segment;
    return rest;
}

function drawablePathEdges(mask: PathSegment[], center: Coord): IndexedDrawablePathSegment[] {
    const [first] = mask;
    if (!first) return [];
    const edges = drawablePathSegments(mask, center).map((edge, offset) => ({
        ...edge,
        index: offset + 1,
    }));
    const last = mask[mask.length - 1];
    if (last && !pointsClose(last.to, first.to)) {
        edges.push({
            type: 'Line',
            from: add(last.to, center),
            to: add(first.to, center),
            index: 0,
            ...edgeIdField(first.edgeId),
        });
    }
    return edges;
}

function drawablePathEdgeKey(edge: DrawablePathSegment) {
    if (edge.type === 'Quadratic') {
        return `${edge.type}:${coordKey(edge.from)}:${coordKey(edge.control)}:${coordKey(edge.to)}`;
    }
    if (edge.type === 'Cubic') {
        return `${edge.type}:${coordKey(edge.from)}:${coordKey(edge.control1)}:${coordKey(edge.control2)}:${coordKey(edge.to)}`;
    }
    return `${edge.type}:${coordKey(edge.from)}:${coordKey(edge.to)}`;
}

function pointsClose(a: Coord, b: Coord) {
    return Math.abs(a.x - b.x) <= 1e-9 && Math.abs(a.y - b.y) <= 1e-9;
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
    const neighbors = new Map<
        number,
        Array<{piece: number; offset: Coord; flip?: {x: boolean; y: boolean}}>
    >();
    for (let index = 0; index < centers.length; index++) neighbors.set(index, []);
    const seen = new Set<string>();
    for (const edge of sharedEdges) {
        const neighborKey = `${edge.a}:${edge.b}`;
        if (seen.has(neighborKey)) continue;
        seen.add(neighborKey);
        const flip = normalizedFlip(edge.flip);
        const offset =
            surface === 'torus'
                ? shortestWrappedDelta(centers[edge.a], centers[edge.b], imageSize)
                : flip.x || flip.y || edge.wrap
                  ? subtract(
                        transformedEdgePoint(centers[edge.b], edge, imageSize),
                        centers[edge.a],
                    )
                  : subtract(centers[edge.b], centers[edge.a]);
        neighbors.get(edge.a)?.push(neighborEntry(edge.b, offset, flip));
        neighbors
            .get(edge.b)
            ?.push(neighborEntry(edge.a, reverseOffsetForFlip(offset, flip), flip));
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

function edgeIdField(edgeId: string | undefined): {edgeId?: string} {
    return edgeId ? {edgeId} : {};
}

function transformedEdgePoint(
    point: Coord,
    edge: SharedEdge,
    imageSize: {width: number; height: number},
) {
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
            edges.push(...sharedEdgesForPolygonPair(a, polygons[a], b, polygons[b]));
        }
    }
    return mergeSharedEdges(edges);
}

function sharedEdgesForAllPolygons(polygons: Coord[][]) {
    const edges: SharedEdge[] = [];
    const bounds = polygons.map(boundsForPolygon);
    for (let a = 0; a < polygons.length; a++) {
        for (let b = a + 1; b < polygons.length; b++) {
            if (!boundsMayTouch(bounds[a], bounds[b])) continue;
            edges.push(...sharedEdgesForPolygonPair(a, polygons[a], b, polygons[b]));
        }
    }
    return mergeSharedEdges(edges);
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

function periodicEdgeKey(
    a: number,
    b: number,
    shift: Coord,
    imageSize: {width: number; height: number},
) {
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
    return sharedEdgesForPolygonPair(a, aPolygon, b, bPolygon)[0] ?? null;
}

function sharedEdgesForPolygonPair(
    a: number,
    aPolygon: Coord[],
    b: number,
    bPolygon: Coord[],
): SharedEdge[] {
    const edges: SharedEdge[] = [];
    for (let i = 0; i < aPolygon.length; i++) {
        const a1 = aPolygon[i];
        const a2 = aPolygon[(i + 1) % aPolygon.length];
        for (let j = 0; j < bPolygon.length; j++) {
            const b1 = bPolygon[j];
            const b2 = bPolygon[(j + 1) % bPolygon.length];
            const overlap = segmentOverlap(a1, a2, b1, b2);
            if (overlap && distance(overlap.start, overlap.end) > 1e-4) {
                edges.push({
                    a,
                    b,
                    aSide: i,
                    bSide: j,
                    start: overlap.start,
                    end: overlap.end,
                });
            }
        }
    }
    return mergeSharedEdges(edges);
}

function mergeSharedEdges(edges: SharedEdge[]) {
    if (edges.length < 2) return edges;

    const groups = new Map<
        string,
        Array<{edge: SharedEdge; line: EdgeLine; min: number; max: number}>
    >();
    const passthrough: SharedEdge[] = [];
    for (const edge of edges) {
        const line = edgeLine(edge.start, edge.end);
        if (!line) {
            passthrough.push(edge);
            continue;
        }
        const start = dot(edge.start, line.direction);
        const end = dot(edge.end, line.direction);
        const key = [
            edge.a,
            edge.b,
            edge.aSide,
            edge.bSide,
            line.key,
            wrapKey(edge.wrap),
            flipKey(edge.flip),
        ].join(':');
        const group = groups.get(key) ?? [];
        group.push({edge, line, min: Math.min(start, end), max: Math.max(start, end)});
        groups.set(key, group);
    }

    const merged: SharedEdge[] = [...passthrough];
    for (const group of groups.values()) {
        group.sort((a, b) => a.min - b.min);
        let current = group[0];
        for (const next of group.slice(1)) {
            if (next.min <= current.max + 1e-4) {
                current = {
                    ...current,
                    max: Math.max(current.max, next.max),
                    edge: {
                        ...current.edge,
                        start: pointOnLine(current.line, Math.min(current.min, next.min)),
                        end: pointOnLine(current.line, Math.max(current.max, next.max)),
                        bStart: undefined,
                        bEnd: undefined,
                    },
                };
            } else {
                merged.push(current.edge);
                current = next;
            }
        }
        merged.push(current.edge);
    }

    return merged;
}

type EdgeLine = {
    direction: Coord;
    normal: Coord;
    offset: number;
    key: string;
};

function edgeLine(start: Coord, end: Coord): EdgeLine | null {
    const direction = normalize(subtract(end, start));
    if (direction.x === 0 && direction.y === 0) return null;
    const canonicalDirection =
        direction.x < -1e-8 || (Math.abs(direction.x) <= 1e-8 && direction.y < 0)
            ? multiply(direction, -1)
            : direction;
    const normal = {x: -canonicalDirection.y, y: canonicalDirection.x};
    const offset = dot(start, normal);
    return {
        direction: canonicalDirection,
        normal,
        offset,
        key: `${coordKey(canonicalDirection)}:${numberKey(offset)}`,
    };
}

function pointOnLine(line: EdgeLine, projection: number): Coord {
    return add(multiply(line.direction, projection), multiply(line.normal, line.offset));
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
    polygons: Coord[][],
    imageSize: {width: number; height: number},
    grid: {cols: number; rows: number},
    random: RandomSource,
    suppressTabsBelowLength: number,
    tabOffset: number,
    tabRadiusScale: number,
    pairedPieces?: Record<string, number>,
) {
    const cellSize = Math.min(imageSize.width / grid.cols, imageSize.height / grid.rows);
    const margin = cellSize / 10;
    const minRadius = margin * 0.7;
    const centers = sharedEdges.map((edge) => midpoint(edge.start, edge.end));
    const edgeLengths = sharedEdges.map((edge) => distance(edge.start, edge.end));
    const edgeLines = sharedEdges.map((edge) => edgeLine(edge.start, edge.end));
    const tabbableEdgeIndexes = new Set(
        edgeLengths.flatMap((length, index) => (length >= suppressTabsBelowLength ? [index] : [])),
    );
    const specs = new Map<string, TabSpec>();
    const edgeIndexes = new Map<string, number>();
    const visited = new Set<string>();

    for (let index = 0; index < sharedEdges.length; index++) {
        const edge = sharedEdges[index];
        const key = edgeKey(edge.a, edge.b);
        if (!edgeIndexes.has(key)) edgeIndexes.set(key, index);
    }

    const radiusForEdge = (index: number) => {
        const edge = sharedEdges[index];
        const edgeLength = edgeLengths[index];
        let radius = edgeLength * 0.48;
        for (let other = 0; other < centers.length; other++) {
            if (other === index) continue;
            if (!tabbableEdgeIndexes.has(other)) continue;
            const spacingMargin = tabSpacingMargin(
                sharedEdges[index],
                sharedEdges[other],
                edgeLines[index],
                edgeLines[other],
                margin,
            );
            radius = Math.min(
                radius,
                (distance(centers[index], centers[other]) - spacingMargin) / 2,
            );
        }
        return radius;
    };

    for (let index = 0; index < sharedEdges.length; index++) {
        const edge = sharedEdges[index];
        const key = contactKey(edge);
        if (visited.has(key)) continue;

        const pairedIndex = pairedEdgeIndex(edge, pairedPieces, edgeIndexes);
        const pairedEdge = pairedIndex === null ? null : sharedEdges[pairedIndex];
        const pairedKey = pairedEdge ? contactKey(pairedEdge) : null;
        const scale = pairedEdge
            ? pairedTabEndpointScale(edge, pairedEdge, polygons)
            : tabEndpointScale(edge, polygons);
        let radius = radiusForEdge(index);
        if (pairedIndex !== null && pairedIndex !== index) {
            radius = Math.min(radius, radiusForEdge(pairedIndex));
        }
        const rootOutwardPiece = random() < 0.5 ? edge.a : edge.b;
        if (radius < minRadius || edgeLengths[index] < suppressTabsBelowLength) {
            visited.add(key);
            if (pairedKey) visited.add(pairedKey);
            continue;
        }
        specs.set(key, {
            edge,
            centerT: 0.5,
            radius: radius * tabRadiusScale,
            outwardPiece: rootOutwardPiece,
            startScale: scale.start,
            endScale: scale.end,
            profileScale: 1,
            ...(pairedEdge?.id ? {pairedEdgeId: pairedEdge.id} : {}),
        });
        visited.add(key);
        if (pairedIndex !== null && pairedEdge && pairedKey && pairedKey !== key) {
            const pairedOutward = pairedPieceIndex(pairedPieces, rootOutwardPiece);
            specs.set(pairedKey, {
                edge: pairedEdge,
                centerT: 0.5,
                radius: radius * tabRadiusScale,
                outwardPiece:
                    pairedOutward ?? (rootOutwardPiece === edge.a ? pairedEdge.a : pairedEdge.b),
                startScale: scale.start,
                endScale: scale.end,
                profileScale: 1,
                ...(edge.id ? {pairedEdgeId: edge.id} : {}),
            });
            visited.add(pairedKey);
        }
    }
    if (tabOffset > 0) offsetTabSpecs(specs, margin, tabOffset, random);
    return specs;
}

function offsetTabSpecs(
    tabSpecs: Map<string, TabSpec>,
    margin: number,
    tabOffset: number,
    random: RandomSource,
) {
    const specs = [...tabSpecs.values()];
    const processed = new Set<string>();
    for (const tab of specs) {
        const edgeId = tab.edge.id;
        if (edgeId && processed.has(edgeId)) continue;
        const paired = tab.pairedEdgeId ? tabSpecForEdgeId(tabSpecs, tab.pairedEdgeId) : undefined;
        const unit = paired && paired !== tab ? [tab, paired] : [tab];
        const unitIds = new Set(unit.flatMap((entry) => (entry.edge.id ? [entry.edge.id] : [])));
        const direction = random() < 0.5 ? -1 : 1;
        let maximum = maximumTabOffsetDistance(tab, direction, specs, unitIds, margin);
        if (paired && paired !== tab) {
            maximum = Math.min(
                maximum,
                maximumTabOffsetDistance(paired, -direction, specs, unitIds, margin),
            );
        }
        const distanceAlongEdge = Math.sqrt(random()) * Math.max(0, maximum) * tabOffset;
        tab.centerT = offsetCenterT(tab, direction, distanceAlongEdge);
        if (paired && paired !== tab)
            paired.centerT = offsetCenterT(paired, -direction, distanceAlongEdge);
        for (const entry of unit) {
            if (entry.edge.id) processed.add(entry.edge.id);
        }
    }
}

function maximumTabOffsetDistance(
    tab: TabSpec,
    direction: number,
    allTabs: TabSpec[],
    unitIds: Set<string>,
    margin: number,
) {
    const edgeLength = distance(tab.edge.start, tab.edge.end);
    let maximum = Math.max(0, edgeLength / 2 - tab.radius);
    if (maximum <= 0) return 0;
    const center = tabCenter(tab);
    const ray = multiply(normalize(subtract(tab.edge.end, tab.edge.start)), direction);
    const line = edgeLine(tab.edge.start, tab.edge.end);
    for (const other of allTabs) {
        if (other === tab || (other.edge.id && unitIds.has(other.edge.id))) continue;
        const spacing = tabSpacingMargin(
            tab.edge,
            other.edge,
            line,
            edgeLine(other.edge.start, other.edge.end),
            margin,
        );
        const clearance = tab.radius + other.radius + spacing;
        maximum = Math.min(
            maximum,
            firstRayCircleIntersection(center, ray, tabCenter(other), clearance),
        );
        if (maximum <= 0) return 0;
    }
    return maximum;
}

function firstRayCircleIntersection(
    origin: Coord,
    direction: Coord,
    center: Coord,
    radius: number,
) {
    const delta = subtract(origin, center);
    const projection = dot(delta, direction);
    const constant = dot(delta, delta) - radius * radius;
    const discriminant = projection * projection - constant;
    if (discriminant < 0) return Infinity;
    const root = -projection - Math.sqrt(Math.max(0, discriminant));
    if (root >= -1e-9) return Math.max(0, root);
    return constant < -1e-9 ? 0 : Infinity;
}

function offsetCenterT(tab: TabSpec, direction: number, offset: number) {
    const edgeLength = distance(tab.edge.start, tab.edge.end);
    return edgeLength <= 1e-9 ? 0.5 : clamp(0.5 + (direction * offset) / edgeLength, 0, 1);
}

function tabCenter(tab: TabSpec) {
    return add(tab.edge.start, multiply(subtract(tab.edge.end, tab.edge.start), tab.centerT));
}

function pairedTabEndpointScale(edge: SharedEdge, pairedEdge: SharedEdge, polygons: Coord[][]) {
    const scale = tabEndpointScale(edge, polygons);
    const pairedScale = tabEndpointScale(pairedEdge, polygons);
    const pairedMinimum = Math.min(scale.start, scale.end, pairedScale.start, pairedScale.end);
    return {start: pairedMinimum, end: pairedMinimum};
}

function tabEndpointScale(edge: SharedEdge, polygons: Coord[][]) {
    const aScale = tabEndpointScaleForPiece(polygons[edge.a], edge.aSide, edge.start, edge.end);
    const bEndpoints = edgeEndpointsForPiece(edge, edge.b);
    const bScale = tabEndpointScaleForPiece(
        polygons[edge.b],
        edge.bSide,
        bEndpoints.start,
        bEndpoints.end,
    );
    return {
        start: Math.min(aScale.start, bScale.start),
        end: Math.min(aScale.end, bScale.end),
    };
}

function tabEndpointScaleForPiece(polygon: Coord[], side: number, start: Coord, end: Coord) {
    return {
        start: tabEndpointScaleForPoint(polygon, side, start),
        end: tabEndpointScaleForPoint(polygon, side, end),
    };
}

function tabEndpointScaleForPoint(polygon: Coord[], side: number, point: Coord) {
    if (pointNear(point, polygon[side])) return tabScaleForPolygonVertex(polygon, side);
    const nextSide = (side + 1) % polygon.length;
    if (pointNear(point, polygon[nextSide])) return tabScaleForPolygonVertex(polygon, nextSide);
    return 1;
}

function tabScaleForPolygonVertex(polygon: Coord[], vertex: number) {
    const previous = polygon[(vertex + polygon.length - 1) % polygon.length];
    const point = polygon[vertex];
    const next = polygon[(vertex + 1) % polygon.length];
    const angle = interiorAngleDegrees(previous, point, next);
    if (!Number.isFinite(angle) || angle >= 58) return 1;
    const minimum = 0.05;
    if (angle <= 12) return minimum;
    const t = (angle - 12) / (58 - 12);
    return minimum + (1 - minimum) * t * t;
}

function interiorAngleDegrees(previous: Coord, point: Coord, next: Coord) {
    const a = subtract(previous, point);
    const b = subtract(next, point);
    const length = distance(previous, point) * distance(next, point);
    if (length <= 1e-8) return 180;
    const cosine = clamp(dot(a, b) / length, -1, 1);
    return (Math.acos(cosine) * 180) / Math.PI;
}

function pointNear(a: Coord, b: Coord) {
    return distance(a, b) <= 1e-4;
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

function tabSpacingMargin(
    edge: SharedEdge,
    other: SharedEdge,
    line: EdgeLine | null,
    otherLine: EdgeLine | null,
    margin: number,
) {
    if (
        edgeKey(edge.a, edge.b) === edgeKey(other.a, other.b) &&
        line?.key !== otherLine?.key &&
        sharedEdgesTouch(edge, other)
    ) {
        return 0;
    }
    return margin;
}

function sharedEdgesTouch(a: SharedEdge, b: SharedEdge) {
    return (
        distance(a.start, b.start) <= 1e-4 ||
        distance(a.start, b.end) <= 1e-4 ||
        distance(a.end, b.start) <= 1e-4 ||
        distance(a.end, b.end) <= 1e-4
    );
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

const MIN_TAB_PROFILE_SCALE = 0.035;
const TAB_SAFETY_SHALLOW_FACTOR = 0.45;
const TAB_SAFETY_MAX_ATTEMPTS = 7;

function tabbedMasksForPolygons(
    polygons: Coord[][],
    centers: Coord[],
    tabSpecs: Map<string, TabSpec>,
    edgeSpansBySide: Map<string, SharedEdgeSpan[]>,
) {
    let masks = polygons.map((polygon, index) =>
        tabbedPolygonToMask(polygon, centers[index], index, tabSpecs, edgeSpansBySide),
    );
    for (let attempt = 0; attempt < TAB_SAFETY_MAX_ATTEMPTS; attempt++) {
        const unsafeEdgeIds = unsafeTabbedEdgeIds(masks, centers, tabSpecs);
        if (unsafeEdgeIds.size === 0) break;
        let changed = false;
        for (const edgeId of unsafeEdgeIds) {
            changed = shallowTabSpec(tabSpecs, edgeId) || changed;
        }
        if (!changed) break;
        masks = polygons.map((polygon, index) =>
            tabbedPolygonToMask(polygon, centers[index], index, tabSpecs, edgeSpansBySide),
        );
    }
    return masks;
}

function unsafeTabbedEdgeIds(
    masks: PathSegment[][],
    centers: Coord[],
    tabSpecs: Map<string, TabSpec>,
) {
    const specsByEdgeId = tabSpecsByEdgeId(tabSpecs);
    const result = new Set<string>();
    masks.forEach((mask, piece) => {
        const intersection = sampledMaskSelfIntersection(mask, centers[piece], 18);
        if (!intersection) return;
        const firstEdgeId = mask[intersection.firstMaskSegment]?.edgeId;
        const secondEdgeId = mask[intersection.secondMaskSegment]?.edgeId;
        if (firstEdgeId && specsByEdgeId.has(firstEdgeId)) result.add(firstEdgeId);
        if (secondEdgeId && specsByEdgeId.has(secondEdgeId)) result.add(secondEdgeId);
        if (firstEdgeId || secondEdgeId) return;
        for (const edgeId of tabbedEdgeIdsForMask(mask, specsByEdgeId)) result.add(edgeId);
    });
    return result;
}

function tabSpecsByEdgeId(tabSpecs: Map<string, TabSpec>) {
    const result = new Map<string, TabSpec>();
    for (const tab of tabSpecs.values()) {
        if (tab.edge.id) result.set(tab.edge.id, tab);
    }
    return result;
}

function tabbedEdgeIdsForMask(mask: PathSegment[], specsByEdgeId: Map<string, TabSpec>) {
    const result = new Set<string>();
    for (const segment of mask) {
        if (segment.edgeId && specsByEdgeId.has(segment.edgeId)) result.add(segment.edgeId);
    }
    return result;
}

function shallowTabSpec(
    tabSpecs: Map<string, TabSpec>,
    edgeId: string,
    visited = new Set<string>(),
): boolean {
    if (visited.has(edgeId)) return false;
    visited.add(edgeId);
    const tab = tabSpecForEdgeId(tabSpecs, edgeId);
    if (!tab) return false;
    const nextScale = Math.max(MIN_TAB_PROFILE_SCALE, tab.profileScale * TAB_SAFETY_SHALLOW_FACTOR);
    const changed = nextScale < tab.profileScale - 1e-9;
    if (changed) tab.profileScale = nextScale;
    const pairedChanged = tab.pairedEdgeId
        ? shallowTabSpec(tabSpecs, tab.pairedEdgeId, visited)
        : false;
    return changed || pairedChanged;
}

type SampledMaskEdge = {
    from: Coord;
    to: Coord;
    maskSegment: number;
};

type SampledMaskIntersection = {
    firstMaskSegment: number;
    secondMaskSegment: number;
};

function sampledMaskSelfIntersection(
    mask: PathSegment[],
    center: Coord,
    samplesPerCurve: number,
): SampledMaskIntersection | null {
    const edges = sampledMaskEdges(mask, center, samplesPerCurve);
    for (let first = 0; first < edges.length; first++) {
        for (let second = first + 1; second < edges.length; second++) {
            if (sampledMaskEdgesAreAdjacent(first, second, edges.length)) continue;
            if (
                !strictMaskSegmentIntersection(
                    edges[first].from,
                    edges[first].to,
                    edges[second].from,
                    edges[second].to,
                )
            ) {
                continue;
            }
            return {
                firstMaskSegment: edges[first].maskSegment,
                secondMaskSegment: edges[second].maskSegment,
            };
        }
    }
    return null;
}

function sampledMaskEdges(mask: PathSegment[], center: Coord, samplesPerCurve: number) {
    const first = mask[0];
    if (!first) return [];
    const result: SampledMaskEdge[] = [];
    const start = add(first.to, center);
    let current = start;
    for (let index = 1; index < mask.length; index++) {
        const segment = mask[index];
        const samples = sampledMaskSegmentPoints(current, segment, center, samplesPerCurve);
        for (const point of samples) {
            pushSampledMaskEdge(result, current, point, index);
            current = point;
        }
    }
    if (!pointsClose(current, start)) pushSampledMaskEdge(result, current, start, 0);
    return result;
}

function sampledMaskSegmentPoints(
    from: Coord,
    segment: PathSegment,
    center: Coord,
    samplesPerCurve: number,
) {
    if (segment.type === 'Line') return [add(segment.to, center)];
    const result: Coord[] = [];
    const count = Math.max(1, Math.floor(samplesPerCurve));
    if (segment.type === 'Quadratic') {
        const control = add(segment.control, center);
        const to = add(segment.to, center);
        for (let sample = 1; sample <= count; sample++) {
            result.push(quadraticPoint(from, control, to, sample / count));
        }
        return result;
    }
    const control1 = add(segment.control1, center);
    const control2 = add(segment.control2, center);
    const to = add(segment.to, center);
    for (let sample = 1; sample <= count; sample++) {
        result.push(cubicPoint(from, control1, control2, to, sample / count));
    }
    return result;
}

function pushSampledMaskEdge(
    result: SampledMaskEdge[],
    from: Coord,
    to: Coord,
    maskSegment: number,
) {
    if (distance(from, to) <= 1e-7) return;
    result.push({from, to, maskSegment});
}

function sampledMaskEdgesAreAdjacent(first: number, second: number, count: number) {
    return second === first + 1 || (first === 0 && second === count - 1);
}

function strictMaskSegmentIntersection(a: Coord, b: Coord, c: Coord, d: Coord) {
    const denominator = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
    if (Math.abs(denominator) <= 1e-9) return false;
    const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / denominator;
    const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / denominator;
    const epsilon = 1e-5;
    return t > epsilon && t < 1 - epsilon && u > epsilon && u < 1 - epsilon;
}

function quadraticPoint(from: Coord, control: Coord, to: Coord, t: number) {
    const u = 1 - t;
    return {
        x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
        y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
    };
}

function cubicPoint(from: Coord, control1: Coord, control2: Coord, to: Coord, t: number) {
    const u = 1 - t;
    return {
        x:
            u * u * u * from.x +
            3 * u * u * t * control1.x +
            3 * u * t * t * control2.x +
            t * t * t * to.x,
        y:
            u * u * u * from.y +
            3 * u * u * t * control1.y +
            3 * u * t * t * control2.y +
            t * t * t * to.y,
    };
}

function tabbedPolygonToMask(
    polygon: Coord[],
    center: Coord,
    piece: number,
    tabSpecs: Map<string, TabSpec>,
    edgeSpansBySide: Map<string, SharedEdgeSpan[]>,
): PathSegment[] {
    if (!polygon.length) return [];
    const mask: PathSegment[] = [{type: 'Line', to: subtract(polygon[0], center)}];
    const clockwise = signedPolygonArea(polygon) >= 0;

    for (let index = 0; index < polygon.length; index++) {
        const from = polygon[index];
        const to = polygon[(index + 1) % polygon.length];
        const spans = orientedEdgeSpansForSide(
            edgeSpansBySide.get(pieceSideKey(piece, index)) ?? [],
            from,
            to,
        );
        for (const span of spans) {
            pushLineTo(mask, span.start, center);
            const tab = tabSpecForEdgeId(tabSpecs, span.edgeId);
            if (tab) {
                pushTabSegments(
                    mask,
                    span.start,
                    span.end,
                    center,
                    piece,
                    tab,
                    clockwise,
                    span.edgeId,
                );
            } else {
                pushLineTo(mask, span.end, center, span.edgeId);
            }
        }
        pushLineTo(mask, to, center);
    }
    return mask;
}

function tabSpecForEdgeId(tabSpecs: Map<string, TabSpec>, edgeId: string): TabSpec | undefined {
    for (const tab of tabSpecs.values()) {
        if (tab.edge.id === edgeId) return tab;
    }
    return undefined;
}

function pushLineTo(mask: PathSegment[], to: Coord, center: Coord, edgeId?: string) {
    const current = add(mask[mask.length - 1]?.to ?? {x: 0, y: 0}, center);
    if (distance(current, to) <= 1e-6) return;
    mask.push({type: 'Line', to: subtract(to, center), ...edgeIdField(edgeId)});
}

function pushTabSegments(
    mask: PathSegment[],
    from: Coord,
    to: Coord,
    center: Coord,
    piece: number,
    tab: TabSpec,
    clockwise: boolean,
    edgeId?: string,
) {
    const tangent = normalize(subtract(to, from));
    const normal = outwardNormal(tangent, clockwise);
    const bulge = tab.outwardPiece === piece ? normal : multiply(normal, -1);
    const tabCenter = pointAlongOrientedTabSpan(tab, piece, from, to);
    const scales = tabScalesForOrientedSpan(tab, piece, from, to);
    const centerScale = clamp((scales.left + scales.right) / 2, MIN_TAB_PROFILE_SCALE, 1);
    const leftTransitionScale = clamp((scales.left + centerScale) / 2, MIN_TAB_PROFILE_SCALE, 1);
    const rightTransitionScale = clamp((scales.right + centerScale) / 2, MIN_TAB_PROFILE_SCALE, 1);
    const leftNeckDepth = tab.radius * 0.2 * scales.left;
    const rightNeckDepth = tab.radius * 0.2 * scales.right;
    const leftShoulderDepth = tab.radius * 0.1 * leftTransitionScale;
    const rightShoulderDepth = tab.radius * 0.1 * rightTransitionScale;
    const tabDepth = tab.radius * 0.82 * centerScale;
    const neckOffset = tab.radius * 0.58;
    const shoulderOffset = tab.radius * 0.34;
    const leftTabHandle = tab.radius * 0.22 * leftTransitionScale;
    const rightTabHandle = tab.radius * 0.22 * rightTransitionScale;
    const leftBulgeSize = leftTabHandle * 1.5;
    const rightBulgeSize = rightTabHandle * 1.5;
    const leftBulgeOffset = tab.radius * 0.4 * leftTransitionScale;
    const rightBulgeOffset = tab.radius * 0.4 * rightTransitionScale;

    const leftNeck = add(
        tabCenter,
        add(multiply(tangent, -neckOffset), multiply(bulge, -leftNeckDepth)),
    );
    const leftShoulder = add(
        tabCenter,
        add(multiply(tangent, -shoulderOffset), multiply(bulge, leftShoulderDepth)),
    );
    const apex = add(tabCenter, multiply(bulge, tabDepth));
    const rightShoulder = add(
        tabCenter,
        add(multiply(tangent, shoulderOffset), multiply(bulge, rightShoulderDepth)),
    );
    const rightNeck = add(
        tabCenter,
        add(multiply(tangent, neckOffset), multiply(bulge, -rightNeckDepth)),
    );
    const leftDipHandle = tab.radius * (0.05 + 0.17 * scales.left);
    const rightDipHandle = tab.radius * (0.05 + 0.17 * scales.right);

    mask.push({
        type: 'Cubic',
        control1: subtract(add(from, multiply(tangent, leftDipHandle)), center),
        control2: subtract(add(leftNeck, multiply(tangent, -leftDipHandle)), center),
        to: subtract(leftNeck, center),
        ...edgeIdField(edgeId),
    });
    mask.push({
        type: 'Cubic',
        control1: subtract(add(leftNeck, multiply(tangent, leftTabHandle)), center),
        control2: subtract(
            add(
                add(leftShoulder, multiply(tangent, leftBulgeSize)),
                multiply(bulge, -leftBulgeOffset),
            ),
            center,
        ),
        to: subtract(leftShoulder, center),
        ...edgeIdField(edgeId),
    });
    mask.push({
        type: 'Cubic',
        control1: subtract(
            add(
                add(leftShoulder, multiply(tangent, -leftBulgeSize)),
                multiply(bulge, leftBulgeOffset),
            ),
            center,
        ),
        control2: subtract(add(apex, multiply(tangent, -leftBulgeSize)), center),
        to: subtract(apex, center),
        ...edgeIdField(edgeId),
    });
    mask.push({
        type: 'Cubic',
        control1: subtract(add(apex, multiply(tangent, rightBulgeSize)), center),
        control2: subtract(
            add(
                add(rightShoulder, multiply(tangent, rightBulgeSize)),
                multiply(bulge, rightBulgeOffset),
            ),
            center,
        ),
        to: subtract(rightShoulder, center),
        ...edgeIdField(edgeId),
    });
    mask.push({
        type: 'Cubic',
        control1: subtract(
            add(
                add(rightShoulder, multiply(tangent, -rightBulgeSize)),
                multiply(bulge, -rightBulgeOffset),
            ),
            center,
        ),
        control2: subtract(add(rightNeck, multiply(tangent, -rightTabHandle)), center),
        to: subtract(rightNeck, center),
        ...edgeIdField(edgeId),
    });
    mask.push({
        type: 'Cubic',
        control1: subtract(add(rightNeck, multiply(tangent, rightDipHandle)), center),
        control2: subtract(add(to, multiply(tangent, -rightDipHandle)), center),
        to: subtract(to, center),
        ...edgeIdField(edgeId),
    });
}

function tabScalesForOrientedSpan(tab: TabSpec, piece: number, from: Coord, to: Coord) {
    const startScale = scaledTabProfile(tab.startScale, tab.profileScale);
    const endScale = scaledTabProfile(tab.endScale, tab.profileScale);
    return tabSpanFollowsEdgeDirection(tab, piece, from, to)
        ? {left: startScale, right: endScale}
        : {left: endScale, right: startScale};
}

function pointAlongOrientedTabSpan(tab: TabSpec, piece: number, from: Coord, to: Coord) {
    const centerT = tabSpanFollowsEdgeDirection(tab, piece, from, to)
        ? tab.centerT
        : 1 - tab.centerT;
    return add(from, multiply(subtract(to, from), centerT));
}

function tabSpanFollowsEdgeDirection(tab: TabSpec, piece: number, from: Coord, to: Coord) {
    const endpoints = edgeEndpointsForPiece(tab.edge, piece);
    const sameDirection = distance(from, endpoints.start) + distance(to, endpoints.end);
    const reversedDirection = distance(from, endpoints.end) + distance(to, endpoints.start);
    return sameDirection <= reversedDirection;
}

function scaledTabProfile(endpointScale: number, profileScale: number) {
    return clamp(endpointScale * profileScale, MIN_TAB_PROFILE_SCALE, 1);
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

function contactKey(edge: SharedEdge) {
    const endpoints =
        comparePoints(edge.start, edge.end) <= 0
            ? `${coordKey(edge.start)}:${coordKey(edge.end)}`
            : `${coordKey(edge.end)}:${coordKey(edge.start)}`;
    return [edgeKey(edge.a, edge.b), endpoints, wrapKey(edge.wrap), flipKey(edge.flip)].join(':');
}

function comparePoints(a: Coord, b: Coord) {
    const x = numberKey(a.x) - numberKey(b.x);
    if (x !== 0) return x;
    return numberKey(a.y) - numberKey(b.y);
}

function coordKey(point: Coord) {
    return `${numberKey(point.x)},${numberKey(point.y)}`;
}

function numberKey(value: number) {
    return Math.round(value * 10000);
}

function wrapKey(wrap: Coord | undefined) {
    return wrap ? `${numberKey(wrap.x)},${numberKey(wrap.y)}` : '0,0';
}

function flipKey(flip: SharedEdge['flip']) {
    return flip ? `${flip.x ? 1 : 0},${flip.y ? 1 : 0}` : '0,0';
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

function dot(a: Coord, b: Coord) {
    return a.x * b.x + a.y * b.y;
}

function cross(a: Coord, b: Coord) {
    return a.x * b.y - a.y * b.x;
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

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
