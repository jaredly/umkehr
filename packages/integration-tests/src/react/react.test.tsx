import '../test-support/test-dom';

import {act, cleanup, fireEvent, render, waitFor} from '@testing-library/react';
import {Component, memo, type ReactNode} from 'react';
import {afterEach, describe, expect, it} from 'vitest';
import {blankHistory, getExtra, getPath} from '@umkehr/core';
import {createHistoryContext, createStateContext, useValue} from '@umkehr/react';

type State = {
    title: string;
    count: number;
};

afterEach(() => {
    cleanup();
});

/** Errors reported to the window while `run` executes, as React does for event handlers. */
const captureErrors = (run: () => void) => {
    const reported: unknown[] = [];
    const onError = (event: ErrorEvent) => {
        event.preventDefault();
        reported.push(event.error);
    };
    window.addEventListener('error', onError);
    try {
        run();
    } finally {
        window.removeEventListener('error', onError);
    }
    return reported;
};

describe('createStateContext', () => {
    it('renders subscribed values and dispatches committed updates', () => {
        const [Provider, useStateContext] = createStateContext<State>('type');
        const saved: State[] = [];

        function TitleEditor() {
            const ctx = useStateContext();
            const title = useValue(ctx.$.title);
            return (
                <>
                    <span data-testid="title">{title}</span>
                    <button type="button" onClick={() => ctx.$.title('Published')}>
                        rename
                    </button>
                </>
            );
        }

        const view = render(
            <Provider initial={{title: 'Draft', count: 0}} save={(state) => saved.push(state)}>
                <TitleEditor />
            </Provider>,
        );

        expect(view.getByTestId('title').textContent).toBe('Draft');

        fireEvent.click(view.getByText('rename'));

        expect(view.getByTestId('title').textContent).toBe('Published');
        expect(saved).toEqual([{title: 'Published', count: 0}]);
    });

    it('notifies path subscribers for changed paths only', () => {
        const [Provider, useStateContext] = createStateContext<State>('type');
        const renders = {title: 0, count: 0};

        function TitleView() {
            const ctx = useStateContext();
            const title = useValue(ctx.$.title);
            renders.title += 1;
            return <span data-testid="title">{title}</span>;
        }

        function CountView() {
            const ctx = useStateContext();
            const count = useValue(ctx.$.count);
            renders.count += 1;
            return <span data-testid="count">{count}</span>;
        }

        function Controls() {
            const ctx = useStateContext();
            return (
                <button type="button" onClick={() => ctx.$.title('Published')}>
                    rename
                </button>
            );
        }

        const view = render(
            <Provider initial={{title: 'Draft', count: 0}}>
                <>
                    <TitleView />
                    <CountView />
                    <Controls />
                </>
            </Provider>,
        );

        expect(renders).toEqual({title: 1, count: 1});

        fireEvent.click(view.getByText('rename'));

        expect(view.getByTestId('title').textContent).toBe('Published');
        expect(view.getByTestId('count').textContent).toBe('0');
        expect(renders).toEqual({title: 2, count: 1});
    });

    it('applies preview updates without saving and clears them on commit', async () => {
        const [Provider, useStateContext] = createStateContext<State>('type');
        const saved: State[] = [];
        const renders = {title: 0, count: 0};

        function TitleView() {
            const ctx = useStateContext();
            const title = useValue(ctx.$.title);
            renders.title += 1;
            return <span data-testid="title">{title}</span>;
        }

        function CountView() {
            const ctx = useStateContext();
            const count = useValue(ctx.$.count);
            renders.count += 1;
            return <span data-testid="count">{count}</span>;
        }

        function PreviewControls() {
            const ctx = useStateContext();
            return (
                <>
                    <button type="button" onClick={() => ctx.$.title('Preview', 'preview')}>
                        preview
                    </button>
                    <button type="button" onClick={() => ctx.$.count(1)}>
                        commit count
                    </button>
                </>
            );
        }

        const view = render(
            <Provider initial={{title: 'Draft', count: 0}} save={(state) => saved.push(state)}>
                <>
                    <TitleView />
                    <CountView />
                    <PreviewControls />
                </>
            </Provider>,
        );

        fireEvent.click(view.getByText('preview'));

        await waitFor(() => expect(view.getByTestId('title').textContent).toBe('Preview'));
        expect(view.getByTestId('count').textContent).toBe('0');
        expect(renders).toEqual({title: 2, count: 1});
        expect(saved).toEqual([]);

        fireEvent.click(view.getByText('commit count'));

        await waitFor(() => expect(view.getByTestId('title').textContent).toBe('Draft'));
        expect(view.getByTestId('count').textContent).toBe('1');
        expect(renders).toEqual({title: 3, count: 2});
        expect(saved).toEqual([{title: 'Draft', count: 1}]);
    });

    it('deduplicates repeated preview paths before a commit clears preview state', async () => {
        const [Provider, useStateContext] = createStateContext<State>('type');
        let titleRenders = 0;

        function TitleView() {
            const ctx = useStateContext();
            const title = useValue(ctx.$.title);
            titleRenders += 1;
            return <span data-testid="title">{title}</span>;
        }

        function PreviewControls() {
            const ctx = useStateContext();
            return (
                <>
                    <button
                        type="button"
                        onClick={() => {
                            ctx.$.title('Preview 1', 'preview');
                            ctx.$.title('Preview 2', 'preview');
                            ctx.$.title('Preview 3', 'preview');
                        }}
                    >
                        preview repeatedly
                    </button>
                    <button type="button" onClick={() => ctx.$.count(1)}>
                        commit count
                    </button>
                </>
            );
        }

        const view = render(
            <Provider initial={{title: 'Draft', count: 0}}>
                <>
                    <TitleView />
                    <PreviewControls />
                </>
            </Provider>,
        );

        expect(titleRenders).toBe(1);

        fireEvent.click(view.getByText('preview repeatedly'));

        await waitFor(() => expect(view.getByTestId('title').textContent).toBe('Preview 3'));
        expect(titleRenders).toBe(2);

        fireEvent.click(view.getByText('commit count'));

        await waitFor(() => expect(view.getByTestId('title').textContent).toBe('Draft'));
        expect(titleRenders).toBe(3);
    });

    it('clears preview updates without committing them', async () => {
        const [Provider, useStateContext] = createStateContext<State>('type');
        const saved: State[] = [];
        let titleRenders = 0;

        function TitleView() {
            const ctx = useStateContext();
            const title = useValue(ctx.$.title);
            titleRenders += 1;
            return <span data-testid="title">{title}</span>;
        }

        function PreviewControls() {
            const ctx = useStateContext();
            return (
                <>
                    <button type="button" onClick={() => ctx.$.title('Preview', 'preview')}>
                        preview
                    </button>
                    <button type="button" onClick={() => ctx.clearPreview()}>
                        clear preview
                    </button>
                </>
            );
        }

        const view = render(
            <Provider initial={{title: 'Draft', count: 0}} save={(state) => saved.push(state)}>
                <>
                    <TitleView />
                    <PreviewControls />
                </>
            </Provider>,
        );

        fireEvent.click(view.getByText('preview'));

        await waitFor(() => expect(view.getByTestId('title').textContent).toBe('Preview'));
        expect(titleRenders).toBe(2);

        fireEvent.click(view.getByText('clear preview'));

        await waitFor(() => expect(view.getByTestId('title').textContent).toBe('Draft'));
        expect(titleRenders).toBe(3);
        expect(saved).toEqual([]);
    });

    it('supports selectors with custom equality', () => {
        const [Provider, useStateContext] = createStateContext<State>('type');
        let parityRenders = 0;

        function ParityView() {
            const ctx = useStateContext();
            const parity = useValue(
                ctx.$.count,
                (count) => ({parity: count % 2}),
                true,
                (a, b) => a.parity === b.parity,
            );
            parityRenders += 1;
            return <span data-testid="parity">{parity.parity}</span>;
        }

        function Controls() {
            const ctx = useStateContext();
            return (
                <>
                    <button type="button" onClick={() => ctx.$.count(2)}>
                        count two
                    </button>
                    <button type="button" onClick={() => ctx.$.count(3)}>
                        count three
                    </button>
                </>
            );
        }

        const view = render(
            <Provider initial={{title: 'Draft', count: 0}}>
                <>
                    <ParityView />
                    <Controls />
                </>
            </Provider>,
        );

        expect(view.getByTestId('parity').textContent).toBe('0');
        expect(parityRenders).toBe(1);

        fireEvent.click(view.getByText('count two'));
        expect(view.getByTestId('parity').textContent).toBe('0');
        expect(parityRenders).toBe(1);

        fireEvent.click(view.getByText('count three'));
        expect(view.getByTestId('parity').textContent).toBe('1');
        expect(parityRenders).toBe(2);
    });

    it('updates subscribers when the provider receives a new initial value', () => {
        const [Provider, useStateContext] = createStateContext<State>('type');

        function TitleView() {
            const ctx = useStateContext();
            const title = useValue(ctx.$.title);
            return <span data-testid="title">{title}</span>;
        }

        const view = render(
            <Provider initial={{title: 'Draft', count: 0}}>
                <TitleView />
            </Provider>,
        );

        expect(view.getByTestId('title').textContent).toBe('Draft');

        view.rerender(
            <Provider initial={{title: 'External', count: 0}}>
                <TitleView />
            </Provider>,
        );

        expect(view.getByTestId('title').textContent).toBe('External');
    });

    it('removes path subscriptions when subscribed components unmount', () => {
        const [Provider, useStateContext] = createStateContext<State>('type');
        const errors: unknown[] = [];
        const originalError = console.error;
        console.error = (...args: unknown[]) => {
            errors.push(args);
        };

        function TitleView() {
            const ctx = useStateContext();
            const title = useValue(ctx.$.title);
            return <span data-testid="title">{title}</span>;
        }

        function Controls() {
            const ctx = useStateContext();
            return (
                <button type="button" onClick={() => ctx.$.title('Published')}>
                    rename
                </button>
            );
        }

        const view = render(
            <Provider initial={{title: 'Draft', count: 0}}>
                <>
                    <TitleView />
                    <Controls />
                </>
            </Provider>,
        );

        expect(view.getByTestId('title').textContent).toBe('Draft');

        view.rerender(
            <Provider initial={{title: 'Draft', count: 0}}>
                <Controls />
            </Provider>,
        );

        fireEvent.click(view.getByText('rename'));
        console.error = originalError;

        expect(errors).toEqual([]);
    });
});

