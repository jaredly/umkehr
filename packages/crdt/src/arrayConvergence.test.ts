import {describe, expect, it} from 'vitest';
import type {IJsonSchemaCollection} from 'typia';
import {createPatchBuilder, resolveAndApply, type DraftPatch, type Patch} from '@umkehr/core';
import {
    applyCrdtUpdate,
    applyLocalCommand,
    createCrdtDocument,
    createCrdtLocalHistory,
    createCrdtUpdates,
    documentVersionVector,
    hlc,
    mergeCrdtDocuments,
    redoLocalCommand,
    undoLocalCommand,
    type CrdtLocalHistory,
} from './index';
import {fractionalIndexBetween} from './fractionalIndex';
import {allPermutationsBounded, applyAll, expectConverged} from './proofTestHelpers';
import type {
    ArrayMeta,
    CrdtDocument,
    CrdtMeta,
    CrdtPathSegment,
    CrdtUpdate,
} from './types';

type State = {items: string[]};

const schema = {
    schemas: [
        {type: 'object', properties: {items: {type: 'array', items: {type: 'string'}}}},
    ],
    components: {schemas: {}},
} as unknown as IJsonSchemaCollection<'3.1', [State]>;

const $ = createPatchBuilder<State>();
const ts = (count: number, node = 'actor') => hlc.pack({ts: 2_000_000, count, node});
const createDoc = (items: string[]) =>
    createCrdtDocument<State>({items}, schema, {timestamp: hlc.pack(hlc.init('seed', 1_000_000))});

const updateFor = (doc: CrdtDocument<State>, draft: DraftPatch<State>, timestamp: string) => {
    const {changes} = resolveAndApply(doc.state, draft, undefined, 'type', Object.is);
    const updates = changes.flatMap((change) => createCrdtUpdates(doc, change, timestamp));
    expect(updates).toHaveLength(1);
    return updates[0];
};

// The builder has no array insert, so insert through a realized patch.
const insertAt = (doc: CrdtDocument<State>, index: number, value: string, timestamp: string) => {
    return createCrdtUpdates(
        doc,
        {
            op: 'add',
            path: [
                {type: 'key', key: 'items'},
                {type: 'key', key: index},
            ],
            value,
        },
        timestamp,
    );
};

describe('array convergence', () => {
    it('converges for a delete concurrent with a newer whole-item replace', () => {
        const doc = createDoc(['x', 'y']);
        const remove = updateFor(doc, $.items[0].$remove(), ts(3, 'a'));
        const replace = updateFor(doc, $.items[0]('X2'), ts(5, 'b'));

        const docs = allPermutationsBounded([remove, replace]).map((order) => applyAll(doc, order));

        expectConverged(docs);
    });
});

type Row = {t: string; tags: string[]};
type Nested = {rows: Row[]; lists: string[][]; rec: Record<string, Row>; maybe: Row | null};

const rowSchema = {
    type: 'object',
    properties: {t: {type: 'string'}, tags: {type: 'array', items: {type: 'string'}}},
};
const nestedSchema = {
    schemas: [
        {
            type: 'object',
            properties: {
                rows: {type: 'array', items: rowSchema},
                lists: {type: 'array', items: {type: 'array', items: {type: 'string'}}},
                rec: {type: 'object', additionalProperties: rowSchema},
                maybe: {oneOf: [{type: 'null'}, rowSchema]},
            },
        },
    ],
    components: {schemas: {}},
} as unknown as IJsonSchemaCollection<'3.1', [Nested]>;

const row = (t: string): Row => ({t, tags: []});
const nestedDoc = () =>
    createCrdtDocument<Nested>(
        {
            rows: [row('x'), row('y'), row('z')],
            lists: [['a'], ['b']],
            rec: {k: row('x')},
            maybe: null,
        },
        nestedSchema,
        {timestamp: hlc.pack(hlc.init('seed', 1_000_000))},
    );
const key = (name: string | number) => ({type: 'key' as const, key: name});
const updateAt = (doc: CrdtDocument<Nested>, patch: Patch<Nested>, timestamp: string) => {
    const updates = createCrdtUpdates(doc, patch, timestamp);
    expect(updates).toHaveLength(1);
    return updates[0];
};

const expectEveryOrder = (
    doc: CrdtDocument<Nested>,
    updates: CrdtUpdate[],
    check: (state: Nested) => void,
) => {
    const docs = allPermutationsBounded(updates).map((order) => applyAll(doc, order));
    expectConverged(docs);
    for (const result of docs) {
        expect(result.pending).toEqual([]);
        check(result.state);
    }
};

