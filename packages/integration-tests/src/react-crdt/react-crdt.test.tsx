import '../test-support/test-dom';

import {act, cleanup, fireEvent, render, waitFor} from '@testing-library/react';
import {afterEach, describe, expect, it} from 'vitest';
import type {IJsonSchemaCollection} from 'typia';
import {createCrdtDocument, createCrdtLocalHistory, hlc, type CrdtUpdate} from '@umkehr/crdt';
import {
    createSyncedContext,
    useStatuses,
    useValue,
    type SyncedTransport,
} from '@umkehr/react-crdt';
import {RichTextEditor} from '@umkehr/react-rich-text';
import {createStatusStore, getExtra, getPath} from '@umkehr/core';
import type {EphemeralMessage} from '@umkehr/core';
import {type Updater} from '@umkehr/react';
import {createContext, useContext} from 'react';
import React from 'react';
import {deepEqual as equal} from '@umkehr/core';
import {richText, richTextLeafPlugin, type RichCollaborativeText} from '@umkehr/richtext';
import {restoreSelection} from '@umkehr/react-rich-text';

type State = {
    title: string;
    count: number;
};

type MetaState = {
    left: string;
    right: string;
};

type ListState = {
    todos: Array<{id: string; title: string; done: boolean}>;
};

type EphemeralTestData = {value: string};

type ReorderListState = {
    todos: Array<{id: string; title: string}>;
};

type RichTextState = {
    body: RichCollaborativeText;
};

const schema = {
    schemas: [
        {
            type: 'object',
            properties: {
                title: {type: 'string'},
                count: {type: 'number'},
            },
        },
    ],
    components: {schemas: {}},
} as unknown as IJsonSchemaCollection<'3.1', [State]>;

const initial: State = {title: 'Draft', count: 0};
const startTs = hlc.pack(hlc.init('seed', 1_000_000));
const createInitialHistory = () =>
    createCrdtLocalHistory(createCrdtDocument(initial, schema, {timestamp: startTs}));

const metaSchema = {
    schemas: [
        {
            type: 'object',
            properties: {
                left: {type: 'string'},
                right: {type: 'string'},
            },
        },
    ],
    components: {schemas: {}},
} as unknown as IJsonSchemaCollection<'3.1', [MetaState]>;

const createMetaHistory = (initial: MetaState) =>
    createCrdtLocalHistory(createCrdtDocument(initial, metaSchema, {timestamp: startTs}));

const reorderListSchema = {
    schemas: [
        {
            type: 'object',
            properties: {
                todos: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            id: {type: 'string'},
                            title: {type: 'string'},
                        },
                    },
                },
            },
        },
    ],
    components: {schemas: {}},
} as unknown as IJsonSchemaCollection<'3.1', [ReorderListState]>;

const createReorderListHistory = () =>
    createCrdtLocalHistory(
        createCrdtDocument(
            {
                todos: [
                    {id: 'a', title: 'a'},
                    {id: 'b', title: 'b'},
                    {id: 'c', title: 'c'},
                ],
            },
            reorderListSchema,
            {timestamp: startTs},
        ),
    );

const richTextSchema = {
    schemas: [
        {
            type: 'object',
            properties: {
                body: {
                    type: 'object',
                    properties: {
                        kind: {const: 'rich-text'},
                        version: {const: 1},
                    },
                    required: ['kind', 'version'],
                    'x-umkehr-leaf-crdt': 'umkehr.rich-text',
                    'x-umkehr-leaf-crdt-version': 1,
                },
            },
        },
    ],
    components: {schemas: {}},
} as unknown as IJsonSchemaCollection<'3.1', [RichTextState]>;

const createRichTextHistory = () =>
    createCrdtLocalHistory(
        createCrdtDocument({body: richText()}, richTextSchema, {
            timestamp: startTs,
            leafPlugins: [richTextLeafPlugin],
        }),
    );

const listSchema = {
    schemas: [
        {
            type: 'object',
            properties: {
                todos: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            id: {type: 'string'},
                            title: {type: 'string'},
                            done: {type: 'boolean'},
                        },
                    },
                },
            },
        },
    ],
    components: {schemas: {}},
} as unknown as IJsonSchemaCollection<'3.1', [ListState]>;

const createInitialListHistory = () =>
    createCrdtLocalHistory(
        createCrdtDocument(
            {
                todos: [
                    {id: 'a', title: 'A', done: false},
                    {id: 'b', title: 'B', done: false},
                ],
            },
            listSchema,
            {timestamp: startTs},
        ),
    );

class TestTransport implements SyncedTransport {
    clock: hlc.HLC;
    published: CrdtUpdate[][] = [];
    publishedEphemeral: EphemeralMessage<unknown>[][] = [];
    listeners = new Set<(update: CrdtUpdate) => void>();
    ephemeralListeners = new Set<(message: EphemeralMessage<unknown>) => void>();
    clearEphemeralActor?: SyncedTransport['clearEphemeralActor'];

