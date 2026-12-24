import '@umkehr/integration-tests/test-dom';

import {cleanup, fireEvent, render} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {History} from '@umkehr/core';
import {HistoryView} from './HistoryView.js';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('HistoryView', () => {
    it('does not scroll the document when hovering a history node preview', () => {
        const scrollIntoView = vi.fn();
        Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', {
            configurable: true,
            value: scrollIntoView,
        });
        const history: History<{title: string}, never> = {
            version: 2,
            initial: {title: 'Draft'},
            current: {title: 'First'},
            nodes: {
                root: {id: 'root', pid: 'root', changes: [], children: ['first']},
                first: {id: 'first', pid: 'root', changes: [], children: []},
            },
            annotations: {},
            root: 'root',
            tip: 'first',
            undoTrail: [],
        };
        const previewJump = vi.fn();

        const view = render(
            <HistoryView
                history={history}
                jump={vi.fn()}
                previewJump={previewJump}
                clearPreview={vi.fn()}
            />,
        );

        fireEvent.mouseEnter(view.getByRole('button', {name: 'Jump to history point'}));

        expect(previewJump).toHaveBeenCalledWith('root');
        expect(scrollIntoView).not.toHaveBeenCalled();
    });
});
