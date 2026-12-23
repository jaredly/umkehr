import fc from 'fast-check';
import type {IJsonSchemaCollection} from 'typia';
import {createPatchBuilder, type ArrayMove, type Patch} from '@umkehr/core';
import {describe, expect, it} from 'vitest';
import {
    applyCrdtUpdate,
    applyLocalCommand,
    applyRemoteHistoryUpdate,
    createCrdtDocument,
    createCrdtLocalHistory,
    createCrdtUpdates,
    hlc,
    redoLocalCommand,
    undoLocalCommand,
} from './index';
import {
    fractionalIndexBetween,
    fractionalIndicesBetween,
    hasIndexBetween,
    hasUnlimitedRoom,
} from './fractionalIndex';
import {allPermutationsBounded, applyAll, expectConverged} from './proofTestHelpers';
import type {ArrayMeta, CrdtDocument} from './types';

type State = {items: string[]};

const schema = {
    schemas: [{type: 'object', properties: {items: {type: 'array', items: {type: 'string'}}}}],
    components: {schemas: {}},
} as unknown as IJsonSchemaCollection<'3.1', [State]>;

const $ = createPatchBuilder<State>();
const ts = (count: number, node = 'actor') => hlc.pack({ts: 2_000_000, count, node});
const itemsPath = [{type: 'key' as const, key: 'items'}];
const createDoc = (items: string[]) =>
    createCrdtDocument<State>({items}, schema, {timestamp: hlc.pack(hlc.init('seed', 1_000_000))});
const arrayMeta = (doc: CrdtDocument<State>) => {
    if (doc.meta.kind !== 'object') throw new Error('Expected an object.');
    return doc.meta.fields.items as ArrayMeta;
};

/** A document whose items `i0`, `i1`, ... have the given keys, which must be ascending. */
const docWithKeys = (keys: string[]) => {
    const doc = structuredClone(createDoc(keys.map((_, index) => `i${index}`)));
    Object.values(arrayMeta(doc).items).forEach((item, index) => {
        if (item.order) item.order.value = keys[index];
    });
    return applyCrdtUpdate(doc, {
        op: 'setOrder',
        arrayPath: [{type: 'objectField', key: 'items', parentCreated: createdOf(doc)}],
        orders: Object.fromEntries(
            Object.entries(arrayMeta(doc).items).map(([id], index) => [
                id,
                {value: keys[index], ts: hlc.pack(hlc.init('seed', 1_000_001))},
            ]),
        ),
    });
};
const createdOf = (doc: CrdtDocument<State>) =>
    doc.meta.kind === 'object' ? doc.meta.created : '';

const insertPatch = (index: number, value: string): Patch<State> => ({
    op: 'add',
    path: [...itemsPath, {type: 'key', key: index}],
    value,
});
const movePatch = (move: ArrayMove): Patch<State> => ({op: 'move', path: itemsPath, ...move});

const moved = (items: string[], {fromIdx, targetIdx, after}: ArrayMove) => {
    if (fromIdx === targetIdx) return items;
    const rest = items.filter((_, index) => index !== fromIdx);
    rest.splice(rest.indexOf(items[targetIdx]) + (after ? 1 : 0), 0, items[fromIdx]);
    return rest;
};

const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
// Mostly extreme digits, where the edge cases are.
const keyArbitrary = fc
    .array(fc.oneof(fc.constantFrom('0', '1', '2', 'y', 'z'), fc.constantFrom(...digits)), {
        minLength: 1,
        maxLength: 6,
    })
    .map((chars) => chars.join(''));
const smallKeysArbitrary = fc.array(
    fc.oneof(
        fc.constantFrom('0', '00', '000', '00U', '01', '02', '0U', '1', '10', 'U', 'k', 'k0', 'l'),
        keyArbitrary,
    ),
    {maxLength: 7},
);
const sorted = (keys: string[]) => keys.slice().sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

