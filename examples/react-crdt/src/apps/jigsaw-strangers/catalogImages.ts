export type PuzzleCatalogImage = {
    id: string;
    title: string;
    credit: string;
    license: string;
    sourceUrl: string;
    imageUrl: string;
    width: number;
    height: number;
};

const nasaIssWallpapersSource =
    'https://www.nasa.gov/international-space-station/desktop-and-mobile-wallpapers/';

export const puzzleCatalogImages: PuzzleCatalogImage[] = [
    {
        id: 'nasa-iss-aurora-glow',
        title: 'Aurora Glow',
        credit: 'NASA',
        license: 'NASA image use policy',
        sourceUrl: nasaIssWallpapersSource,
        imageUrl:
            'https://www.nasa.gov/wp-content/uploads/2026/03/aurora-glow-%E2%80%93-desktop-%E2%80%93-image-only.png',
        width: 1000,
        height: 563,
    },
    {
        id: 'nasa-iss-stormy-skies',
        title: 'Stormy Skies',
        credit: 'NASA',
        license: 'NASA image use policy',
        sourceUrl: nasaIssWallpapersSource,
        imageUrl:
            'https://www.nasa.gov/wp-content/uploads/2026/03/stormy-skies-%E2%80%93-desktop-%E2%80%93-image-only.png',
        width: 1000,
        height: 563,
    },
    {
        id: 'nasa-iss-glowing-river',
        title: 'A Glowing River',
        credit: 'NASA',
        license: 'NASA image use policy',
        sourceUrl: nasaIssWallpapersSource,
        imageUrl:
            'https://www.nasa.gov/wp-content/uploads/2026/03/a-glowing-river-%E2%80%93-desktop-%E2%80%93-image-only.png',
        width: 1000,
        height: 563,
    },
];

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
        if (!isHttpUrl(image.sourceUrl) || !isHttpUrl(image.imageUrl)) return false;
        if (!Number.isInteger(image.width) || image.width <= 0) return false;
        if (!Number.isInteger(image.height) || image.height <= 0) return false;
    }
    return images.length > 0;
}

function isHttpUrl(input: string) {
    try {
        const url = new URL(input);
        return url.protocol === 'https:' || url.protocol === 'http:';
    } catch {
        return false;
    }
}
