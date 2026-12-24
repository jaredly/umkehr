import {describe, expect, it} from 'vitest';
import type {IJsonSchemaCollection} from 'typia';
import {
    applyCrdtUpdate,
    createCrdtDocument,
    createCrdtUpdates,
    documentVersionVector,
    mergeCrdtDocuments,
    vectorDominates,
} from '@umkehr/crdt';
import {materializeRichText, richText, richTextLeafPlugin} from '@umkehr/richtext';
import type {Patch} from '@umkehr/core';

type Todo = {title: string; done: boolean};
type State = {
    title: string;
    items: Record<string, {title: string}>;
    todos: Todo[];
};

const schema = {
    schemas: [
        {
            type: 'object',
            properties: {
                title: {type: 'string'},
                items: {
                    type: 'object',
                    additionalProperties: {
                        type: 'object',
                        properties: {
                            title: {type: 'string'},
                        },
                    },
                },
                todos: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            title: {type: 'string'},
                            done: {type: 'boolean'},
                        },
                    },
                },
            },
        },
    ],
    components: {schemas: {}},
} as unknown as IJsonSchemaCollection<'3.1', [State]>;

type RichState = {body: ReturnType<typeof richText>};

const richSchema = {
    schemas: [
        {
            type: 'object',
            properties: {
                body: {
                    'x-umkehr-leaf': {
                        id: 'umkehr.rich-text',
                        version: 1,
                    },
                },
            },
        },
    ],
    components: {schemas: {}},
} as unknown as IJsonSchemaCollection<'3.1', [RichState]>;

const initial: State = {
    title: 'Draft',
    items: {},
    todos: [{title: 'First', done: false}],
};

function createDoc() {
    return createCrdtDocument(initial, schema, {timestamp: '001'});
}

function applyPatch<T>(
    doc: ReturnType<typeof createCrdtDocument<T>>,
    patch: Patch<T>,
    ts: string,
) {
    return createCrdtUpdates(doc, patch, ts).reduce(applyCrdtUpdate, doc);
}

describe('mergeCrdtDocuments', () => {
    it('keeps the newer primitive field update', () => {
        const base = createDoc();
        const left = applyPatch(
            base,
            {op: 'replace', path: [{type: 'key', key: 'title'}], value: 'Left', previous: 'Draft'},
            '010',
        );
        const right = applyPatch(
            base,
            {op: 'replace', path: [{type: 'key', key: 'title'}], value: 'Right', previous: 'Draft'},
            '020',
        );

        expect(mergeCrdtDocuments(left, right).state.title).toBe('Right');
        expect(mergeCrdtDocuments(right, left).state.title).toBe('Right');
    });

    it('unions independent record entries', () => {
        const base = createDoc();
        const left = applyPatch(
            base,
            {op: 'add', path: [{type: 'key', key: 'items'}, {type: 'key', key: 'a'}], value: {title: 'A'}},
            '010',
        );
        const right = applyPatch(
            base,
            {op: 'add', path: [{type: 'key', key: 'items'}, {type: 'key', key: 'b'}], value: {title: 'B'}},
            '020',
        );

        expect(mergeCrdtDocuments(left, right).state.items).toEqual({
            a: {title: 'A'},
            b: {title: 'B'},
        });
    });

    it('unions independent array inserts', () => {
        const base = createDoc();
        const left = applyPatch(
            base,
            {op: 'add', path: [{type: 'key', key: 'todos'}, {type: 'key', key: 1}], value: {title: 'Left', done: false}},
            '010',
        );
        const right = applyPatch(
            base,
            {op: 'add', path: [{type: 'key', key: 'todos'}, {type: 'key', key: 1}], value: {title: 'Right', done: false}},
            '020',
        );

        expect(mergeCrdtDocuments(left, right).state.todos.map((todo) => todo.title).sort()).toEqual([
            'First',
            'Left',
            'Right',
        ]);
    });

    it('resolves delete versus update by timestamp', () => {
        const base = createDoc();
        const updated = applyPatch(
            base,
            {
                op: 'replace',
                path: [{type: 'key', key: 'todos'}, {type: 'key', key: 0}, {type: 'key', key: 'done'}],
                value: true,
                previous: false,
            },
            '010',
        );
        const deleted = applyPatch(
            base,
            {op: 'remove', path: [{type: 'key', key: 'todos'}, {type: 'key', key: 0}], value: initial.todos[0]},
            '020',
        );

        expect(mergeCrdtDocuments(updated, deleted).state.todos).toEqual([]);
    });

    it('merges rich text leaf values through the plugin merge hook', () => {
        const base = createCrdtDocument<RichState>(
            {body: richText()},
            richSchema,
            {timestamp: '001', leafPlugins: [richTextLeafPlugin]},
        );
        const left = applyPatch(
            base,
            {op: 'leaf', path: [{type: 'key', key: 'body'}], plugin: 'umkehr.rich-text', change: {kind: 'insert', at: {index: 0}, text: 'A'}},
            '000000000000010:00000:left',
        );
        const right = applyPatch(
            base,
            {op: 'leaf', path: [{type: 'key', key: 'body'}], plugin: 'umkehr.rich-text', change: {kind: 'insert', at: {index: 0}, text: 'B'}},
            '000000000000020:00000:right',
        );

        for (const merged of [mergeCrdtDocuments(left, right), mergeCrdtDocuments(right, left)]) {
            expect(materializeRichText(merged, [{type: 'key', key: 'body'}]).plainText).toBe('BA');
        }
    });

    it('creates document version vectors that merged documents dominate', () => {
        const base = createCrdtDocument(initial, schema, {timestamp: '000000000000001:00000:seed'});
        const left = applyPatch(
            base,
            {op: 'add', path: [{type: 'key', key: 'items'}, {type: 'key', key: 'a'}], value: {title: 'A'}},
            '000000000000010:00000:left',
        );
        const right = applyPatch(
            base,
            {op: 'add', path: [{type: 'key', key: 'items'}, {type: 'key', key: 'b'}], value: {title: 'B'}},
            '000000000000020:00000:right',
        );

        const mergedVector = documentVersionVector(mergeCrdtDocuments(left, right));

        expect(vectorDominates(mergedVector, documentVersionVector(left))).toBe(true);
        expect(vectorDominates(mergedVector, documentVersionVector(right))).toBe(true);
    });
});
