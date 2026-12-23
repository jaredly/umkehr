import {describe, expect, it} from 'vitest';
import type {IJsonSchemaCollection} from 'typia';
import {createPatchBuilder, resolveAndApply, type DraftPatch} from '@umkehr/core';
import {applyCrdtUpdate, createCrdtDocument, createCrdtUpdates, hlc} from './index';
import {fractionalIndexBetween} from './fractionalIndex';
import {allPermutationsBounded, applyAll, expectConverged} from './proofTestHelpers';
import type {CrdtDocument} from './types';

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
    const [update] = createCrdtUpdates(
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
    return update;
};

// Known bugs: each `.fails` test passes only while its bug exists. Remove `.fails` when fixed.
describe('array convergence', () => {
    it.fails('converges for a delete concurrent with a newer whole-item replace', () => {
        const doc = createDoc(['x', 'y']);
        const remove = updateFor(doc, $.items[0].$remove(), ts(3, 'a'));
        const replace = updateFor(doc, $.items[0]('X2'), ts(5, 'b'));

        const docs = allPermutationsBounded([remove, replace]).map((order) => applyAll(doc, order));

        expectConverged(docs);
    });
});

describe('array ordering', () => {
    it.fails('keeps repeated prepends in order', () => {
        let doc = createDoc([]);
        const expected: string[] = [];
        for (let i = 0; i < 20; i++) {
            expected.unshift(`p${i}`);
            doc = applyCrdtUpdate(doc, insertAt(doc, 0, `p${i}`, ts(i)));
        }

        expect(doc.state.items).toEqual(expected);
    });

    it.fails('inserts between items that concurrent inserts gave the same order', () => {
        let doc = createDoc(['x', 'y']);
        doc = applyAll(doc, [
            insertAt(doc, 1, 'A', ts(1, 'a')),
            insertAt(doc, 1, 'B', ts(1, 'b')),
        ]);
        expect(doc.state.items).toEqual(['x', 'A', 'B', 'y']);

        doc = applyCrdtUpdate(doc, insertAt(doc, 2, 'middle', ts(2)));

        expect(doc.state.items).toEqual(['x', 'A', 'middle', 'B', 'y']);
    });

    it.fails('allocates an index strictly before the smallest generated index', () => {
        let first = fractionalIndexBetween();
        for (let i = 0; i < 20; i++) {
            const next = fractionalIndexBetween(undefined, first);
            expect(next < first).toBe(true);
            first = next;
        }
    });
});