    constructor(readonly actor: string) {
        this.clock = hlc.init(actor, 2_000_000);
    }

    tick() {
        this.clock = hlc.inc(this.clock, Date.now());
        return this.clock;
    }

    publish(updates: CrdtUpdate[]) {
        this.published.push(updates);
    }

    subscribe(receive: (update: CrdtUpdate) => void) {
        this.listeners.add(receive);
        return () => {
            this.listeners.delete(receive);
        };
    }

    publishEphemeral<Data>(messages: EphemeralMessage<Data>[]) {
        this.publishedEphemeral.push(messages);
    }

    subscribeEphemeral<Data>(receive: (message: EphemeralMessage<Data>) => void) {
        const listener = receive as (message: EphemeralMessage<unknown>) => void;
        this.ephemeralListeners.add(listener);
        return () => {
            this.ephemeralListeners.delete(listener);
        };
    }

    emit(update: CrdtUpdate) {
        const ts = update.op === 'setOrder' ? Object.values(update.orders)[0]?.ts : update.ts;
        if (ts) this.clock = hlc.recv(this.clock, hlc.unpack(ts), Date.now());
        for (const listener of this.listeners) listener(update);
    }

    emitEphemeral(message: EphemeralMessage<unknown>) {
        for (const listener of this.ephemeralListeners) listener(message);
    }
}

const isEphemeralTestData = (input: unknown): input is EphemeralTestData =>
    typeof input === 'object' &&
    input !== null &&
    'value' in input &&
    typeof input.value === 'string';

const [EphemeralProvider, useEphemeralCtx] = createSyncedContext<State, 'type', EphemeralTestData>(
    'type',
    equal,
    {
        validateEphemeralData: isEphemeralTestData,
    },
);

afterEach(() => cleanup());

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

