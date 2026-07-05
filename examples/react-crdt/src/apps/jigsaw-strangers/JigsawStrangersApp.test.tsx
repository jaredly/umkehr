import '../../../../../src/react/test-dom';

import {cleanup, fireEvent, render} from '@testing-library/react';
import {afterEach, describe, expect, it} from 'vitest';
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

    it('navigates from home to create and placeholder playing', () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        expect(view.getByRole('heading', {name: 'Create Private Game'})).toBeTruthy();

        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));
        expect(view.getByLabelText('Puzzle board placeholder')).toBeTruthy();
    });

    it('navigates from home to saved games', () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Saved games'}));
        expect(view.getByRole('heading', {name: 'Saved Games'})).toBeTruthy();
        expect(view.getByText('No saved games yet.')).toBeTruthy();
    });
});
