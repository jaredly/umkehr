import '@umkehr/integration-tests/test-dom';

import {cleanup, fireEvent, render, within} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {JigsawBoardCreator} from './JigsawBoardCreator.js';
import {defaultJigsawTessellationPreset} from './tessellationPresets.js';
import {
    defaultMonotileJigsawBoardOptions,
    defaultTessellatedJigsawBoardOptions,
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
        expect(options.tabOffset).toBe(0);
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
        expect(view.getByLabelText('Tab offset')).toHaveProperty('value', '0');
        expect(view.getByRole('button', {name: 'Show debug'})).toHaveProperty(
            'ariaPressed',
            'false',
        );
        expect(view.getByRole('button', {name: 'Download config'})).toBeTruthy();
        expect(view.getByRole('button', {name: 'Download'})).toBeTruthy();
    });

    it('toggles Voronoi center and tab circle debug overlays', () => {
        const options = {
            ...defaultVoronoiJigsawBoardOptions(),
            jitterRatio: 0,
            seed: 'debug-overlay',
        };
        const view = render(<JigsawBoardCreator value={options} onChange={() => {}} />);

        expect(view.container.querySelector('#jigsaw-debug')).toBeNull();
        fireEvent.click(view.getByRole('button', {name: 'Show debug'}));

        expect(view.getByRole('button', {name: 'Hide debug'})).toHaveProperty(
            'ariaPressed',
            'true',
        );
        expect(
            view.container.querySelectorAll('[data-debug="voronoi-centers"] circle'),
        ).toHaveLength(generateJigsawBoard(options).pieces.length);
        expect(
            view.container.querySelectorAll('[data-debug="tab-circles"] circle').length,
        ).toBeGreaterThan(0);

        view.rerender(
            <JigsawBoardCreator value={defaultMonotileJigsawBoardOptions()} onChange={() => {}} />,
        );
        expect(
            view.container.querySelectorAll('[data-debug="voronoi-centers"] circle'),
        ).toHaveLength(0);
        expect(view.container.querySelectorAll('[data-debug="tab-circles"] circle').length).toBe(0);

        fireEvent.click(view.getByRole('button', {name: 'Hide debug'}));
        expect(view.container.querySelector('#jigsaw-debug')).toBeNull();
    });

    it('updates and retains tab offset while tabs are toggled', () => {
        const onChange = vi.fn();
        const options = defaultVoronoiJigsawBoardOptions();
        const view = render(<JigsawBoardCreator value={options} onChange={onChange} />);

        fireEvent.change(view.getByLabelText('Tab offset'), {target: {value: '0.65'}});
        const offsetOptions = onChange.mock.calls.at(-1)?.[0];
        expect(offsetOptions).toMatchObject({tabs: true, tabOffset: 0.65});

        view.rerender(<JigsawBoardCreator value={offsetOptions} onChange={onChange} />);
        fireEvent.click(view.getByLabelText('Tabs'));
        const tabsOff = onChange.mock.calls.at(-1)?.[0];
        expect(tabsOff).toMatchObject({tabs: false, tabOffset: 0.65});

        view.rerender(<JigsawBoardCreator value={tabsOff} onChange={onChange} />);
        expect(view.getByLabelText('Tab offset')).toHaveProperty('disabled', true);
        expect(view.getByLabelText('Tab offset')).toHaveProperty('value', '0.65');
    });

    it('updates preview geometry when tab offset changes', () => {
        const options = {
            ...defaultVoronoiJigsawBoardOptions(),
            jitterRatio: 0,
            seed: 'preview-offset',
        };
        const view = render(<JigsawBoardCreator value={options} onChange={() => {}} />);
        const centered = previewPiecePaths(view.container);

        view.rerender(
            <JigsawBoardCreator value={{...options, tabOffset: 1}} onChange={() => {}} />,
        );

        expect(previewPiecePaths(view.container)).not.toEqual(centered);
    });

    it('tracks shapes across until shapes down is changed explicitly', () => {
        const onChange = vi.fn();
        const options = defaultVoronoiJigsawBoardOptions();
        const view = render(<JigsawBoardCreator value={options} onChange={onChange} />);
        const shapesAcross = view.getByLabelText('Shapes across') as HTMLInputElement;
        const shapesDown = view.getByLabelText('Shapes down') as HTMLInputElement;

        expect(options.shapesDown).toBeUndefined();
        expect(shapesDown.value).toBe(shapesAcross.value);

        fireEvent.change(shapesAcross, {target: {value: '12'}});
        const linked = onChange.mock.calls.at(-1)?.[0];
        expect(linked).toMatchObject({shapesAcross: 12});
        expect(linked.shapesDown).toBeUndefined();

        view.rerender(<JigsawBoardCreator value={linked} onChange={onChange} />);
        expect((view.getByLabelText('Shapes down') as HTMLInputElement).value).toBe('12');

        fireEvent.change(view.getByLabelText('Shapes down'), {target: {value: '8'}});
        const unlinked = onChange.mock.calls.at(-1)?.[0];
        expect(unlinked).toMatchObject({shapesAcross: 12, shapesDown: 8});

        view.rerender(<JigsawBoardCreator value={unlinked} onChange={onChange} />);
        fireEvent.change(view.getByLabelText('Shapes across'), {target: {value: '14'}});
        expect(onChange.mock.calls.at(-1)?.[0]).toMatchObject({shapesAcross: 14, shapesDown: 8});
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

    it('renders monotile controls without tab settings', () => {
        const options = defaultMonotileJigsawBoardOptions();
        const unclippedOptions = {...options, clipToBoard: false};
        const view = render(<JigsawBoardCreator value={options} onChange={() => {}} />);

        expect(options.tabs).toBe(false);
        expect(view.getByLabelText(/Drop small pieces/)).toHaveProperty('disabled', false);
        expect(view.queryByLabelText('Tabs')).toBeNull();
        expect(view.queryByLabelText('Tab offset')).toBeNull();
        expect(view.queryByLabelText(/Suppress small tabs/)).toBeNull();
        expect(view.queryByLabelText('Shapes down')).toBeNull();

        view.rerender(<JigsawBoardCreator value={unclippedOptions} onChange={() => {}} />);

        expect(view.getByLabelText(/Drop small pieces/)).toHaveProperty('disabled', true);
    });

    it('does not carry tab settings between Voronoi and monotile boards', () => {
        const onChange = vi.fn();
        const options = {
            ...defaultVoronoiJigsawBoardOptions(),
            tabs: true,
            tabOffset: 0.65,
        };
        const view = render(<JigsawBoardCreator value={options} onChange={onChange} />);
        const boardTypes = within(view.getByRole('group', {name: 'Board type'}));

        fireEvent.click(boardTypes.getByRole('button', {name: 'Monotile'}));
        const monotile = onChange.mock.calls.at(-1)?.[0];
        expect(monotile).toMatchObject({type: 'monotile', tabs: false, tabOffset: 0});

        view.rerender(<JigsawBoardCreator value={monotile} onChange={onChange} />);
        fireEvent.click(
            within(view.getByRole('group', {name: 'Board type'})).getByRole('button', {
                name: 'Voronoi',
            }),
        );
        expect(onChange.mock.calls.at(-1)?.[0]).toMatchObject({
            type: 'voronoi',
            tabs: true,
            tabOffset: 0,
        });
    });

    it('renders tessellated controls without tab or jitter controls', () => {
        const options = defaultTessellatedJigsawBoardOptions('rhombus');
        const view = render(<JigsawBoardCreator value={options} onChange={() => {}} />);

        expect(
            within(view.getByRole('group', {name: 'Board type'})).getByRole('button', {
                name: 'Tessellated rhombus',
            }),
        ).toHaveProperty('ariaPressed', 'true');
        expect(view.getByLabelText('Initial X (%)')).toHaveProperty('value', '50');
        expect(view.getByLabelText('Initial Y (%)')).toHaveProperty('value', '50');
        expect(view.getByLabelText('Rotation angle')).toBeTruthy();
        expect(view.getByLabelText('Rhombus angle')).toHaveProperty('value', '60');
        expect(view.getByRole('button', {name: 'Rags'})).toHaveProperty('ariaPressed', 'true');
        expect(view.queryByLabelText('Tabs')).toBeNull();
        expect(view.queryByLabelText('Tab offset')).toBeNull();
        expect(view.queryByLabelText('Jitter')).toBeNull();
        expect(view.queryByLabelText('Drop small pieces')).toBeNull();
    });

    it('updates tessellated placement and presets', () => {
        const onChange = vi.fn();
        const options = defaultTessellatedJigsawBoardOptions('hex');
        const view = render(<JigsawBoardCreator value={options} onChange={onChange} />);

        fireEvent.change(view.getByLabelText('Initial X (%)'), {target: {value: '25'}});
        expect(onChange.mock.calls.at(-1)?.[0]).toMatchObject({initialPosition: {x: 0.25, y: 0.5}});

        fireEvent.click(view.getByRole('button', {name: 'Sea Creatures'}));
        expect(onChange.mock.calls.at(-1)?.[0]).toMatchObject({
            type: 'tessellated',
            preset: 'sea-creatures',
        });
    });

    it('preserves common settings when switching tessellated shapes and board types', () => {
        const onChange = vi.fn();
        const options = {
            ...defaultVoronoiJigsawBoardOptions({width: 960, height: 540}),
            shapesAcross: 14,
            seed: 'keep-me',
            margin: {width: 24, color: '#123456'},
        };
        const view = render(<JigsawBoardCreator value={options} onChange={onChange} />);

        fireEvent.click(
            within(view.getByRole('group', {name: 'Board type'})).getByRole('button', {
                name: 'Tessellated square',
            }),
        );
        const square = onChange.mock.calls.at(-1)?.[0];
        expect(square).toMatchObject({
            type: 'tessellated',
            tileShape: 'square',
            imageSize: {width: 960, height: 540},
            shapesAcross: 14,
            seed: 'keep-me',
            margin: {width: 24, color: '#123456'},
        });

        view.rerender(<JigsawBoardCreator value={square} onChange={onChange} />);
        fireEvent.click(
            within(view.getByRole('group', {name: 'Board type'})).getByRole('button', {
                name: 'Tessellated rhombus',
            }),
        );
        expect(onChange.mock.calls.at(-1)?.[0]).toMatchObject({
            type: 'tessellated',
            tileShape: 'rhombus',
            seed: 'keep-me',
        });
    });

    it('loads shape-specific preset paths when switching tessellated shapes', () => {
        const onChange = vi.fn();
        const hex = defaultTessellatedJigsawBoardOptions('hex');
        const view = render(<JigsawBoardCreator value={hex} onChange={onChange} />);

        fireEvent.click(
            within(view.getByRole('group', {name: 'Board type'})).getByRole('button', {
                name: 'Tessellated square',
            }),
        );

        expect(onChange.mock.calls.at(-1)?.[0]).toMatchObject({
            type: 'tessellated',
            tileShape: 'square',
            preset: defaultJigsawTessellationPreset('square').id,
            paths: defaultJigsawTessellationPreset('square').paths,
        });
        expect(onChange.mock.calls.at(-1)?.[0].paths).not.toEqual(hex.paths);
    });

    it('edits custom tiles transactionally in Tessellations Studio', () => {
        const onChange = vi.fn();
        const options = defaultTessellatedJigsawBoardOptions('hex');
        const view = render(<JigsawBoardCreator value={options} onChange={onChange} />);

        fireEvent.click(view.getByRole('button', {name: 'Edit custom tile'}));
        expect(view.getByText('Custom tessellated tile')).toBeTruthy();
        fireEvent.click(view.getByText('Cancel'));
        expect(view.queryByText('Custom tessellated tile')).toBeNull();
        expect(onChange).not.toHaveBeenCalled();

        fireEvent.click(view.getByRole('button', {name: 'Edit custom tile'}));
        fireEvent.click(view.getByText('Apply'));
        expect(onChange.mock.calls.at(-1)?.[0]).toMatchObject({
            type: 'tessellated',
            preset: 'custom',
        });
    });

    it('shows tessellation resource errors while leaving controls editable', () => {
        const options = {
            ...defaultTessellatedJigsawBoardOptions('square', {width: 1, height: 4096}),
            shapesAcross: 80,
        };
        const view = render(<JigsawBoardCreator value={options} onChange={() => {}} />);

        expect(view.getByRole('alert').textContent).toMatch(/source cells; the limit is 4,096/);
        expect(view.getByLabelText('Shapes across')).toHaveProperty('disabled', false);
    });

    it('disables all tessellation editing controls when requested', () => {
        const options = defaultTessellatedJigsawBoardOptions('rhombus');
        const view = render(<JigsawBoardCreator value={options} onChange={() => {}} disabled />);

        for (const label of [
            'Shapes across',
            'Initial X (%)',
            'Initial Y (%)',
            'Rotation angle',
            'Rhombus angle',
            'Seed',
            'Margin',
            'Margin color',
        ]) {
            expect(view.getByLabelText(label)).toHaveProperty('disabled', true);
        }
        for (const name of ['Rags', 'Edit custom tile', 'Randomize seed']) {
            expect(view.getByRole('button', {name})).toHaveProperty('disabled', true);
        }
        for (const button of within(view.getByRole('group', {name: 'Board type'})).getAllByRole(
            'button',
        )) {
            expect(button).toHaveProperty('disabled', true);
        }
    });

    it('downloads the current SVG preview while controls are disabled', async () => {
        const options = defaultVoronoiJigsawBoardOptions();
        const pieceCount = generateJigsawBoard(options).pieceCount;
        const createObjectURL = vi.fn(() => 'blob:jigsaw-preview');
        const revokeObjectURL = vi.fn();
        let clickedDownload = '';
        const click = vi
            .spyOn(window.HTMLAnchorElement.prototype, 'click')
            .mockImplementation(function (this: HTMLAnchorElement) {
                clickedDownload = this.download;
            });
        const originalCreateObjectURL = URL.createObjectURL;
        const originalRevokeObjectURL = URL.revokeObjectURL;
        Object.defineProperty(URL, 'createObjectURL', {configurable: true, value: createObjectURL});
        Object.defineProperty(URL, 'revokeObjectURL', {configurable: true, value: revokeObjectURL});

        try {
            const view = render(
                <JigsawBoardCreator value={options} onChange={() => {}} disabled />,
            );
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
            Object.defineProperty(URL, 'createObjectURL', {
                configurable: true,
                value: originalCreateObjectURL,
            });
            Object.defineProperty(URL, 'revokeObjectURL', {
                configurable: true,
                value: originalRevokeObjectURL,
            });
        }
    });

    it('downloads the current config as reproducible JSON', async () => {
        const options = {
            ...defaultVoronoiJigsawBoardOptions(),
            tabOffset: 0.8,
            seed: 'reported-issue',
        };
        const createObjectURL = vi.fn(() => 'blob:jigsaw-config');
        const revokeObjectURL = vi.fn();
        let clickedDownload = '';
        vi.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(
            function (this: HTMLAnchorElement) {
                clickedDownload = this.download;
            },
        );
        const originalCreateObjectURL = URL.createObjectURL;
        const originalRevokeObjectURL = URL.revokeObjectURL;
        Object.defineProperty(URL, 'createObjectURL', {configurable: true, value: createObjectURL});
        Object.defineProperty(URL, 'revokeObjectURL', {configurable: true, value: revokeObjectURL});

        try {
            const view = render(
                <JigsawBoardCreator value={options} onChange={() => {}} disabled />,
            );
            fireEvent.click(view.getByRole('button', {name: 'Download config'}));

            const blob = createObjectURL.mock.calls[0]?.[0] as Blob;
            expect(blob.type).toBe('application/json;charset=utf-8');
            expect(JSON.parse(await blob.text())).toEqual(options);
            expect(clickedDownload).toBe('jigsaw-board-config.json');
            expect(revokeObjectURL).toHaveBeenCalledWith('blob:jigsaw-config');
        } finally {
            Object.defineProperty(URL, 'createObjectURL', {
                configurable: true,
                value: originalCreateObjectURL,
            });
            Object.defineProperty(URL, 'revokeObjectURL', {
                configurable: true,
                value: originalRevokeObjectURL,
            });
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

function previewPiecePaths(container: HTMLElement) {
    return [...container.querySelectorAll('.documentJigsawPreview path')].map((path) =>
        path.getAttribute('d'),
    );
}
