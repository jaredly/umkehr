import {
    artifactFingerprintHash,
    type ArtifactManifestEntry,
    type ArtifactStore,
    type SerializedArtifact,
} from '../../lib/artifacts';
import {
    JIGSAW_IMAGE_SIZE,
    generateJigsawBoard as generateCoreJigsawBoard,
    isJigsawMobiusOrientation,
    isJigsawSurface,
    surfaceForBoard,
    type Coord,
    type JigsawBoard,
    type JigsawBoardOptions as CoreJigsawBoardOptions,
    type JigsawGenerationType as CoreJigsawGenerationType,
    type JigsawMobiusOrientation,
    type JigsawPiece,
    type JigsawSurface,
    type JigsawVoronoiFundamentalShape,
    type PathSegment,
    type PieceBounds,
} from '../../../../../src/jigsaw/index';

export type JigsawImageRef = 'stock:hue' | typeof JIGSAW_ARTIFACT_IMAGE_REF;
export type JigsawPieceCount = 9 | 12 | 30 | 60 | 120 | 600 | 1000;
export type JigsawGenerationType = CoreJigsawGenerationType | 'rectangular' | 'hat' | 'hex';

export type JigsawBoardOptions = CoreJigsawBoardOptions & {
    image?: JigsawImageRef;
    imageName?: string;
};

export type LegacyJigsawBoardOptions = {
    type?: JigsawGenerationType;
    surface?: JigsawSurface;
    mobiusOrientation?: JigsawMobiusOrientation;
    tabs?: boolean;
    seed?: string | number;
    imageSize?: {width: number; height: number};
    image?: JigsawImageRef;
    imageName?: string;
};

export type JigsawBoardArtifact = Omit<JigsawBoard, 'grid'> & {
    id: typeof JIGSAW_BOARD_ARTIFACT_ID;
    title: string;
    image: JigsawImageRef;
    pieceCount: number;
};

export type JigsawImageArtifact = {
    id: typeof JIGSAW_IMAGE_ARTIFACT_ID;
    mimeType: JigsawImageMimeType;
    dataUrl: string;
    width: number;
    height: number;
    originalName?: string;
    catalogAttribution?: {
        title: string;
        credit: string;
        license: string;
        sourceUrl: string;
    };
};

export type JigsawImageMimeType = 'image/jpeg' | 'image/webp';

export {
    JIGSAW_IMAGE_SIZE,
    isJigsawMobiusOrientation,
    isJigsawSurface,
    surfaceForBoard,
    type Coord,
    type JigsawMobiusOrientation,
    type JigsawPiece,
    type JigsawSurface,
    type JigsawVoronoiFundamentalShape,
    type PathSegment,
    type PieceBounds,
};

export const DEFAULT_JIGSAW_PIECE_COUNT: JigsawPieceCount = 12;

