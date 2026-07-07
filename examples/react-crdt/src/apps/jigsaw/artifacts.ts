import {
    artifactFingerprintHash,
    type ArtifactManifestEntry,
    type ArtifactStore,
    type SerializedArtifact,
} from '../../lib/artifacts';
import {
    DEFAULT_JIGSAW_PIECE_COUNT,
    JIGSAW_IMAGE_SIZE,
    generateJigsawBoard as generateCoreJigsawBoard,
    gridForPieceCount,
    isJigsawMobiusOrientation,
    isJigsawPieceCount,
    isJigsawSurface,
    surfaceForBoard,
    type Coord,
    type JigsawBoard,
    type JigsawBoardOptions as CoreJigsawBoardOptions,
    type JigsawGenerationType,
    type JigsawMobiusOrientation,
    type JigsawPiece,
    type JigsawPieceCount,
    type JigsawSurface,
    type PathSegment,
    type PieceBounds,
} from '../../../../../src/jigsaw/index';

export type JigsawImageRef = 'stock:hue' | typeof JIGSAW_ARTIFACT_IMAGE_REF;

export type JigsawBoardOptions = CoreJigsawBoardOptions & {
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
    DEFAULT_JIGSAW_PIECE_COUNT,
    JIGSAW_IMAGE_SIZE,
    gridForPieceCount,
    isJigsawMobiusOrientation,
    isJigsawPieceCount,
    isJigsawSurface,
    surfaceForBoard,
    type Coord,
    type JigsawGenerationType,
    type JigsawMobiusOrientation,
    type JigsawPiece,
    type JigsawPieceCount,
    type JigsawSurface,
    type PathSegment,
    type PieceBounds,
};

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

let loadedBoard = generateJigsawBoard(DEFAULT_JIGSAW_PIECE_COUNT);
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
        loadedBoard = generateJigsawBoard(DEFAULT_JIGSAW_PIECE_COUNT);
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

export function generateJigsawBoard(
    pieceCount: JigsawPieceCount,
    options: JigsawBoardOptions = {},
): JigsawBoardArtifact {
    const {image: _image, imageName: _imageName, ...coreOptions} = options;
    return boardArtifactFromCore(generateCoreJigsawBoard(pieceCount, coreOptions), options);
}

export function initialJigsawArtifacts(
    pieceCount: JigsawPieceCount,
    options: JigsawBoardOptions & {imageArtifact?: JigsawImageArtifact} = {},
): SerializedArtifact[] {
    const imageMobiusOrientation = options.imageArtifact
        ? mobiusOrientationForImageArtifact(options.imageArtifact, options)
        : undefined;
    const boardOptions: JigsawBoardOptions = options.imageArtifact
        ? {
              ...options,
              image: JIGSAW_ARTIFACT_IMAGE_REF,
              mobiusOrientation: imageMobiusOrientation,
              imageSize: boardImageSizeForArtifact(
                  options.imageArtifact,
                  options.surface,
                  imageMobiusOrientation,
              ),
              imageName: options.imageArtifact.originalName,
          }
        : {
              ...options,
              imageSize: options.imageSize ?? stockJigsawImageSize(pieceCount),
          };
    const board = generateJigsawBoard(pieceCount, boardOptions);
    loadedBoard = board;
    loadedImage = options.imageArtifact ?? null;
    return loadedImage
        ? [serializeBoard(board), serializeImage(loadedImage)]
        : [serializeBoard(board)];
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

function boardImageSizeForArtifact(
    image: JigsawImageArtifact,
    surface: JigsawSurface | undefined,
    mobiusOrientation: JigsawMobiusOrientation | undefined,
): {width: number; height: number} {
    if (surface !== 'mobius') return {width: image.width, height: image.height};
    return mobiusOrientation === 'horizontal'
        ? {width: Math.max(1, image.width / 2), height: image.height}
        : {width: image.width, height: Math.max(1, image.height / 2)};
}

function mobiusOrientationForImageArtifact(
    image: JigsawImageArtifact,
    options: JigsawBoardOptions,
): JigsawMobiusOrientation | undefined {
    if (options.surface !== 'mobius') return options.mobiusOrientation;
    if (isJigsawMobiusOrientation(options.mobiusOrientation)) return options.mobiusOrientation;
    return image.width >= image.height ? 'horizontal' : 'vertical';
}

function boardArtifactFromCore(
    board: JigsawBoard,
    options: JigsawBoardOptions = {},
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
        options.surface === 'torus' ? 'torus ' : options.surface === 'mobius' ? 'mobius ' : '';
    const shape =
        options.type === 'voronoi'
            ? 'Voronoi '
            : options.type === 'hat'
              ? 'Hat monotile '
              : options.type === 'hex'
                ? 'Hexagons '
                : '';
    if (options.image === JIGSAW_ARTIFACT_IMAGE_REF && options.imageName) {
        return `${pieceCount} piece ${tabs}${surface}${shape}${options.imageName} puzzle`;
    }
    if (options.image === JIGSAW_ARTIFACT_IMAGE_REF) {
        return `${pieceCount} piece ${tabs}${surface}${shape}image puzzle`;
    }
    return `${pieceCount} piece ${tabs}${surface}${shape}hue puzzle`;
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
