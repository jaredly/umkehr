import type {JsonValue} from '@umkehr/crdt';
import type {ReplicaController} from './controller.js';
import {pendingEvents} from './replica.js';
import type {ServerBranch, ServerBranchEvent} from './types.js';

export type ReplicaPollRequest = {
    version: 1;
    docId: string;
    actor: string;
    appId: string;
    schemaVersion: number;
    schemaFingerprint: string;
    schemaFingerprintHash: string;
    cursors: Array<{branchId: string; lastSeenEventIndex: number}>;
    pendingEvents: ServerBranchEvent[];
};

export type ReplicaPollSuccess = {
    version: 1;
    kind: 'success';
    docId: string;
    branches: ServerBranch[];
    events: Record<string, ServerBranchEvent[]>;
    acknowledgements: Array<{branchId: string; hlcTimestamp?: string; mergeId?: string; eventIndex: number}>;
};

export type ReplicaPollResponse = ReplicaPollSuccess | {
    version: 1;
    kind: 'forbidden' | 'revoked' | 'schema-mismatch';
    docId: string;
    message: string;
    schemaVersion?: number;
    schemaFingerprintHash?: string;
};

export type ReplicaPollBinding = {
    actor: string;
    poll(request: ReplicaPollRequest): Promise<ReplicaPollResponse>;
};

export async function pollReplica<TState extends JsonValue, TMetadata>(
    controller: ReplicaController<TState, TMetadata>,
    binding: ReplicaPollBinding,
) {
    const entry = controller.getSnapshot().entry;
    const response = await binding.poll({
        version: 1,
        docId: entry.replica.docId,
        actor: binding.actor,
        appId: entry.replica.appId,
        schemaVersion: entry.replica.schemaVersion,
        schemaFingerprint: entry.replica.schemaFingerprint,
        schemaFingerprintHash: entry.replica.schemaFingerprintHash,
        cursors: Object.values(entry.replica.branches).map(branch => ({
            branchId: branch.branchId,
            lastSeenEventIndex: branch.lastSeenEventIndex,
        })),
        pendingEvents: pendingEvents(entry),
    });
    if (response.docId !== entry.replica.docId) throw new Error('Poll response belongs to another document.');
    if (response.kind !== 'success') return response;
    for (const [branchId, events] of Object.entries(response.events)) controller.receiveEvents(branchId, events);
    for (const ack of response.acknowledgements) {
        if (ack.hlcTimestamp) controller.acknowledge(ack.branchId, ack.hlcTimestamp, ack.eventIndex);
    }
    await controller.whenDurable();
    return response;
}

export function parseReplicaPollRequest(input: unknown): ReplicaPollRequest | null {
    if (!isRecord(input) || input.version !== 1 || typeof input.docId !== 'string' ||
        typeof input.actor !== 'string' || typeof input.appId !== 'string' ||
        !Number.isSafeInteger(input.schemaVersion) || typeof input.schemaFingerprint !== 'string' ||
        typeof input.schemaFingerprintHash !== 'string' || !Array.isArray(input.cursors) ||
        !input.cursors.every(isCursor) || !Array.isArray(input.pendingEvents) ||
        !input.pendingEvents.every(isBranchEvent)) return null;
    return input as unknown as ReplicaPollRequest;
}

export function startInactiveReplicaPolling({
    poll,
    intervalMs = 5 * 60_000,
    jitterMs = 10_000,
}: {
    poll(): Promise<void>;
    intervalMs?: number;
    jitterMs?: number;
}) {
    let disposed = false;
    let timer: number | undefined;
    const schedule = () => {
        if (disposed) return;
        const jitter = jitterMs ? Math.floor(Math.random() * jitterMs) : 0;
        timer = window.setTimeout(run, intervalMs + jitter);
    };
    const run = () => {
        if (disposed) return;
        void poll().finally(schedule);
    };
    const onOnline = () => {
        window.clearTimeout(timer);
        run();
    };
    window.addEventListener('online', onOnline);
    timer = window.setTimeout(run, 0);
    return {
        dispose() {
            disposed = true;
            window.clearTimeout(timer);
            window.removeEventListener('online', onOnline);
        },
    };
}

function isCursor(input: unknown) {
    return isRecord(input) && typeof input.branchId === 'string' &&
        Number.isSafeInteger(input.lastSeenEventIndex) && Number(input.lastSeenEventIndex) >= 0;
}

function isBranchEvent(input: unknown) {
    if (!isRecord(input) || typeof input.docId !== 'string' || typeof input.branchId !== 'string' ||
        !Number.isSafeInteger(input.eventIndex)) return false;
    if (input.kind === 'update') {
        return typeof input.origin === 'string' && typeof input.hlcTimestamp === 'string' &&
            isRecord(input.update);
    }
    return input.kind === 'merge' && typeof input.mergeId === 'string' &&
        typeof input.sourceBranchId === 'string' && Number.isSafeInteger(input.sourceThroughEventIndex) &&
        typeof input.actor === 'string';
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
