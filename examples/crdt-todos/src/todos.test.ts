import {applyLocalCommand, applyRemoteUpdate, createCrdtDocument, hlc} from 'umkehr/crdt';
import {createCrdtLocalHistory} from 'umkehr/crdt';
import {describe, expect, it, vi} from 'vitest';
import {addPriorityMigration, schemaV2, upgradeHistory} from './migration';
import {$, createReplica, runTwoReplicas} from './replicas';
import {createInitialHistory, initialState, seedTimestamp} from './schema';
import {parseHistory, serializeHistory} from './storage';
import {createBroadcastTransport} from './transport';
import {parseUpdate} from './validate';

const ids = (state: {todos: {id: string}[]}) => state.todos.map((todo) => todo.id);

describe('two replicas', () => {
    it('end up the same after changing the list at once', () => {
        const {alice, bob} = runTwoReplicas();

        expect(alice).toEqual(bob);
        expect(ids(alice).toSorted()).toEqual(['bins', 'milk', 'welcome']);
        expect(alice.todos.find((todo) => todo.id === 'welcome')?.done).toBe(true);
    });

    it('block undo once someone else has changed the same thing', () => {
        const alice = createReplica('alice');
        const bob = createReplica('bob');
        bob.receive(alice.change($.todos[0].done(true)));
        alice.receive(bob.change($.todos[0].done(false)));

        expect(alice.undo()).toMatchObject({ok: false, reason: 'blocked'});
    });
});

describe('storage', () => {
    it('restores the document and the undo history', () => {
        const history = createInitialHistory();
        const {history: changed} = applyLocalCommand(
            history,
            $.todos[0].done(true),
            hlc.init('alice', Date.now()),
        );

        const restored = parseHistory(serializeHistory(changed));

        expect(restored.doc.state).toEqual(changed.doc.state);
        expect(restored.updates).toEqual(changed.updates);
    });

    it('rejects an update that does not fit the schema', () => {
        const [update] = createReplica('alice').change($.todos[0].done(true));

        expect(parseUpdate(update)).toEqual(update);
        expect(parseUpdate({...update, value: 'yes'})).toBeNull();
    });
});

describe('BroadcastChannel transport', () => {
    it('delivers updates, and catches up a tab that opens later', async () => {
        const name = `todos-test-${crypto.randomUUID()}`;
        const first = createBroadcastTransport(name, 'first');
        const second = createBroadcastTransport(name, 'second');
        const atFirst: unknown[] = [];
        const atSecond: unknown[] = [];
        first.subscribe((update) => atFirst.push(update));
        second.subscribe((update) => atSecond.push(update));

        const updates = createReplica('first').change($.todos[0].done(true));
        first.publish(updates);
        await vi.waitFor(() => expect(atSecond).toEqual(updates));

        const late = createBroadcastTransport(name, 'late');
        const atLate: unknown[] = [];
        late.subscribe((update) => atLate.push(update));
        await vi.waitFor(() => expect(atLate).toEqual(updates));
        expect(atFirst).toEqual([]);

        for (const transport of [first, second, late]) transport.close();
    });
});

describe('migration', () => {
    it('gives the same document as a new-version replica receiving migrated updates', () => {
        const alice = createReplica('alice');
        let history = createInitialHistory();
        for (const update of alice.change([
            $.todos.$push({id: 'milk', title: 'Buy milk', done: false}),
            $.todos[0].done(true),
        ])) {
            history = applyRemoteUpdate(history, update, hlc.init('bob', Date.now())).history;
        }

        const upgraded = upgradeHistory(history);

        let fresh = createCrdtLocalHistory(
            createCrdtDocument(addPriorityMigration.migrateState(initialState), schemaV2, {
                timestamp: seedTimestamp,
            }),
        );
        for (const update of upgraded.updates) {
            fresh = applyRemoteUpdate(fresh, update, hlc.init('carol', Date.now())).history;
        }
        expect(fresh.doc.state).toEqual(upgraded.doc.state);
        expect(upgraded.doc.state.todos.map((todo) => todo.priority)).toEqual([0, 0]);
    });
});
