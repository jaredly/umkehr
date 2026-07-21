import {applyRemoteHistoryUpdate, hlc, latestCrdtUpdateTimestamp, type CrdtUpdate, type JsonValue} from '@umkehr/crdt';
import {createInitialCrdtHistory, type CrdtAppDefinition} from '@umkehr/crdt-app';
import type {
    LocalReplicaKey,
    PersistedReplicaEntry,
    PersistedServerBranch,
    PersistedServerReplica,
    ServerBranchEvent,
    ServerCapabilities,
    ServerUpdateEvent,
} from './types.js';

export type CreateReplicaEntryInput<TState, TMetadata> = {
    app: CrdtAppDefinition<TState>;
    key: LocalReplicaKey;
    title: string;
    actor: string;
    metadata: TMetadata;
    schemaFingerprint: string;
    schemaFingerprintHash: string;
    remote?: {
        kind: PersistedReplicaEntry<TState, TMetadata>['remote']['kind'];
        capabilities: ServerCapabilities;
    };
    now?: string;
};

export function createReplicaEntry<TState, TMetadata>({
    app,
    key,
    title,
    actor,
    metadata,
    schemaFingerprint,
    schemaFingerprintHash,
    remote,
    now = new Date().toISOString(),
}: CreateReplicaEntryInput<TState, TMetadata>): PersistedReplicaEntry<TState, TMetadata> {
    const branch: PersistedServerBranch<TState> = {
        branchId: 'main',
        history: createInitialCrdtHistory(app),
        lastSeenEventIndex: 0,
        undoCheckpointEventIndex: 0,
        events: [],
        mirrored: remote?.kind === 'remote',
    };
    const replica: PersistedServerReplica<TState> = {
        docId: key.docId,
        appId: app.id,
        title,
        storageVersion: 4,
        protocolVersion: 4,
        schemaVersion: app.schemaVersion,
        schemaFingerprint,
        schemaFingerprintHash,
        activeBranchId: 'main',
        branches: {main: branch},
        branchList: [{
            docId: key.docId,
            branchId: 'main',
            name: 'main',
            tipEventIndex: 0,
            createdAt: now,
            updatedAt: now,
        }],
        artifacts: [],
        updatedAt: now,
    };
    return {
        storageVersion: 1,
        key,
        replica,
        localIdentity: {actor, clock: hlc.init(actor, Date.now())},
        remote: {
            kind: remote?.kind ?? 'local-only',
            capabilities: remote?.capabilities ?? {read: false, write: false, presence: false, admin: false},
            provisioningId: crypto.randomUUID(),
        },
        metadata,
        createdAt: now,
        updatedAt: now,
    };
}

export function applyLocalUpdates<TState, TMetadata>(
    entry: PersistedReplicaEntry<TState, TMetadata>,
    updates: CrdtUpdate[],
    now = new Date().toISOString(),
): PersistedReplicaEntry<TState, TMetadata> {
    if (!updates.length) return entry;
    const branch = activeBranch(entry.replica);
    let history = branch.history;
    let clock = entry.localIdentity.clock;
    const known = eventTimestamps(branch.events);
    const additions: ServerUpdateEvent[] = [];
    let nextIndex = nextLocalEventIndex(branch);
    for (const update of updates) {
        const timestamp = latestCrdtUpdateTimestamp(update);
        if (!timestamp || known.has(timestamp)) continue;
        const unpacked = hlc.unpack(timestamp);
        clock = hlc.recv(clock, unpacked, Date.now());
        history = applyRemoteHistoryUpdate(history, update);
        additions.push({
            kind: 'update',
            docId: entry.replica.docId,
            branchId: branch.branchId,
            eventIndex: nextIndex++,
            origin: unpacked.node,
            hlcTimestamp: timestamp,
            receivedAt: now,
            update,
            recorded: false,
        });
        known.add(timestamp);
    }
    if (!additions.length) return entry;
    return withActiveBranch(entry, {
        ...branch,
        history,
        events: sortServerEvents([...branch.events, ...additions]),
    }, clock, now);
}

export function createRootSetUpdate<TState extends JsonValue, TMetadata>(
    entry: PersistedReplicaEntry<TState, TMetadata>,
    value: TState,
    nowMs = Date.now(),
) {
    const clock = hlc.inc(entry.localIdentity.clock, nowMs);
    const timestamp = hlc.pack(clock);
    return {
        clock,
        update: {op: 'set', path: [], value, ts: timestamp} satisfies CrdtUpdate,
    };
}

