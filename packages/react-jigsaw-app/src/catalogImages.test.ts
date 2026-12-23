import {describe, expect, it} from 'vitest';
import {
    findPuzzleCatalogImage,
    isPuzzleCatalogDifficulty,
    puzzleCatalogImagesByDifficulty,
    puzzleCatalogImages,
    randomPuzzleCatalogImage,
    validatePuzzleCatalogImages,
    type PuzzleCatalogImage,
} from './catalogImages.js';
import {catalogImageVariantForTargetMaxEdge} from './catalogImageProcessing.js';

describe('jigsaw puzzle catalog images', () => {
    it('contains valid generated Wikimedia Commons metadata', () => {
        expect(validatePuzzleCatalogImages()).toBe(true);
        expect(puzzleCatalogImages).toHaveLength(139);
        expect(puzzleCatalogImages.every((image) => isPuzzleCatalogDifficulty(image.difficulty))).toBe(true);
        expect(puzzleCatalogImages.every((image) => image.sourceUrl.startsWith('https://commons.wikimedia.org/wiki/File:'))).toBe(true);
        expect(puzzleCatalogImages.every((image) => image.thumbnailUrl.startsWith('https://upload.wikimedia.org/'))).toBe(true);
        expect(
            puzzleCatalogImages.every((image) =>
                [1440, 2200, 3000].every((targetMaxEdge) =>
                    image.variants.some((variant) => variant.targetMaxEdge === targetMaxEdge),
                ),
            ),
        ).toBe(true);
    });

    it('finds and randomly selects catalog images', () => {
        expect(findPuzzleCatalogImage(puzzleCatalogImages[0].id)?.title).toBe(puzzleCatalogImages[0].title);
        expect(findPuzzleCatalogImage('missing')).toBeNull();
        expect(randomPuzzleCatalogImage(() => 0).id).toBe(puzzleCatalogImages[0].id);
        expect(randomPuzzleCatalogImage(() => 0.999).id).toBe(puzzleCatalogImages[puzzleCatalogImages.length - 1].id);
    });

    it('rejects malformed catalog metadata', () => {
        const [image] = puzzleCatalogImages;
        expect(validatePuzzleCatalogImages([{...image, id: ''}])).toBe(false);
        expect(validatePuzzleCatalogImages([{...image, difficulty: 'expert'} as unknown as PuzzleCatalogImage])).toBe(false);
        expect(validatePuzzleCatalogImages([{...image, thumbnailUrl: 'javascript:alert(1)'}])).toBe(false);
        expect(validatePuzzleCatalogImages([{...image, variants: []}])).toBe(false);
        expect(validatePuzzleCatalogImages([{...image, variants: [{...image.variants[0], width: 0}]}])).toBe(false);
    });

    it('groups catalog images by difficulty in stable order', () => {
        const [image] = puzzleCatalogImages;
        const groups = puzzleCatalogImagesByDifficulty([
            {...image, id: 'hard-a', difficulty: 'hard'},
            {...image, id: 'easy-a', difficulty: 'easy'},
            {...image, id: 'hard-b', difficulty: 'hard'},
            {...image, id: 'uncategorized-a', difficulty: 'uncategorized'},
        ]);

        expect(groups.map((group) => group.difficulty)).toEqual(['easy', 'hard', 'uncategorized']);
        expect(groups.find((group) => group.difficulty === 'hard')?.images.map((groupImage) => groupImage.id)).toEqual([
            'hard-a',
            'hard-b',
        ]);
    });

    it('selects the smallest useful image variant', () => {
        const image: PuzzleCatalogImage = {
            id: 'test',
            difficulty: 'medium',
            title: 'Test',
            credit: 'Credit',
            license: 'License',
            sourceUrl: 'https://commons.wikimedia.org/wiki/File:Test.jpg',
            thumbnailUrl: 'https://upload.wikimedia.org/test/thumb.jpg',
            thumbnailWidth: 320,
            thumbnailHeight: 240,
            originalWidth: 4000,
            originalHeight: 3000,
            mimeType: 'image/jpeg',
            variants: [
                {targetMaxEdge: 1440, url: 'https://upload.wikimedia.org/test/1440.jpg', width: 1440, height: 1080},
                {targetMaxEdge: 2200, url: 'https://upload.wikimedia.org/test/2200.jpg', width: 2200, height: 1650},
                {targetMaxEdge: 3000, url: 'https://upload.wikimedia.org/test/3000.jpg', width: 3000, height: 2250},
            ],
        };

        expect(catalogImageVariantForTargetMaxEdge(image, 1200).url).toContain('1440');
        expect(catalogImageVariantForTargetMaxEdge(image, 2200).url).toContain('2200');
        expect(catalogImageVariantForTargetMaxEdge(image, 2800).url).toContain('3000');
        expect(catalogImageVariantForTargetMaxEdge(image, 4000).url).toContain('3000');
    });
});
