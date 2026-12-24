import 'fake-indexeddb/auto';
import {describe, expect, it} from 'vitest';
import type {IJsonSchemaCollection, IValidation} from 'typia';
import type {CrdtAppDefinition} from '@umkehr/crdt-app';
import {createReplicaEntry} from './replica.js';
import {createIndexedDbReplicaStore} from './store.js';

const app: CrdtAppDefinition<string> = {
    id: 'store-test', title: 'Store test', schemaVersion: 1, tagKey: 'type', initialState: '',
    schema: {version: '3.1', schemas: [{type: 'string'}], components: {schemas: {}}} as unknown as IJsonSchemaCollection<'3.1', [string]>,
    validateState(input): IValidation<string> {
        return typeof input === 'string' ? {success: true, data: input} : {success: false, errors: [], data: input};
    },
};

describe('partitioned IndexedDB replica store', () => {
    it('isolates equal document ids and deletes one account partition atomically', async () => {
        const name = `replicas-${crypto.randomUUID()}`;
        const store = createIndexedDbReplicaStore<string, {public: boolean}>({
            databaseName: name,
            metadata: {
                parse: input => typeof (input as {public?: unknown})?.public === 'boolean' ? input as {public: boolean} : null,
                serialize: input => input,
            },
        });
        const anonymous = createReplicaEntry({app, key: {partition: 'anonymous', docId: 'same'}, title: 'Local', actor: crypto.randomUUID(), metadata: {public: false}, schemaFingerprint: 's', schemaFingerprintHash: 'h'});
        const account = createReplicaEntry({app, key: {partition: 'account:user-1', docId: 'same'}, title: 'Remote', actor: crypto.randomUUID(), metadata: {public: true}, schemaFingerprint: 's', schemaFingerprintHash: 'h'});
        await Promise.all([store.save(anonymous), store.save(account)]);

        expect((await store.list()).map(item => item.key.partition).sort()).toEqual(['account:user-1', 'anonymous']);
        expect((await store.load(account.key))?.metadata.public).toBe(true);
        await store.deletePartition('account:user-1');
        expect(await store.load(account.key)).toBeNull();
        expect((await store.load(anonymous.key))?.replica.title).toBe('Local');
    });

    it('moves an entry between partitions without retaining the old key', async () => {
        const store = createIndexedDbReplicaStore<string, {public: boolean}>({
            databaseName: `replica-move-${crypto.randomUUID()}`,
            metadata: {
                parse: input => typeof (input as {public?: unknown})?.public === 'boolean' ? input as {public: boolean} : null,
                serialize: input => input,
            },
        });
        const anonymous = createReplicaEntry({
            app, key: {partition: 'anonymous', docId: 'adopted'}, title: 'Draft',
            actor: crypto.randomUUID(), metadata: {public: false}, schemaFingerprint: 's', schemaFingerprintHash: 'h',
        });
        await store.save(anonymous);
        const account = {...anonymous, key: {partition: 'account:user-1', docId: anonymous.key.docId}};
        await store.move(anonymous.key, account);

        expect(await store.load(anonymous.key)).toBeNull();
        expect((await store.load(account.key))?.replica.title).toBe('Draft');
    });
});
