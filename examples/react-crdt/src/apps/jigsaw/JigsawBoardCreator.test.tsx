import '../../../../../src/react/test-dom';

import {cleanup, fireEvent, render} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {JigsawBoardCreator} from './JigsawBoardCreator';
import {
    defaultMonotileJigsawBoardOptions,
    defaultVoronoiJigsawBoardOptions,
    generateJigsawBoard,
} from './model';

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