describe('restoring deleted array items', () => {
    const actor = 'a';
    const removeFirst = {
        op: 'remove',
        path: [key('rows'), key(0)],
        value: row('x'),
    } as Patch<Nested>;
    const $nested = createPatchBuilder<Nested>();
    const deleted = () =>
        applyLocalCommand(
            createCrdtLocalHistory(nestedDoc()),
            $nested.rows[0].$remove(),
            hlc.init(actor, 2_000_000),
        );
    const undo = (from: {history: CrdtLocalHistory<Nested>; clock: hlc.HLC}) => {
        const result = undoLocalCommand(from.history, actor, from.clock);
        if (!result.ok) throw new Error(result.reason);
        return result;
    };
    const redo = (from: {history: CrdtLocalHistory<Nested>; clock: hlc.HLC}) => {
        const result = redoLocalCommand(from.history, actor, from.clock);
        if (!result.ok) throw new Error(result.reason);
        return result;
    };
    const titles = (state: Nested) => state.rows.map(({t}) => t);

    it('converges for every order of delete, undo, redo and undo', () => {
        const removed = deleted();
        const undone = undo(removed);
        const redone = redo(undone);
        const undoneAgain = undo(redone);

        expect(titles(undone.history.doc.state)).toEqual(['x', 'y', 'z']);
        expect(titles(redone.history.doc.state)).toEqual(['y', 'z']);
        expectEveryOrder(
            nestedDoc(),
            [removed, undone, redone, undoneAgain].flatMap(({updates}) => updates),
            (state) => expect(titles(state)).toEqual(['x', 'y', 'z']),
        );
    });

    it('keeps a concurrent move when the delete is undone, whatever the timestamps', () => {
        const removed = deleted();
        const undone = undo(removed);
        const undoTs = hlc.unpack((undone.updates[0] as {ts: string}).ts).ts;
        for (const moveAt of [2_000_000, undoTs + 1]) {
            const move = updateAt(
                nestedDoc(),
                {op: 'move', path: [key('rows')], fromIdx: 0, targetIdx: 2, after: true},
                hlc.pack(hlc.init('b', moveAt)),
            );
            expectEveryOrder(
                nestedDoc(),
                [...removed.updates, ...undone.updates, move],
                (state) => expect(titles(state)).toEqual(['y', 'z', 'x']),
            );
        }
    });

    it('converges when a replace, a move and a child edit race with the delete', () => {
        const doc = nestedDoc();
        const remove = updateAt(doc, removeFirst, ts(3));
        const replace = updateAt(
            doc,
            {op: 'replace', path: [key('rows'), key(0)], value: row('x2'), previous: row('x')},
            ts(5, 'b'),
        );
        const replaced = applyCrdtUpdate(doc, replace);
        const edit = updateAt(
            replaced,
            {op: 'replace', path: [key('rows'), key(0), key('t')], value: 'x3', previous: 'x2'},
            ts(6, 'b'),
        );
        const tag = updateAt(
            replaced,
            {op: 'add', path: [key('rows'), key(0), key('tags'), key(0)], value: 'new'},
            ts(7, 'b'),
        );
        const move = updateAt(
            doc,
            {op: 'move', path: [key('rows')], fromIdx: 0, targetIdx: 1, after: true},
            ts(4, 'c'),
        );

        expectEveryOrder(doc, [remove, replace, edit, tag, move], (state) =>
            expect(state.rows).toEqual([row('y'), {t: 'x3', tags: ['new']}, row('z')]),
        );
    });

    it('does not restore a deleted item for a newer edit to one of its fields', () => {
        const doc = nestedDoc();
        const remove = updateAt(doc, removeFirst, ts(3));
        const edit = updateAt(
            doc,
            {op: 'replace', path: [key('rows'), key(0), key('t')], value: 'late', previous: 'x'},
            ts(5, 'b'),
        );
        expectEveryOrder(doc, [remove, edit], (state) => expect(titles(state)).toEqual(['y', 'z']));
    });

    // `insert` does not say which version of the array it belongs to, so one that arrives while an
    // older version is still live cannot be told apart. Once the array is deleted, it waits.
    it('keeps an insert into a deleted nested array until the array is restored', () => {
        const doc = nestedDoc();
        const remove = updateAt(
            doc,
            {op: 'remove', path: [key('lists'), key(0)], value: ['a']},
            ts(3),
        );
        const replace = updateAt(
            doc,
            {op: 'replace', path: [key('lists'), key(0)], value: ['A'], previous: ['a']},
            ts(5, 'b'),
        );
        const insert = updateAt(
            applyCrdtUpdate(doc, replace),
            {op: 'add', path: [key('lists'), key(0), key(1)], value: 'B'},
            ts(6, 'b'),
        );
        const waiting = applyAll(doc, [remove, insert]);
        expect(waiting.pending).toHaveLength(1);

        const docs = [
            applyCrdtUpdate(waiting, replace),
            applyAll(doc, [remove, replace, insert]),
            applyAll(doc, [replace, insert, remove]),
        ];
        expectConverged(docs);
        for (const result of docs) {
            expect(result.pending).toEqual([]);
            expect(result.state.lists).toEqual([['A', 'B'], ['b']]);
        }
    });

    it('loads items deleted without a position, and restores them with an insert', () => {
        const doc = nestedDoc();
        const remove = updateAt(doc, removeFirst, ts(3));
        const replace = updateAt(
            doc,
            {op: 'replace', path: [key('rows'), key(0)], value: row('x2'), previous: row('x')},
            ts(5, 'b'),
        );
        const old = structuredClone(applyCrdtUpdate(doc, remove));
        const rows = (old.meta as Extract<CrdtMeta, {kind: 'object'}>).fields.rows as ArrayMeta;
        const id = (remove as {path: CrdtPathSegment[]}).path.at(-1) as {id: string};
        rows.items[id.id] = {kind: 'deleted', deleted: ts(3)};

        const waiting = applyCrdtUpdate(old, replace);
        expect(titles(waiting.state)).toEqual(['y', 'z']);
        expect(waiting.pending).toHaveLength(1);

        const restored = applyCrdtUpdate(old, {
            op: 'insert',
            arrayPath: (remove as {path: CrdtPathSegment[]}).path.slice(0, -1),
            id: id.id,
            order: {value: 'U', ts: ts(0)},
            value: row('x'),
            ts: ts(6),
        });
        expect(titles(restored.state)).toEqual(['x', 'y', 'z']);
    });

    it('merges documents to the same result as applying the updates', () => {
        const doc = nestedDoc();
        const remove = updateAt(doc, removeFirst, ts(3));
        const replace = updateAt(
            doc,
            {op: 'replace', path: [key('rows'), key(0)], value: row('x2'), previous: row('x')},
            ts(5, 'b'),
        );
        const move = updateAt(
            doc,
            {op: 'move', path: [key('rows')], fromIdx: 0, targetIdx: 2, after: true},
            ts(4, 'c'),
        );
        const updates = [remove, move, replace];
        for (const order of allPermutationsBounded(updates)) {
            for (const split of [1, 2]) {
                const left = applyAll(doc, order.slice(0, split));
                const right = applyAll(doc, order.slice(split));
                expectConverged([
                    applyAll(doc, updates),
                    mergeCrdtDocuments(left, right),
                    mergeCrdtDocuments(right, left),
                ]);
            }
        }
        expect(documentVersionVector(applyAll(doc, [remove, move]))).toMatchObject({c: ts(4, 'c')});
    });
});

