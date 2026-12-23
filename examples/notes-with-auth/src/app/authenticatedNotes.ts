import type {CrdtAppDefinition} from '@umkehr/crdt-app';
import type {IJsonSchemaCollection, IValidation} from 'typia';
import {schemaFingerprint, schemaFingerprintHash} from '@umkehr/crdt-app';

export type AuthenticatedNoteState = string;

const schema = {
    version: '3.1',
    schemas: [{type: 'string'}],
    components: {schemas: {}},
} as unknown as IJsonSchemaCollection<'3.1', [AuthenticatedNoteState]>;

const definition: CrdtAppDefinition<AuthenticatedNoteState> = {
    id: 'authenticated-notes',
    title: 'Authenticated notes',
    schemaVersion: 1,
    tagKey: 'type',
    schema,
    validateState(input): IValidation<AuthenticatedNoteState> {
        return typeof input === 'string'
            ? {success: true, data: input}
            : {success: false, errors: [], data: input};
    },
    initialState: '',
};

export const authenticatedNotesApp = definition;
export const authenticatedNotesSchemaFingerprint = schemaFingerprint(definition);
export const authenticatedNotesSchemaFingerprintHash = schemaFingerprintHash(definition);
