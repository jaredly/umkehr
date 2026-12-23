import {describe, expect, it} from 'vitest';
import typia from 'typia';
import {createPatchBuilder} from '@umkehr/core';
import {
    applyCrdtUpdate,
    applyLocalCommand,
    applyRemoteHistoryUpdate,
    createCrdtDocument,
    createCrdtLocalHistory,
    createCrdtUpdates,
    documentVersionVector,
    hlc,
    mergeCrdtDocuments,
    redoLocalCommand,
    undoLocalCommand,
    type CrdtDocument,
    type CrdtLocalHistory,
    type CrdtUpdate,
} from '@umkehr/crdt';
import {
    richText,
    richTextBuilderExtension,
    richTextLeafPlugin,
    type RichCollaborativeText,
} from '@umkehr/richtext';
import {
    BLOCK_RICH_TEXT_LEAF_PLUGIN_ID,
    blockRichText,
    blockRichTextLeafPlugin,
    blockRichTextRootBlockId,
    blockRichTextToString,
    type BlockRichText,
} from '@umkehr/block-richtext';

type Note = {id: string; body: RichCollaborativeText};
type State = {
    notes: Note[];
    byId: Record<string, Note>;
    texts: RichCollaborativeText[];
};
type History = CrdtLocalHistory<State>;
type Draft = Parameters<typeof applyLocalCommand<State>>[1];

const schema = typia.json.schemas<[State], '3.1'>();
const $ = createPatchBuilder<State, [typeof richTextBuilderExtension]>({
    builderExtensions: [richTextBuilderExtension],
});

const plain = (body: unknown) =>
    (body as {chars: Array<{char: string; deleted: boolean}>}).chars
        .filter((char) => !char.deleted)
        .map(({char}) => char)
        .join('');
const note = (value: Note) => `${value.id}:${plain(value.body)}`;
const notes = (doc: CrdtDocument<State>) => doc.state.notes.map(note);
const typed = (text: string) => ({at: {index: 0}, text});

// Ahead of the real time, which would otherwise give commands in the same millisecond one timestamp.
let now = 9_000_000_000_000;
const clock = (actor = 'local') => hlc.init(actor, now++);
const run = (history: History, draft: unknown, actor?: string) =>
    applyLocalCommand(history, draft as Draft, clock(actor));
const apply = (history: History, draft: unknown, actor?: string) =>
    run(history, draft, actor).history;

const seedTs = hlc.pack(hlc.init('seed', 1_000_000));
const emptyDoc = () =>
    createCrdtDocument<State>(
        {
            notes: [
                {id: 'A', body: richText()},
                {id: 'B', body: richText()},
                {id: 'C', body: richText()},
            ],
            byId: {x: {id: 'X', body: richText()}},
            texts: [],
        },
        schema,
        {timestamp: seedTs, leafPlugins: [richTextLeafPlugin]},
    );

const filled = () => {
    let history = createCrdtLocalHistory(emptyDoc());
    history = apply(history, $.notes[0].body.$text.insert(typed('alpha')));
    history = apply(history, $.notes[1].body.$text.insert(typed('beta')));
    history = apply(history, $.notes[2].body.$text.insert(typed('gamma')));
    return apply(history, $.byId.x.body.$text.insert(typed('xi')));
};

/** The patch builder cannot insert at an index that is in use. */
const insertFirst = (history: History, value: Note, actor?: string) => {
    const updates = createCrdtUpdates(
        history.doc,
        {
            op: 'add',
            path: [
                {type: 'key', key: 'notes'},
                {type: 'key', key: 0},
            ],
            value,
        } as Parameters<typeof createCrdtUpdates<State>>[1],
        hlc.pack(clock(actor)),
    );
    return {history: receive(history, updates), updates};
};

const receive = (history: History, updates: CrdtUpdate[]) =>
    updates.reduce((current, update) => applyRemoteHistoryUpdate(current, update), history);

const permutations = <T>(items: T[]): T[][] =>
    items.length < 2
        ? [items]
        : items.flatMap((item, index) =>
              permutations(items.filter((_, other) => other !== index)).map((rest) => [
                  item,
                  ...rest,
              ]),
          );

const bodyOf = (doc: CrdtDocument<State>, text: string) => {
    const found = doc.state.notes.find((value) => plain(value.body) === text);
    if (!found) throw new Error(`missing note ${text}`);
    return found.body;
};

