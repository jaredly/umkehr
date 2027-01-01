import '../test-support/test-dom';

import {cleanup, fireEvent, render} from '@testing-library/react';
import {StrictMode, useEffect, useState, type ReactElement, type ReactNode} from 'react';
import {afterEach, describe, expect, it} from 'vitest';
import type {IJsonSchemaCollection} from 'typia';
import {blankHistory} from '@umkehr/core';
import {createCrdtDocument, createCrdtLocalHistory, hlc, type CrdtUpdate} from '@umkehr/crdt';
import {createHistoryContext, createStateContext, useValue} from '@umkehr/react';
import {createSyncedContext, type SyncedTransport} from '@umkehr/react-crdt';
import {
    richText,
    richTextLeafPlugin,
    type RichCollaborativeText,
} from '@umkehr/richtext';

type State = {count: number; body: RichCollaborativeText};

const schema = {
    schemas: [
        {
            type: 'object',
            properties: {
                count: {type: 'number'},
                body: {
                    type: 'object',
                    properties: {kind: {const: 'rich-text'}, version: {const: 1}},
                    required: ['kind', 'version'],
                    'x-umkehr-leaf-crdt': 'umkehr.rich-text',
                    'x-umkehr-leaf-crdt-version': 1,
                },
            },
        },
    ],
    components: {schemas: {}},
} as unknown as IJsonSchemaCollection<'3.1', [State]>;

const createState = (count = 0): State => ({count, body: richText()});

const createCrdtHistory = (count = 0) =>
    createCrdtLocalHistory(
        createCrdtDocument(createState(count), schema, {
            timestamp: hlc.pack(hlc.init('seed', 1_000_000)),
            leafPlugins: [richTextLeafPlugin],
        }),
    );

const createTransport = () => {
    let clock = hlc.init('a', 2_000_000);
    const published: CrdtUpdate[] = [];
    const transport: SyncedTransport = {
        actor: 'a',
        tick: () => (clock = hlc.inc(clock, Date.now())),
        publish: (updates) => void published.push(...updates),
        subscribe: () => () => {},
        publishEphemeral: () => {},
        subscribeEphemeral: () => () => {},
    };
    return {transport, published};
};

/** The same small app on each binding: a provider, a count, and ways to change and inspect it. */
const bindings = {
    state() {
        const [Provider, useCtx] = createStateContext<State>('type');
        const saved: number[] = [];
        return {
            saved,
            createInitial: createState,
            wrap: (initial: unknown, children: ReactElement) => (
                <Provider initial={initial as State} save={(state) => saved.push(state.count)}>
                    {children}
                </Provider>
            ),
            useCtx: () => {
                const ctx = useCtx();
                return {$: ctx.$, latest: ctx.latest};
            },
        };
    },
    history() {
        const [Provider, useCtx] = createHistoryContext<State, never>('type');
        const saved: number[] = [];
        type Initial = ReturnType<typeof blankHistory<State, never>>;
        return {
            saved,
            createInitial: (count = 0) => blankHistory<State, never>(createState(count)),
            wrap: (initial: unknown, children: ReactElement) => (
                <Provider
                    initial={initial as Initial}
                    save={(history) => saved.push(history.current.count)}
                >
                    {children}
                </Provider>
            ),
            useCtx: () => {
                const ctx = useCtx();
                return {$: ctx.$, latest: ctx.latest};
            },
        };
    },
    crdt() {
        const [Provider, useCtx] = createSyncedContext<State>('type');
        const saved: number[] = [];
        const {transport} = createTransport();
        return {
            saved,
            createInitial: createCrdtHistory,
            wrap: (initial: unknown, children: ReactElement) => (
                <Provider
                    initial={initial as ReturnType<typeof createCrdtHistory>}
                    transport={transport}
                    save={(history) => saved.push(history.doc.state.count)}
                >
                    {children}
                </Provider>
            ),
            useCtx: () => {
                const ctx = useCtx();
                return {$: ctx.$, latest: ctx.latest};
            },
        };
    },
};

/** Mounts its children on click, after the provider's own effects have run. */
function Later({children}: {children: ReactNode}) {
    const [shown, setShown] = useState(false);
    return shown ? <>{children}</> : <button onClick={() => setShown(true)}>show</button>;
}

afterEach(() => cleanup());

