import {describe, expect, it} from 'vitest';
import type {IJsonSchemaCollection, IValidation} from 'typia';
import {createInitialCrdtHistory, cloneSerializableCrdtDocument, hydrateCrdtDocumentForApp} from './document';
import {validateSerializableCrdtDocument} from './snapshot';
import type {CrdtAppDefinition} from './document';

const app: CrdtAppDefinition<string> = {
    id: 'text',
    title: 'Text',
    schemaVersion: 1,
    tagKey: 'type',
    schema: {version: '3.1', schemas: [{type: 'string'}], components: {schemas: {}}} as unknown as IJsonSchemaCollection<'3.1', [string]>,
    validateState(input): IValidation<string> {
        return typeof input === 'string' ? {success: true, data: input} : {success: false, errors: [], data: input};
    },
    initialState: '',
};

describe('serializable CRDT documents', () => {
    it('round trips through JSON validation and hydration', () => {
        const document = cloneSerializableCrdtDocument(createInitialCrdtHistory(app).doc);
        const parsed = validateSerializableCrdtDocument(JSON.parse(JSON.stringify(document)), app);
        expect(parsed?.state).toBe('');
        expect(hydrateCrdtDocumentForApp(parsed!, app).schema.root).toEqual(app.schema.schemas[0]);
    });

    it('rejects invalid state, metadata, pending updates, and schema context', () => {
        const document = cloneSerializableCrdtDocument(createInitialCrdtHistory(app).doc);
        expect(validateSerializableCrdtDocument({...document, state: 3}, app)).toBeNull();
        expect(validateSerializableCrdtDocument({...document, meta: null}, app)).toBeNull();
        expect(validateSerializableCrdtDocument({...document, pending: [{reason: 'missing-parent'}]}, app)).toBeNull();
        expect(validateSerializableCrdtDocument({...document, schema: {...document.schema, tagKey: 'other'}}, app)).toBeNull();
        expect(validateSerializableCrdtDocument({
            ...document,
            schema: {...document.schema, requiredLeafPlugins: [{id: 'missing', version: 1}]},
        }, app)).toBeNull();
        expect(validateSerializableCrdtDocument({
            ...document,
            schema: {...document.schema, leafPlugins: {injected: {}}},
        }, app)).toBeNull();
    });
});
