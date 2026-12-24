import type {JsonValue} from '@umkehr/crdt';
import {pendingEvents} from './replica.js';
import type {ReplicaController} from './controller.js';
import {SERVER_PROTOCOL_VERSION, type ClientServerMessage, type ServerClientMessage} from './protocol.js';
import type {PersistedReplicaEntry, ServerCapabilities} from './types.js';

export type RemoteIdentity = {
    userId: string;
    displayName: string;
    actor: string;
};

export type ReplicaRemoteBinding<TState, TMetadata> = {
    enabled: boolean;
    identity?: RemoteIdentity;
    capabilities: ServerCapabilities;
    createWebSocket(input: {docId: string; actor: string}): WebSocket;
    parseMessage(input: unknown, entry: PersistedReplicaEntry<TState, TMetadata>): ServerClientMessage | null;
    markSynchronized?(entry: PersistedReplicaEntry<TState, TMetadata>): PersistedReplicaEntry<TState, TMetadata>;
    verifyAccess?(docId: string): Promise<'available' | 'revoked' | 'unknown'>;
};

export type LiveSyncState =
    | {kind: 'disabled'}
    | {kind: 'connecting'}
    | {kind: 'connected'}
    | {kind: 'offline'}
    | {kind: 'read-only'}
    | {kind: 'revoked'; message: string}
    | {kind: 'error'; message: string};