describe('fractionalIndexBetween', () => {
    it('keeps the first generated keys', () => {
        const keys: string[] = [];
        for (let i = 0; i < 6; i++) keys.push(fractionalIndexBetween(keys.at(-1)));
        expect(keys).toEqual(['U', 'k', 's', 'w', 'y', 'z']);
    });

    it('returns a key strictly between any bounds that have room', () => {
        fc.assert(
            fc.property(
                fc.option(keyArbitrary, {nil: undefined}),
                fc.option(keyArbitrary, {nil: undefined}),
                (a, b) => {
                    const [before, after] = a && b && a > b ? [b, a] : [a, b];
                    const key = fractionalIndexBetween(before, after);
                    if (!hasIndexBetween(before, after)) {
                        expect(after === before || after === `${before ?? ''}0`).toBe(true);
                        expect(key > (before ?? '')).toBe(true);
                        return;
                    }
                    if (before) expect(key > before).toBe(true);
                    if (after) expect(key < after).toBe(true);
                    if (hasUnlimitedRoom(before, after)) expect(key.endsWith('0')).toBe(false);
                },
            ),
            {numRuns: 5000},
        );
    });

    it('returns any number of ascending keys between bounds with unlimited room', () => {
        fc.assert(
            fc.property(keyArbitrary, keyArbitrary, fc.nat({max: 40}), (a, b, count) => {
                const [before, after] = a > b ? [b, a] : [a, b];
                fc.pre(hasUnlimitedRoom(before, after));
                const keys = fractionalIndicesBetween(before, after, count);
                expect(keys).toHaveLength(count);
                const all = [before, ...keys, after];
                expect(all.every((key, index) => index === 0 || all[index - 1] < key)).toBe(true);
            }),
            {numRuns: 2000},
        );
    });

    it('handles keys that the previous version generated', () => {
        expect(hasIndexBetween(undefined, '0')).toBe(false);
        expect(fractionalIndexBetween(undefined, '00')).toBe('0');
        expect(fractionalIndexBetween('0', '000')).toBe('00');
        expect(hasIndexBetween('0', '00')).toBe(false);
        expect(fractionalIndexBetween(undefined, '0U') < '0U').toBe(true);
        const long = 'z'.repeat(200);
        expect(fractionalIndexBetween(long) > long).toBe(true);
        expect(fractionalIndexBetween(long).length).toBeLessThan(210);
    });

    it.each([
        ['prepends', undefined, undefined, 'before'],
        ['appends', undefined, undefined, 'after'],
        ['inserts before the last insert in a gap', 'U', 'k', 'before'],
        ['inserts after the last insert in a gap', 'U', 'V', 'after'],
    ] as const)('keeps keys short over many %s', (_, before, after, side) => {
        let low: string | undefined = before;
        let high: string | undefined = after;
        for (let i = 0; i < 2000; i++) {
            const key = fractionalIndexBetween(low, high);
            if (low) expect(key > low).toBe(true);
            if (high) expect(key < high).toBe(true);
            expect(key.length).toBeLessThan(10);
            if (side === 'before') high = key;
            else low = key;
        }
    });

    it('keeps alternating inserts in one gap ordered', () => {
        let low = 'U';
        let high = 'V';
        for (let i = 0; i < 500; i++) {
            const key = fractionalIndexBetween(low, high);
            expect(low < key && key < high).toBe(true);
            if (i % 2) low = key;
            else high = key;
        }
        expect(low.length).toBeLessThan(500);
    });
});

