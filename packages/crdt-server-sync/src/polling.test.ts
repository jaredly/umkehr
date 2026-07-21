import {afterEach, describe, expect, it, vi} from 'vitest';
import type {IJsonSchemaCollection, IValidation} from 'typia';
import type {CrdtAppDefinition} from '@umkehr/crdt-app';
import {createReplicaController} from './controller.js';
import {createReplicaEntry, pendingEvents} from './replica.js';
import {parseReplicaPollRequest, pollReplica, startInactiveReplicaPolling} from './polling.js';
import type {ServerReplicaStore} from './store.js';

const app: CrdtAppDefinition<string> = {
    id: 'poll-test', title: 'Poll test', schemaVersion: 1, tagKey: 'type', initialState: '',
    schema: {version: '3.1', schemas: [{type: 'string'}], components: {schemas: {}}} as unknown as IJsonSchemaCollection<'3.1', [string]>,
    validateState(input): IValidation<string> {
        return typeof input === 'string' ? {success: true, data: input} : {success: false, errors: [], data: input};
    },
};

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('replica polling', () => {
    it('uploads and acknowledges pending events through the controller', async () => {
        const actor = crypto.randomUUID();
        const controller = createReplicaController({
            entry: createReplicaEntry({
                app, key: {partition: 'account:user-1', docId: 'doc-1'}, title: 'Note', actor,
                metadata: {}, schemaFingerprint: 'schema', schemaFingerprintHash: 'hash',
            }),
            store: memoryStore(),
        });
        controller.setRootValue('durable');
        await controller.whenDurable();
        const local = pendingEvents(controller.getSnapshot().entry)[0];
        expect(local?.kind).toBe('update');

        const result = await pollReplica(controller, {
            actor,
            async poll(request) {
                expect(parseReplicaPollRequest(request)).not.toBeNull();
                return {
                    version: 1, kind: 'success', docId: request.docId,
                    branches: controller.getSnapshot().entry.replica.branchList,
                    events: {main: []},
                    acknowledgements: [{
                        branchId: 'main',
                        hlcTimestamp: local?.kind === 'update' ? local.hlcTimestamp : undefined,
                        eventIndex: 1,
                    }],
                };
            },
        });

        expect(result.kind).toBe('success');
        expect(pendingEvents(controller.getSnapshot().entry)).toHaveLength(0);
    });

    it('runs once at startup, on cadence, and promptly after returning online', async () => {
        vi.useFakeTimers();
        const target = new EventTarget();
        vi.stubGlobal('window', Object.assign(target, {
            setTimeout: globalThis.setTimeout,
            clearTimeout: globalThis.clearTimeout,
        }));
        const poll = vi.fn(async () => {});
        const coordinator = startInactiveReplicaPolling({poll, intervalMs: 300_000, jitterMs: 0});

        await vi.advanceTimersByTimeAsync(0);
        expect(poll).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(300_000);
        expect(poll).toHaveBeenCalledTimes(2);
        target.dispatchEvent(new Event('online'));
        await vi.advanceTimersByTimeAsync(0);
        expect(poll).toHaveBeenCalledTimes(3);
        coordinator.dispose();
        await vi.advanceTimersByTimeAsync(300_000);
        expect(poll).toHaveBeenCalledTimes(3);
    });
});

function memoryStore(): ServerReplicaStore<string, {}> {
    return {
        load: async () => null,
        list: async () => [],
        save: async () => {},
        move: async () => {},
        delete: async () => {},
        deletePartition: async () => {},
        subscribe: () => () => {},
    };
}