describe('createHistoryContext', () => {
    it('jumps to the initial history node after toggling a checkbox on and off', () => {
        type TodoState = {
            todos: Array<{id: string; title: string; done: boolean}>;
        };

        const [Provider, useStateContext] = createHistoryContext<TodoState, never>('type');

        function TodoEditor() {
            const ctx = useStateContext();
            const todos = useValue(ctx.$.todos);
            const history = ctx.useHistory();

            return (
                <>
                    <input
                        aria-label={todos[0].title}
                        type="checkbox"
                        checked={todos[0].done}
                        onChange={(event) => ctx.$.todos[0].done(event.target.checked)}
                    />
                    <span data-testid="tip">{history.tip}</span>
                    <button type="button" onClick={() => ctx.dispatch({op: 'jump', id: history.root})}>
                        jump root
                    </button>
                </>
            );
        }

        const view = render(
            <Provider
                initial={blankHistory<TodoState, never>({
                    todos: [{id: 'one', title: 'Write README', done: false}],
                })}
            >
                <TodoEditor />
            </Provider>,
        );

        const checkbox = view.getByLabelText('Write README') as HTMLInputElement;
        expect(checkbox.checked).toBe(false);
        expect(view.getByTestId('tip').textContent).toBe('root');

        fireEvent.click(checkbox);
        expect(checkbox.checked).toBe(true);
        const checkedTip = view.getByTestId('tip').textContent;
        expect(checkedTip).not.toBe('root');

        fireEvent.click(checkbox);
        expect(checkbox.checked).toBe(false);
        expect(view.getByTestId('tip').textContent).not.toBe(checkedTip);

        fireEvent.click(view.getByText('jump root'));

        expect(checkbox.checked).toBe(false);
        expect(view.getByTestId('tip').textContent).toBe('root');
    });

    it('previews a jump without changing the committed history tip', () => {
        const [Provider, useStateContext] = createHistoryContext<State, string>('type');
        const savedTips: string[] = [];

        function HistoryPreviewEditor() {
            const ctx = useStateContext();
            const title = useValue(ctx.$.title);
            const history = ctx.useHistory();
            return (
                <>
                    <span data-testid="title">{title}</span>
                    <span data-testid="tip">{history.tip}</span>
                    <button type="button" onClick={() => ctx.$.title('First')}>
                        first
                    </button>
                    <button type="button" onClick={() => ctx.$.title('Second')}>
                        second
                    </button>
                    <button type="button" onMouseEnter={() => ctx.previewJump(history.root)}>
                        preview root
                    </button>
                    <button type="button" onClick={() => ctx.clearPreview()}>
                        clear preview
                    </button>
                    <button type="button" onClick={() => ctx.dispatch({op: 'jump', id: history.root})}>
                        jump root
                    </button>
                </>
            );
        }

        const view = render(
            <Provider
                initial={blankHistory<State, string>({title: 'Draft', count: 0})}
                save={(history) => savedTips.push(history.tip)}
            >
                <HistoryPreviewEditor />
            </Provider>,
        );

        fireEvent.click(view.getByText('first'));
        const firstTip = view.getByTestId('tip').textContent;
        fireEvent.click(view.getByText('second'));
        const secondTip = view.getByTestId('tip').textContent;

        expect(view.getByTestId('title').textContent).toBe('Second');
        expect(secondTip).not.toBe(firstTip);
        expect(savedTips).toEqual([firstTip, secondTip]);

        fireEvent.mouseEnter(view.getByText('preview root'));

        expect(view.getByTestId('title').textContent).toBe('Draft');
        expect(view.getByTestId('tip').textContent).toBe(secondTip);
        expect(savedTips).toEqual([firstTip, secondTip]);

        fireEvent.click(view.getByText('clear preview'));

        expect(view.getByTestId('title').textContent).toBe('Second');
        expect(view.getByTestId('tip').textContent).toBe(secondTip);

        fireEvent.click(view.getByText('jump root'));

        expect(view.getByTestId('title').textContent).toBe('Draft');
        expect(view.getByTestId('tip').textContent).toBe('root');
        expect(savedTips).toEqual([firstTip, secondTip, 'root']);
    });

    it('dispatches committed updates and walks through undo and redo', () => {
        const [Provider, useStateContext] = createHistoryContext<State, string>('type');
        const savedTips: string[] = [];

        function HistoryEditor() {
            const ctx = useStateContext();
            const title = useValue(ctx.$.title);
            const history = ctx.useHistory();
            return (
                <>
                    <span data-testid="title">{title}</span>
                    <span data-testid="tip">{history.tip}</span>
                    <span data-testid="can-undo">{String(ctx.canUndo())}</span>
                    <span data-testid="can-redo">{String(ctx.canRedo())}</span>
                    <button type="button" onClick={() => ctx.$.title('Published')}>
                        rename
                    </button>
                    <button type="button" onClick={() => ctx.undo()}>
                        undo
                    </button>
                    <button type="button" onClick={() => ctx.redo()}>
                        redo
                    </button>
                </>
            );
        }

        const view = render(
            <Provider
                initial={blankHistory<State, string>({title: 'Draft', count: 0})}
                save={(history) => savedTips.push(history.tip)}
            >
                <HistoryEditor />
            </Provider>,
        );

        expect(view.getByTestId('title').textContent).toBe('Draft');
        expect(view.getByTestId('tip').textContent).toBe('root');
        expect(view.getByTestId('can-undo').textContent).toBe('false');

        fireEvent.click(view.getByText('rename'));

        const changedTip = view.getByTestId('tip').textContent;
        expect(view.getByTestId('title').textContent).toBe('Published');
        expect(changedTip).not.toBe('root');
        expect(view.getByTestId('can-undo').textContent).toBe('true');
        expect(savedTips).toEqual([changedTip]);

        fireEvent.click(view.getByText('undo'));

        expect(view.getByTestId('title').textContent).toBe('Draft');
        expect(view.getByTestId('tip').textContent).toBe('root');
        expect(view.getByTestId('can-redo').textContent).toBe('true');

        fireEvent.click(view.getByText('redo'));

        expect(view.getByTestId('title').textContent).toBe('Published');
        expect(view.getByTestId('tip').textContent).toBe(changedTip);
        expect(view.getByTestId('can-redo').textContent).toBe('false');
    });

    it('notifies only affected value subscribers during history navigation', () => {
        const [Provider, useStateContext] = createHistoryContext<State, string>('type');
        const renders = {title: 0, count: 0};

        function TitleView() {
            const ctx = useStateContext();
            const title = useValue(ctx.$.title);
            renders.title += 1;
            return <span data-testid="title">{title}</span>;
        }

        function CountView() {
            const ctx = useStateContext();
            const count = useValue(ctx.$.count);
            renders.count += 1;
            return <span data-testid="count">{count}</span>;
        }

        function Controls() {
            const ctx = useStateContext();
            return (
                <>
                    <button type="button" onClick={() => ctx.$.title('Published')}>
                        rename
                    </button>
                    <button type="button" onClick={() => ctx.undo()}>
                        undo
                    </button>
                </>
            );
        }

        const view = render(
            <Provider initial={blankHistory<State, string>({title: 'Draft', count: 0})}>
                <>
                    <TitleView />
                    <CountView />
                    <Controls />
                </>
            </Provider>,
        );

        expect(renders).toEqual({title: 1, count: 1});

        fireEvent.click(view.getByText('rename'));
        expect(view.getByTestId('title').textContent).toBe('Published');
        expect(view.getByTestId('count').textContent).toBe('0');
        expect(renders).toEqual({title: 2, count: 1});

        fireEvent.click(view.getByText('undo'));
        expect(view.getByTestId('title').textContent).toBe('Draft');
        expect(view.getByTestId('count').textContent).toBe('0');
        expect(renders).toEqual({title: 3, count: 1});
    });

    it('notifies history listeners for committed changes but not annotation-only changes', () => {
        const [Provider, useStateContext] = createHistoryContext<State, {label: string}>('type');
        const events: string[] = [];

        function HistoryListener() {
            const ctx = useStateContext();
            ctx.useHistory();
            return (
                <>
                    <button
                        type="button"
                        onClick={() => {
                            ctx.onHistoryChange(() => events.push('history'));
                        }}
                    >
                        listen
                    </button>
                    <button type="button" onClick={() => ctx.$.title('Published')}>
                        rename
                    </button>
                    <button
                        type="button"
                        onClick={() => ctx.updateAnnotations.root.$add({note: {label: 'Root'}})}
                    >
                        annotate
                    </button>
                </>
            );
        }

        const view = render(
            <Provider initial={blankHistory<State, {label: string}>({title: 'Draft', count: 0})}>
                <HistoryListener />
            </Provider>,
        );

        fireEvent.click(view.getByText('listen'));
        fireEvent.click(view.getByText('rename'));
        fireEvent.click(view.getByText('annotate'));

        expect(events).toEqual(['history']);
    });

    it('clears history while preserving the current value', () => {
        const [Provider, useStateContext] = createHistoryContext<State, string>('type');

        function ClearHistoryEditor() {
            const ctx = useStateContext();
            const title = useValue(ctx.$.title);
            ctx.useHistory();
            return (
                <>
                    <span data-testid="title">{title}</span>
                    <span data-testid="tip">{ctx.tip()}</span>
                    <span data-testid="can-undo">{String(ctx.canUndo())}</span>
                    <button type="button" onClick={() => ctx.$.title('Published')}>
                        rename
                    </button>
                    <button type="button" onClick={() => ctx.clearHistory()}>
                        clear
                    </button>
                </>
            );
        }

        const view = render(
            <Provider initial={blankHistory<State, string>({title: 'Draft', count: 0})}>
                <ClearHistoryEditor />
            </Provider>,
        );

        fireEvent.click(view.getByText('rename'));
        expect(view.getByTestId('title').textContent).toBe('Published');
        expect(view.getByTestId('can-undo').textContent).toBe('true');

        fireEvent.click(view.getByText('clear'));

        expect(view.getByTestId('title').textContent).toBe('Published');
        expect(view.getByTestId('tip').textContent).toBe('root');
        expect(view.getByTestId('can-undo').textContent).toBe('false');
    });

    it('updates history subscribers when the provider receives a new initial history', () => {
        const [Provider, useStateContext] = createHistoryContext<State, string>('type');

        function TitleView() {
            const ctx = useStateContext();
            const title = useValue(ctx.$.title);
            ctx.useHistory();
            return (
                <>
                    <span data-testid="title">{title}</span>
                    <span data-testid="tip">{ctx.tip()}</span>
                </>
            );
        }

        const view = render(
            <Provider initial={blankHistory<State, string>({title: 'Draft', count: 0})}>
                <TitleView />
            </Provider>,
        );

        expect(view.getByTestId('title').textContent).toBe('Draft');
        expect(view.getByTestId('tip').textContent).toBe('root');

        view.rerender(
            <Provider initial={blankHistory<State, string>({title: 'External', count: 1})}>
                <TitleView />
            </Provider>,
        );

        expect(view.getByTestId('title').textContent).toBe('External');
        expect(view.getByTestId('tip').textContent).toBe('root');
    });
});