describe('array edits', () => {
    it('orders large initial arrays and reorders', () => {
        const items = Array.from({length: 1500}, (_, index) => `i${index}`);
        const doc = createDoc(items);
        expect(doc.state.items).toEqual(items);
        const longest = Math.max(
            ...Object.values(arrayMeta(doc).items).map((item) => item.order?.value.length ?? 0),
        );
        expect(longest).toBeLessThan(10);

        // Replacing the array builds its state from the generated keys.
        const replaced = createCrdtUpdates(
            createDoc([]),
            {op: 'replace', path: itemsPath, value: items, previous: []},
            ts(1),
        ).reduce(applyCrdtUpdate, createDoc([]));
        expect(replaced.state.items).toEqual(items);

        const updates = createCrdtUpdates(
            doc,
            {op: 'reorder', path: itemsPath, indices: items.map((_, index) => index).reverse()},
            ts(1),
        );
        expect(applyAll(doc, updates).state.items).toEqual(items.slice().reverse());
    });

    it.each([
        ['prepends', () => 0],
        ['appends', (length: number) => length],
        ['inserts in one gap', () => 1],
    ])('emits one update for each of many %s', (_, at) => {
        let doc = createDoc(['a', 'b']);
        const expected = ['a', 'b'];
        for (let i = 0; i < 300; i++) {
            const index = at(expected.length);
            const updates = createCrdtUpdates(doc, insertPatch(index, `n${i}`), ts(i));
            expect(updates.map(({op}) => op)).toEqual(['insert']);
            doc = applyAll(doc, updates);
            expected.splice(index, 0, `n${i}`);
        }
        expect(doc.state.items).toEqual(expected);
    });

    it('inserts at any index whatever the existing keys', () => {
        fc.assert(
            fc.property(smallKeysArbitrary, fc.nat(), (keys, at) => {
                const doc = docWithKeys(sorted(keys));
                const index = at % (keys.length + 1);
                const expected = keys.map((_, i) => `i${i}`);
                expect(doc.state.items).toEqual(expected);
                expected.splice(index, 0, 'new');

                const updates = createCrdtUpdates(doc, insertPatch(index, 'new'), ts(1));

                expect(applyAll(doc, updates).state.items).toEqual(expected);
                const [before, after] = [sorted(keys)[index - 1], sorted(keys)[index]];
                expect(updates).toHaveLength(hasIndexBetween(before, after) ? 1 : 2);
            }),
            {numRuns: 1000},
        );
    });

    it('moves to any index whatever the existing keys', () => {
        fc.assert(
            fc.property(
                smallKeysArbitrary.filter((keys) => keys.length > 0),
                fc.nat(),
                fc.nat(),
                fc.boolean(),
                (keys, from, target, after) => {
                    const doc = docWithKeys(sorted(keys));
                    const move = {
                        fromIdx: from % keys.length,
                        targetIdx: target % keys.length,
                        after,
                    };
                    const updates = createCrdtUpdates(doc, movePatch(move), ts(1));
                    expect(updates.length).toBeLessThanOrEqual(1);
                    expect(applyAll(doc, updates).state.items).toEqual(
                        moved(doc.state.items, move),
                    );
                },
            ),
            {numRuns: 1000},
        );
    });

    it('re-spaces only as many neighbours as needed', () => {
        const respaced = (keys: string[], index: number) => {
            const [first] = createCrdtUpdates(docWithKeys(keys), insertPatch(index, 'new'), ts(1));
            return first.op === 'setOrder' ? Object.keys(first.orders).length : 0;
        };
        expect(respaced(['0', 'U', 'k'], 0)).toBe(1);
        expect(respaced(['U', 'k', 'k', 's'], 2)).toBe(1);
        expect(respaced(['U', 'k', 'k', 'k', 'k', 's'], 2)).toBe(1);
        expect(respaced(['U', 'k', 'k', 'k', 'k', 's'], 3)).toBe(2);
    });

    it('converges in any delivery order when concurrent edits re-space the same items', () => {
        const doc = docWithKeys(['0', 'U', 'k', 'k', 's']);
        const updates = [
            ...createCrdtUpdates(doc, insertPatch(3, 'A'), ts(1, 'a')),
            ...createCrdtUpdates(doc, insertPatch(3, 'B'), ts(2, 'b')),
            ...createCrdtUpdates(doc, insertPatch(0, 'C'), ts(1, 'c')),
        ];
        expect(updates).toHaveLength(6);

        const docs = allPermutationsBounded(updates).map((order) => applyAll(doc, order));

        expectConverged(docs);
        expect(docs[0].state.items).toEqual(['C', 'i0', 'i1', 'i2', 'A', 'B', 'i3', 'i4']);
    });

    it('converges for random concurrent edits delivered in random order', () => {
        fc.assert(
            fc.property(
                smallKeysArbitrary.filter((keys) => keys.length > 1),
                fc.array(fc.tuple(fc.boolean(), fc.nat(), fc.nat(), fc.boolean()), {
                    minLength: 2,
                    maxLength: 5,
                }),
                fc.infiniteStream(fc.nat()),
                (keys, edits, random) => {
                    const doc = docWithKeys(sorted(keys));
                    const updates = edits.flatMap(([insert, a, b, after], index) => {
                        const patch = insert
                            ? insertPatch(a % (keys.length + 1), `new${index}`)
                            : movePatch({
                                  fromIdx: a % keys.length,
                                  targetIdx: b % keys.length,
                                  after,
                              });
                        return createCrdtUpdates(doc, patch, ts(index, `actor${index}`));
                    });
                    const shuffled = updates
                        .map((update) => ({update, rank: random.next().value}))
                        .sort((a, b) => a.rank - b.rank)
                        .map(({update}) => update);
                    expectConverged([applyAll(doc, updates), applyAll(doc, shuffled)]);
                },
            ),
            {numRuns: 500},
        );
    });
});

