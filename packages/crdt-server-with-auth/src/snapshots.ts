import type {SqliteDatabase} from './sqlite';
import {
    cloneSerializableCrdtDocument,
    materializeCrdtBranch,
    stableStringify,
    type ArtifactManifestEntry,
    type MaterializableCrdtBranch,
} from '@umkehr/crdt-app';
import type {BranchEvent} from '@umkehr/branches';
import type {CrdtUpdate} from '@umkehr/crdt';
import type {ServerStore, SnapshotUpdater} from './store';
import type {ServerBranchEvent} from './types';
import type {ServerAppRegistry} from './appRegistry';
import type {ServerCrypto} from './serverCrypto';

export type PublicBranchSnapshot = {
    version: 1;
    revision: string;
    generatedAt: string;
    document: {
        docId: string;
        title: string;
        appId: string;
        schemaVersion: number;
        schemaFingerprintHash: string;
    };
    branch: {branchId: string; name: string; throughEventIndex: number};
    snapshot: unknown;
    artifacts: ArtifactManifestEntry[];
};

export type BranchSnapshotRow = {
    docId: string;
    branchId: string;
    throughEventIndex: number;
    schemaVersion: number;
    schemaFingerprintHash: string;
    revision: string;
    generatedAt: string;
    payloadJson: string;
};

export class BranchSnapshotService implements SnapshotUpdater {
    constructor(
        private readonly database: SqliteDatabase,
        private readonly store: ServerStore,
        private readonly apps: ServerAppRegistry,
        private readonly crypto: ServerCrypto,
    ) {}

    hasBranch(docId: string, branchId: string) {
        return Boolean(this.get(docId, branchId));
    }

    get(docId: string, branchId: string) {
        return this.database
            .query<BranchSnapshotRow, [string, string]>(
                `select docId, branchId, throughEventIndex, schemaVersion,
                        schemaFingerprintHash, revision, generatedAt, payloadJson
                 from branch_snapshots where docId = ? and branchId = ?`,
            )
            .get(docId, branchId) ?? null;
    }

    rebuildDocument(docId: string) {
        const branches = this.store.listBranches(docId);
        for (const branch of branches) this.rebuildBranch(docId, branch.branchId);
        if (branches.length) {
            const placeholders = branches.map(() => '?').join(', ');
            this.database
                .query(`delete from branch_snapshots where docId = ? and branchId not in (${placeholders})`)
                .run(docId, ...branches.map(branch => branch.branchId));
        } else {
            this.database.query('delete from branch_snapshots where docId = ?').run(docId);
        }
    }

    rebuildBranch(docId: string, branchId: string) {
        const document = this.store.getDocument(docId);
        const branchList = this.store.listBranches(docId);
        const branch = branchList.find(item => item.branchId === branchId);
        const metadata = this.database
            .query<{title: string}, [string]>('select title from document_metadata where docId = ?')
            .get(docId);
        if (!document || !branch || !metadata) throw new Error('Snapshot document is incomplete.');
        const app = this.apps.require(
            document.appId,
            document.schemaVersion,
            document.schemaFingerprintHash,
        );
        const branches = Object.fromEntries(
            branchList.map(item => [
                item.branchId,
                {
                    branchId: item.branchId,
                    sourceBranchId: item.sourceBranchId,
                    forkEventIndex: item.forkEventIndex,
                    events: this.store
                        .listEventsAfter(docId, item.branchId, 0)
                        .map(toMaterializableEvent),
                } satisfies MaterializableCrdtBranch,
            ]),
        );
        const snapshot = cloneSerializableCrdtDocument(
            materializeCrdtBranch({app, branches, branchId, throughEventIndex: branch.tipEventIndex}),
        );
        const semanticPayload = {
            version: 1 as const,
            document: {
                docId,
                title: metadata.title,
                appId: document.appId,
                schemaVersion: document.schemaVersion,
                schemaFingerprintHash: document.schemaFingerprintHash,
            },
            branch: {branchId, name: branch.name, throughEventIndex: branch.tipEventIndex},
            snapshot,
            artifacts: document.artifacts.map(({data: _data, ...entry}) => entry),
        };
        const existing = this.get(docId, branchId);
        if (existing && snapshotSemantics(existing.payloadJson) === stableStringify(semanticPayload)) {
            return;
        }
        const generatedAt = new Date().toISOString();
        const withoutRevision = {...semanticPayload, generatedAt};
        const revision = this.crypto.sha256Hex(stableStringify(withoutRevision));
        const payload: PublicBranchSnapshot = {...withoutRevision, revision};
        const payloadJson = stableStringify(payload);
        this.database
            .query(
                `insert into branch_snapshots
                    (docId, branchId, throughEventIndex, schemaVersion, schemaFingerprintHash,
                     revision, generatedAt, payloadJson)
                 values (?, ?, ?, ?, ?, ?, ?, ?)
                 on conflict(docId, branchId) do update set
                    throughEventIndex = excluded.throughEventIndex,
                    schemaVersion = excluded.schemaVersion,
                    schemaFingerprintHash = excluded.schemaFingerprintHash,
                    revision = excluded.revision,
                    generatedAt = excluded.generatedAt,
                    payloadJson = excluded.payloadJson`,
            )
            .run(
                docId,
                branchId,
                branch.tipEventIndex,
                document.schemaVersion,
                document.schemaFingerprintHash,
                revision,
                generatedAt,
                payloadJson,
            );
    }

    reconcileAll() {
        const docIds = this.database.query<{docId: string}, []>('select docId from documents order by docId').all();
        for (const {docId} of docIds) this.rebuildDocument(docId);
    }
}

function snapshotSemantics(payloadJson: string) {
    try {
        const {revision: _revision, generatedAt: _generatedAt, ...semanticPayload} = JSON.parse(payloadJson) as PublicBranchSnapshot;
        return stableStringify(semanticPayload);
    } catch {
        return null;
    }
}

function toMaterializableEvent(event: ServerBranchEvent): BranchEvent<CrdtUpdate> {
    if (event.kind === 'update') {
        return {
            kind: 'update',
            branchId: event.branchId,
            eventIndex: event.eventIndex,
            eventId: event.hlcTimestamp,
            update: event.update,
            receivedAt: event.receivedAt,
        };
    }
    return {
        kind: 'merge',
        branchId: event.branchId,
        eventIndex: event.eventIndex,
        mergeId: event.mergeId,
        sourceBranchId: event.sourceBranchId,
        sourceThroughEventIndex: event.sourceThroughEventIndex,
        actor: event.actor,
        createdAt: event.createdAt,
    };
}
