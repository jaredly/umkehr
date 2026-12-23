import type {AppDefinition} from '@umkehr/react-crdt-app';
import type {AppSeedService} from '@umkehr/react-crdt-document';
import {createLocalFirstSeedReplica} from './localFirst';
import {createServerClientSeedReplica} from './serverClient';
import {
    loadBranchFreeSeedFixtureForApp,
    seedCrdtHistoryForApp,
    seedModalItemsForApp,
} from './documents';

export const demoSeedService: AppSeedService = {
    list(app, payloadKind) {
        return seedModalItemsForApp(app, payloadKind);
    },
    loadHistory<TState>(app: AppDefinition<TState, unknown>, docId: string) {
        const fixture = loadBranchFreeSeedFixtureForApp(app, docId);
        if (!fixture) return null;
        return {
            docId: fixture.docId,
            appId: fixture.appId ?? app.id,
            title: fixture.title || fixture.docId,
            schemaVersion: fixture.schemaVersion,
            schemaFingerprint: fixture.schemaFingerprint,
            schemaFingerprintHash: fixture.schemaFingerprintHash,
            createdAt: fixture.createdAt,
            updatedAt: fixture.lastAccessedAt,
            history: seedCrdtHistoryForApp(app, fixture),
        };
    },
    loadLocalFirst<TState>(app: AppDefinition<TState, unknown>, docId: string) {
        const fixture = loadBranchFreeSeedFixtureForApp(app, docId);
        if (!fixture) return null;
        return {
            ...createLocalFirstSeedReplica({fixture}),
            title: fixture.title || fixture.docId,
        };
    },
    loadServer<TState>(app: AppDefinition<TState, unknown>, docId: string) {
        const fixture = loadBranchFreeSeedFixtureForApp(app, docId);
        if (!fixture) return null;
        return {
            ...createServerClientSeedReplica({fixture, scenario: 'cached'}),
            title: fixture.title || fixture.docId,
        };
    },
};
