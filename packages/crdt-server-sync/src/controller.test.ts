import {describe, expect, it} from 'vitest';
import type {IJsonSchemaCollection, IValidation} from 'typia';
import {compareTimestamps, hlc} from '@umkehr/crdt';
import type {CrdtAppDefinition} from '@umkehr/crdt-app';
import {createReplicaController} from './controller.js';
import {createReplicaEntry, pendingEvents} from './replica.js';
import type {PersistedReplicaEntry} from './types.js';
import type {ServerReplicaStore} from './store.js';

const app: CrdtAppDefinition<string> = {
    id: 'controller-test',
    title: 'Controller test',
    schemaVersion: 1,
    tagKey: 'type',
    schema: {version: '3.1', schemas: [{type: 'string'}], components: {schemas: {}}} as unknown as IJsonSchemaCollection<'3.1', [string]>,
    validateState(input): IValidation<string> {
        return typeof input === 'string' ? {success: true, data: input} : {success: false, errors: [], data: input};
    },
    initialState: '',
};

describe('replica controller', () => {
    it('serializes rapid local updates and persists its explicit clock', async () => {
        const saves: Array<PersistedReplicaEntry<string, {public: boolean}>> = [];
        const entry = createReplicaEntry({
            app,
            key: {partition: 'anonymous', docId: 'doc-1'},
            title: 'Note',
            actor: crypto.randomUUID(),
            metadata: {public: false},
            schemaFingerprint: 'schema',
            schemaFingerprintHash: 'hash',
        });
        const store = memoryStore(async value => {
            await new Promise(resolve => setTimeout(resolve, saves.length ? 0 : 5));
            saves.push(value);
        });
        const controller = createReplicaController({entry, store});

        controller.setRootValue('a', 1_000);
        controller.setRootValue('ab', 1_000);

        expect(controller.getSnapshot().entry.replica.branches.main.history.doc.state).toBe('ab');
        expect(controller.getSnapshot().durability).toBe('saving');
        expect(pendingEvents(controller.getSnapshot().entry)).toHaveLength(2);
        await controller.whenDurable();
        expect(saves).toHaveLength(2);
        expect(saves[1].replica.branches.main.history.doc.state).toBe('ab');
        expect(compareTimestamps(hlc.pack(saves[1].localIdentity.clock), hlc.pack(saves[0].localIdentity.clock))).toBeGreaterThan(0);
        expect(controller.getSnapshot().durability).toBe('durable');
    });
});

function memoryStore<TState, TMetadata>(
    save: (entry: PersistedReplicaEntry<TState, TMetadata>) => Promise<void>,
): ServerReplicaStore<TState, TMetadata> {
    return {
        load: async () => null,
        list: async () => [],
        save,
        move: async (_previousKey, entry) => save(entry),
        delete: async () => {},
        deletePartition: async () => {},
        subscribe: () => () => {},
    };
}
