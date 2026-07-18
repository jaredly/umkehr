import 'fake-indexeddb/auto';
import {afterEach, describe, expect, it} from 'vitest';
import {createPrivateJigsawGameSession, defaultPrivateJigsawGameSettings} from './privateGame';
import {
    acknowledgePersistedUpdates,
    listPersistedOutbox,
    loadPersistedCapability,
    loadPersistedSnapshot,
    queuePersistedUpdates,
    resetPersistedLocalStateForTests,
    storePersistedCapability,
} from './persistedLocalState';

afterEach(resetPersistedLocalStateForTests);

describe('persisted game local state', () => {
    it('stores capabilities separately from game documents', async () => {
        await storePersistedCapability('https://service.test', 'game-1', 'invite-token');
        expect(await loadPersistedCapability('https://service.test', 'game-1')).toBe(
            'invite-token',
        );
    });

    it('atomically stores the latest snapshot and outbound updates', async () => {
        const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings);
        const update = session.history.updates[0];
        await queuePersistedUpdates(
            'https://service.test',
            'game-1',
            session.history.doc,
            update ? [update] : [],
        );
        expect(await loadPersistedSnapshot('https://service.test', 'game-1')).toEqual(
            session.history.doc,
        );
        const outbox = await listPersistedOutbox('https://service.test', 'game-1');
        await acknowledgePersistedUpdates(
            'https://service.test',
            'game-1',
            outbox.map(({id}) => id),
        );
        expect(await listPersistedOutbox('https://service.test', 'game-1')).toEqual([]);
    });
});
