import '@umkehr/integration-tests/test-dom';

import {cleanup, fireEvent, render, within} from '@testing-library/react';
import {afterEach, describe, expect, it} from 'vitest';
import {JigsawPresetImagePicker} from './JigsawPresetImagePicker.js';
import type {PuzzleCatalogImage} from './catalogImages.js';

const testImages: PuzzleCatalogImage[] = [
    {
        id: 'alpha',
        difficulty: 'easy',
        title: 'Alpha Image',
        credit: 'Ada',
        license: 'CC BY-SA 4.0',
        sourceUrl: 'https://commons.wikimedia.org/wiki/File:Alpha.jpg',
        thumbnailUrl: 'https://upload.wikimedia.org/alpha-thumb.jpg',
        thumbnailWidth: 320,
        thumbnailHeight: 240,
        originalWidth: 4000,
        originalHeight: 3000,
        mimeType: 'image/jpeg',
        variants: [{targetMaxEdge: 1440, url: 'https://upload.wikimedia.org/alpha.jpg', width: 1440, height: 1080}],
    },
    {
        id: 'beta',
        difficulty: 'hard',
        title: 'Beta Image',
        credit: 'Bea',
        license: 'CC0',
        sourceUrl: 'https://commons.wikimedia.org/wiki/File:Beta.jpg',
        thumbnailUrl: 'https://upload.wikimedia.org/beta-thumb.jpg',
        thumbnailWidth: 320,
        thumbnailHeight: 240,
        originalWidth: 3000,
        originalHeight: 2000,
        mimeType: 'image/jpeg',
        variants: [{targetMaxEdge: 1440, url: 'https://upload.wikimedia.org/beta.jpg', width: 1440, height: 960}],
    },
    {
        id: 'gamma',
        difficulty: 'uncategorized',
        title: 'Gamma Image',
        credit: 'Gus',
        license: 'CC BY 4.0',
        sourceUrl: 'https://commons.wikimedia.org/wiki/File:Gamma.jpg',
        thumbnailUrl: 'https://upload.wikimedia.org/gamma-thumb.jpg',
        thumbnailWidth: 320,
        thumbnailHeight: 240,
        originalWidth: 2800,
        originalHeight: 1800,
        mimeType: 'image/jpeg',
        variants: [{targetMaxEdge: 1440, url: 'https://upload.wikimedia.org/gamma.jpg', width: 1440, height: 926}],
    },
];

afterEach(cleanup);

describe('JigsawPresetImagePicker', () => {
    it('opens the thumbnail modal and selects an image', () => {
        let selected = 'alpha';
        const view = render(
            <JigsawPresetImagePicker
                value={selected}
                images={testImages}
                onChange={(next) => {
                    selected = next;
                }}
            />,
        );

        fireEvent.click(view.getByRole('button', {name: /Alpha Image/}));
        const dialog = view.getByRole('dialog', {name: 'Choose preset'});
        expect(within(dialog).getByRole('heading', {name: 'Easy'})).toBeTruthy();
        expect(within(dialog).getByRole('heading', {name: 'Hard'})).toBeTruthy();
        expect(within(dialog).getByRole('heading', {name: 'Uncategorized'})).toBeTruthy();
        expect(within(dialog).getByRole('button', {name: /Alpha Image/}).getAttribute('aria-pressed')).toBe('true');
        fireEvent.click(within(dialog).getByRole('button', {name: /Beta Image/}));

        expect(selected).toBe('beta');
        expect(view.queryByRole('dialog')).toBeNull();
    });

    it('closes the modal on Escape', () => {
        const view = render(<JigsawPresetImagePicker value="alpha" images={testImages} onChange={() => {}} />);

        fireEvent.click(view.getByRole('button', {name: /Alpha Image/}));
        expect(view.getByRole('dialog', {name: 'Choose preset'})).toBeTruthy();
        fireEvent.keyDown(document, {key: 'Escape'});
        expect(view.queryByRole('dialog')).toBeNull();
    });

    it('falls back to the first image when the selected id is missing', () => {
        const view = render(<JigsawPresetImagePicker value="missing" images={testImages} onChange={() => {}} />);

        expect(view.getByRole('button', {name: /Alpha Image/})).toBeTruthy();
    });
});
