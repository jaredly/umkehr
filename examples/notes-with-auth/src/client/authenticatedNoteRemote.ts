import {
    hasValidMessageEnvelope,
    pollReplica,
    startInactiveReplicaPolling,
    startReplicaLiveSync,
    type PersistedReplicaEntry,
    type ReplicaPollResponse,
    type ServerClientMessage,
} from '@umkehr/crdt-server-sync';
import {
    controllerForDocument,
    createRemoteCache,
    listLocalDocuments,
    loadLocalDocument,
    recordFromEntry,
    type AccessLevel,
    type LocalDocumentRecord,
} from './replicaDocuments';

export type NoteSyncState = 'connecting' | 'connected' | 'offline' | 'revoked' | 'error';

export type RemoteDocumentSummary = {
    docId: string;
    title: string;
    public: boolean;
    accessLevel: AccessLevel;
};

export function startNoteSync({
    docId,
    userId,
    displayName,
    onState,
    onDocument,
}: {
    docId: string;
    userId: string;
    displayName: string;
    onState?(state: NoteSyncState, message?: string): void;
    onDocument?(document: LocalDocumentRecord): void;
}) {
    let disposed = false;
    let live: ReturnType<typeof startReplicaLiveSync<string, NoteMetadataView>> | null = null;
    let unsubscribeController: (() => void) | undefined;
    let unsubscribeLive: (() => void) | undefined;

    const ready = (async () => {
        const record = await requiredDocument(docId);
        const controller = await controllerForDocument(record);
        if (disposed) return;
        unsubscribeController = controller.subscribe(() => onDocument?.(recordFromEntry(controller.getSnapshot().entry)));
        live = startReplicaLiveSync({
            controller,
            binding: {
                enabled: record.remoteState !== 'local-only' && record.remoteState !== 'revoked',
                identity: {userId, displayName, actor: record.actorId},
                capabilities: capabilitiesFor(record.accessLevel),
                createWebSocket({docId, actor}) {
                    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
                    return new WebSocket(`${protocol}//${window.location.host}/sync?docId=${encodeURIComponent(docId)}&actor=${encodeURIComponent(actor)}`);
                },
                parseMessage(input, entry) {
                    return parseNoteServerMessage(input, entry.replica.docId);
                },
                markSynchronized(entry) {
                    return {
                        ...entry,
                        remote: {
                            ...entry.remote,
                            kind: 'remote',
                            capabilities: capabilitiesFor(entry.metadata.accessLevel),
                            lastAuthorizedAt: new Date().toISOString(),
                            error: undefined,
                        },
                        metadata: {...entry.metadata, downloaded: true},
                    };
                },
                async verifyAccess(docId) {
                    try {
                        const response = await fetch('/api/documents', {credentials: 'same-origin'});
                        if (!response.ok) return 'unknown';
                        const body = await response.json() as {documents?: Array<{docId?: string}>};
                        return Array.isArray(body.documents) && body.documents.some(document => document.docId === docId)
                            ? 'available' : 'revoked';
                    } catch {
                        return 'unknown';
                    }
                },
            },
        });
        const publishLiveState = () => {
            const state = live?.getSnapshot();
            if (!state) return;
            if (state.kind === 'connected' || state.kind === 'read-only') onState?.('connected');
            else if (state.kind === 'connecting') onState?.('connecting');
            else if (state.kind === 'revoked') onState?.('revoked', state.message);
            else if (state.kind === 'error') onState?.('error', state.message);
            else onState?.('offline');
        };
        unsubscribeLive = live.subscribe(publishLiveState);
        publishLiveState();
    })().catch(error => onState?.('error', error instanceof Error ? error.message : String(error)));

    return {
        requestSync() {
            void ready.then(() => live?.requestSync());
        },
        dispose() {
            disposed = true;
            unsubscribeController?.();
            unsubscribeLive?.();
            live?.dispose();
            live = null;
        },
    };
}

