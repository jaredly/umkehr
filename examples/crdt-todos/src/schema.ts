// src/schema.ts
import typia from 'typia';
import {createCrdtDocument, createCrdtLocalHistory, hlc} from 'umkehr/crdt';

export type Todo = {id: string; title: string; done: boolean};
export type State = {todos: Todo[]};

export const schema = typia.json.schemas<[State], '3.1'>();

export const initialState: State = {
    todos: [{id: 'welcome', title: 'Open this page in a second tab', done: false}],
};

// Every replica must build exactly this document, so the timestamp is a constant, not the time now.
export const seedTimestamp = hlc.pack(hlc.init('seed', 0));

export const createInitialHistory = () =>
    createCrdtLocalHistory(
        createCrdtDocument(initialState, schema, {timestamp: seedTimestamp}),
    );