describe('leaf values follow array items', () => {
    it('after an insert before them', () => {
        const history = insertFirst(filled(), {id: 'N', body: richText()}).history;
        expect(notes(history.doc)).toEqual(['N:', 'A:alpha', 'B:beta', 'C:gamma']);
    });

    it('after a reorder', () => {
        const history = apply(filled(), $.notes.$reorder([2, 0, 1]));
        expect(notes(history.doc)).toEqual(['C:gamma', 'A:alpha', 'B:beta']);
    });

    it('when the items are leaves themselves', () => {
        const from = filled();
        let history = apply(from, $.texts.$push(bodyOf(from.doc, 'alpha')));
        history = apply(history, $.texts.$push(bodyOf(from.doc, 'beta')));
        history = apply(history, $.texts.$move({fromIdx: 1, targetIdx: 0, after: false}));
        expect(history.doc.state.texts.map(plain)).toEqual(['beta', 'alpha']);
        history = apply(history, $.texts[0].$remove());
        expect(history.doc.state.texts.map(plain)).toEqual(['alpha']);
    });

    it('when a text edit arrives for a reordered array', () => {
        const base = filled();
        const edit = run(base, $.notes[0].body.$text.insert(typed('>')), 'alice');
        const reorder = run(base, $.notes.$reorder([2, 1, 0]), 'bob');
        const removal = run(base, $.notes[1].$remove(), 'carol');
        for (const order of permutations([edit, reorder, removal])) {
            const history = receive(
                base,
                order.flatMap(({updates}) => updates),
            );
            expect(notes(history.doc)).toEqual(['C:gamma', 'A:>alpha']);
        }
    });
});

describe('block rich text inside array items', () => {
    type Blocks = {docs: Array<{id: string; body: BlockRichText}>};
    const blockSchema = {
        schemas: [
            {
                type: 'object',
                properties: {
                    docs: {
                        type: 'array',
                        items: {
                            type: 'object',
                            properties: {
                                id: {type: 'string'},
                                body: {
                                    type: 'object',
                                    'x-umkehr-leaf-crdt': BLOCK_RICH_TEXT_LEAF_PLUGIN_ID,
                                    'x-umkehr-leaf-crdt-version': 1,
                                },
                            },
                        },
                    },
                },
            },
        ],
        components: {schemas: {}},
    } as unknown as typeof schema;

    it('moves with its item and survives being written', () => {
        const body = () => blockRichText('seed', seedTs);
        let doc = createCrdtDocument<Blocks>(
            {
                docs: [
                    {id: 'A', body: body()},
                    {id: 'B', body: body()},
                ],
            },
            blockSchema as never,
            {timestamp: seedTs, leafPlugins: [blockRichTextLeafPlugin]},
        );
        const update = (patch: unknown) => {
            for (const next of createCrdtUpdates(doc, patch as never, hlc.pack(clock()))) {
                doc = applyCrdtUpdate(doc, next);
            }
        };
        const key = (value: string | number) => ({type: 'key', key: value});
        update({
            op: 'leaf',
            plugin: BLOCK_RICH_TEXT_LEAF_PLUGIN_ID,
            path: [key('docs'), key(0), key('body')],
            change: {
                kind: 'insertText',
                block: blockRichTextRootBlockId(),
                offset: 0,
                text: 'alpha',
            },
        });
        update({op: 'move', path: [key('docs')], fromIdx: 0, targetIdx: 1, after: true});
        update({
            op: 'add',
            path: [key('docs'), key(0)],
            value: {id: 'N', body: doc.state.docs[1].body},
        });
        const texts = doc.state.docs.map(
            (item) => `${item.id}:${blockRichTextToString(item.body).includes('alpha')}`,
        );
        expect(texts).toEqual(['N:true', 'B:false', 'A:true']);
    });
});

describe('leaf content of written values', () => {
    it('survives setting a new and an existing record entry', () => {
        let history = filled();
        const {doc} = history;
        history = apply(history, $.byId.y.$add({id: 'Y', body: bodyOf(doc, 'alpha')}));
        history = apply(history, $.byId.x.$replace({id: 'X2', body: bodyOf(doc, 'beta')}));
        expect(Object.values(history.doc.state.byId).map(note)).toEqual(['X2:beta', 'Y:alpha']);
    });

    it('survives replacing an array item', () => {
        const from = filled();
        const history = apply(
            from,
            $.notes[1].$replace({id: 'B2', body: bodyOf(from.doc, 'gamma')}),
        );
        expect(notes(history.doc)).toEqual(['A:alpha', 'B2:gamma', 'C:gamma']);
    });

    it('survives setting a leaf, a whole array and the root', () => {
        const {doc} = filled();
        const [a, b] = doc.state.notes;
        const field = apply(filled(), $.notes[0].body.$replace(b.body));
        expect(notes(field.doc)).toEqual(['A:beta', 'B:beta', 'C:gamma']);
        const array = apply(filled(), $.notes.$replace([b, a]));
        expect(notes(array.doc)).toEqual(['B:beta', 'A:alpha']);
        const root = applyCrdtUpdate(doc, {
            op: 'set',
            path: [],
            value: {notes: [b], byId: {}, texts: [a.body]} as never,
            ts: hlc.pack(clock()),
        });
        expect(notes(root)).toEqual(['B:beta']);
        expect(root.state.texts.map(plain)).toEqual(['alpha']);
    });

    it('is replaced, not inherited, when an entry is recreated', () => {
        let history = apply(filled(), $.byId.x.$remove());
        history = apply(history, $.byId.x.$add({id: 'X', body: richText()}));
        expect(note(history.doc.state.byId.x)).toBe('X:');
        history = apply(history, $.notes[0].$replace({id: 'A', body: richText()}));
        expect(notes(history.doc)).toEqual(['A:', 'B:beta', 'C:gamma']);
    });
});