export function startReplicaLiveSync<TState extends JsonValue, TMetadata>({
    controller,
    binding,
    reconnectBaseMs = 1_000,
}: {
    controller: ReplicaController<TState, TMetadata>;
    binding: ReplicaRemoteBinding<TState, TMetadata>;
    reconnectBaseMs?: number;
}) {
    let socket: WebSocket | null = null;
    let disposed = false;
    let timer: number | undefined;
    let retry = reconnectBaseMs;
    let inFlight: string | null = null;
    let state: LiveSyncState = binding.enabled ? {kind: 'connecting'} : {kind: 'disabled'};
    const listeners = new Set<() => void>();

    const publishState = (next: LiveSyncState) => {
        state = next;
        for (const listener of listeners) listener();
    };

    const send = (message: ClientServerMessage) => {
        if (!socket || socket.readyState !== WebSocket.OPEN) return false;
        socket.send(JSON.stringify(message));
        return true;
    };

    const message = (kind: ClientServerMessage['kind'], fields: Record<string, unknown>) => {
        const entry = controller.getSnapshot().entry;
        const identity = binding.identity;
        if (!identity) throw new Error('Remote identity is unavailable.');
        return {
            kind,
            version: SERVER_PROTOCOL_VERSION,
            actor: identity.actor,
            userId: identity.userId,
            docId: entry.replica.docId,
            ...fields,
        } as ClientServerMessage;
    };

    const flush = async () => {
        if (disposed || inFlight || !binding.capabilities.write || socket?.readyState !== WebSocket.OPEN) return;
        await controller.whenDurable();
        const entry = controller.getSnapshot().entry;
        const event = pendingEvents(entry).find(candidate => candidate.kind === 'update');
        if (!event || event.kind !== 'update') return;
        inFlight = event.hlcTimestamp;
        const sent = send(message('clientUpdate', {
            appId: entry.replica.appId,
            branchId: event.branchId,
            schemaVersion: entry.replica.schemaVersion,
            schemaFingerprint: entry.replica.schemaFingerprint,
            schemaFingerprintHash: entry.replica.schemaFingerprintHash,
            hlcTimestamp: event.hlcTimestamp,
            update: event.update,
        }));
        if (!sent) inFlight = null;
    };

    const subscribe = () => {
        const entry = controller.getSnapshot().entry;
        const branch = entry.replica.branches[entry.replica.activeBranchId];
        if (!branch) return;
        send(message('branchSubscribe', {
            appId: entry.replica.appId,
            branchId: branch.branchId,
            lastSeenEventIndex: branch.lastSeenEventIndex,
        }));
    };

    const receive = async (raw: unknown) => {
        const parsed = binding.parseMessage(raw, controller.getSnapshot().entry);
        if (!parsed) {
            publishState({kind: 'error', message: 'Received invalid server message.'});
            return;
        }
        if (parsed.kind === 'hello' || parsed.kind === 'branchSnapshot') {
            subscribe();
            await controller.whenDurable();
            await flush();
        } else if (parsed.kind === 'branchEvents') {
            controller.receiveEvents(parsed.branchId, parsed.events);
            if (binding.markSynchronized) controller.update(binding.markSynchronized);
            await controller.whenDurable();
            await flush();
        } else if (parsed.kind === 'ack' && parsed.branchId && parsed.hlcTimestamp && parsed.eventIndex !== undefined) {
            inFlight = null;
            controller.acknowledge(parsed.branchId, parsed.hlcTimestamp, parsed.eventIndex);
            await controller.whenDurable();
            await flush();
        } else if (parsed.kind === 'error') {
            inFlight = null;
            publishState({kind: 'error', message: parsed.message});
        }
    };

    const scheduleReconnect = async () => {
        const docId = controller.getSnapshot().entry.replica.docId;
        const access = await binding.verifyAccess?.(docId).catch(() => 'unknown' as const);
        if (disposed) return;
        if (access === 'revoked') {
            const text = 'Document access was revoked. Sync is disabled; this local copy is retained.';
            controller.update(entry => ({...entry, remote: {...entry.remote, kind: 'revoked', error: text}}));
            publishState({kind: 'revoked', message: text});
            return;
        }
        publishState({kind: 'offline'});
        timer = window.setTimeout(connect, retry);
        retry = Math.min(retry * 2, 30_000);
    };

    const connect = () => {
        if (disposed || !binding.enabled || !binding.identity || !binding.capabilities.read) {
            publishState({kind: 'disabled'});
            return;
        }
        if (socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING) return;
        publishState({kind: 'connecting'});
        const candidate = binding.createWebSocket({
            docId: controller.getSnapshot().entry.replica.docId,
            actor: binding.identity.actor,
        });
        socket = candidate;
        candidate.addEventListener('open', () => {
            if (disposed || socket !== candidate) return;
            retry = reconnectBaseMs;
            publishState(binding.capabilities.write ? {kind: 'connected'} : {kind: 'read-only'});
            const entry = controller.getSnapshot().entry;
            send(message('hello', {
                appId: entry.replica.appId,
                schemaVersion: entry.replica.schemaVersion,
                schemaFingerprint: entry.replica.schemaFingerprint,
                schemaFingerprintHash: entry.replica.schemaFingerprintHash,
            }));
            if (binding.capabilities.presence) {
                send(message('presenceHello', {
                    branchId: entry.replica.activeBranchId,
                    nickname: binding.identity?.displayName ?? 'Editor',
                    color: '#407e55',
                }));
            }
        });
        candidate.addEventListener('message', event => {
            if (!disposed && socket === candidate) void receive(String(event.data));
        });
        candidate.addEventListener('error', () => {
            if (!disposed && socket === candidate) publishState({kind: 'offline'});
        });
        candidate.addEventListener('close', event => {
            if (socket === candidate) socket = null;
            inFlight = null;
            if (disposed) return;
            if (event.code === 1008) {
                const text = event.reason || 'Document access was revoked. Sync is disabled.';
                controller.update(entry => ({...entry, remote: {...entry.remote, kind: 'revoked', error: text}}));
                publishState({kind: 'revoked', message: text});
                return;
            }
            void scheduleReconnect();
        });
    };

    const onOnline = () => {
        window.clearTimeout(timer);
        if (!socket) connect();
    };
    window.addEventListener('online', onOnline);
    timer = window.setTimeout(connect, 0);

    return {
        getSnapshot: () => state,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        requestSync() {
            if (socket?.readyState === WebSocket.OPEN) void flush();
            else connect();
        },
        dispose() {
            disposed = true;
            window.clearTimeout(timer);
            window.removeEventListener('online', onOnline);
            socket?.close(1000, 'Sync disposed');
            socket = null;
        },
    };
}

export type ReplicaLiveSync = ReturnType<typeof startReplicaLiveSync>;
