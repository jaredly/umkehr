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
    const aspectRatio = options.imageSize.width / options.imageSize.height;
    const idealAcross = Math.sqrt(target * aspectRatio);
    const idealDown = Math.sqrt(target / aspectRatio);
    const acrossStartStep = Math.ceil(Math.max(minShapesAcross, idealAcross * 0.7) / shapesAcrossStep);
    const acrossEndStep = Math.floor(Math.min(maxShapesAcross, idealAcross * 1.5) / shapesAcrossStep);
    const downStartStep = Math.ceil(Math.max(minShapesAcross, idealDown * 0.7) / shapesAcrossStep);
    const downEndStep = Math.floor(Math.min(maxShapesAcross, idealDown * 1.5) / shapesAcrossStep);
    let best: {
        shapesAcross: number;
        shapesDown: number;
        pieceCount: number;
        distance: number;
        aspectDistance: number;
    } | null = null;

    for (let acrossStep = acrossStartStep; acrossStep <= acrossEndStep; acrossStep++) {
        const shapesAcross = clampShapesAcross(roundShapesAcross(acrossStep * shapesAcrossStep));
        for (let downStep = downStartStep; downStep <= downEndStep; downStep++) {
            const shapesDown = clampShapesAcross(roundShapesAcross(downStep * shapesAcrossStep));
            const pieceCount = pieceCountForCandidate(options, shapesAcross, shapesDown);
            const distance = Math.abs(pieceCount - target);
            const aspectDistance = Math.abs(Math.log(shapesAcross / shapesDown / aspectRatio));
            if (
                best === null ||
                distance < best.distance ||
                (distance === best.distance && aspectDistance < best.aspectDistance) ||
                (distance === best.distance && aspectDistance === best.aspectDistance && pieceCount < best.pieceCount)
            ) {
                best = {shapesAcross, shapesDown, pieceCount, distance, aspectDistance};
            }
        }
    }

    return {
        ...options,
        shapesAcross: best?.shapesAcross ?? options.shapesAcross,
        ...(options.type === 'voronoi' ? {shapesDown: best?.shapesDown ?? options.shapesDown} : {}),
    } as JigsawBoardOptions;
}

function clampShapesAcross(value: number) {
    return Math.max(minShapesAcross, Math.min(maxShapesAcross, value));
}

function roundShapesAcross(value: number) {
    return Math.round(value / shapesAcrossStep) * shapesAcrossStep;
}

function pieceCountForCandidate(options: JigsawBoardOptions, shapesAcross: number, shapesDown: number) {
    if (
        options.type === 'voronoi' &&
        options.surface === 'plane' &&
        options.fundamentalShape === 'square' &&
        options.dropAreaRatio === 0 &&
        options.margin.width === 0
    ) {
        return Math.max(1, Math.ceil(shapesAcross)) * Math.max(1, Math.ceil(shapesDown));
    }
    return generateJigsawBoard({...options, shapesAcross, shapesDown} as JigsawBoardOptions).pieceCount;
}