describe('undo restores leaf content', () => {
    it('of a deleted array item, also after a concurrent move', () => {
        const base = filled();
        const removed = run(base, $.notes[0].$remove());
        const move = run(base, $.notes.$move({fromIdx: 0, targetIdx: 2, after: true}), 'bob');
        const undone = undoLocalCommand(removed.history, 'local', removed.clock);
        if (!undone.ok) throw new Error(undone.reason);
        expect(notes(undone.history.doc)).toEqual(['A:alpha', 'B:beta', 'C:gamma']);

        for (const updates of permutations([removed.updates, move.updates, undone.updates])) {
            expect(notes(receive(base, updates.flat()).doc)).toEqual([
                'B:beta',
                'C:gamma',
                'A:alpha',
            ]);
        }
    });

    it('of a deleted record entry', () => {
        const removed = run(filled(), $.byId.x.$remove());
        const undone = undoLocalCommand(removed.history, 'local', removed.clock);
        if (!undone.ok) throw new Error(undone.reason);
        expect(note(undone.history.doc.state.byId.x)).toBe('X:xi');
    });
});

describe('known leaf bugs outside of materialization', () => {
    // history.ts compares and restores metadata without leaf values.
    it('redoes the delete of an item with text', () => {
        const removed = run(filled(), $.notes[0].$remove());
        const undone = undoLocalCommand(removed.history, 'local', removed.clock);
        if (!undone.ok) throw new Error(undone.reason);
        const redone = redoLocalCommand(undone.history, 'local', undone.clock);
        expect(redone.ok).toBe(true);
    });

    it('undoes the insert of an item with text', () => {
        const added = run(filled(), $.notes.$push({id: 'N', body: richText()}));
        const undone = undoLocalCommand(added.history, 'local', added.clock);
        expect(undone.ok).toBe(true);
    });

    it('undoes typing in a new item, then the item, and redoes both', () => {
        const base = filled();
        const added = run(base, $.notes.$push({id: 'N', body: richText()}));
        const typedIn = run(added.history, $.notes[3].body.$text.insert(typed('hi')));
        let {history, clock: at} = typedIn;
        const step = (change: typeof undoLocalCommand, expected: string[]) => {
            const result = change(history, 'local', at);
            if (!result.ok) throw new Error(result.reason);
            ({history, clock: at} = result);
            expect(notes(history.doc)).toEqual(expected);
        };
        const before = notes(base.doc);
        step(undoLocalCommand, [...before, 'N:']);
        step(undoLocalCommand, before);
        step(redoLocalCommand, [...before, 'N:']);
    });

    it('undoes and redoes replacing the text itself', () => {
        const replaced = run(filled(), $.notes[0].body.$replace(richText()));
        expect(notes(replaced.history.doc)[0]).toBe('A:');
        const undone = undoLocalCommand(replaced.history, 'local', replaced.clock);
        if (!undone.ok) throw new Error(undone.reason);
        expect(notes(undone.history.doc)[0]).toBe('A:alpha');
        const redone = redoLocalCommand(undone.history, 'local', undone.clock);
        if (!redone.ok) throw new Error(redone.reason);
        expect(notes(redone.history.doc)[0]).toBe('A:');
    });

    it('types into text restored by undo', () => {
        const removed = run(filled(), $.notes[0].$remove());
        const undone = undoLocalCommand(removed.history, 'local', removed.clock);
        if (!undone.ok) throw new Error(undone.reason);
        const typedIn = apply(undone.history, $.notes[0].body.$text.insert(typed('>')));
        expect(notes(typedIn.doc)[0]).toBe('A:>alpha');
    });

    it('restores text when a replace is undone', () => {
        const replaced = run(filled(), $.byId.x.$replace({id: 'X2', body: richText()}));
        const undone = undoLocalCommand(replaced.history, 'local', replaced.clock);
        if (!undone.ok) throw new Error(undone.reason);
        expect(undone.history.doc.state.byId.x.body).toBeDefined();
    });

    it('gives typing in written text new character ids', () => {
        const from = filled();
        let history = apply(from, $.notes.$push({id: 'N', body: bodyOf(from.doc, 'alpha')}));
        history = apply(history, $.notes[3].body.$text.insert(typed('>')));
        expect(notes(history.doc)[3]).toBe('N:>alpha');
    });
});