describe('undo and redo of re-spaced edits', () => {
    const actor = 'local';
    type History = ReturnType<typeof createCrdtLocalHistory<State>>;

    // The builder can only append, so stamp inserts at other indices as a command by hand.
    const insertCommand = (history: History, index: number, value: string, clock: hlc.HLC) => {
        const next = hlc.inc(clock, clock.ts);
        const commandId = hlc.pack(next);
        const updates = createCrdtUpdates(history.doc, insertPatch(index, value), commandId).map(
            (update, commandSeq) => ({
                ...update,
                command: {commandId, commandSeq, intent: 'edit' as const},
            }),
        );
        return {
            history: updates.reduce(applyRemoteHistoryUpdate<State>, history),
            updates,
            clock: next,
        };
    };

    it('undoes and redoes any sequence of inserts and moves', () => {
        fc.assert(
            fc.property(
                smallKeysArbitrary.filter((keys) => keys.length > 1),
                fc.array(fc.tuple(fc.boolean(), fc.nat(), fc.nat(), fc.boolean()), {
                    minLength: 1,
                    maxLength: 5,
                }),
                (keys, edits) => {
                    let history = createCrdtLocalHistory(docWithKeys(sorted(keys)));
                    let current = hlc.init(actor, Date.now());
                    const states = [history.doc.state.items];
                    edits.forEach(([insert, a, b, after], index) => {
                        const items = history.doc.state.items;
                        const move = {fromIdx: a % items.length, targetIdx: b % items.length, after};
                        const at = a % (items.length + 1);
                        const expected = insert
                            ? items.toSpliced(at, 0, `new${index}`)
                            : moved(items, move);
                        const applied = insert
                            ? insertCommand(history, at, `new${index}`, current)
                            : applyLocalCommand(history, $.items.$move(move), current);
                        expect(applied.history.doc.state.items).toEqual(expected);
                        history = applied.history;
                        current = applied.clock;
                        if (applied.updates.length) states.push(expected);
                    });
                    const step = (run: typeof undoLocalCommand<State>, expected: string[]) => {
                        const result = run(history, actor, current);
                        expect(result.ok).toBe(true);
                        history = result.history;
                        current = result.clock;
                        expect(history.doc.state.items).toEqual(expected);
                    };
                    for (let round = 0; round < 2; round++) {
                        for (let i = states.length - 2; i >= 0; i--) {
                            step(undoLocalCommand, states[i]);
                        }
                        for (let i = 1; i < states.length; i++) step(redoLocalCommand, states[i]);
                    }
                },
            ),
            {numRuns: 300},
        );
    });

    it('undoes two moves of the same item', () => {
        const first = applyLocalCommand(
            createCrdtLocalHistory(createDoc(['a', 'b', 'c'])),
            $.items.$move({fromIdx: 0, targetIdx: 1, after: true}),
            hlc.init(actor, Date.now()),
        );
        const second = applyLocalCommand(
            first.history,
            $.items.$move({fromIdx: 1, targetIdx: 2, after: true}),
            first.clock,
        );
        expect(second.history.doc.state.items).toEqual(['b', 'c', 'a']);

        const undone = undoLocalCommand(second.history, actor, second.clock);
        expect(undone.history.doc.state.items).toEqual(['b', 'a', 'c']);
        const undoneTwice = undoLocalCommand(undone.history, actor, undone.clock);
        expect(undoneTwice.ok).toBe(true);
        expect(undoneTwice.history.doc.state.items).toEqual(['a', 'b', 'c']);
    });
});
