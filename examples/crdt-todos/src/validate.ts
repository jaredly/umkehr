// src/validate.ts
import {createCrdtUpdateValidator, type CrdtUpdate} from 'umkehr/crdt';
import {schema, type State} from './schema';

const validator = createCrdtUpdateValidator<State>(schema);

/** For anything that did not come from this page's own memory. */
export function parseUpdate(input: unknown): CrdtUpdate | null {
    const result = validator.validate(input);
    if (result.success) return result.data;
    console.warn('Ignoring an invalid update', result.errors);
    return null;
}
