import '@umkehr/integration-tests/test-dom';

import {cleanup, fireEvent, render} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {JigsawBoardCreator} from './JigsawBoardCreator.js';
import {
    defaultMonotileJigsawBoardOptions,
    defaultVoronoiJigsawBoardOptions,
    generateJigsawBoard,
} from './model.js';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('JigsawBoardCreator', () => {
    it('uses the updated Voronoi defaults', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.5);

        const options = defaultVoronoiJigsawBoardOptions();

        expect(options.shapesAcross).toBe(10);
        expect(options.jitterRatio).toBe(0.7);
        expect(options.suppressTabsBelowEdgeLengthRatio).toBe(0.3);
        expect(options.seed).toBe('i');
    });

    it('renders a board SVG preview with piece-count metadata', () => {
        const options = defaultVoronoiJigsawBoardOptions();
        const pieceCount = generateJigsawBoard(options).pieceCount;
        const view = render(<JigsawBoardCreator value={options} onChange={() => {}} />);

        expect(view.container.querySelector('svg')).toBeTruthy();
        expect(view.container.querySelector('#jigsaw-pieces')).toBeTruthy();
        expect(view.container.querySelector('#jigsaw-deduplicated-edges')).toBeNull();
        expect(view.getByText(`${pieceCount.toLocaleString()} pieces`)).toBeTruthy();
        expect(view.getByLabelText('Tabs')).toHaveProperty('checked', true);
        expect(view.getByRole('button', {name: 'Download'})).toBeTruthy();
    });

    it('updates the preview SVG dimensions when image size changes', () => {
        const options = {
            ...defaultVoronoiJigsawBoardOptions({width: 720, height: 540}),
            tabs: false,
        };
        const view = render(<JigsawBoardCreator value={options} onChange={() => {}} />);
        const initial = previewSvgSize(view.container);

        view.rerender(
            <JigsawBoardCreator
                value={{...options, imageSize: {width: 960, height: 1440}}}
                onChange={() => {}}
            />,
        );

        expect(previewSvgSize(view.container)).not.toEqual(initial);
        expect(previewSvgSize(view.container)).toEqual({width: 960, height: 1440});
    });

    it('renders monotile small-piece sliders', () => {
        const options = defaultMonotileJigsawBoardOptions();
        const unclippedOptions = {...options, clipToBoard: false};
        const view = render(<JigsawBoardCreator value={options} onChange={() => {}} />);

        expect(view.getByLabelText(/Drop small pieces/)).toHaveProperty('disabled', false);
        expect(view.getByLabelText(/Suppress small tabs/)).toHaveProperty('disabled', false);

        view.rerender(<JigsawBoardCreator value={unclippedOptions} onChange={() => {}} />);

        expect(view.getByLabelText(/Drop small pieces/)).toHaveProperty('disabled', true);
        expect(view.getByLabelText(/Suppress small tabs/)).toHaveProperty('disabled', false);
    });

    it('downloads the current SVG preview while controls are disabled', async () => {
        const options = defaultVoronoiJigsawBoardOptions();
        const pieceCount = generateJigsawBoard(options).pieceCount;
        const createObjectURL = vi.fn(() => 'blob:jigsaw-preview');
        const revokeObjectURL = vi.fn();
        let clickedDownload = '';
        const click = vi.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(function (
            this: HTMLAnchorElement,
        ) {
            clickedDownload = this.download;
        });
        const originalCreateObjectURL = URL.createObjectURL;
        const originalRevokeObjectURL = URL.revokeObjectURL;
        Object.defineProperty(URL, 'createObjectURL', {configurable: true, value: createObjectURL});
        Object.defineProperty(URL, 'revokeObjectURL', {configurable: true, value: revokeObjectURL});

        try {
            const view = render(<JigsawBoardCreator value={options} onChange={() => {}} disabled />);
            const button = view.getByRole('button', {name: 'Download'}) as HTMLButtonElement;

            expect(button.disabled).toBe(false);
            fireEvent.click(button);

            expect(createObjectURL).toHaveBeenCalledTimes(1);
            const blob = createObjectURL.mock.calls[0]?.[0] as Blob;
            expect(blob.type).toBe('image/svg+xml;charset=utf-8');
            const svg = await blob.text();
            expect(svg).toContain('<svg');
            expect(svg).toContain('id="jigsaw-deduplicated-edges"');
            expect(clickedDownload).toBe(`jigsaw-board-${pieceCount}-pieces.svg`);
            expect(click).toHaveBeenCalledTimes(1);
            expect(revokeObjectURL).toHaveBeenCalledWith('blob:jigsaw-preview');
        } finally {
            Object.defineProperty(URL, 'createObjectURL', {configurable: true, value: originalCreateObjectURL});
            Object.defineProperty(URL, 'revokeObjectURL', {configurable: true, value: originalRevokeObjectURL});
        }
    });
});

function previewSvgSize(container: HTMLElement) {
    const svg = container.querySelector('.documentJigsawPreview svg');
    expect(svg).toBeTruthy();
    return {
        width: Number(svg?.getAttribute('width')),
        height: Number(svg?.getAttribute('height')),
    };
}