export function isJigsawPieceCount(input: unknown): input is JigsawPieceCount {
    return input === 9 || input === 12 || input === 30 || input === 60 || input === 120 || input === 600 || input === 1000;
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

const highResolutionImageMaxEdges: Record<JigsawPieceCount, number> = {
    9: 720,
    12: 720,
    30: 720,
    60: 720,
    120: 1440,
    600: 2160,
    1000: 2880,
};

export const JIGSAW_BOARD_ARTIFACT_ID = 'board';
export const JIGSAW_BOARD_KIND = 'jigsaw-board';
export const JIGSAW_BOARD_VERSION = 2;
export const JIGSAW_IMAGE_ARTIFACT_ID = 'image';
export const JIGSAW_IMAGE_KIND = 'jigsaw-image';
export const JIGSAW_IMAGE_VERSION = 1;
export const JIGSAW_ARTIFACT_IMAGE_REF = 'artifact:image';

export function defaultVoronoiJigsawBoardOptions(
    imageSize: {width: number; height: number} = JIGSAW_IMAGE_SIZE,
): JigsawBoardOptions {
    return {
        type: 'voronoi',
        fundamentalShape: 'square',
        surface: 'plane',
        mobiusOrientation: null,
        imageSize,
        shapesAcross: 4,
        jitterRatio: 0,
        dropAreaRatio: 0,
        tabs: false,
        suppressTabsBelowEdgeLengthRatio: 0.2,
        seed: 'jigsaw',
        margin: {width: 0, color: '#000000'},
    };
}

export function defaultMonotileJigsawBoardOptions(
    imageSize: {width: number; height: number} = JIGSAW_IMAGE_SIZE,
): JigsawBoardOptions {
    return {
        type: 'monotile',
        imageSize,
        shapesAcross: 5,
        monotileOrigin: {x: 0.5, y: 0.5},
        clipToBoard: true,
        tabs: false,
        seed: 'jigsaw',
        margin: {width: 0, color: '#000000'},
    };
}

let loadedBoard = generateJigsawBoard(defaultVoronoiJigsawBoardOptions());
let loadedImage: JigsawImageArtifact | null = null;

export const jigsawArtifactStore: ArtifactStore<JigsawBoardArtifact | JigsawImageArtifact> = {
    get(id) {
        if (id === JIGSAW_BOARD_ARTIFACT_ID) return loadedBoard;
        if (id === JIGSAW_IMAGE_ARTIFACT_ID) return loadedImage;
        return null;
    },
    serialize(id) {
        if (id === JIGSAW_BOARD_ARTIFACT_ID) return serializeBoard(loadedBoard);
        if (id === JIGSAW_IMAGE_ARTIFACT_ID && loadedImage) return serializeImage(loadedImage);
        return null;
    },
    load(artifact) {
        if (
            artifact.id === JIGSAW_BOARD_ARTIFACT_ID &&
            artifact.kind === JIGSAW_BOARD_KIND &&
            artifact.version === JIGSAW_BOARD_VERSION
        ) {
            const board = normalizeJigsawBoardArtifact(artifact.data);
            if (!board) return;
            if (
                artifact.fingerprintHash !== artifactFingerprintHash(artifact.data) &&
                artifact.fingerprintHash !== artifactFingerprintHash(board)
            ) {
                return;
            }
            loadedBoard = board;
            loadedImage = null;
            return;
        }

        if (
            artifact.id === JIGSAW_IMAGE_ARTIFACT_ID &&
            artifact.kind === JIGSAW_IMAGE_KIND &&
            artifact.version === JIGSAW_IMAGE_VERSION
        ) {
            const image = normalizeJigsawImageArtifact(artifact.data);
            if (!image) return;
            if (
                artifact.fingerprintHash !== artifactFingerprintHash(artifact.data) &&
                artifact.fingerprintHash !== artifactFingerprintHash(image)
            ) {
                return;
            }
            loadedImage = image;
        }
    },
    manifest() {
        return loadedImage
            ? [manifestForBoard(loadedBoard), manifestForImage(loadedImage)]
            : [manifestForBoard(loadedBoard)];
    },
    createInitial() {
        loadedBoard = generateJigsawBoard(defaultVoronoiJigsawBoardOptions());
        loadedImage = null;
        return [serializeBoard(loadedBoard)];
    },
};

export function currentJigsawBoard() {
    return loadedBoard;
}

export function currentJigsawImage() {
    return loadedImage;
}

export function generateJigsawBoard(options?: JigsawBoardOptions): JigsawBoardArtifact;
export function generateJigsawBoard(
    pieceCount: JigsawPieceCount,
    options?: LegacyJigsawBoardOptions,
): JigsawBoardArtifact;
export function generateJigsawBoard(
    input: JigsawBoardOptions | JigsawPieceCount = defaultVoronoiJigsawBoardOptions(),
    options: LegacyJigsawBoardOptions = {},
): JigsawBoardArtifact {
    if (typeof input === 'number') {
        const boardOptions = optionsFromLegacyPieceCount(input, options);
        return boardArtifactFromCore(generateCoreJigsawBoard(input, options), boardOptions);
    }
    const boardOptions = input;
    const {image: _image, imageName: _imageName, ...coreOptions} = boardOptions;
    return boardArtifactFromCore(generateCoreJigsawBoard(coreOptions), boardOptions);
}

export function initialJigsawArtifacts(options?: JigsawBoardOptions & {imageArtifact?: JigsawImageArtifact}): SerializedArtifact[];
export function initialJigsawArtifacts(
    pieceCount: JigsawPieceCount,
    options?: LegacyJigsawBoardOptions & {imageArtifact?: JigsawImageArtifact},
): SerializedArtifact[];
export function initialJigsawArtifacts(
    input: (JigsawBoardOptions & {imageArtifact?: JigsawImageArtifact}) | JigsawPieceCount = defaultVoronoiJigsawBoardOptions(),
    options: LegacyJigsawBoardOptions & {imageArtifact?: JigsawImageArtifact} = {},
): SerializedArtifact[] {
    const boardOptions =
        typeof input === 'number'
            ? optionsFromLegacyPieceCount(input, options)
            : withoutImageArtifact(input);
    const imageArtifact = typeof input === 'number' ? options.imageArtifact : input.imageArtifact;
    const resolvedBoardOptions = imageArtifact
        ? boardOptionsForImageArtifact(boardOptions, imageArtifact)
        : boardOptions;
    const board =
        typeof input === 'number'
            ? boardArtifactFromCore(
                  generateCoreJigsawBoard(input, {
                      ...options,
                      imageSize: resolvedBoardOptions.imageSize,
                      mobiusOrientation:
                          isJigsawMobiusOrientation(options.mobiusOrientation)
                              ? options.mobiusOrientation
                              : imageArtifact &&
                                  resolvedBoardOptions.type === 'voronoi' &&
                                  resolvedBoardOptions.surface === 'mobius'
                              ? resolvedBoardOptions.mobiusOrientation
                              : undefined,
                  }),
                  resolvedBoardOptions,
              )
            : generateJigsawBoard(resolvedBoardOptions);
    loadedBoard = board;
    loadedImage = imageArtifact ?? null;
    return loadedImage
        ? [serializeBoard(board), serializeImage(loadedImage)]
        : [serializeBoard(board)];
}

function withoutImageArtifact(options: JigsawBoardOptions & {imageArtifact?: JigsawImageArtifact}): JigsawBoardOptions {
    const {imageArtifact: _imageArtifact, ...boardOptions} = options;
    return boardOptions;
}

function boardOptionsForImageArtifact(
    options: JigsawBoardOptions,
    imageArtifact: JigsawImageArtifact,
): JigsawBoardOptions {
    if (options.type === 'monotile') {
        return {
            ...options,
            image: JIGSAW_ARTIFACT_IMAGE_REF,
            imageSize: contentImageSizeForArtifact(imageArtifact, options),
            imageName: imageArtifact.originalName,
        };
    }
    if (options.surface === 'mobius') {
        const mobiusOrientation = mobiusOrientationForImageArtifact(imageArtifact, options) ?? 'vertical';
        return {
            ...options,
            image: JIGSAW_ARTIFACT_IMAGE_REF,
            mobiusOrientation,
            imageSize: contentImageSizeForArtifact(imageArtifact, {...options, mobiusOrientation}),
            imageName: imageArtifact.originalName,
        };
    }
    return {
        ...options,
        image: JIGSAW_ARTIFACT_IMAGE_REF,
        imageSize: contentImageSizeForArtifact(imageArtifact, options),
        imageName: imageArtifact.originalName,
    };
}

function optionsFromLegacyPieceCount(
    pieceCount: JigsawPieceCount,
    options: LegacyJigsawBoardOptions = {},
): JigsawBoardOptions {
    const imageSize = options.imageSize ?? stockJigsawImageSize(pieceCount);
    const grid = gridForPieceCount(pieceCount);
    const common = {
        imageSize,
        shapesAcross: grid.cols,
        tabs: options.tabs === true,
        seed: options.seed ?? 'jigsaw',
        margin: {width: 0, color: '#000000'},
        ...(options.image ? {image: options.image} : {}),
        ...(options.imageName ? {imageName: options.imageName} : {}),
    };
    if (options.type === 'hat') {
        return {
            ...common,
            type: 'monotile',
            monotileOrigin: {x: 0.5, y: 0.5},
            clipToBoard: true,
        };
    }
    const surface = options.surface === 'torus' || options.surface === 'mobius' ? options.surface : 'plane';
    const fundamentalShape = options.type === 'hex' ? 'hex' : 'square';
    const jitterRatio = options.type === 'voronoi' ? 0.18 : 0;
    if (surface === 'mobius') {
        return {
            ...common,
            type: 'voronoi',
            fundamentalShape,
            surface,
            mobiusOrientation: isJigsawMobiusOrientation(options.mobiusOrientation) ? options.mobiusOrientation : 'vertical',
            jitterRatio,
            dropAreaRatio: 0,
            suppressTabsBelowEdgeLengthRatio: 0.2,
        };
    }
    return {
        ...common,
        type: 'voronoi',
        fundamentalShape,
        surface,
        mobiusOrientation: null,
        jitterRatio,
        dropAreaRatio: 0,
        suppressTabsBelowEdgeLengthRatio: 0.2,
    };
}

export function maxJigsawImageEdgeForPieceCount(pieceCount: JigsawPieceCount) {
    return highResolutionImageMaxEdges[pieceCount];
}

export function processedJigsawImageSize(
    source: {width: number; height: number},
    pieceCount: JigsawPieceCount,
    surface: JigsawSurface | undefined,
) {
    if (
        !Number.isFinite(source.width) ||
        !Number.isFinite(source.height) ||
        source.width <= 0 ||
        source.height <= 0
    ) {
        throw new Error('Could not decode that image.');
    }
    const maxEdge = maxJigsawImageEdgeForPieceCount(pieceCount);
    const scale = Math.min(1, maxEdge / Math.max(source.width, source.height));
    const scaled = {
        width: Math.max(1, Math.round(source.width * scale)),
        height: Math.max(1, Math.round(source.height * scale)),
    };
    if (surface !== 'mobius') return scaled;
    if (scaled.width >= scaled.height) {
        return {
            width: Math.max(2, scaled.width - (scaled.width % 2)),
            height: scaled.height,
        };
    }
    return {
        width: scaled.width,
        height: Math.max(2, scaled.height - (scaled.height % 2)),
    };
}

export function stockJigsawImageSize(pieceCount: JigsawPieceCount) {
    const maxEdge = maxJigsawImageEdgeForPieceCount(pieceCount);
    const scale = maxEdge / Math.max(JIGSAW_IMAGE_SIZE.width, JIGSAW_IMAGE_SIZE.height);
    return {
        width: Math.round(JIGSAW_IMAGE_SIZE.width * scale),
        height: Math.round(JIGSAW_IMAGE_SIZE.height * scale),
    };
}

function contentImageSizeForArtifact(
    image: JigsawImageArtifact,
    options: JigsawBoardOptions,
): {width: number; height: number} {
    const surface = options.type === 'voronoi' ? options.surface : 'plane';
    const expandedSurface =
        options.type === 'voronoi' && options.surface === 'mobius'
            ? options.mobiusOrientation === 'horizontal'
                ? {width: Math.max(1, image.width / 2), height: image.height}
                : {width: image.width, height: Math.max(1, image.height / 2)}
            : {width: image.width, height: image.height};
    const margin = surface === 'torus' ? 0 : normalizedMarginWidth(options.margin.width);
    if (margin <= 0) return expandedSurface;
    if (surface === 'mobius') {
        return {width: expandedSurface.width, height: Math.max(1, expandedSurface.height - margin * 2)};
    }
    return {
        width: Math.max(1, expandedSurface.width - margin * 2),
        height: Math.max(1, expandedSurface.height - margin * 2),
    };
}

function normalizedMarginWidth(input: number) {
    return Number.isFinite(input) ? Math.max(0, Math.round(input)) : 0;
}

function mobiusOrientationForImageArtifact(
    image: JigsawImageArtifact,
    options: JigsawBoardOptions,
): JigsawMobiusOrientation | undefined {
    if (options.type !== 'voronoi' || options.surface !== 'mobius') return undefined;
    return image.width >= image.height ? 'horizontal' : 'vertical';
}

function boardArtifactFromCore(
    board: JigsawBoard,
    options: JigsawBoardOptions = defaultVoronoiJigsawBoardOptions(),
): JigsawBoardArtifact {
    const {grid: _grid, ...artifactBoard} = board;
    return {
        id: JIGSAW_BOARD_ARTIFACT_ID,
        title: jigsawBoardTitle(titlePieceCount(board), options),
        image: options.image ?? 'stock:hue',
        ...artifactBoard,
        pieceCount: board.pieceCount,
    };
}

function titlePieceCount(board: JigsawBoard) {
    return board.surface === 'mobius' && board.mobiusPairs ? board.pieceCount / 2 : board.pieceCount;
}

function serializeBoard(board: JigsawBoardArtifact): SerializedArtifact {
    return {
        ...manifestForBoard(board),
        data: board,
    };
}

function serializeImage(image: JigsawImageArtifact): SerializedArtifact {
    return {
        ...manifestForImage(image),
        data: image,
    };
}

function manifestForBoard(board: JigsawBoardArtifact): ArtifactManifestEntry {
    return {
        id: board.id,
        kind: JIGSAW_BOARD_KIND,
        version: JIGSAW_BOARD_VERSION,
        fingerprintHash: artifactFingerprintHash(board),
    };
}

function manifestForImage(image: JigsawImageArtifact): ArtifactManifestEntry {
    return {
        id: image.id,
        kind: JIGSAW_IMAGE_KIND,
        version: JIGSAW_IMAGE_VERSION,
        fingerprintHash: artifactFingerprintHash(image),
    };
}

function jigsawBoardTitle(pieceCount: number, options: JigsawBoardOptions) {
    const tabs = options.tabs ? 'tabbed ' : '';
    const surface =
        options.type === 'voronoi' && options.surface === 'torus'
            ? 'torus '
            : options.type === 'voronoi' && options.surface === 'mobius'
              ? 'mobius '
              : '';
    const shape = jigsawBoardShapeTitle(options);
    if (options.image === JIGSAW_ARTIFACT_IMAGE_REF && options.imageName) {
        return `${pieceCount} piece ${tabs}${surface}${shape}${options.imageName} puzzle`;
    }
    if (options.image === JIGSAW_ARTIFACT_IMAGE_REF) {
        return `${pieceCount} piece ${tabs}${surface}${shape}image puzzle`;
    }
    return `${pieceCount} piece ${tabs}${surface}${shape}hue puzzle`;
}

function jigsawBoardShapeTitle(options: JigsawBoardOptions) {
    if (options.type === 'monotile') return 'Hat monotile ';
    if (options.fundamentalShape === 'hex' && options.jitterRatio === 0 && options.dropAreaRatio === 0) {
        return 'Hexagons ';
    }
    if (options.fundamentalShape === 'square' && options.jitterRatio === 0 && options.dropAreaRatio === 0) {
        return '';
    }
    return 'Voronoi ';
}

function normalizeJigsawBoardArtifact(input: unknown): JigsawBoardArtifact | null {
    if (!isRecord(input)) return null;
    const pieces = input.pieces;
    if (
        input.id === JIGSAW_BOARD_ARTIFACT_ID &&
        typeof input.title === 'string' &&
        isJigsawImageRef(input.image) &&
        isImageSize(input.imageSize) &&
        (input.surfaceSize === undefined || isImageSize(input.surfaceSize)) &&
        (input.backgroundColor === undefined || isColorString(input.backgroundColor)) &&
        isPositiveInteger(input.pieceCount) &&
        (input.surface === undefined || isJigsawSurface(input.surface)) &&
        (input.mobiusOrientation === undefined || isJigsawMobiusOrientation(input.mobiusOrientation)) &&
        Array.isArray(pieces) &&
        (input.mobiusPairs === undefined || isMobiusPairs(input.mobiusPairs, pieces.length)) &&
        pieces.length === input.pieceCount &&
        pieces.every((piece, index) => isJigsawPieceLike(piece, pieces.length, index)) &&
        (input.surface !== 'mobius' || isMobiusPairs(input.mobiusPairs, pieces.length))
    ) {
        const pieceCount = input.pieceCount;
        return {
            id: input.id,
            title: input.title,
            image: input.image,
            imageSize: input.imageSize,
            surfaceSize: input.surfaceSize ?? legacySurfaceSize(input.imageSize, input.surface),
            pieceCount,
            ...(isColorString(input.backgroundColor) ? {backgroundColor: input.backgroundColor} : {}),
            ...(input.surface === 'torus' || input.surface === 'mobius' ? {surface: input.surface} : {}),
            ...(input.surface === 'mobius'
                ? {
                      mobiusOrientation: isJigsawMobiusOrientation(input.mobiusOrientation)
                          ? input.mobiusOrientation
                          : 'vertical',
                  }
                : {}),
            ...(input.surface === 'mobius' && isMobiusPairs(input.mobiusPairs, pieces.length)
                ? {mobiusPairs: normalizeMobiusPairs(input.mobiusPairs)}
                : {}),
            pieces: pieces.map((piece, index) => normalizeJigsawPiece(piece, pieceCount, index)),
        };
    }
    return null;
}

function normalizeJigsawImageArtifact(input: unknown): JigsawImageArtifact | null {
    if (!isJigsawImageArtifact(input)) return null;
    return {
        id: input.id,
        mimeType: input.mimeType,
        dataUrl: input.dataUrl,
        width: input.width,
        height: input.height,
        ...(input.originalName ? {originalName: input.originalName} : {}),
        ...(input.catalogAttribution ? {catalogAttribution: input.catalogAttribution} : {}),
    };
}

export function isJigsawImageArtifact(input: unknown): input is JigsawImageArtifact {
    return (
        isRecord(input) &&
        input.id === JIGSAW_IMAGE_ARTIFACT_ID &&
        isJigsawImageMimeType(input.mimeType) &&
        typeof input.dataUrl === 'string' &&
        input.dataUrl.startsWith(`data:${input.mimeType};base64,`) &&
        typeof input.width === 'number' &&
        Number.isFinite(input.width) &&
        input.width > 0 &&
        typeof input.height === 'number' &&
        Number.isFinite(input.height) &&
        input.height > 0 &&
        (input.originalName === undefined || typeof input.originalName === 'string') &&
        (
            input.catalogAttribution === undefined ||
            (
                isRecord(input.catalogAttribution) &&
                typeof input.catalogAttribution.title === 'string' &&
                typeof input.catalogAttribution.credit === 'string' &&
                typeof input.catalogAttribution.license === 'string' &&
                typeof input.catalogAttribution.sourceUrl === 'string'
            )
        )
    );
}

function isJigsawImageRef(input: unknown): input is JigsawImageRef {
    return input === 'stock:hue' || input === JIGSAW_ARTIFACT_IMAGE_REF;
}

function isJigsawImageMimeType(input: unknown): input is JigsawImageMimeType {
    return input === 'image/jpeg' || input === 'image/webp';
}

function isColorString(input: unknown): input is string {
    return typeof input === 'string' && input.length > 0;
}

function isJigsawPieceLike(input: unknown, pieceCount: number, index: number) {
    return (
        isRecord(input) &&
        isCoord(input.center) &&
        (input.bounds === undefined || isBounds(input.bounds)) &&
        Array.isArray(input.mask) &&
        input.mask.every(isPathSegment) &&
        Array.isArray(input.neighbors) &&
        input.neighbors.every((neighbor) => isNeighbor(neighbor, pieceCount, index))
    );
}

function normalizeJigsawPiece(
    input: unknown,
    pieceCount: number,
    index: number,
): JigsawPiece {
    const piece = input as Omit<JigsawPiece, 'bounds'> & {bounds?: PieceBounds};
    return {
        center: piece.center,
        bounds: piece.bounds ?? legacyRectangularBounds(pieceCount, index),
        mask: piece.mask,
        neighbors: piece.neighbors.map(normalizeJigsawNeighbor),
    };
}

function isMobiusPairs(input: unknown, pieceCount: number): input is Record<string, number> {
    if (!isRecord(input)) return false;
    const keys = Object.keys(input);
    if (keys.length !== pieceCount) return false;
    const seen = new Set<number>();
    for (const key of keys) {
        if (!/^\d+$/.test(key)) return false;
        const piece = Number(key);
        const paired = input[key];
        if (!isPieceIndex(piece, pieceCount) || !isPieceIndex(paired, pieceCount)) return false;
        if (piece === paired) return false;
        if (input[String(paired)] !== piece) return false;
        seen.add(piece);
    }
    return seen.size === pieceCount;
}

function normalizeMobiusPairs(input: Record<string, number>) {
    return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, value]));
}

