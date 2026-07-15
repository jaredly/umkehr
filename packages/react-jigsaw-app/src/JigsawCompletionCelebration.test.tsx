import '@umkehr/integration-tests/test-dom';

import {cleanup, render, waitFor} from '@testing-library/react';
import {afterEach, describe, expect, it} from 'vitest';
import {JigsawCompletionCelebrationLayer} from './JigsawBoard.js';

afterEach(() => {
    cleanup();
});

describe('JigsawCompletionCelebrationLayer', () => {
    it('shows completion celebration when mounting already complete', async () => {
        const view = render(<JigsawCompletionCelebrationLayer completed />);

        expect(await view.findByTestId('jigsaw-completion-celebration')).toBeTruthy();
        expect(view.getByText('Completed')).toBeTruthy();
    });

    it('shows completion celebration on a false-to-true transition', async () => {
        const view = render(<JigsawCompletionCelebrationLayer completed={false} />);

        expect(view.queryByTestId('jigsaw-completion-celebration')).toBeNull();

        view.rerender(<JigsawCompletionCelebrationLayer completed />);

        await waitFor(() => {
            expect(view.getByTestId('jigsaw-completion-celebration')).toBeTruthy();
        });
    });
});
