export type Coord = {
    x: number;
    y: number;
};

export type PathSegment =
    | {type: 'Line'; to: Coord; edgeId?: string}
    | {type: 'Cubic'; control1: Coord; control2: Coord; to: Coord; edgeId?: string}
    | {type: 'Quadratic'; control: Coord; to: Coord; edgeId?: string};

export type JigsawGenerationType = 'monotile' | 'tessellated' | 'voronoi';
export type JigsawVoronoiFundamentalShape = 'square' | 'hex' | 'triangle';
export type JigsawTessellatedShape = 'hex' | 'square' | 'rhombus';
export type JigsawSurface = 'plane' | 'torus' | 'mobius';
export type JigsawMobiusOrientation = 'vertical' | 'horizontal';

export type JigsawGrid = {
    cols: number;
    rows: number;
};

export type PieceBounds = {
    left: number;
    top: number;
    width: number;
    height: number;
};

export type JigsawNeighborFlip = {
    x: boolean;
    y: boolean;
};

export type JigsawNeighbor = {
    piece: number;
    offset: Coord;
    flip?: JigsawNeighborFlip;
};

export type JigsawPiece = {
    center: Coord;
    bounds: PieceBounds;
    mask: PathSegment[];
    neighbors: JigsawNeighbor[];
};

export type JigsawBoard = {
    imageSize: {width: number; height: number};
    surfaceSize: {width: number; height: number};
    pieceCount: number;
    grid: JigsawGrid;
    backgroundColor?: string;
    surface?: JigsawSurface;
    mobiusOrientation?: JigsawMobiusOrientation;
    mobiusPairs?: Record<string, number>;
    pieces: JigsawPiece[];
};

export type JigsawBaseBoardOptions = {
    seed: string | number;
    imageSize: {width: number; height: number};
    margin: {width: number; color: string};
    shapesAcross: number;
};

export type JigsawCommonBoardOptions = JigsawBaseBoardOptions & {
    tabs: boolean;
    tabOffset: number;
    dropAreaRatio: number;
    suppressTabsBelowEdgeLengthRatio: number;
};

export type JigsawMonotileBoardOptions = JigsawCommonBoardOptions & {
    type: 'monotile';
    monotileOrigin: Coord;
    clipToBoard: boolean;
};

export type JigsawVoronoiCommonBoardOptions = JigsawCommonBoardOptions & {
    type: 'voronoi';
    fundamentalShape: JigsawVoronoiFundamentalShape;
    jitterRatio: number;
    shapesDown?: number;
};

export type JigsawVoronoiBoardOptions = JigsawVoronoiCommonBoardOptions &
    (
        | {surface: 'plane'; mobiusOrientation: null}
        | {surface: 'torus'; mobiusOrientation: null}
        | {surface: 'mobius'; mobiusOrientation: JigsawMobiusOrientation}
    );

export type JigsawTessellationPaths = {
    red: string;
    blue?: string;
};

export type JigsawTessellatedBoardOptions = JigsawBaseBoardOptions & {
    type: 'tessellated';
    tileShape: JigsawTessellatedShape;
    initialPosition: Coord;
    rotationDegrees: number;
    rhombusAngleDegrees: number;
    paths: JigsawTessellationPaths;
    preset: string;
};

export type JigsawBoardOptions =
    | JigsawMonotileBoardOptions
    | JigsawTessellatedBoardOptions
    | JigsawVoronoiBoardOptions;

export const JIGSAW_IMAGE_SIZE = {width: 720, height: 540} as const;