describe.each(Object.keys(bindings) as (keyof typeof bindings)[])(
    'updates made while mounting (%s)',
    (name) => {
        const setup = () => {
            const {saved, createInitial, wrap, useCtx} = bindings[name]();
            let latest!: () => State;
            function Writer() {
                const ctx = useCtx();
                latest = ctx.latest;
                useEffect(() => {
                    ctx.$.count(5);
                }, []);
                return <button onClick={() => ctx.$.count(6)}>write</button>;
            }
            function Reader() {
                return <span data-testid="count">{useValue(useCtx().$.count)}</span>;
            }
            return {saved, createInitial, wrap, Writer, Reader, latest: () => latest()};
        };

        it.each([false, true])('keeps them when the provider mounts (strict: %s)', (strict) => {
            const {saved, createInitial, wrap, Writer, Reader, latest} = setup();
            const app = wrap(
                createInitial(),
                <>
                    <Writer />
                    <Reader />
                </>,
            );
            const view = render(strict ? <StrictMode>{app}</StrictMode> : app);

            expect(latest().count).toBe(5);
            expect(saved.at(-1)).toBe(5);
            expect(view.getByTestId('count').textContent).toBe('5');
        });

        it('shows them in a component that subscribes after the update', () => {
            const {createInitial, wrap, Writer, Reader} = setup();
            const view = render(
                wrap(
                    createInitial(),
                    <Later>
                        <Writer />
                        <Reader />
                    </Later>,
                ),
            );
            fireEvent.click(view.getByText('show'));

            expect(view.getByTestId('count').textContent).toBe('5');
        });

        it('resets only when the initial value changes', () => {
            const {createInitial, wrap, Writer, Reader, latest} = setup();
            const children = (
                <>
                    <Writer />
                    <Reader />
                </>
            );
            const first = createInitial();
            const view = render(wrap(first, children));
            fireEvent.click(view.getByText('write'));
            view.rerender(wrap(first, children));
            expect(view.getByTestId('count').textContent).toBe('6');

            view.rerender(wrap(createInitial(9), children));
            expect(latest().count).toBe(9);
            expect(view.getByTestId('count').textContent).toBe('9');

            // Going back to an earlier initial value is a change too.
            view.rerender(wrap(first, children));
            expect(view.getByTestId('count').textContent).toBe('0');
        });
    },
);

describe('useValue subscription', () => {
    it('does not rerun effects forever when a selector returns functions', () => {
        const [Provider, useCtx] = createStateContext<{count: number}>('type');
        let renders = 0;
        function Reader() {
            renders += 1;
            const {count} = useValue(
                useCtx().$.count,
                (value) => ({count: value, log: () => value}),
                true,
                (a, b) => a === b,
            );
            return <span>{count}</span>;
        }
        render(
            <Provider initial={{count: 0}}>
                <Reader />
            </Provider>,
        );
        expect(renders).toBe(1);
    });
});

describe('history hooks that subscribe after an update', () => {
    it('useHistory returns the new history', () => {
        const [Provider, useCtx] = createHistoryContext<{count: number}, never>('type');
        function Writer() {
            const ctx = useCtx();
            useEffect(() => ctx.$.count(5), []);
            return null;
        }
        function Reader() {
            return <span data-testid="count">{useCtx().useHistory().current.count}</span>;
        }
        const view = render(
            <Provider initial={blankHistory<{count: number}, never>({count: 0})}>
                <Later>
                    <Writer />
                    <Reader />
                </Later>
            </Provider>,
        );
        fireEvent.click(view.getByText('show'));
        expect(view.getByTestId('count').textContent).toBe('5');
    });

    it('CRDT hooks return the new history, metadata, and rich text', () => {
        const [Provider, useCtx] = createSyncedContext<State>('type');
        const {transport, published} = createTransport();
        let before: string | undefined;
        function Writer() {
            const ctx = useCtx();
            const text = ctx.useRichText(ctx.$.body);
            useEffect(() => {
                ctx.$.count(5);
                text.commands.insert(0, 'hello');
            }, []);
            return null;
        }
        // One component per hook, so that no hook relies on another to re-render.
        const readers = {
            History: () => String(useCtx().useLocalHistory().doc.state.count),
            Text: () => {
                const ctx = useCtx();
                return ctx.useRichText(ctx.$.body).view.plainText;
            },
            Meta: () => {
                const ctx = useCtx();
                const meta = JSON.stringify(ctx.useCrdtMeta(ctx.$.count));
                before ??= meta;
                return meta;
            },
        };
        const view = render(
            <Provider initial={createCrdtHistory()} transport={transport}>
                <Later>
                    <Writer />
                    {Object.entries(readers).map(([name, Reader]) => (
                        <p key={name} data-testid={name}>
                            <Reader />
                        </p>
                    ))}
                </Later>
            </Provider>,
        );
        fireEvent.click(view.getByText('show'));

        expect(published.length).toBeGreaterThan(1);
        expect(view.getByTestId('History').textContent).toBe('5');
        expect(view.getByTestId('Text').textContent).toBe('hello');
        expect(view.getByTestId('Meta').textContent).not.toBe(before);
    });

    it('useCrdtPath follows an array item replaced before it subscribes', () => {
        type List = {items: {id: string}[]};
        const listSchema = {
            schemas: [
                {
                    type: 'object',
                    properties: {
                        items: {
                            type: 'array',
                            items: {type: 'object', properties: {id: {type: 'string'}}},
                        },
                    },
                },
            ],
            components: {schemas: {}},
        } as unknown as IJsonSchemaCollection<'3.1', [List]>;
        const [Provider, useCtx] = createSyncedContext<List>('type');
        const {transport} = createTransport();
        const paths: string[] = [];
        function Writer() {
            const ctx = useCtx();
            useEffect(() => ctx.$.items.$move({fromIdx: 0, targetIdx: 1, after: true}), []);
            return null;
        }
        function Reader() {
            const ctx = useCtx();
            paths.push(JSON.stringify(ctx.useCrdtPath(ctx.$.items[0])));
            return null;
        }
        const view = render(
            <Provider
                initial={createCrdtLocalHistory(
                    createCrdtDocument({items: [{id: 'a'}, {id: 'b'}]}, listSchema, {
                        timestamp: hlc.pack(hlc.init('seed', 1_000_000)),
                    }),
                )}
                transport={transport}
            >
                <Later>
                    <Writer />
                    <Reader />
                </Later>
            </Provider>,
        );
        fireEvent.click(view.getByText('show'));
        expect(paths.at(-1)).not.toBe(paths[0]);
    });
});