describe('createSyncedContext', () => {
    it('renders and edits rich text through the synced contenteditable helper', async () => {
        const [Provider, useDoc] = createSyncedContext<RichTextState>('type');
        const transport = new TestTransport('local');

        function Editor() {
            const ctx = useDoc();
            const body = ctx.useRichText(ctx.$.body);
            return <RichTextEditor {...body} />;
        }

        const view = render(
            <Provider initial={createRichTextHistory()} transport={transport}>
                <Editor />
            </Provider>,
        );

        const editor = view.getByRole('textbox');
        expect(editor.textContent).toBe('');

        editor.textContent = 'hello';
        fireEvent.input(editor);

        await waitFor(() => expect(editor.textContent).toBe('hello'));
        expect(transport.published.at(-1)).toHaveLength(5);
        expect(transport.published.at(-1)?.every((update) => update.op === 'leaf')).toBe(true);
    });

    it('handles sequential rich text keyboard insertion', async () => {
        const [Provider, useDoc] = createSyncedContext<RichTextState>('type');
        const transport = new TestTransport('local');

        function Editor() {
            const ctx = useDoc();
            const body = ctx.useRichText(ctx.$.body);
            return <RichTextEditor {...body} />;
        }

        const view = render(
            <Provider initial={createRichTextHistory()} transport={transport}>
                <Editor />
            </Provider>,
        );

        const editor = view.getByRole('textbox');
        editor.focus();
        restoreSelection(editor, {start: 0, end: 0});

        for (const char of 'hello') {
            editor.textContent = `${editor.textContent ?? ''}${char}`;
            fireEvent.input(editor);
        }

        await waitFor(() => expect(editor.textContent).toBe('hello'));
    });

    it('renders rich text inline marks from the derived view', async () => {
        const [Provider, useDoc] = createSyncedContext<RichTextState>('type');
        const transport = new TestTransport('local');

        function Editor() {
            const ctx = useDoc();
            const body = ctx.useRichText(ctx.$.body);
            return (
                <>
                    <RichTextEditor {...body} />
                    <button
                        type="button"
                        onClick={() => {
                            body.commands.insert(0, 'hi');
                            body.commands.mark(0, 2, 'strong', true);
                        }}
                    >
                        bold
                    </button>
                </>
            );
        }

        const view = render(
            <Provider initial={createRichTextHistory()} transport={transport}>
                <Editor />
            </Provider>,
        );

        fireEvent.click(view.getByText('bold'));

        await waitFor(() =>
            expect(view.getByRole('textbox').querySelector('strong')?.textContent).toBe('hi'),
        );
    });

    it('renders subscribed values, dispatches local updates, and publishes CRDT updates', () => {
        const [Provider, useTodos] = createSyncedContext<State>('type');
        const transport = new TestTransport('local');
        const saved: string[] = [];

        function Editor() {
            const ctx = useTodos();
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
            <Provider
                initial={createInitialHistory()}
                transport={transport}
                save={(history) => saved.push(history.doc.state.title)}
            >
                <Editor />
            </Provider>,
        );

        expect(view.getByTestId('title').textContent).toBe('Draft');

        fireEvent.click(view.getByText('rename'));

        expect(view.getByTestId('title').textContent).toBe('Published');
        expect(transport.published).toHaveLength(1);
        expect(saved).toEqual(['Published']);
    });

    it('subscribes CRDT path reads to a specific path', () => {
        const [Provider, useTodos] = createSyncedContext<State>('type');
        const transport = new TestTransport('local');
        let titlePathRenders = 0;

        function TitlePath() {
            const ctx = useTodos();
            const path = ctx.useCrdtPath(ctx.$.title);
            titlePathRenders += 1;
            return (
                <span data-testid="crdt-path">{path.map((segment) => segment.type).join('/')}</span>
            );
        }

        function Editor() {
            const ctx = useTodos();
            return (
                <>
                    <TitlePath />
                    <button type="button" onClick={() => ctx.$.count(1)}>
                        count
                    </button>
                    <button type="button" onClick={() => ctx.$.title('Scoped')}>
                        title
                    </button>
                </>
            );
        }

        const view = render(
            <Provider initial={createInitialHistory()} transport={transport}>
                <Editor />
            </Provider>,
        );

        expect(view.getByTestId('crdt-path').textContent).toBe('objectField');
        expect(titlePathRenders).toBe(1);

        fireEvent.click(view.getByText('count'));
        expect(titlePathRenders).toBe(1);

        fireEvent.click(view.getByText('title'));
        expect(view.getByTestId('crdt-path').textContent).toBe('objectField');
        expect(titlePathRenders).toBe(2);
    });

    it('returns new CRDT metadata when the passed-in path changes to different metadata', () => {
        const [Provider, useTodos] = createSyncedContext<MetaState>('type');
        const transport = new TestTransport('local');
        const history = createMetaHistory({left: 'Left', right: 'Right'});
        let renders = 0;

        function SelectedMeta({field}: {field: 'left' | 'right'}) {
            const ctx = useTodos();
            const node = field === 'left' ? ctx.$.left : ctx.$.right;
            const meta = ctx.useCrdtMeta(node);
            renders += 1;
            return (
                <span data-testid="meta">
                    {meta?.kind === 'primitive' ? String(meta.value) : ''}
                </span>
            );
        }

        const view = render(
            <Provider initial={history} transport={transport}>
                <SelectedMeta field="left" />
            </Provider>,
        );

        expect(view.getByTestId('meta').textContent).toBe('Left');
        expect(renders).toBe(1);

        view.rerender(
            <Provider initial={history} transport={transport}>
                <SelectedMeta field="right" />
            </Provider>,
        );

        expect(view.getByTestId('meta').textContent).toBe('Right');
        expect(renders).toBe(2);
    });

    it('does not schedule another render when the passed-in path changes to equal CRDT metadata', async () => {
        const [Provider, useTodos] = createSyncedContext<MetaState>('type');
        const transport = new TestTransport('local');
        const history = createMetaHistory({left: 'Same', right: 'Same'});
        let renders = 0;

        function SelectedMeta({field}: {field: 'left' | 'right'}) {
            const ctx = useTodos();
            const node = field === 'left' ? ctx.$.left : ctx.$.right;
            const meta = ctx.useCrdtMeta(node);
            renders += 1;
            return (
                <span data-testid="meta">
                    {meta?.kind === 'primitive' ? String(meta.value) : ''}
                </span>
            );
        }

        const view = render(
            <Provider initial={history} transport={transport}>
                <SelectedMeta field="left" />
            </Provider>,
        );

        expect(view.getByTestId('meta').textContent).toBe('Same');
        expect(renders).toBe(1);

        view.rerender(
            <Provider initial={history} transport={transport}>
                <SelectedMeta field="right" />
            </Provider>,
        );
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(view.getByTestId('meta').textContent).toBe('Same');
        expect(renders).toBe(2);
    });

    const RenderCount = createContext({renders: 0});

    const Todo = React.memo(function Todo({path}: {path: Updater<{id: string; title: string}>}) {
        const todo = useValue(path);
        const v = useContext(RenderCount);
        v.renders++;
        return <span>{todo.title}</span>;
    });

    function Todos({$}: {$: Updater<ReorderListState>}) {
        const todos = useValue($.todos, (t) => t.map((t) => t.id));
        return (
            <>
                <button
                    onClick={() => {
                        $.todos.$move({
                            fromIdx: 0,
                            targetIdx: 1,
                            after: true,
                        });
                    }}
                >
                    Switch
                </button>
                <div data-testid="todos">
                    {todos.map((id, i) => (
                        <Todo key={id} path={$.todos[i]} />
                    ))}
                </div>
            </>
        );
    }

    it('list reorder rerender case', async () => {
        const [Provider, useTodos] = createSyncedContext<ReorderListState>('type');
        const transport = new TestTransport('local');
        const history = createReorderListHistory();
        const renders = {renders: 0};
        const Wrap = () => {
            const ctx = useTodos();
            return <Todos $={ctx.$} />;
        };

        const view = render(
            <RenderCount.Provider value={renders}>
                <Provider initial={history} transport={transport}>
                    <Wrap />
                </Provider>
            </RenderCount.Provider>,
        );
        expect(renders.renders).toBe(3);

        expect(view.getByTestId('todos').textContent).toBe('abc');
        fireEvent.click(view.getByText('Switch'));
        // await new Promise((resolve) => setTimeout(resolve, 0));

        expect(view.getByTestId('todos').textContent).toBe('bac');

        // c doesn't rerender
        expect(renders.renders).toBe(5);
        // todo fill in
    });

    it('does not re-render when a subscribed CRDT metadata path is notified with equal metadata', async () => {
        const [Provider, useTodos] = createSyncedContext<MetaState>('type');
        const transport = new TestTransport('local');
        const history = createMetaHistory({left: 'Same', right: 'Other'});
        const equivalentPreviewHistory = createMetaHistory({left: 'Same', right: 'Other'});
        let renders = 0;

        function SelectedMeta() {
            const ctx = useTodos();
            const meta = ctx.useCrdtMeta(ctx.$.left);
            renders += 1;
            return (
                <>
                    <span data-testid="meta">
                        {meta?.kind === 'primitive' ? String(meta.value) : ''}
                    </span>
                    <button
                        type="button"
                        onClick={() => ctx.previewHistory(equivalentPreviewHistory)}
                    >
                        preview equal history
                    </button>
                </>
            );
        }

        const view = render(
            <Provider initial={history} transport={transport}>
                <SelectedMeta />
            </Provider>,
        );

        expect(view.getByTestId('meta').textContent).toBe('Same');
        expect(renders).toBe(1);

        fireEvent.click(view.getByText('preview equal history'));
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(view.getByTestId('meta').textContent).toBe('Same');
        expect(renders).toBe(1);
    });

    it('does not rerender sibling rows for array item field changes', () => {
        const [Provider, useTodos] = createSyncedContext<ListState>('type');
        const transport = new TestTransport('local');
        const renders = {list: 0, a: 0, b: 0};

        function Row({id, index}: {id: 'a' | 'b'; index: number}) {
            const ctx = useTodos();
            const todo = useValue(ctx.$.todos[index]);
            renders[id] += 1;
            return (
                <span data-testid={id}>
                    {todo.title}:{String(todo.done)}
                </span>
            );
        }

        function List() {
            const ctx = useTodos();
            const ids = useValue(ctx.$.todos, (todos) => todos.map((todo) => todo.id));
            renders.list += 1;
            return (
                <>
                    {ids.map((id, index) => (
                        <Row key={id} id={id as 'a' | 'b'} index={index} />
                    ))}
                    <button type="button" onClick={() => ctx.$.todos[0].title('A!')}>
                        title
                    </button>
                    <button type="button" onClick={() => ctx.$.todos[0].done(true)}>
                        done
                    </button>
                </>
            );
        }

        const view = render(
            <Provider initial={createInitialListHistory()} transport={transport}>
                <List />
            </Provider>,
        );

        expect(renders).toEqual({list: 1, a: 1, b: 1});

        fireEvent.click(view.getByText('title'));

        expect(view.getByTestId('a').textContent).toBe('A!:false');
        expect(view.getByTestId('b').textContent).toBe('B:false');
        expect(renders).toEqual({list: 1, a: 2, b: 1});

        fireEvent.click(view.getByText('done'));

        expect(view.getByTestId('a').textContent).toBe('A!:true');
        expect(view.getByTestId('b').textContent).toBe('B:false');
        expect(renders).toEqual({list: 1, a: 3, b: 1});
    });

    it('receives remote updates through transport without publishing them again', () => {
        const [Provider, useTodos] = createSyncedContext<State>('type');
        const left = new TestTransport('left');
        const right = new TestTransport('right');

        function Editor() {
            const ctx = useTodos();
            const title = useValue(ctx.$.title);
            return (
                <>
                    <span data-testid="title">{title}</span>
                    <button type="button" onClick={() => ctx.$.title('Remote')}>
                        rename
                    </button>
                </>
            );
        }

        const leftView = render(
            <Provider initial={createInitialHistory()} transport={left}>
                <Editor />
            </Provider>,
        );
        const rightView = render(
            <Provider initial={createInitialHistory()} transport={right}>
                <Editor />
            </Provider>,
        );

        fireEvent.click(leftView.getAllByText('rename')[0]);
        act(() => {
            for (const update of left.published.flat()) right.emit(update);
        });

        expect(rightView.container.querySelector('[data-testid="title"]')?.textContent).toBe(
            'Remote',
        );
        expect(right.published).toEqual([]);
    });

    it('supports local undo and redo', () => {
        const [Provider, useTodos] = createSyncedContext<State>('type');
        const transport = new TestTransport('local');

        function Editor() {
            const ctx = useTodos();
            const title = useValue(ctx.$.title);
            const history = ctx.useLocalHistory();
            return (
                <>
                    <span data-testid="title">{title}</span>
                    <span data-testid="can-undo">{String(ctx.canUndo())}</span>
                    <span data-testid="can-redo">{String(ctx.canRedo())}</span>
                    <span data-testid="updates">{history.updates.length}</span>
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
            <Provider initial={createInitialHistory()} transport={transport}>
                <Editor />
            </Provider>,
        );

        fireEvent.click(view.getByText('rename'));
        expect(view.getByTestId('title').textContent).toBe('Published');
        expect(view.getByTestId('can-undo').textContent).toBe('true');
        expect(view.getByTestId('updates').textContent).toBe('1');

        fireEvent.click(view.getByText('undo'));
        expect(view.getByTestId('title').textContent).toBe('Draft');
        expect(view.getByTestId('can-redo').textContent).toBe('true');
        expect(view.getByTestId('updates').textContent).toBe('2');

        fireEvent.click(view.getByText('redo'));
        expect(view.getByTestId('title').textContent).toBe('Published');
        expect(view.getByTestId('updates').textContent).toBe('3');
        expect(transport.published).toHaveLength(3);
    });

    it('recomputes preview updates after remote updates', async () => {
        const [Provider, useTodos] = createSyncedContext<State>('type');
        const local = new TestTransport('local');
        const remote = new TestTransport('remote');

        function Editor() {
            const ctx = useTodos();
            const title = useValue(ctx.$.title);
            const count = useValue(ctx.$.count);
            return (
                <>
                    <span data-testid="title">{title}</span>
                    <span data-testid="count">{count}</span>
                    <button type="button" onClick={() => ctx.$.title('Preview', 'preview')}>
                        preview title
                    </button>
                    <button type="button" onClick={() => ctx.$.count(1)}>
                        set count
                    </button>
                </>
            );
        }

        const remoteView = render(
            <Provider initial={createInitialHistory()} transport={remote}>
                <Editor />
            </Provider>,
        );
        const localView = render(
            <Provider initial={createInitialHistory()} transport={local}>
                <Editor />
            </Provider>,
        );

        fireEvent.click(localView.getAllByText('preview title')[1]);
        await waitFor(() =>
            expect(localView.container.querySelector('[data-testid="title"]')?.textContent).toBe(
                'Preview',
            ),
        );

        fireEvent.click(remoteView.getAllByText('set count')[0]);
        act(() => {
            for (const update of remote.published.flat()) local.emit(update);
        });

        expect(localView.container.querySelector('[data-testid="title"]')?.textContent).toBe(
            'Preview',
        );
        expect(localView.container.querySelector('[data-testid="count"]')?.textContent).toBe('1');
        expect(local.published).toEqual([]);
    });

    it('returns preview history from useLocalHistory while external preview history is active', () => {
        const [Provider, useTodos] = createSyncedContext<State>('type');
        const transport = new TestTransport('local');
        const saved: string[] = [];
        const previewHistory = createCrdtLocalHistory(
            createCrdtDocument({title: 'Preview', count: 7}, schema, {
                timestamp: hlc.pack(hlc.init('preview', 3_000_000)),
            }),
        );

        function Editor() {
            const ctx = useTodos();
            const title = useValue(ctx.$.title);
            const history = ctx.useLocalHistory();
            return (
                <>
                    <span data-testid="title">{title}</span>
                    <span data-testid="history-title">{history.doc.state.title}</span>
                    <span data-testid="history-count">{history.doc.state.count}</span>
                    <button type="button" onClick={() => ctx.previewHistory(previewHistory)}>
                        preview history
                    </button>
                    <button type="button" onClick={() => ctx.previewHistory(null)}>
                        clear preview history
                    </button>
                    <button type="button" onClick={() => ctx.$.title('Committed')}>
                        commit title
                    </button>
                </>
            );
        }

        const view = render(
            <Provider
                initial={createInitialHistory()}
                transport={transport}
                save={(history) => saved.push(history.doc.state.title)}
            >
                <Editor />
            </Provider>,
        );

        expect(view.getByTestId('title').textContent).toBe('Draft');
        expect(view.getByTestId('history-title').textContent).toBe('Draft');

        fireEvent.click(view.getByText('preview history'));

        expect(view.getByTestId('title').textContent).toBe('Preview');
        expect(view.getByTestId('history-title').textContent).toBe('Preview');
        expect(view.getByTestId('history-count').textContent).toBe('7');
        expect(saved).toEqual([]);
        expect(transport.published).toEqual([]);

        fireEvent.click(view.getByText('commit title'));

        expect(view.getByTestId('title').textContent).toBe('Committed');
        expect(view.getByTestId('history-title').textContent).toBe('Committed');
        expect(saved).toEqual(['Committed']);
        expect(transport.published).toHaveLength(1);
    });

    it('subscribes to statuses for typed paths', () => {
        const [Provider, useTodos] = createSyncedContext<State>('type');
        const transport = new TestTransport('local');
        const statuses = createStatusStore();

        function Editor() {
            const ctx = useTodos();
            const titleStatuses = useStatuses(ctx.$.title);
            return (
                <span data-testid="statuses">
                    {titleStatuses.map((status) => status.kind).join(',')}
                </span>
            );
        }

        const view = render(
            <Provider initial={createInitialHistory()} transport={transport} statuses={statuses}>
                <Editor />
            </Provider>,
        );

        expect(view.getByTestId('statuses').textContent).toBe('');

        act(() => {
            statuses.add([{id: 'title', path: [{type: 'key', key: 'title'}], kind: 'conflict'}]);
        });

        expect(view.getByTestId('statuses').textContent).toBe('conflict');
    });

    it('supports descendant and kind-filtered status subscriptions', () => {
        const [Provider, useTodos] = createSyncedContext<State>('type');
        const transport = new TestTransport('local');
        const statuses = createStatusStore();

        function Editor() {
            const ctx = useTodos();
            const titleStatuses = useStatuses(ctx.$.title, {
                descendants: true,
                kinds: ['conflict'],
            });
            return (
                <span data-testid="statuses">
                    {titleStatuses.map((status) => status.id).join(',')}
                </span>
            );
        }

        const view = render(
            <Provider initial={createInitialHistory()} transport={transport} statuses={statuses}>
                <Editor />
            </Provider>,
        );

        act(() => {
            statuses.add([
                {id: 'title', path: [{type: 'key', key: 'title'}], kind: 'changed'},
                {
                    id: 'child',
                    path: [
                        {type: 'key', key: 'title'},
                        {type: 'key', key: 'nested'},
                    ],
                    kind: 'conflict',
                },
                {id: 'count', path: [{type: 'key', key: 'count'}], kind: 'conflict'},
            ]);
        });

        expect(view.getByTestId('statuses').textContent).toBe('child');
    });

    it('returns no statuses when the provider has no status store', () => {
        const [Provider, useTodos] = createSyncedContext<State>('type');
        const transport = new TestTransport('local');

        function Editor() {
            const ctx = useTodos();
            const titleStatuses = useStatuses(ctx.$.title);
            return <span data-testid="statuses">{titleStatuses.length}</span>;
        }

        const view = render(
            <Provider initial={createInitialHistory()} transport={transport}>
                <Editor />
            </Provider>,
        );

        expect(view.getByTestId('statuses').textContent).toBe('0');
    });

    it('publishes typed ephemeral messages through the transport', () => {
        const transport = new TestTransport('local');

        function Editor() {
            const ctx = useEphemeralCtx();
            return (
                <button
                    type="button"
                    onClick={() =>
                        ctx.publishEphemeral([
                            {
                                id: 'preview-1',
                                actor: 'local',
                                kind: 'preview',
                                path: [{type: 'key', key: 'title'}],
                                data: {value: 'draft'},
                            },
                        ])
                    }
                >
                    publish ephemeral
                </button>
            );
        }

        const view = render(
            <EphemeralProvider initial={createInitialHistory()} transport={transport}>
                <Editor />
            </EphemeralProvider>,
        );

        fireEvent.click(view.getByText('publish ephemeral'));

        expect(transport.publishedEphemeral).toEqual([
            [
                {
                    id: 'preview-1',
                    actor: 'local',
                    kind: 'preview',
                    path: [{type: 'key', key: 'title'}],
                    data: {value: 'draft'},
                },
            ],
        ]);
    });

    it('subscribes to validated remote ephemeral messages', async () => {
        const transport = new TestTransport('local');

        function Editor() {
            const ctx = useEphemeralCtx();
            const records = ctx.useEphemeral({
                path: [{type: 'key', key: 'title'}],
                kinds: ['preview'],
            });
            return (
                <span data-testid="ephemeral">
                    {records.map((record) => record.message.data.value).join(',')}
                </span>
            );
        }

        const view = render(
            <EphemeralProvider initial={createInitialHistory()} transport={transport}>
                <Editor />
            </EphemeralProvider>,
        );

        act(() => {
            transport.emitEphemeral({
                id: 'invalid',
                actor: 'remote',
                kind: 'preview',
                path: [{type: 'key', key: 'title'}],
                data: {wrong: 'shape'},
            });
            transport.emitEphemeral({
                id: 'local-echo',
                actor: 'local',
                kind: 'preview',
                path: [{type: 'key', key: 'title'}],
                data: {value: 'echo'},
            });
            transport.emitEphemeral({
                id: 'remote',
                actor: 'remote',
                kind: 'preview',
                path: [{type: 'key', key: 'title'}],
                data: {value: 'remote'},
            });
        });

        await waitFor(() => {
            expect(view.getByTestId('ephemeral').textContent).toBe('remote');
        });
    });

    it('clears remote actor ephemeral messages through the transport cleanup hook', async () => {
        const transport = new TestTransport('local');

        function Editor() {
            const ctx = useEphemeralCtx();
            const records = ctx.useEphemeral({kinds: ['preview']});
            return (
                <span data-testid="ephemeral">
                    {records.map((record) => record.message.id).join(',')}
                </span>
            );
        }

        const view = render(
            <EphemeralProvider initial={createInitialHistory()} transport={transport}>
                <Editor />
            </EphemeralProvider>,
        );

        act(() => {
            transport.emitEphemeral({
                id: 'remote-preview',
                actor: 'remote',
                kind: 'preview',
                data: {value: 'remote'},
            });
        });

        await waitFor(() => {
            expect(view.getByTestId('ephemeral').textContent).toBe('remote-preview');
        });

        act(() => {
            transport.clearEphemeralActor?.('remote');
        });

        await waitFor(() => {
            expect(view.getByTestId('ephemeral').textContent).toBe('');
        });
    });

    it('only rerenders path-scoped ephemeral subscribers for matching paths', async () => {
        const transport = new TestTransport('local');
        let renders = 0;

        function Editor() {
            renders++;
            const ctx = useEphemeralCtx();
            const records = ctx.useEphemeral({
                path: [{type: 'key', key: 'title'}],
                kinds: ['preview'],
            });
            return (
                <span data-testid="ephemeral">
                    {records.map((record) => record.message.id).join(',')}
                </span>
            );
        }

        const view = render(
            <EphemeralProvider initial={createInitialHistory()} transport={transport}>
                <Editor />
            </EphemeralProvider>,
        );

        expect(renders).toBe(1);

        act(() => {
            transport.emitEphemeral({
                id: 'other-path',
                actor: 'remote',
                kind: 'preview',
                path: [{type: 'key', key: 'count'}],
                data: {value: 'ignored'},
            });
        });

        expect(renders).toBe(1);

        act(() => {
            transport.emitEphemeral({
                id: 'matching-path',
                actor: 'remote',
                kind: 'preview',
                path: [{type: 'key', key: 'title'}],
                data: {value: 'shown'},
            });
        });

        await waitFor(() => {
            expect(view.getByTestId('ephemeral').textContent).toBe('matching-path');
        });
        expect(renders).toBe(2);
    });
});

describe('deleting an array item with a mounted field subscriber', () => {
    const [ListProvider, useListCtx] = createSyncedContext<ListState>('type');

    function Title({index}: {index: number}) {
        return <li>{useValue(useListCtx().$.todos[index].title)}</li>;
    }

    function List() {
        const ctx = useListCtx();
        const ids = useValue(ctx.$.todos, (todos) => todos.map((todo) => todo.id));
        return (
            <>
                <button type="button" onClick={() => ctx.$.todos[1].$remove()}>
                    delete last
                </button>
                <ul data-testid="titles">
                    {ids.map((id, index) => (
                        <Title key={id} index={index} />
                    ))}
                </ul>
            </>
        );
    }

    function mount(transport = new TestTransport('local')) {
        let ctx!: ReturnType<typeof useListCtx>;
        function Capture() {
            ctx = useListCtx();
            return <List />;
        }
        const view = render(
            <ListProvider initial={createInitialListHistory()} transport={transport}>
                <Capture />
            </ListProvider>,
        );
        return {
            transport,
            ctx,
            view,
            titles: () =>
                [...view.container.querySelectorAll('li')].map((item) => item.textContent),
        };
    }

    it('publishes the delete and removes the row', () => {
        const transport = new TestTransport('local');
        const view = render(
            <ListProvider initial={createInitialListHistory()} transport={transport}>
                <List />
            </ListProvider>,
        );

        // Call through the context button; React reports handler errors instead of throwing here.
        const reported = captureErrors(() => {
            fireEvent.click(view.getByText('delete last'));
        });

        expect(reported).toEqual([]);
        expect(transport.published).toHaveLength(1);
        expect(view.getByTestId('titles').textContent).toBe('A');
    });

    it('deletes a row that is not last', () => {
        const {transport, ctx, titles} = mount();

        const reported = captureErrors(() => act(() => ctx.$.todos[0].$remove()));

        expect(reported).toEqual([]);
        expect(transport.published).toHaveLength(1);
        expect(titles()).toEqual(['B']);
    });

    it('publishes undo and redo of the delete', () => {
        const {transport, ctx, titles} = mount();

        const reported = captureErrors(() => {
            act(() => ctx.$.todos[1].$remove());
            act(() => ctx.undo());
            expect(titles()).toEqual(['A', 'B']);
            act(() => ctx.redo());
        });

        expect(reported).toEqual([]);
        expect(titles()).toEqual(['A']);
        expect(transport.published).toHaveLength(3);
        expect(transport.published.every((updates) => updates.length > 0)).toBe(true);
    });

    it('removes the row for a remote delete, and restores it for a remote undo', () => {
        const left = mount(new TestTransport('left'));
        const right = mount(new TestTransport('right'));
        const sync = () => {
            for (const update of left.transport.published.splice(0).flat()) {
                right.transport.emit(update);
            }
        };

        const reported = captureErrors(() => {
            act(() => left.ctx.$.todos[1].$remove());
            act(sync);
            expect(right.titles()).toEqual(['A']);
            act(() => left.ctx.undo());
            act(sync);
        });

        expect(reported).toEqual([]);
        expect(right.titles()).toEqual(['A', 'B']);
        expect(right.ctx.latest()).toEqual(left.ctx.latest());
        expect(right.transport.published).toEqual([]);
    });

    it('publishes and notifies the rest when a listener throws', () => {
        const transport = new TestTransport('local');
        const failure = new Error('listener failed');
        let ctx!: ReturnType<typeof useListCtx>;

        function Broken() {
            ctx = useListCtx();
            useValue(
                ctx.$.todos[0].title,
                (title) => title,
                true,
                () => {
                    throw failure;
                },
            );
            return null;
        }
        const view = render(
            <ListProvider initial={createInitialListHistory()} transport={transport}>
                <>
                    <Broken />
                    <List />
                </>
            </ListProvider>,
        );

        const run = (f: () => void) => captureErrors(() => act(f));
        expect(run(() => ctx.$.todos[0].title('A2'))).toEqual([failure]);
        expect(transport.published).toHaveLength(1);
        expect(view.getByTestId('titles').textContent).toBe('A2B');

        expect(run(() => ctx.undo())).toEqual([failure]);
        expect(transport.published).toHaveLength(2);
        expect(view.getByTestId('titles').textContent).toBe('AB');

        expect(run(() => ctx.redo())).toEqual([failure]);
        expect(transport.published).toHaveLength(3);
        expect(view.getByTestId('titles').textContent).toBe('A2B');
    });

    it('still throws publish and save failures, after notifying', () => {
        class FailingTransport extends TestTransport {
            publish(updates: CrdtUpdate[]) {
                super.publish(updates);
                throw new Error('publish failed');
            }
        }
        const {ctx, titles} = mount(new FailingTransport('local'));
        act(() => {
            expect(() => ctx.$.todos[1].$remove()).toThrow('publish failed');
        });
        expect(titles()).toEqual(['A']);
        cleanup();

        const transport = new TestTransport('local');
        let saveCtx!: ReturnType<typeof useListCtx>;
        function Capture() {
            saveCtx = useListCtx();
            return <List />;
        }
        const view = render(
            <ListProvider
                initial={createInitialListHistory()}
                transport={transport}
                save={() => {
                    throw new Error('save failed');
                }}
            >
                <Capture />
            </ListProvider>,
        );
        act(() => {
            expect(() => saveCtx.$.todos[1].$remove()).toThrow('save failed');
        });
        expect(transport.published).toHaveLength(1);
        expect(view.getByTestId('titles').textContent).toBe('A');
    });

    it('keeps updates that arrive synchronously while publishing', () => {
        const remote = mount(new TestTransport('remote'));
        act(() => remote.ctx.$.todos[0].title('Remote'));
        const [remoteUpdates] = remote.transport.published;

        class EchoTransport extends TestTransport {
            publish(updates: CrdtUpdate[]) {
                super.publish(updates);
                for (const update of [...updates, ...remoteUpdates]) this.emit(update);
            }
        }
        const {ctx, titles} = mount(new EchoTransport('local'));

        const reported = captureErrors(() => act(() => ctx.$.todos[1].$remove()));

        expect(reported).toEqual([]);
        expect(titles()).toEqual(['Remote']);
        expect(ctx.latest().todos).toEqual([{id: 'a', title: 'Remote', done: false}]);
    });

    it('publishes a dispatch made by a listener after the update it reacts to', () => {
        const {transport, ctx} = mount();
        const stop = getExtra(ctx.$.todos).listenToPath(getPath(ctx.$.todos), () => {
            stop();
            ctx.$.todos[0].title('Reaction');
        });

        act(() => ctx.$.todos[1].$remove());

        expect(transport.published.map((updates) => updates[0].op)).toEqual(['delete', 'set']);
    });
});