export function startNotePolling({
    userId,
    activeDocumentId,
    intervalMs,
}: {
    userId: string;
    activeDocumentId(): string | undefined;
    intervalMs?: number;
}) {
    return startInactiveReplicaPolling({
        intervalMs,
        async poll() {
            const documents = await listLocalDocuments({kind: 'account', userId});
            const inactive = documents.filter(document =>
                document.docId !== activeDocumentId() && document.downloaded &&
                document.remoteState !== 'local-only' && document.remoteState !== 'provisioning' &&
                document.remoteState !== 'revoked',
            );
            await runWithConcurrency(inactive, 3, async document => {
                const controller = await controllerForDocument(document);
                const response = await pollReplica(controller, {
                    actor: controller.getSnapshot().entry.localIdentity.actor,
                    async poll(request) {
                        const result = await fetch('/api/documents/poll', {
                            method: 'POST',
                            credentials: 'same-origin',
                            headers: {'content-type': 'application/json'},
                            body: JSON.stringify(request),
                        });
                        if (!result.ok) throw new Error(`Document poll failed (${result.status}).`);
                        const parsed = parsePollResponse(await result.json(), request.docId);
                        if (!parsed) throw new Error('Document poll returned an invalid response.');
                        return parsed;
                    },
                });
                if (response.kind === 'success') {
                    controller.update(entry => ({
                        ...entry,
                        remote: {...entry.remote, kind: 'remote', lastAuthorizedAt: new Date().toISOString(), error: undefined},
                    }));
                } else if (response.kind === 'revoked') {
                    controller.update(entry => ({
                        ...entry,
                        remote: {...entry.remote, kind: 'revoked', error: response.message},
                    }));
                } else {
                    controller.update(entry => ({
                        ...entry,
                        remote: {...entry.remote, error: response.message},
                    }));
                }
                await controller.whenDurable();
            });
        },
    });
}

export async function downloadRemoteDocument(summary: RemoteDocumentSummary, userId: string, displayName: string) {
    const record = await createRemoteCache({...summary, userId});
    if (record.downloaded) return record;
    return new Promise<LocalDocumentRecord>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
            controller.dispose();
            reject(new Error('Timed out downloading the document.'));
        }, 15_000);
        const controller = startNoteSync({
            docId: summary.docId,
            userId,
            displayName,
            onState(state, message) {
                if (state === 'revoked' || state === 'error') {
                    window.clearTimeout(timeout);
                    controller.dispose();
                    reject(new Error(message || 'Unable to download the document.'));
                }
            },
            onDocument(document) {
                if (!document.downloaded) return;
                window.clearTimeout(timeout);
                controller.dispose();
                resolve(document);
            },
        });
    });
}

type NoteMetadataView = {
    scope: {kind: 'anonymous'} | {kind: 'account'; userId: string};
    accessLevel: AccessLevel;
    public: boolean;
    downloaded: boolean;
};

function parseNoteServerMessage(input: unknown, docId: string): ServerClientMessage | null {
    let parsed: unknown = input;
    if (typeof input === 'string') {
        try {
            parsed = JSON.parse(input);
        } catch {
            return null;
        }
    }
    if (!isRecord(parsed) || !hasValidMessageEnvelope(parsed)) return null;
    const message = parsed as Record<string, unknown> & {kind: string; version: 4};
    if ('docId' in message && message.docId !== docId) return null;
    if (message.kind === 'branchEvents') {
        if (typeof message.branchId !== 'string' || !Array.isArray(message.events) || !message.events.every(isUpdateEvent)) return null;
    }
    if ((message.kind === 'hello' || message.kind === 'branchSnapshot') && !Array.isArray(message.branches)) return null;
    if (message.kind === 'ack' && message.hlcTimestamp !== undefined && typeof message.hlcTimestamp !== 'string') return null;
    if (message.kind === 'error' && typeof message.message !== 'string') return null;
    return message as unknown as ServerClientMessage;
}

function parsePollResponse(input: unknown, docId: string): ReplicaPollResponse | null {
    if (!isRecord(input) || input.version !== 1 || input.docId !== docId ||
        !['success', 'forbidden', 'revoked', 'schema-mismatch'].includes(String(input.kind))) return null;
    if (input.kind === 'success') {
        if (!Array.isArray(input.branches) || !isRecord(input.events) || !Array.isArray(input.acknowledgements)) return null;
    } else if (typeof input.message !== 'string') return null;
    return input as ReplicaPollResponse;
}

function isUpdateEvent(input: unknown) {
    return isRecord(input) && input.kind === 'update' && typeof input.branchId === 'string' &&
        typeof input.eventIndex === 'number' && typeof input.origin === 'string' &&
        typeof input.hlcTimestamp === 'string' && isRecord(input.update);
}

function capabilitiesFor(accessLevel: AccessLevel) {
    return {
        read: true,
        write: accessLevel !== 'read',
        presence: accessLevel !== 'read',
        admin: accessLevel === 'admin',
    };
}

async function requiredDocument(docId: string) {
    const record = await loadLocalDocument(docId);
    if (!record) throw new Error('Local document is unavailable.');
    return record;
}

function isRecord(value: unknown): value is Record<string, any> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function runWithConcurrency<T>(items: T[], concurrency: number, operation: (item: T) => Promise<void>) {
    const queue = [...items];
    await Promise.all(Array.from({length: Math.min(concurrency, queue.length)}, async () => {
        while (queue.length) {
            const item = queue.shift();
            if (item !== undefined) await operation(item).catch(() => {});
        }
    }));
}
