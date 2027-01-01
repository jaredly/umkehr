// src/storage.ts
import {
    createCrdtSchemaContext,
    type CrdtDocument,
    type CrdtLocalHistory,
    type CrdtUpdate,
} from 'umkehr/crdt';
import {createInitialHistory, schema, type State} from './schema';
import {parseUpdate} from './validate';

const KEY = 'umkehr-crdt-todos';

type StoredDocument = Omit<CrdtDocument<State>, 'schema'>;

type Stored = {
    // Says which state type wrote this, so that a later version knows what to migrate from.
    schemaVersion: 1;
    base: StoredDocument;
    doc: StoredDocument;
    updates: CrdtUpdate[];
};

const withoutSchema = ({schema: _, ...rest}: CrdtDocument<State>): StoredDocument => rest;

export function serializeHistory(history: CrdtLocalHistory<State>): string {
    const stored: Stored = {
        schemaVersion: 1,
        base: withoutSchema(history.base),
        doc: withoutSchema(history.doc),
        updates: history.updates,
    };
    return JSON.stringify(stored);
}

export function parseHistory(json: string): CrdtLocalHistory<State> {
    const stored = JSON.parse(json) as Stored;
    if (stored.schemaVersion !== 1) throw new Error('This data needs a migration.');
    for (const update of stored.updates) {
        if (!parseUpdate(update)) throw new Error('The stored updates are damaged.');
    }
    // The schema, and any leaf plugins, come from the code.
    const context = createCrdtSchemaContext(schema);
    return {
        base: {...stored.base, schema: context},
        doc: {...stored.doc, schema: context},
        updates: stored.updates,
    };
}

export function loadHistory(): CrdtLocalHistory<State> {
    const saved = localStorage.getItem(KEY);
    // A damaged save throws here, rather than being replaced by an empty document.
    return saved ? parseHistory(saved) : createInitialHistory();
}

export function saveHistory(history: CrdtLocalHistory<State>) {
    localStorage.setItem(KEY, serializeHistory(history));
}
