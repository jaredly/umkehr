import type {CrdtAppDefinition} from '@umkehr/crdt-app';
import {schemaFingerprint, schemaFingerprintHash} from '@umkehr/crdt-app';
import type {IJsonSchemaCollection, IValidation} from 'typia';

const schema = {
    version: '3.1',
    schemas: [{type: 'string'}],
    components: {schemas: {}},
} as unknown as IJsonSchemaCollection<'3.1', [string]>;

export const authenticatedNotesApp: CrdtAppDefinition<string> = {
    id: 'authenticated-notes',
    title: 'Authenticated notes',
    schemaVersion: 1,
    tagKey: 'type',
    schema,
    validateState(input): IValidation<string> {
        return typeof input === 'string'
            ? {success: true, data: input}
            : {success: false, errors: [], data: input};
    },
    initialState: '',
};

export const authenticatedNotesSchemaFingerprint = schemaFingerprint(authenticatedNotesApp);
export const authenticatedNotesSchemaFingerprintHash = schemaFingerprintHash(authenticatedNotesApp);
