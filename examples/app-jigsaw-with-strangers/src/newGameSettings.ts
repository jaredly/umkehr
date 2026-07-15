import {
    defaultVoronoiJigsawBoardOptions,
    generateJigsawBoard,
    type JigsawBoardOptions,
} from '@umkehr/react-jigsaw-app';

export type JigsawStrangersImageSource = 'preset' | 'stock' | 'custom';
export type JigsawStrangersPuzzleSize = 'small' | 'medium' | 'large' | 'huge';
export type JigsawStrangersTileShape = 'square' | 'irregular';

export const jigsawStrangersPuzzleSizeTargets = {
    small: 30,
    medium: 80,
    large: 200,
    huge: 500,
} as const satisfies Record<JigsawStrangersPuzzleSize, number>;

const minShapesAcross = 2;
const maxShapesAcross = 80;
const shapesAcrossStep = 0.25;

export function stockJigsawImageSize() {
    return {...defaultVoronoiJigsawBoardOptions().imageSize};
}

export function simplifiedJigsawBoardOptions({
    imageSize,
    size,
    tileShape,
    seed = Math.random().toString(36).slice(2),
}: {
    imageSize: {width: number; height: number};
    size: JigsawStrangersPuzzleSize;
    tileShape: JigsawStrangersTileShape;
    seed?: string | number;
}): JigsawBoardOptions {
    const base = defaultVoronoiJigsawBoardOptions(imageSize);
    return closestJigsawBoardOptionsForTarget(
        {
            ...base,
            type: 'voronoi',
            surface: 'plane',
            mobiusOrientation: null,
            fundamentalShape: 'square',
            dropAreaRatio: 0,
            tabs: true,
            suppressTabsBelowEdgeLengthRatio: 0.3,
            jitterRatio: tileShape === 'square' ? 0 : 0.5,
            seed,
        },
        jigsawStrangersPuzzleSizeTargets[size],
    );
}

export function closestJigsawBoardOptionsForTarget(
    options: JigsawBoardOptions,
    targetPieceCount: number,
): JigsawBoardOptions {
    const target = Number.isFinite(targetPieceCount) && targetPieceCount > 0
        ? targetPieceCount
        : jigsawStrangersPuzzleSizeTargets.medium;
    const root = Math.sqrt(target);
    const start = Math.max(minShapesAcross, root * 0.7);
    const end = Math.min(maxShapesAcross, root * 1.5);
    const startStep = Math.ceil(start / shapesAcrossStep);
    const endStep = Math.floor(end / shapesAcrossStep);
    let best: {shapesAcross: number; pieceCount: number; distance: number} | null = null;

    for (let step = startStep; step <= endStep; step++) {
        const shapesAcross = clampShapesAcross(roundShapesAcross(step * shapesAcrossStep));
        const pieceCount = pieceCountForCandidate(options, shapesAcross);
        const distance = Math.abs(pieceCount - target);
        if (
            best === null ||
            distance < best.distance ||
            (distance === best.distance &&
                (pieceCount < best.pieceCount ||
                    (pieceCount === best.pieceCount && shapesAcross < best.shapesAcross)))
        ) {
            best = {shapesAcross, pieceCount, distance};
        }
    }

    return {
        ...options,
        shapesAcross: best?.shapesAcross ?? options.shapesAcross,
    } as JigsawBoardOptions;
}

function clampShapesAcross(value: number) {
    return Math.max(minShapesAcross, Math.min(maxShapesAcross, value));
}

function roundShapesAcross(value: number) {
    return Math.round(value / shapesAcrossStep) * shapesAcrossStep;
}

function pieceCountForCandidate(options: JigsawBoardOptions, shapesAcross: number) {
    if (
        options.type === 'voronoi' &&
        options.surface === 'plane' &&
        options.fundamentalShape === 'square' &&
        options.dropAreaRatio === 0
    ) {
        const edgeLength = options.imageSize.width / shapesAcross;
        const cols = Math.max(1, Math.ceil(options.imageSize.width / edgeLength));
        const rows = Math.max(1, Math.ceil(options.imageSize.height / edgeLength));
        return cols * rows;
    }
    return generateJigsawBoard({...options, shapesAcross} as JigsawBoardOptions).pieceCount;
}
