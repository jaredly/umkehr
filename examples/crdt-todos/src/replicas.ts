// src/replicas.ts
import {createPatchBuilder, type DraftPatch} from 'umkehr';
import {
    applyLocalCommand,
    hlc,
    receiveRemoteUpdate,
    undoLocalCommand,
    type CrdtUpdate,
} from 'umkehr/crdt';
import {createInitialHistory, type State} from './schema';

export const $ = createPatchBuilder<State>();

export function createReplica(actor: string) {
    let history = createInitialHistory();
    let clock = hlc.init(actor, Date.now());

    return {
        state: () => history.doc.state,

        /** Makes a local change, and returns the updates to send to the others. */
        change(draft: DraftPatch<State> | DraftPatch<State>[]): CrdtUpdate[] {
            const result = applyLocalCommand(history, draft, clock);
            history = result.history;
            clock = result.clock;
            return result.updates;
        },

        /** Applies updates made elsewhere. */
        receive(updates: CrdtUpdate[]) {
            for (const update of updates) {
                const result = receiveRemoteUpdate(history, update, clock);
                history = result.history;
                clock = result.clock;
            }
        },

        /** Undoes this replica's latest change. */
        undo() {
            const result = undoLocalCommand(history, actor, clock);
            history = result.history;
            clock = result.clock;
            return result;
        },
    };
}

export function runTwoReplicas() {
    const alice = createReplica('alice');
    const bob = createReplica('bob');

    // Both change the list before either has heard from the other.
    const fromAlice = alice.change($.todos.$push({id: 'milk', title: 'Buy milk', done: false}));
    const fromBob = bob.change([
        $.todos[0].done(true),
        $.todos.$push({id: 'bins', title: 'Take out the bins', done: false}),
    ]);

    alice.receive(fromBob);
    bob.receive(fromAlice);

    return {alice: alice.state(), bob: bob.state()};
}