describe('pending updates', () => {
    it('apply leaf edits to the right item when the array changes in the same retry', () => {
        const base = filled();
        const value = {id: 'N', body: bodyOf(base.doc, 'alpha')};
        const inserted = insertFirst(base, value);
        const steps = [
            $.notes[0].body.$text.delete({range: {start: 0, end: 4}}),
            $.notes.$move({fromIdx: 0, targetIdx: 3, after: true}),
            $.notes[0].body.$text.delete({range: {start: 0, end: 1}}),
        ];
        let history = inserted.history;
        const rest: CrdtUpdate[] = [];
        for (const step of steps) {
            const result = run(history, step);
            history = result.history;
            rest.push(...result.updates);
        }
        const expected = ['A:lpha', 'B:beta', 'C:gamma', 'N:a'];
        expect(notes(history.doc)).toEqual(expected);

        for (const order of [rest, rest.toReversed()]) {
            const retried = receive(base, [...order, ...inserted.updates]);
            expect(retried.doc.pending).toEqual([]);
            expect(notes(retried.doc)).toEqual(expected);
        }
    });
});

describe('merging documents', () => {
    const mixedCase = () => {
        const base = filled().doc;
        const array = base.meta.kind === 'object' ? base.meta.fields.notes : undefined;
        if (array?.kind !== 'array') throw new Error('missing notes');
        const ts = hlc.pack(clock());
        const [a, b, c] = Object.keys(array.items);
        // Code unit order is Z, a, b. Locale order is a, b, Z.
        const doc = applyCrdtUpdate(base, {
            op: 'setOrder',
            arrayPath: [{type: 'objectField', key: 'notes', parentCreated: seedTs}],
            orders: {[a]: {value: 'a', ts}, [b]: {value: 'Z', ts}, [c]: {value: 'b', ts}},
        });
        expect(notes(doc)).toEqual(['B:beta', 'A:alpha', 'C:gamma']);
        return createCrdtLocalHistory(doc);
    };

    it('keeps text with its item for mixed-case positions', () => {
        const base = mixedCase();
        const left = apply(base, $.notes[0].body.$text.insert(typed('<')), 'alice');
        const right = apply(base, $.notes[1].body.$text.insert(typed('>')), 'bob');
        for (const merged of [
            mergeCrdtDocuments(left.doc, right.doc),
            mergeCrdtDocuments(right.doc, left.doc),
        ]) {
            // `merge` stores characters by id, so compare them without their text order.
            expect(notes(merged).map((text) => [...text].sort().join(''))).toEqual(
                ['B:<beta', 'A:>alpha', 'C:gamma'].map((text) => [...text].sort().join('')),
            );
        }
    });

    it('passes each item its own value when collecting versions', () => {
        const {doc} = mixedCase();
        const seen: string[] = [];
        documentVersionVector({
            ...doc,
            schema: {
                ...doc.schema,
                leafPlugins: {
                    [richTextLeafPlugin.id]: {
                        ...richTextLeafPlugin,
                        versionTimestamps: ({value}) => {
                            seen.push(plain(value));
                            return [];
                        },
                    },
                },
            },
        });
        // Metadata order: A, B, C, then the record entry.
        expect(seen).toEqual(['alpha', 'beta', 'gamma', 'xi']);
    });

    it('does not mix text of different incarnations of a leaf', () => {
        const base = filled();
        const left = apply(base, $.notes[0].body.$replace(richText()));
        const right = apply(base, $.notes[0].body.$text.insert(typed('old ')), 'bob');
        for (const merged of [
            mergeCrdtDocuments(left.doc, base.doc),
            mergeCrdtDocuments(base.doc, left.doc),
            mergeCrdtDocuments(left.doc, right.doc),
            mergeCrdtDocuments(right.doc, left.doc),
        ]) {
            expect(note(merged.state.notes[0])).toBe('A:');
        }
    });

    it('keeps text with its item across moves, deletes and inserts on both sides', () => {
        const base = filled();
        const left = insertFirst(
            apply(base, $.notes.$move({fromIdx: 0, targetIdx: 2, after: true}), 'alice'),
            {id: 'N', body: bodyOf(base.doc, 'beta')},
            'alice',
        ).history;
        const right = apply(base, $.notes[1].$remove(), 'bob');
        for (const merged of [
            mergeCrdtDocuments(left.doc, right.doc),
            mergeCrdtDocuments(right.doc, left.doc),
        ]) {
            expect(notes(merged)).toEqual(['N:beta', 'C:gamma', 'A:alpha']);
        }
    });
});
