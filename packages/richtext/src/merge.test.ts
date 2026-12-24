import {describe, expect, it} from 'vitest';
import {
    applyRichTextOperation,
    emptyRichTextState,
    materializeRichTextState,
    type RichTextOperation,
    type RichTextOpId,
    type RichTextState,
} from '@umkehr/peritext';
import type {JsonValue} from '@umkehr/crdt';
import {richTextLeafPlugin} from './plugin.js';

const id = (count: number, actor = 'seed'): RichTextOpId => `${count}@${actor}:main`;
const insert = (opId: RichTextOpId, afterId: RichTextOpId | null, char: string) =>
    ({action: 'insert', opId, afterId, char}) satisfies RichTextOperation;
const remove = (opId: RichTextOpId, removedId: RichTextOpId) =>
    ({action: 'remove', opId, removedId}) satisfies RichTextOperation;
const mark = (opId: RichTextOpId, from: RichTextOpId, to: RichTextOpId, markType: string) =>
    ({
        action: 'addMark',
        opId,
        start: {type: 'before', opId: from},
        end: {type: 'after', opId: to},
        markType,
        value: true,
    }) satisfies RichTextOperation;

const applyAll = (state: RichTextState, operations: readonly RichTextOperation[]) =>
    operations.reduce(applyRichTextOperation, state);

const merge = (left: RichTextState, right: RichTextState) => {
    const side = (value: RichTextState) => ({
        value: value as unknown as JsonValue,
        meta: {
            kind: 'leaf' as const,
            plugin: richTextLeafPlugin.id,
            created: '',
            data: {maxOpCounter: 0},
        },
    });
    const {value} = richTextLeafPlugin.merge({left: side(left), right: side(right), schema: {}});
    return value as unknown as RichTextState;
};
const spans = (state: RichTextState) => materializeRichTextState(state).spans;
const text = (state: RichTextState) => materializeRichTextState(state).plainText;

const hello = applyAll({kind: 'rich-text', version: 1, ...emptyRichTextState()} as RichTextState, [
    ...[...'hello'].map((char, index) => insert(id(index + 1), index ? id(index) : null, char)),
]);

describe('merging rich text', () => {
    it.each<[string, RichTextOperation[], RichTextOperation[], string]>([
        ['typing at the start', [insert(id(6, 'a'), null, 'A')], [], 'Ahello'],
        [
            'typing in different places',
            [insert(id(6, 'a'), id(2), 'X')],
            [insert(id(6, 'b'), id(4), 'Y')],
            'heXllYo',
        ],
        [
            'typing in the same place',
            [insert(id(6, 'a'), id(2), 'X')],
            [insert(id(6, 'b'), id(2), 'Y')],
            'heYXllo',
        ],
        [
            'typing after a deleted character',
            [remove(id(6, 'a'), id(3))],
            [insert(id(6, 'b'), id(3), 'Y')],
            'heYlo',
        ],
    ])('keeps characters in place after %s', (_name, leftOps, rightOps, expected) => {
        const left = applyAll(hello, leftOps);
        const right = applyAll(hello, rightOps);
        expect(text(merge(left, right))).toBe(expected);
        expect(text(merge(right, left))).toBe(expected);
    });

    it('keeps overlapping marks, and marks text typed inside them', () => {
        const left = applyAll(hello, [mark(id(6, 'a'), id(2), id(4), 'bold')]);
        const right = applyAll(hello, [
            mark(id(6, 'b'), id(3), id(5), 'italic'),
            insert(id(7, 'b'), id(3), 'Y'),
        ]);
        for (const merged of [merge(left, right), merge(right, left)]) {
            expect(spans(merged)).toEqual([
                {text: 'h'},
                {text: 'e', marks: {bold: true}},
                {text: 'lYl', marks: {bold: true, italic: true}},
                {text: 'o', marks: {italic: true}},
            ]);
        }
    });

    it('applies operations that were waiting for text the other side has', () => {
        const first = insert(id(6, 'a'), id(5), '!');
        const waiting = applyAll(hello, [insert(id(7, 'a'), id(6, 'a'), '?')]);
        expect(waiting.pending).toHaveLength(1);
        for (const merged of [
            merge(waiting, applyAll(hello, [first])),
            merge(applyAll(hello, [first]), waiting),
        ]) {
            expect(text(merged)).toBe('hello!?');
            expect(merged.pending).toBeUndefined();
        }
        expect(merge(waiting, waiting).pending).toHaveLength(1);
    });

    it('repairs text that an earlier version scrambled', () => {
        const typed = applyAll(hello, [insert(id(6, 'a'), null, 'A')]);
        const scrambled = {...typed, chars: [...typed.chars.slice(1), typed.chars[0]]};
        expect(text(scrambled)).toBe('helloA');
        expect(text(merge(scrambled, hello))).toBe('Ahello');
    });

    it('does not change or share either side', () => {
        const left = applyAll(hello, [mark(id(6, 'a'), id(2), id(4), 'bold')]);
        const before = structuredClone(left);
        const merged = merge(left, left);
        merged.chars[1].markOpsBefore![0].markType = 'changed';
        expect(left).toEqual(before);
    });

    it('matches applying the operations, for random concurrent edits', () => {
        let seed = 7;
        const random = (max: number) => {
            seed = (seed * 1103515245 + 12345) >>> 0;
            return Math.floor(seed / 65536) % max;
        };
        const randomOperation = (state: RichTextState, opId: RichTextOpId): RichTextOperation => {
            const pick = () => state.chars[random(state.chars.length)].opId;
            const kind = random(10);
            if (kind < 5) {
                const char = String.fromCharCode(97 + random(26));
                return insert(opId, random(5) ? pick() : null, char);
            }
            if (kind < 7) return remove(opId, pick());
            const [from, to] = [random(state.chars.length), random(state.chars.length)].sort(
                (a, b) => a - b,
            );
            const marked = mark(
                opId,
                state.chars[from].opId,
                state.chars[to].opId,
                random(2) ? 'bold' : 'italic',
            );
            if (random(4)) return marked;
            const {value: _value, ...unmarked} = marked;
            return {...unmarked, action: 'removeMark', end: {type: 'endOfText'}};
        };
        const edit = (state: RichTextState, actor: string, from: number, count: number) => {
            const operations: RichTextOperation[] = [];
            for (let index = 0; index < count; index++) {
                const operation = randomOperation(state, id(from + index, actor));
                operations.push(operation);
                state = applyRichTextOperation(state, operation);
            }
            return {state, operations};
        };

        for (let run = 0; run < 1000; run++) {
            const base = edit(hello, 'seed', 6, 4).state;
            const left = edit(base, 'a', 10, 1 + random(5));
            const right = edit(base, 'b', 10, 1 + random(5));
            const expected = spans(applyAll(left.state, right.operations));
            const merged = merge(left.state, right.state);
            expect(spans(merged)).toEqual(expected);
            expect(spans(merge(right.state, left.state))).toEqual(expected);
            // Merging again must change nothing.
            expect(merge(merged, right.state)).toEqual(merged);
        }
    });
});
