import {generatedPuzzleCatalogImages} from './catalogImages.generated.js';

export type PuzzleCatalogImageVariant = {
    readonly targetMaxEdge: number;
    readonly url: string;
    readonly width: number;
    readonly height: number;
};

export const puzzleCatalogDifficultyOrder = ['easy', 'medium', 'hard', 'uncategorized'] as const;

export type PuzzleCatalogDifficulty = (typeof puzzleCatalogDifficultyOrder)[number];

export const puzzleCatalogDifficultyLabels = {
    easy: 'Easy',
    medium: 'Medium',
    hard: 'Hard',
    uncategorized: 'Uncategorized',
} satisfies Record<PuzzleCatalogDifficulty, string>;

export type PuzzleCatalogImage = {
    readonly id: string;
    readonly difficulty: PuzzleCatalogDifficulty;
    readonly title: string;
    readonly credit: string;
    readonly license: string;
    readonly sourceUrl: string;
    readonly thumbnailUrl: string;
    readonly thumbnailWidth: number;
    readonly thumbnailHeight: number;
    readonly originalWidth: number;
    readonly originalHeight: number;
    readonly mimeType: string;
    readonly variants: readonly PuzzleCatalogImageVariant[];
};

export type PuzzleCatalogImageDifficultyGroup = {
    readonly difficulty: PuzzleCatalogDifficulty;
    readonly label: string;
    readonly images: readonly PuzzleCatalogImage[];
};

export const puzzleCatalogImages: readonly PuzzleCatalogImage[] = generatedPuzzleCatalogImages;

export function findPuzzleCatalogImage(id: string) {
    return puzzleCatalogImages.find((image) => image.id === id) ?? null;
}

export function randomPuzzleCatalogImage(random: () => number = Math.random) {
    return puzzleCatalogImages[Math.floor(random() * puzzleCatalogImages.length)] ?? puzzleCatalogImages[0];
}

export function puzzleCatalogImagesByDifficulty(
    images: readonly PuzzleCatalogImage[] = puzzleCatalogImages,
): readonly PuzzleCatalogImageDifficultyGroup[] {
    const grouped = new Map<PuzzleCatalogDifficulty, PuzzleCatalogImage[]>(
        puzzleCatalogDifficultyOrder.map((difficulty) => [difficulty, []]),
    );
    for (const image of images) {
        grouped.get(image.difficulty)?.push(image);
    }
    return puzzleCatalogDifficultyOrder
        .map((difficulty) => ({
            difficulty,
            label: puzzleCatalogDifficultyLabels[difficulty],
            images: grouped.get(difficulty) ?? [],
        }))
        .filter((group) => group.images.length > 0);
}

export function isPuzzleCatalogDifficulty(input: unknown): input is PuzzleCatalogDifficulty {
    return (
        typeof input === 'string' &&
        (puzzleCatalogDifficultyOrder as readonly string[]).includes(input)
    );
}

export function validatePuzzleCatalogImages(images: readonly PuzzleCatalogImage[] = puzzleCatalogImages) {
    const ids = new Set<string>();
    for (const image of images) {
        if (!image.id || ids.has(image.id)) return false;
        ids.add(image.id);
        if (!isPuzzleCatalogDifficulty(image.difficulty)) return false;
        if (!image.title.trim() || !image.credit.trim() || !image.license.trim()) return false;
        if (!isHttpUrl(image.sourceUrl) || !isHttpUrl(image.thumbnailUrl)) return false;
        if (!isPositiveInteger(image.thumbnailWidth) || !isPositiveInteger(image.thumbnailHeight)) return false;
        if (!isPositiveInteger(image.originalWidth) || !isPositiveInteger(image.originalHeight)) return false;
        if (!image.mimeType.startsWith('image/')) return false;
        if (!image.variants.length) return false;
        const targets = new Set<number>();
        for (const variant of image.variants) {
            if (targets.has(variant.targetMaxEdge)) return false;
            targets.add(variant.targetMaxEdge);
            if (!isPositiveInteger(variant.targetMaxEdge)) return false;
            if (!isHttpUrl(variant.url)) return false;
            if (!isPositiveInteger(variant.width) || !isPositiveInteger(variant.height)) return false;
        }
    }
    return images.length > 0;
}

function isPositiveInteger(input: number) {
    return Number.isInteger(input) && input > 0;
}

function isHttpUrl(input: string) {
    try {
        const url = new URL(input);
        return url.protocol === 'https:' || url.protocol === 'http:';
    } catch {
        return false;
    }
}
