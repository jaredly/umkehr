import {describe, expect, it} from 'vitest';
import {
    findPuzzleCatalogImage,
    puzzleCatalogImages,
    randomPuzzleCatalogImage,
    validatePuzzleCatalogImages,
} from './catalogImages';

describe('puzzle catalog images', () => {
    it('contains valid image-only NASA ISS wallpaper metadata', () => {
        expect(validatePuzzleCatalogImages()).toBe(true);
        expect(puzzleCatalogImages.length).toBeGreaterThanOrEqual(3);
        expect(puzzleCatalogImages.every((image) => image.credit === 'NASA')).toBe(true);
        expect(puzzleCatalogImages.every((image) => image.sourceUrl.includes('desktop-and-mobile-wallpapers'))).toBe(true);
        expect(puzzleCatalogImages.every((image) => image.imageUrl.includes('image-only'))).toBe(true);
    });

    it('finds and randomly selects catalog images', () => {
        expect(findPuzzleCatalogImage('nasa-iss-aurora-glow')?.title).toBe('Aurora Glow');
        expect(findPuzzleCatalogImage('missing')).toBeNull();
        expect(randomPuzzleCatalogImage(() => 0).id).toBe(puzzleCatalogImages[0].id);
        expect(randomPuzzleCatalogImage(() => 0.999).id).toBe(puzzleCatalogImages[puzzleCatalogImages.length - 1].id);
    });

    it('rejects malformed catalog metadata', () => {
        expect(validatePuzzleCatalogImages([{...puzzleCatalogImages[0], id: ''}])).toBe(false);
        expect(validatePuzzleCatalogImages([{...puzzleCatalogImages[0], imageUrl: 'javascript:alert(1)'}])).toBe(false);
        expect(validatePuzzleCatalogImages([{...puzzleCatalogImages[0], width: 0}])).toBe(false);
    });
});
