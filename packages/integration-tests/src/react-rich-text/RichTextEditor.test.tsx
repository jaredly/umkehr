import '../test-support/test-dom';

import {cleanup, fireEvent, render} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {RichTextEditor, richTextSnapshotFromHtml} from '@umkehr/react-rich-text';
import {restoreSelection} from '@umkehr/react-rich-text';
import type {RichTextBinding} from '@umkehr/react-rich-text';

afterEach(() => cleanup());

describe('RichTextEditor', () => {
    it('translates fallback text insertion to an insert command', () => {
        const binding = bindingForText('');
        const view = render(<RichTextEditor {...binding} />);
        const editor = view.getByRole('textbox');
        editor.textContent = 'h';

        fireEvent.input(editor);

        expect(binding.commands.insert).toHaveBeenCalledWith(0, 'h');
        expect(binding.commands.replace).not.toHaveBeenCalled();
    });

    it('translates fallback input diffs to delete and insert commands', () => {
        const binding = bindingForText('hello');
        const view = render(<RichTextEditor {...binding} />);
        const editor = view.getByRole('textbox');
        editor.textContent = 'heXlo';

        fireEvent.input(editor);

        expect(binding.commands.delete).toHaveBeenCalledWith(2, 3);
        expect(binding.commands.insert).toHaveBeenCalledWith(2, 'X');
        expect(binding.commands.replace).not.toHaveBeenCalled();
    });

    it('inserts a newline on Enter', () => {
        const binding = bindingForText('hello');
        const view = render(<RichTextEditor {...binding} />);
        const editor = view.getByRole('textbox');
        restoreSelection(editor, {start: 5, end: 5});

        fireEvent.keyDown(editor, {key: 'Enter'});

        expect(binding.commands.insert).toHaveBeenCalledWith(5, '\n');
        expect(binding.commands.replace).not.toHaveBeenCalled();
    });

    it('renders a trailing line break sentinel for text ending in a newline', () => {
        const binding = bindingForText('hello\n');
        const view = render(<RichTextEditor {...binding} />);
        const editor = view.getByRole('textbox');

        expect(editor.textContent).toBe('hello\n');
        expect(editor.lastChild?.nodeName).toBe('BR');
    });

    it('keeps focus and advances the caret after local text input', () => {
        let text = '';
        const binding = bindingForText(text);
        binding.commands.insert = vi.fn((index: number, inserted: string) => {
            text = text.slice(0, index) + inserted + text.slice(index);
            view.rerender(<RichTextEditor {...bindingForText(text)} />);
        });
        const view = render(<RichTextEditor {...binding} />);
        const editor = view.getByRole('textbox');
        editor.focus();
        restoreSelection(editor, {start: 0, end: 0});

        editor.textContent = 'h';
        fireEvent.input(editor);

        expect(document.activeElement).toBe(editor);
        expectSelection(editor, {start: 1, end: 1});
    });

    it('toggles bold with mod-b using the full-selection mark rule', () => {
        const binding = bindingForText('hi');
        const view = render(<RichTextEditor {...binding} />);
        const editor = view.getByRole('textbox');
        restoreSelection(editor, {start: 0, end: 2});

        fireEvent.keyDown(editor, {key: 'b', metaKey: true});

        expect(binding.commands.mark).toHaveBeenCalledWith(0, 2, 'strong', true, 'inclusive');
    });

    it('unmarks bold with mod-b when the whole selection is bold', () => {
        const binding = bindingForSpans([{text: 'hi', marks: {strong: true}}]);
        const view = render(<RichTextEditor {...binding} />);
        const editor = view.getByRole('textbox');
        restoreSelection(editor, {start: 0, end: 2});

        fireEvent.keyDown(editor, {key: 'b', metaKey: true});

        expect(binding.commands.unmark).toHaveBeenCalledWith(0, 2, 'strong', 'inclusive');
    });

    it('preserves compatible HTML marks on paste', () => {
        expect(
            richTextSnapshotFromHtml(
                document,
                '<strong>bo</strong><em>ld</em><a href="https://example.test">!</a>',
            ),
        ).toEqual({
            spans: [
                {text: 'bo', marks: {strong: true}},
                {text: 'ld', marks: {em: true}},
                {text: '!', marks: {link: 'https://example.test'}},
            ],
        });

        const binding = bindingForText('');
        const view = render(<RichTextEditor {...binding} />);
        const editor = view.getByRole('textbox');
        restoreSelection(editor, {start: 0, end: 0});

        const paste = new window.Event('paste', {bubbles: true, cancelable: true});
        Object.defineProperty(paste, 'clipboardData', {
            value: {
                getData: (type: string) =>
                    type === 'text/html'
                        ? '<strong>bo</strong><em>ld</em><a href="https://example.test">!</a>'
                        : 'bold!',
            },
        });
        fireEvent(editor, paste);

        expect(binding.commands.insert).toHaveBeenCalledWith(0, 'bold!');
        expect(binding.commands.mark).toHaveBeenCalledWith(0, 2, 'strong', true, 'inclusive');
        expect(binding.commands.mark).toHaveBeenCalledWith(2, 4, 'em', true, 'inclusive');
        expect(binding.commands.mark).toHaveBeenCalledWith(
            4,
            5,
            'link',
            'https://example.test',
            'exclusive',
        );
    });

    it('shows a toolbar for selected text and applies code formatting', () => {
        const binding = bindingForText('hi');
        const view = render(<RichTextEditor {...binding} />);
        const editor = view.getByRole('textbox');
        restoreSelection(editor, {start: 0, end: 2});

        fireEvent.mouseUp(editor);
        fireEvent.click(view.getByRole('button', {name: 'Code'}));

        expect(binding.commands.mark).toHaveBeenCalledWith(0, 2, 'code', true, 'inclusive');
    });

    it('applies link formatting from the toolbar prompt', () => {
        const binding = bindingForText('hi');
        const view = render(
            <RichTextEditor {...binding} promptForLink={() => 'https://example.test'} />,
        );
        const editor = view.getByRole('textbox');
        restoreSelection(editor, {start: 0, end: 2});

        fireEvent.mouseUp(editor);
        fireEvent.click(view.getByRole('button', {name: 'Link'}));

        expect(binding.commands.mark).toHaveBeenCalledWith(
            0,
            2,
            'link',
            'https://example.test',
            'exclusive',
        );
    });
});

function bindingForText(text: string) {
    return bindingForSpans(text ? [{text}] : []);
}

function bindingForSpans(spans: RichTextBinding['view']['spans']): RichTextBinding {
    return {
        view: {
            spans,
            plainText: spans.map((span) => span.text).join(''),
        },
        commands: {
            insert: vi.fn(),
            delete: vi.fn(),
            mark: vi.fn(),
            unmark: vi.fn(),
            replace: vi.fn(),
        },
    };
}

function expectSelection(root: HTMLElement, expected: {start: number; end: number}) {
    const selection = root.ownerDocument.defaultView?.getSelection();
    expect(selection?.rangeCount).toBe(1);
    const range = selection?.getRangeAt(0);
    expect(range?.startContainer.textContent).toBe(root.textContent);
    expect(range?.startOffset).toBe(expected.start);
    expect(range?.endOffset).toBe(expected.end);
}
