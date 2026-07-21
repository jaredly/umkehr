import 'fake-indexeddb/auto';
import '@umkehr/integration-tests/test-dom';

import {describe, expect, it} from 'vitest';
import {hlc, type CrdtUpdate} from '@umkehr/crdt';
import {
    createLocalDocument,
    deleteAccountDocuments,
    exportArchive,
    importArchive,
    listLocalDocuments,
    loadLocalDocument,
    mergeServerEvents,
    saveLocalText,
    updateLocalDocument,
} from './legacyNotesPersistenceMigration';

describe('local document repository', () => {
    it('persists CRDT state and pending updates across reads', async () => {
        const document = await createLocalDocument(`Offline ${crypto.randomUUID()}`);
        await saveLocalText(document.docId, 'Durable offline text');

        const loaded = await loadLocalDocument(document.docId);
        expect(loaded?.history.doc.state).toBe('Durable offline text');
        expect(loaded?.pendingUpdates).toHaveLength(1);
        expect(loaded?.pendingUpdates[0]).toMatchObject({op: 'set', value: 'Durable offline text'});
    });

    it('round-trips a validated single-document backup', async () => {
        const document = await createLocalDocument(`Backup ${crypto.randomUUID()}`);
        const saved = await saveLocalText(document.docId, 'Backed up');
        const archive = JSON.parse(exportArchive(saved));

        const imported = await importArchive(archive, true);
        expect(imported.docId).toBe(document.docId);
        expect(imported.history.doc.state).toBe('Backed up');
        expect(imported.pendingUpdates).toHaveLength(1);
    });

    it('retains account scope when importing a server-backed backup', async () => {
        const accountId = `user-${crypto.randomUUID()}`;
        const document = await createLocalDocument(`Account backup ${crypto.randomUUID()}`);
        const scoped = await updateLocalDocument(document.docId, current => ({
            ...current,
            scope: {kind: 'account', userId: accountId},
            remoteState: 'synced',
        }));

        const imported = await importArchive(JSON.parse(exportArchive(scoped)), true);

        expect(imported.scope).toEqual({kind: 'account', userId: accountId});
        expect(imported.remoteState).toBe('sync-error');
    });

    it('converges to the LWW-selected value after remote and local edits', async () => {
        const document = await createLocalDocument(`Convergence ${crypto.randomUUID()}`);
        const locallyEdited = await saveLocalText(document.docId, 'local first');
        const remoteActor = crypto.randomUUID();
        const remoteClock = hlc.init(remoteActor, Date.now() + 1_000);
        const remoteTimestamp = hlc.pack(remoteClock);
        const remoteUpdate: CrdtUpdate = {op: 'set', path: [], value: 'remote wins', ts: remoteTimestamp};

        const merged = await mergeServerEvents(document.docId, [{
            kind: 'update',
            docId: document.docId,
            branchId: 'main',
            eventIndex: 1,
            origin: remoteActor,
            hlcTimestamp: remoteTimestamp,
            receivedAt: new Date().toISOString(),
            update: remoteUpdate,
        }]);
        expect(merged.history.doc.state).toBe('remote wins');

        const editedAgain = await saveLocalText(locallyEdited.docId, 'local after merge');
        expect(editedAgain.history.doc.state).toBe('local after merge');
    });

    it('deletes one account scope without deleting anonymous documents', async () => {
        const accountId = `user-${crypto.randomUUID()}`;
        const accountDocument = await createLocalDocument(`Account ${crypto.randomUUID()}`);
        await updateLocalDocument(accountDocument.docId, current => ({
            ...current,
            scope: {kind: 'account', userId: accountId},
            remoteState: 'synced',
        }));
        const anonymous = await createLocalDocument(`Anonymous ${crypto.randomUUID()}`);

        await deleteAccountDocuments(accountId);

        expect(await loadLocalDocument(accountDocument.docId)).toBeNull();
        expect(await loadLocalDocument(anonymous.docId)).not.toBeNull();
        expect(await listLocalDocuments({kind: 'account', userId: accountId})).toEqual([]);
    });
});