type ListState = {
    todos: {id: string; title: string}[];
};

const listState = (...ids: string[]): ListState => ({
    todos: ids.map((id) => ({id, title: id.toUpperCase()})),
});

const [ListStateProvider, useListState] = createStateContext<ListState>('type');
const [ListHistoryProvider, useListHistory] = createHistoryContext<ListState, string>('type');

describe.each([
    {
        name: 'createStateContext',
        useList: useListState as () => Pick<ReturnType<typeof useListState>, '$' | 'latest'>,
        Provide: ({children, save}: {children: React.ReactElement; save?(): void}) => (
            <ListStateProvider initial={listState('a', 'b')} save={save}>
                {children}
            </ListStateProvider>
        ),
    },
    {
        name: 'createHistoryContext',
        useList: useListHistory as () => Pick<ReturnType<typeof useListState>, '$' | 'latest'>,
        Provide: ({children, save}: {children: React.ReactElement; save?(): void}) => (
            <ListHistoryProvider
                initial={blankHistory<ListState, string>(listState('a', 'b'))}
                save={save}
            >
                {children}
            </ListHistoryProvider>
        ),
    },
])('$name: deleting an array item with a mounted field subscriber', ({useList, Provide}) => {
    function mount({row, save}: {row?: (index: number) => string; save?(): void} = {}) {
        let ctx!: ReturnType<typeof useList>;
        const useRow =
            row ?? ((index: number) => useValue(useList().$.todos[index].title));
        function Title({index}: {index: number}) {
            return <li>{useRow(index)}</li>;
        }
        function List() {
            ctx = useList();
            const ids = useValue(ctx.$.todos, (todos) => todos.map((todo) => todo.id));
            return ids.map((id, index) => <Title key={id} index={index} />);
        }
        const view = render(
            <Provide save={save}>
                <List />
            </Provide>,
        );
        return {
            ctx,
            titles: () =>
                [...view.container.querySelectorAll('li')].map((item) => item.textContent),
        };
    }

    it.each([
        {index: 0, left: ['B']},
        {index: 1, left: ['A']},
    ])('removes row $index', ({index, left}) => {
        const {ctx, titles} = mount();

        const reported = captureErrors(() => act(() => ctx.$.todos[index].$remove()));

        expect(reported).toEqual([]);
        expect(titles()).toEqual(left);
    });

    it('removes a row whose selector throws once the item is gone', () => {
        const {ctx, titles} = mount({
            row: (index) => useValue(useList().$.todos, (todos) => todos[index].title),
        });

        const reported = captureErrors(() => act(() => ctx.$.todos[1].$remove()));

        expect(reported).toEqual([]);
        expect(titles()).toEqual(['A']);
    });

    it('shows the new value when the path comes back before the row re-renders', () => {
        const {ctx, titles} = mount();

        const reported = captureErrors(() =>
            act(() => {
                ctx.$.todos[1].$remove();
                ctx.$.todos.$push({id: 'b', title: 'B2'});
            }),
        );

        expect(reported).toEqual([]);
        expect(titles()).toEqual(['A', 'B2']);

        act(() => ctx.$.todos[1].title('B3'));
        expect(titles()).toEqual(['A', 'B3']);
    });

    it('throws during render when a missing path is still rendered', () => {
        let ctx!: ReturnType<typeof useList>;
        const caught: string[] = [];
        class Boundary extends Component<{children: ReactNode}, {failed: boolean}> {
            state = {failed: false};
            static getDerivedStateFromError() {
                return {failed: true};
            }
            componentDidCatch(error: Error) {
                caught.push(error.message);
            }
            render() {
                return this.state.failed ? null : this.props.children;
            }
        }
        const Last = memo(() => {
            ctx = useList();
            return <li>{useValue(ctx.$.todos[1].title)}</li>;
        });
        render(
            <Provide>
                <Boundary>
                    <Last />
                </Boundary>
            </Provide>,
            {onCaughtError: () => {}},
        );

        act(() => ctx.$.todos[1].$remove());

        expect(caught).toEqual([
            'Cannot read path "todos/1/title": missing value at "todos/1".',
        ]);
    });

    it('notifies the rest and reports the error when a listener throws', () => {
        const {ctx, titles} = mount();
        const failure = new Error('listener failed');
        const path = getPath(ctx.$.todos);
        const calls: string[] = [];
        // Registered on an ancestor path, so it runs before the mounted rows.
        const stop = getExtra(ctx.$).listenToPath([], () => {
            throw failure;
        });
        getExtra(ctx.$.todos).listenToPath(path, () => calls.push('todos'));

        expect(captureErrors(() => act(() => ctx.$.todos[1].$remove()))).toEqual([failure]);
        expect(titles()).toEqual(['A']);
        expect(calls).toEqual(['todos']);

        stop();
        expect(captureErrors(() => act(() => ctx.$.todos[0].title('A2')))).toEqual([]);
        expect(titles()).toEqual(['A2']);
    });

    it('notifies listeners when save throws, then rethrows', () => {
        const {ctx, titles} = mount({
            save: () => {
                throw new Error('save failed');
            },
        });

        act(() => {
            expect(() => ctx.$.todos[1].$remove()).toThrow('save failed');
        });

        expect(titles()).toEqual(['A']);
    });
});

