import '../../../../../src/react/test-dom';

import {cleanup, fireEvent, render, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {maxJigsawUploadBytes} from '../jigsaw/jigsawImageProcessing';
import {JigsawStrangersApp} from './JigsawStrangersApp';
import {createPrivateJigsawGameSession, defaultPrivateJigsawGameSettings} from './privateGame';
import {
    listSavedPrivateJigsawGames,
    resetPrivateGamePersistenceForTests,
    savePrivateJigsawGameSession,
} from './privateGamePersistence';
import {installFakeIndexedDb} from './testIndexedDb';

installFakeIndexedDb();

beforeEach(async () => {
    await resetPrivateGamePersistenceForTests();
});

afterEach(async () => {
    cleanup();
    await resetPrivateGamePersistenceForTests();
});

describe('JigsawStrangersApp', () => {
    it('renders home without invite params', async () => {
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
        expect(await view.findByLabelText('Puzzle board placeholder')).toBeTruthy();
        expect(view.getByText('60')).toBeTruthy();
        expect(view.getByText('Voronoi')).toBeTruthy();
        expect(view.getByText('Torus')).toBeTruthy();
        expect(view.getByText('On')).toBeTruthy();
        expect(view.getByText('1 (board)')).toBeTruthy();
        expect(view.getByText('Created locally')).toBeTruthy();
        expect(await listSavedPrivateJigsawGames()).toHaveLength(1);
    });

    it('forces hat boards to the plane surface', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        fireEvent.change(view.getByLabelText('Surface'), {target: {value: 'mobius'}});
        fireEvent.change(view.getByLabelText('Board'), {target: {value: 'hat'}});

        expect(view.getByLabelText('Surface')).toHaveProperty('value', 'plane');
        expect(view.getByLabelText('Surface')).toHaveProperty('disabled', true);
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));
        expect(await view.findByText('Hat monotile')).toBeTruthy();
        expect(view.getByText('Plane')).toBeTruthy();
    });

    it('shows a validation error for oversized images', () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);
        const oversized = new File([new Uint8Array(maxJigsawUploadBytes + 1)], 'huge.png', {type: 'image/png'});

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        fireEvent.change(view.getByLabelText(/Image/), {target: {files: [oversized]}});

        expect(view.getByText('Choose an image smaller than 20 MB.')).toBeTruthy();
    });

    it('navigates from home to saved games', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Saved games'}));
        expect(view.getByRole('heading', {name: 'Saved Games'})).toBeTruthy();
        expect(await view.findByText('No saved games yet.')).toBeTruthy();
    });

    it('lists a created game, resumes it, and shows resumed source text', async () => {
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        fireEvent.click(view.getByRole('button', {name: 'Create private game'}));
        fireEvent.change(view.getByLabelText('Pieces'), {target: {value: '60'}});
        fireEvent.click(view.getByRole('button', {name: 'Start private game'}));
        expect(await view.findByText('Created locally')).toBeTruthy();

        fireEvent.click(view.getByRole('button', {name: 'Home'}));
        fireEvent.click(view.getByRole('button', {name: 'Saved games'}));
        expect(await view.findByRole('heading', {name: 'Saved Games'})).toBeTruthy();
        expect(view.getByText('60 piece Rectangular puzzle')).toBeTruthy();

        fireEvent.click(view.getByRole('button', {name: 'Resume'}));
        expect(await view.findByText('Resumed locally')).toBeTruthy();
        expect(view.getByLabelText('Puzzle board placeholder')).toBeTruthy();
    });

    it('deletes a saved game from the saved-games screen', async () => {
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
                gameId: 'game-delete-ui',
                now: '2026-07-04T12:00:00.000Z',
            }),
        );
        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);
        expect(await view.findByRole('heading', {name: 'Saved Games'})).toBeTruthy();
        expect(view.getByText('120 piece Rectangular puzzle')).toBeTruthy();

        fireEvent.click(view.getByRole('button', {name: 'Delete'}));

        expect(await view.findByText('No saved games yet.')).toBeTruthy();
        expect(await listSavedPrivateJigsawGames()).toEqual([]);
    });

    it('starts on saved games when local games exist and there is no invite', async () => {
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
                gameId: 'game-startup',
                now: '2026-07-04T12:00:00.000Z',
            }),
        );

        const view = render(<JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html" />);

        expect(await view.findByRole('heading', {name: 'Saved Games'})).toBeTruthy();
        expect(await view.findByText('120 piece Rectangular puzzle')).toBeTruthy();
    });

    it('keeps a valid invite in joining even when saved games exist', async () => {
        await savePrivateJigsawGameSession(
            createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
                gameId: 'game-startup',
                now: '2026-07-04T12:00:00.000Z',
            }),
        );

        const view = render(
            <JigsawStrangersApp initialUrl="https://example.test/jigsaw-strangers.html?game=game-1&peer=peer-1" />,
        );

        expect(view.getByRole('heading', {name: 'Joining Game'})).toBeTruthy();
        await waitFor(() => expect(view.queryByRole('heading', {name: 'Saved Games'})).toBeNull());
    });
});
