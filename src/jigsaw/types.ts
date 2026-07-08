export type Coord = {
    x: number;
    y: number;
};

export type PathSegment =
    | {type: 'Line'; to: Coord}
    | {type: 'Cubic'; control1: Coord; control2: Coord; to: Coord}
    | {type: 'Quadratic'; control: Coord; to: Coord};

export type JigsawGenerationType = 'monotile' | 'voronoi';
export type JigsawLegacyGenerationType = JigsawGenerationType | 'rectangular' | 'hat' | 'hex';
export type JigsawVoronoiFundamentalShape = 'square' | 'hex' | 'triangle';
export type JigsawSurface = 'plane' | 'torus' | 'mobius';
export type JigsawMobiusOrientation = 'vertical' | 'horizontal';
export type JigsawPieceCount = 9 | 12 | 30 | 60 | 120 | 600 | 1000;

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

export type JigsawCommonBoardOptions = {
    tabs: boolean;
    seed: string | number;
    imageSize: {width: number; height: number};
    margin: {width: number; color: string};
    shapesAcross: number;
};

export type JigsawMonotileBoardOptions = JigsawCommonBoardOptions & {
    type: 'monotile';
    monotileOrigin: Coord;
    clipToBoard: boolean;
};

export type JigsawVoronoiCommonBoardOptions = JigsawCommonBoardOptions & {
    type: 'voronoi';
    grid?: JigsawGrid;
    fundamentalShape: JigsawVoronoiFundamentalShape;
    jitterRatio: number;
    dropAreaRatio: number;
    suppressTabsBelowEdgeLengthRatio: number;
};

export type JigsawVoronoiBoardOptions = JigsawVoronoiCommonBoardOptions &
    (
        | {surface: 'plane'; mobiusOrientation: null}
        | {surface: 'torus'; mobiusOrientation: null}
        | {surface: 'mobius'; mobiusOrientation: JigsawMobiusOrientation}
    );

export type JigsawBoardOptions = JigsawMonotileBoardOptions | JigsawVoronoiBoardOptions;

export type JigsawLegacyBoardOptions = {
    pieceCount?: number;
    grid?: JigsawGrid;
    type?: JigsawLegacyGenerationType;
    surface?: JigsawSurface;
    mobiusOrientation?: JigsawMobiusOrientation | null;
    tabs?: boolean;
    seed?: string | number;
    imageSize?: {width: number; height: number};
    margin?: {width: number; color: string};
    shapesAcross?: number;
    fundamentalShape?: JigsawVoronoiFundamentalShape;
    jitterRatio?: number;
    dropAreaRatio?: number;
    suppressTabsBelowEdgeLengthRatio?: number;
    monotileOrigin?: Coord;
    clipToBoard?: boolean;
};

export const JIGSAW_IMAGE_SIZE = {width: 720, height: 540} as const;