function isPieceIndex(input: unknown, pieceCount: number): input is number {
    return typeof input === 'number' && Number.isInteger(input) && input >= 0 && input < pieceCount;
}

function normalizeJigsawNeighbor(neighbor: JigsawPiece['neighbors'][number]): JigsawPiece['neighbors'][number] {
    const flip = neighbor.flip;
    return flip?.x || flip?.y
        ? {piece: neighbor.piece, offset: neighbor.offset, flip: {x: flip.x, y: flip.y}}
        : {piece: neighbor.piece, offset: neighbor.offset};
}

function legacyRectangularBounds(pieceCount: number, index: number) {
    const grid = isJigsawPieceCount(pieceCount) ? gridForPieceCount(pieceCount) : gridForPieceCount(DEFAULT_JIGSAW_PIECE_COUNT);
    const width = JIGSAW_IMAGE_SIZE.width / grid.cols;
    const height = JIGSAW_IMAGE_SIZE.height / grid.rows;
    const row = Math.floor(index / grid.cols);
    const col = index % grid.cols;
    const center = {
        x: (col + 0.5) * width,
        y: (row + 0.5) * height,
    };
    return {
        left: col * width - center.x,
        top: row * height - center.y,
        width,
        height,
    };
}

function legacySurfaceSize(
    imageSize: {width: number; height: number},
    surface: unknown,
): {width: number; height: number} {
    return surface === 'mobius'
        ? {width: imageSize.width, height: Math.max(1, imageSize.height / 2)}
        : imageSize;
}