describe('createHistoryContext array item deletes', () => {
    function mount() {
        let ctx!: ReturnType<typeof useListHistory>;
        function Title({index}: {index: number}) {
            return <li>{useValue(useListHistory().$.todos[index].title)}</li>;
        }
        function List() {
            ctx = useListHistory();
            const ids = useValue(ctx.$.todos, (todos) => todos.map((todo) => todo.id));
            return ids.map((id, index) => <Title key={id} index={index} />);
        }
        const view = render(
            <ListHistoryProvider initial={blankHistory<ListState, string>(listState('a', 'b'))}>
                <List />
            </ListHistoryProvider>,
        );
        return {
            ctx,
            titles: () =>
                [...view.container.querySelectorAll('li')].map((item) => item.textContent),
        };
    }

    it('undoes and redoes the delete', () => {
        const {ctx, titles} = mount();

        const reported = captureErrors(() => {
            act(() => ctx.$.todos[1].$remove());
            act(() => ctx.undo());
            expect(titles()).toEqual(['A', 'B']);
            act(() => ctx.redo());
            expect(titles()).toEqual(['A']);
        });

        expect(reported).toEqual([]);
    });

    it('keeps notifying when a history listener throws', () => {
        const {ctx, titles} = mount();
        const failure = new Error('listener failed');
        let calls = 0;
        const stop = ctx.onHistoryChange(() => {
            throw failure;
        });
        ctx.onHistoryChange(() => {
            calls++;
        });

        expect(captureErrors(() => act(() => ctx.$.todos[1].$remove()))).toEqual([failure]);
        expect(calls).toBe(1);
        stop();
        expect(captureErrors(() => act(() => ctx.$.todos[0].title('A2')))).toEqual([]);
        expect(calls).toBe(2);
        expect(titles()).toEqual(['A2']);
    });
});
