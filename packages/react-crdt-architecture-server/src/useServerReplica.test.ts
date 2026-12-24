import {describe, expect, it, vi} from 'vitest';
import type {IJsonSchemaCollection, IValidation} from 'typia';
import {hlc} from '@umkehr/crdt';
import type {CrdtAppDefinition} from '@umkehr/crdt-app';
import {createReplicaController, createReplicaEntry} from '@umkehr/crdt-server-sync';
import {createServerReplicaTransport} from './useServerReplica.js';

const app: CrdtAppDefinition<string> = {
    id: 'react-adapter-test', title: 'React adapter test', schemaVersion: 1, tagKey: 'type', initialState: '',
    schema: {version: '3.1', schemas: [{type: 'string'}], components: {schemas: {}}} as unknown as IJsonSchemaCollection<'3.1', [string]>,
    validateState(input): IValidation<string> {
        return typeof input === 'string' ? {success: true, data: input} : {success: false, errors: [], data: input};
    },
};

describe('server replica React transport adapter', () => {
    it('publishes local updates once and forwards newly received server updates', async () => {
        const actor = crypto.randomUUID();
        const controller = createReplicaController({
            entry: createReplicaEntry({
                app, key: {partition: 'default', docId: 'doc-1'}, title: 'Note', actor,
                metadata: {}, schemaFingerprint: 'schema', schemaFingerprintHash: 'hash',
            }),
            store: {
                load: async () => null, list: async () => [], save: async () => {}, move: async () => {}, delete: async () => {},
                deletePartition: async () => {}, subscribe: () => () => {},
            },
        });
        const requestSync = vi.fn();
        const adapter = createServerReplicaTransport(controller, {live: {requestSync}});
        const receive = vi.fn();
        adapter.transport.subscribe(receive);

        const localClock = adapter.transport.tick();
        const localTimestamp = hlc.pack(localClock);
        adapter.transport.publish([{op: 'set', path: [], value: 'local', ts: localTimestamp}]);
        await controller.whenDurable();
        expect(receive).not.toHaveBeenCalled();
        expect(requestSync).toHaveBeenCalledOnce();

        const remoteActor = crypto.randomUUID();
        const remoteTimestamp = hlc.pack(hlc.init(remoteActor, Date.now() + 1));
        const remoteUpdate = {op: 'set', path: [], value: 'remote', ts: remoteTimestamp} as const;
        controller.receiveEvents('main', [{
            kind: 'update', docId: 'doc-1', branchId: 'main', eventIndex: 1,
            origin: remoteActor, hlcTimestamp: remoteTimestamp, receivedAt: new Date().toISOString(),
            update: remoteUpdate,
        }]);
        await controller.whenDurable();
        expect(receive).toHaveBeenCalledWith(remoteUpdate);
        adapter.dispose();
    });
});