describe('edits that arrive before the entry they belong to', () => {
    it('waits for a recreated record entry', () => {
        const doc = nestedDoc();
        const remove = updateAt(
            doc,
            {op: 'remove', path: [key('rec'), key('k')], value: row('x')},
            ts(3),
        );
        const removed = applyCrdtUpdate(doc, remove);
        const recreate = updateAt(
            removed,
            {op: 'add', path: [key('rec'), key('k')], value: row('new')},
            ts(5),
        );
        const recreated = applyCrdtUpdate(removed, recreate);
        const edit = updateAt(
            recreated,
            {op: 'replace', path: [key('rec'), key('k'), key('t')], value: 'edited', previous: 'new'},
            ts(6),
        );
        const tag = updateAt(
            recreated,
            {op: 'add', path: [key('rec'), key('k'), key('tags'), key(0)], value: 'new'},
            ts(7),
        );
        expectEveryOrder(doc, [remove, recreate, edit, tag], (state) =>
            expect(state.rec).toEqual({k: {t: 'edited', tags: ['new']}}),
        );
    });

    it('waits for a nullable field to become an object', () => {
        const doc = nestedDoc();
        const set = updateAt(
            doc,
            {op: 'replace', path: [key('maybe')], value: row('new'), previous: null},
            ts(3),
        );
        const edit = updateAt(
            applyCrdtUpdate(doc, set),
            {op: 'replace', path: [key('maybe'), key('t')], value: 'edited', previous: 'new'},
            ts(4),
        );
        expectEveryOrder(doc, [set, edit], (state) => expect(state.maybe).toEqual(row('edited')));
    });
});

