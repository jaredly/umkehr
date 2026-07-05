import '../../../../../src/react/test-dom';

import {cleanup, fireEvent, render, waitFor} from '@testing-library/react';
import {afterEach, describe, expect, it} from 'vitest';
import {maxJigsawUploadBytes} from '../jigsaw/jigsawImageProcessing';
import {JigsawStrangersApp} from './JigsawStrangersApp';

afterEach(() => {
    cleanup();
});

describe('JigsawStrangersApp', () => {
    it('renders home without invite params', () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        expect(view.getByRole('heading', {name: 'Puzzles With Strangers'})).toBeTruthy();
        expect(view.queryByText('Host')).toBeNull();
        expect(view.queryByText('Disconnect')).toBeNull();
    });

    it('opens a valid invite in the joining state', () => {
        const view = render(
            <JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html?game=game-1&peer=peer-1" />,
        );

        expect(view.getByRole('heading', {name: 'Joining Game'})).toBeTruthy();
        expect(view.getByText('game-1')).toBeTruthy();
        expect(view.getByText('peer-1')).toBeTruthy();
    });

    it('shows an error for partial invite urls and recovers home', () => {
        const view = render(
            <JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html?game=game-1" />,
        );

        expect(view.getByRole('heading', {name: 'Unable To Open Game'})).toBeTruthy();
        fireEvent.click(view.getByRole('button', {name: 'Continue'}));
        expect(view.getByRole('heading', {name: 'Puzzles With Strangers'})).toBeTruthy();
    });

    it('navigates from home to create and starts a private game with selected settings', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        expect(view.getByRole('heading', {name: 'Create Private Game'})).toBeTruthy();

        fireEvent.change(view.getByLabelText('Pieces'), {target: {value: '60'}});
        fireEvent.change(view.getByLabelText('Board'), {target: {value: 'voronoi'}});
        fireEvent.change(view.getByLabelText('Surface'), {target: {value: 'torus'}});
        fireEvent.click(view.getByLabelText('Tabs'));
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));
        expect(view.getByLabelText('Puzzle board placeholder')).toBeTruthy();
        expect(view.getByText('60')).toBeTruthy();
        expect(view.getByText('Voronoi')).toBeTruthy();
        expect(view.getByText('Torus')).toBeTruthy();
        expect(view.getByText('On')).toBeTruthy();
        expect(view.getByText('1 (board)')).toBeTruthy();
        await waitFor(() => expect(view.getByText('Created locally')).toBeTruthy());
    });

    it('forces hat boards to the plane surface', () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        fireEvent.change(view.getByLabelText('Surface'), {target: {value: 'mobius'}});
        fireEvent.change(view.getByLabelText('Board'), {target: {value: 'hat'}});

        expect(view.getByLabelText('Surface')).toHaveProperty('value', 'plane');
        expect(view.getByLabelText('Surface')).toHaveProperty('disabled', true);
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));
        expect(view.getByText('Hat monotile')).toBeTruthy();
        expect(view.getByText('Plane')).toBeTruthy();
    });

    it('shows a validation error for oversized images', () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);
        const oversized = new File([new Uint8Array(maxJigsawUploadBytes + 1)], 'huge.png', {type: 'image/png'});

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        fireEvent.change(view.getByLabelText(/Image/), {target: {files: [oversized]}});

        expect(view.getByText('Choose an image smaller than 20 MB.')).toBeTruthy();
    });

    it('navigates from home to saved games', () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Saved games'}));
        expect(view.getByRole('heading', {name: 'Saved Games'})).toBeTruthy();
        expect(view.getByText('No saved games yet.')).toBeTruthy();
    });
});
