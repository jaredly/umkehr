import '@umkehr/integration-tests/test-dom';

import {cleanup, render} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {JigsawBoardArtifact} from './artifacts.js';
import {JigsawMinimap, minimapPieceVisualsForBoard} from './JigsawMinimap.js';

const board = {
    surface: 'plane',
    imageSize: {width: 100, height: 80},
    pieces: [piece(20, 20), piece(60, 40)],
} as JigsawBoardArtifact;

afterEach(cleanup);

describe('JigsawMinimap', () => {
    it('precomputes artifact paths and leaves the stable layer untouched during pan and drag', () => {
        const visuals = minimapPieceVisualsForBoard(board);
        expect(visuals.map((visual) => visual.path)).toEqual([
            'M -5 -5 L 5 -5 L 5 5 L -5 5 Z',
            'M -5 -5 L 5 -5 L 5 5 L -5 5 Z',
        ]);

        const positions = new Map([
            [0, {x: 10, y: 10}],
            [1, {x: 50, y: 30}],
        ]);
        const props = {
            board,
            boardSpace: {width: 120, height: 100},
            imageOffset: {x: 10, y: 10},
            imageSize: {width: 100, height: 80},
            renderedPositions: positions,
            placedPieces: new Set([0, 1]),
            viewport: {panX: 0, panY: 0, zoom: 1},
            viewportSize: {width: 60, height: 40},
            dragging: false,
            setDragging: vi.fn(),
            recenter: vi.fn(),
        };
        const view = render(<JigsawMinimap {...props} />);
        const stableLayer = view.container.querySelector('[data-minimap-layer="stable"]')!;
        const stablePieceOne = stableLayer.querySelector('[data-minimap-piece="1"]');

        view.rerender(<JigsawMinimap {...props} viewport={{panX: -20, panY: -10, zoom: 1.2}} />);
        expect(view.container.querySelector('[data-minimap-layer="stable"]')).toBe(stableLayer);
        expect(stableLayer.querySelector('[data-minimap-piece="1"]')).toBe(stablePieceOne);

        view.rerender(
            <JigsawMinimap {...props} activePositions={new Map([[0, {x: 22, y: 18}]])} />,
        );
        const activeLayer = view.container.querySelector('[data-minimap-layer="active"]')!;
        expect(stableLayer.querySelector('[data-minimap-piece="0"]')).toBeNull();
        expect(stableLayer.querySelector('[data-minimap-piece="1"]')).toBe(stablePieceOne);
        expect(
            activeLayer.querySelector('[data-minimap-piece="0"]')?.getAttribute('transform'),
        ).toBe('translate(32 28)');

        view.rerender(
            <JigsawMinimap {...props} activePositions={new Map([[0, {x: 28, y: 24}]])} />,
        );
        expect(stableLayer.querySelector('[data-minimap-piece="1"]')).toBe(stablePieceOne);
        expect(
            activeLayer.querySelector('[data-minimap-piece="0"]')?.getAttribute('transform'),
        ).toBe('translate(38 34)');
    });
});

function piece(x: number, y: number) {
    return {
        center: {x, y},
        bounds: {left: -5, top: -5, width: 10, height: 10},
        mask: [
            {type: 'Line', to: {x: -5, y: -5}},
            {type: 'Line', to: {x: 5, y: -5}},
            {type: 'Line', to: {x: 5, y: 5}},
            {type: 'Line', to: {x: -5, y: 5}},
        ],
        neighbors: [],
    };
}