function isBounds(input: unknown): input is PieceBounds {
    return (
        isRecord(input) &&
        typeof input.left === 'number' &&
        Number.isFinite(input.left) &&
        typeof input.top === 'number' &&
        Number.isFinite(input.top) &&
        typeof input.width === 'number' &&
        Number.isFinite(input.width) &&
        input.width > 0 &&
        typeof input.height === 'number' &&
        Number.isFinite(input.height) &&
        input.height > 0
    );
}

function isNeighbor(input: unknown, pieceCount: number, index: number) {
    return (
        isRecord(input) &&
        typeof input.piece === 'number' &&
        Number.isInteger(input.piece) &&
        input.piece >= 0 &&
        input.piece < pieceCount &&
        input.piece !== index &&
        isCoord(input.offset) &&
        (input.flip === undefined || isFlip(input.flip))
    );
}

function isPositiveInteger(input: unknown): input is number {
    return typeof input === 'number' && Number.isInteger(input) && input > 0;
}

function isFlip(input: unknown): input is {x: boolean; y: boolean} {
    return (
        isRecord(input) &&
        typeof input.x === 'boolean' &&
        typeof input.y === 'boolean'
    );
}

function isPathSegment(input: unknown): input is PathSegment {
    if (!isRecord(input)) return false;
    if (input.type === 'Line') return isCoord(input.to);
    if (input.type === 'Cubic')
        return isCoord(input.control1) && isCoord(input.control2) && isCoord(input.to);
    if (input.type === 'Quadratic') return isCoord(input.control) && isCoord(input.to);
    return false;
}

function isImageSize(input: unknown): input is JigsawBoardArtifact['imageSize'] {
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

function isCoord(input: unknown): input is Coord {
    return (
        isRecord(input) &&
        typeof input.x === 'number' &&
        Number.isFinite(input.x) &&
        typeof input.y === 'number' &&
        Number.isFinite(input.y)
    );
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