describe('array ordering', () => {
    it('keeps repeated prepends in order', () => {
        let doc = createDoc([]);
        const expected: string[] = [];
        for (let i = 0; i < 20; i++) {
            expected.unshift(`p${i}`);
            doc = applyAll(doc, insertAt(doc, 0, `p${i}`, ts(i)));
        }

        expect(doc.state.items).toEqual(expected);
    });

    it('inserts between items that concurrent inserts gave the same order', () => {
        let doc = createDoc(['x', 'y']);
        doc = applyAll(doc, [
            ...insertAt(doc, 1, 'A', ts(1, 'a')),
            ...insertAt(doc, 1, 'B', ts(1, 'b')),
        ]);
        expect(doc.state.items).toEqual(['x', 'A', 'B', 'y']);

        doc = applyAll(doc, insertAt(doc, 2, 'middle', ts(2)));

        expect(doc.state.items).toEqual(['x', 'A', 'middle', 'B', 'y']);
    });

    it('allocates an index strictly before the smallest generated index', () => {
        let first = fractionalIndexBetween();
        for (let i = 0; i < 20; i++) {
            const next = fractionalIndexBetween(undefined, first);
            expect(next < first).toBe(true);
            first = next;
        }
    });
});

describe('replacing a whole array', () => {
    const replaceWith = (doc: CrdtDocument<State>, items: string[], timestamp: string) =>
        updateFor(doc, $.items(items), timestamp);

    const expectEveryOrder = (
        doc: CrdtDocument<State>,
        updates: CrdtUpdate[],
        items: string[],
    ) => {
        const docs = allPermutationsBounded(updates).map((order) => applyAll(doc, order));
        expectConverged(docs);
        expect(docs[0].state.items).toEqual(items);
    };

    it('drops a newer insert that was made for the replaced array', () => {
        const doc = createDoc(['x']);
        const replace = replaceWith(doc, ['new'], ts(1, 'a'));
        const [insert] = insertAt(doc, 1, 'late', ts(2, 'b'));

        expectEveryOrder(doc, [replace, insert], ['new']);
    });

    it('keeps an insert that was made for the new array, whichever arrives first', () => {
        const doc = createDoc(['x']);
        const replace = replaceWith(doc, ['new'], ts(1, 'a'));
        const [insert] = insertAt(applyCrdtUpdate(doc, replace), 1, 'added', ts(2, 'a'));

        expectEveryOrder(doc, [replace, insert], ['new', 'added']);
        expect(applyCrdtUpdate(doc, insert).pending).toMatchObject([
            {reason: 'future-incarnation'},
        ]);
    });

    it('drops a newer move that was made for the replaced array', () => {
        const doc = createDoc(['x', 'y']);
        const replace = replaceWith(doc, ['new', 'other'], ts(1, 'a'));
        const move = updateFor(
            doc,
            $.items.$move({fromIdx: 1, targetIdx: 0, after: false}),
            ts(2, 'b'),
        );

        expectEveryOrder(doc, [replace, move], ['new', 'other']);
        expect(applyAll(doc, [replace, move]).pending).toEqual([]);
    });

    it('drops an undone delete once the array has been replaced', () => {
        const doc = createDoc(['x', 'y']);
        let history = createCrdtLocalHistory(doc);
        const removed = applyLocalCommand(history, $.items[0].$remove(), hlc.init('a', 3_000_000));
        const undone = undoLocalCommand(removed.history, 'a', removed.clock);
        if (!undone.ok) throw new Error('Expected the undo to work');
        const replace = replaceWith(doc, ['new'], hlc.pack(hlc.init('b', 2_000_000)));

        const updates = [...removed.updates, ...undone.updates, replace];
        expectEveryOrder(doc, updates, ['new']);
    });

    it('still applies inserts that were stored without the array they were made for', () => {
        const doc = createDoc(['x']);
        const [insert] = insertAt(doc, 1, 'old', ts(2, 'b'));
        const {arrayCreated, ...stored} = insert as Extract<CrdtUpdate, {op: 'insert'}>;

        expect(applyCrdtUpdate(doc, stored).state.items).toEqual(['x', 'old']);
    });
});