export function receiveServerEvents<TState, TMetadata>(
    entry: PersistedReplicaEntry<TState, TMetadata>,
    branchId: string,
    events: ServerBranchEvent[],
    now = new Date().toISOString(),
): PersistedReplicaEntry<TState, TMetadata> {
    const branch = entry.replica.branches[branchId];
    if (!branch) return entry;
    let history = branch.history;
    let clock = entry.localIdentity.clock;
    const byUpdate = new Map<string, ServerBranchEvent>();
    const structural: ServerBranchEvent[] = [];
    for (const existing of branch.events) {
        if (existing.kind === 'update') byUpdate.set(existing.hlcTimestamp, existing);
        else structural.push(existing);
    }
    for (const event of [...events].sort((left, right) => left.eventIndex - right.eventIndex)) {
        if (event.kind === 'update') {
            const pending = byUpdate.get(event.hlcTimestamp);
            if (!pending) history = applyRemoteHistoryUpdate(history, event.update);
            byUpdate.set(event.hlcTimestamp, {...event, recorded: true});
            clock = hlc.recv(clock, hlc.unpack(event.hlcTimestamp), Date.now());
        } else if (!structural.some(item => item.kind === 'merge' && item.mergeId === event.mergeId)) {
            structural.push({...event, recorded: true});
        }
    }
    const lastSeenEventIndex = Math.max(branch.lastSeenEventIndex, ...events.map(event => event.eventIndex), 0);
    return withBranch(entry, branchId, {
        ...branch,
        history,
        lastSeenEventIndex,
        events: sortServerEvents([...byUpdate.values(), ...structural]),
    }, clock, now);
}

export function acknowledgeUpdate<TState, TMetadata>(
    entry: PersistedReplicaEntry<TState, TMetadata>,
    branchId: string,
    timestamp: string,
    eventIndex: number,
    now = new Date().toISOString(),
): PersistedReplicaEntry<TState, TMetadata> {
    const branch = entry.replica.branches[branchId];
    if (!branch) return entry;
    let found = false;
    const events = branch.events.map(event => {
        if (event.kind !== 'update' || event.hlcTimestamp !== timestamp) return event;
        found = true;
        return {...event, eventIndex, recorded: true};
    });
    if (!found) return entry;
    return withBranch(entry, branchId, {
        ...branch,
        lastSeenEventIndex: Math.max(branch.lastSeenEventIndex, eventIndex),
        events: sortServerEvents(events),
    }, entry.localIdentity.clock, now);
}

export function pendingEvents<TState, TMetadata>(entry: PersistedReplicaEntry<TState, TMetadata>) {
    return Object.values(entry.replica.branches)
        .flatMap(branch => branch.events)
        .filter(event => !event.recorded);
}

export function repairEntryClock<TState, TMetadata>(entry: PersistedReplicaEntry<TState, TMetadata>) {
    let clock = entry.localIdentity.clock;
    for (const branch of Object.values(entry.replica.branches)) {
        for (const event of branch.events) {
            if (event.kind === 'update') clock = hlc.recv(clock, hlc.unpack(event.hlcTimestamp), Date.now());
        }
    }
    return {...entry, localIdentity: {...entry.localIdentity, clock}};
}

export function sortServerEvents(events: ServerBranchEvent[]) {
    return [...events].sort((left, right) => {
        const branch = left.branchId.localeCompare(right.branchId);
        return branch || left.eventIndex - right.eventIndex;
    });
}

function activeBranch<TState>(replica: PersistedServerReplica<TState>) {
    const branch = replica.branches[replica.activeBranchId] ?? Object.values(replica.branches)[0];
    if (!branch) throw new Error('Replica has no branches.');
    return branch;
}

function nextLocalEventIndex<TState>(branch: PersistedServerBranch<TState>) {
    return Math.max(branch.lastSeenEventIndex, ...branch.events.map(event => event.eventIndex), 0) + 1;
}

function eventTimestamps(events: ServerBranchEvent[]) {
    return new Set(events.flatMap(event => event.kind === 'update' ? [event.hlcTimestamp] : []));
}

function withActiveBranch<TState, TMetadata>(
    entry: PersistedReplicaEntry<TState, TMetadata>,
    branch: PersistedServerBranch<TState>,
    clock: hlc.HLC,
    now: string,
) {
    return withBranch(entry, entry.replica.activeBranchId, branch, clock, now);
}

function withBranch<TState, TMetadata>(
    entry: PersistedReplicaEntry<TState, TMetadata>,
    branchId: string,
    branch: PersistedServerBranch<TState>,
    clock: hlc.HLC,
    now: string,
): PersistedReplicaEntry<TState, TMetadata> {
    return {
        ...entry,
        localIdentity: {...entry.localIdentity, clock},
        replica: {
            ...entry.replica,
            branches: {...entry.replica.branches, [branchId]: branch},
            updatedAt: now,
        },
        updatedAt: now,
    };
}
