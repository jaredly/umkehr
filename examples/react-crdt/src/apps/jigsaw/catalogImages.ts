import {generatedPuzzleCatalogImages} from './catalogImages.generated';

export type PuzzleCatalogImageVariant = {
    readonly targetMaxEdge: number;
    readonly url: string;
    readonly width: number;
    readonly height: number;
};

export type PuzzleCatalogImage = {
    readonly id: string;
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

export const puzzleCatalogImages: readonly PuzzleCatalogImage[] = generatedPuzzleCatalogImages;

export function findPuzzleCatalogImage(id: string) {
    return puzzleCatalogImages.find((image) => image.id === id) ?? null;
}

export function randomPuzzleCatalogImage(random: () => number = Math.random) {
    return puzzleCatalogImages[Math.floor(random() * puzzleCatalogImages.length)] ?? puzzleCatalogImages[0];
}

export function validatePuzzleCatalogImages(images: readonly PuzzleCatalogImage[] = puzzleCatalogImages) {
    const ids = new Set<string>();
    for (const image of images) {
        if (!image.id || ids.has(image.id)) return false;
        ids.add(image.id);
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
