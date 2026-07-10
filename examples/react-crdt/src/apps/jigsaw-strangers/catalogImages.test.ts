import {describe, expect, it} from 'vitest';
import {
    findPuzzleCatalogImage,
    puzzleCatalogImages,
    randomPuzzleCatalogImage,
    validatePuzzleCatalogImages,
} from './catalogImages';

describe('puzzle catalog images', () => {
    it('contains valid Wikimedia Commons preset metadata', () => {
        expect(validatePuzzleCatalogImages()).toBe(true);
        expect(puzzleCatalogImages).toHaveLength(98);
        expect(puzzleCatalogImages.every((image) => image.sourceUrl.startsWith('https://commons.wikimedia.org/wiki/File:'))).toBe(true);
        expect(puzzleCatalogImages.every((image) => image.thumbnailUrl.startsWith('https://upload.wikimedia.org/'))).toBe(true);
    });

    it('finds and randomly selects catalog images', () => {
        expect(findPuzzleCatalogImage(puzzleCatalogImages[0].id)?.title).toBe(puzzleCatalogImages[0].title);
        expect(findPuzzleCatalogImage('missing')).toBeNull();
        expect(randomPuzzleCatalogImage(() => 0).id).toBe(puzzleCatalogImages[0].id);
        expect(randomPuzzleCatalogImage(() => 0.999).id).toBe(puzzleCatalogImages[puzzleCatalogImages.length - 1].id);
    });

    it('rejects malformed catalog metadata', () => {
        expect(validatePuzzleCatalogImages([{...puzzleCatalogImages[0], id: ''}])).toBe(false);
        expect(validatePuzzleCatalogImages([{...puzzleCatalogImages[0], thumbnailUrl: 'javascript:alert(1)'}])).toBe(false);
        expect(validatePuzzleCatalogImages([{...puzzleCatalogImages[0], variants: []}])).toBe(false);
    });
});
