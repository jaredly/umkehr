import {latestCrdtUpdateTimestamp, type CrdtUpdate} from '@umkehr/crdt';
import {
    authenticatedNotesApp,
    authenticatedNotesSchemaFingerprint,
    authenticatedNotesSchemaFingerprintHash,
} from '../app/authenticatedNotes';
import {
    acknowledgeUpdate,
    createRemoteCache,
    loadLocalDocument,
    mergeServerEvents,
    saveLocalDocument,
    updateLocalDocument,
    type AccessLevel,
    type LocalDocumentRecord,
    type LocalServerEvent,
} from './localDocuments';

const VERSION = 4;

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
    let socket: WebSocket | null = null;
    let timer: number | undefined;
    let retry = 1_000;
    let inFlight: string | null = null;

    const connect = async () => {
        if (disposed) return;
        const record = await loadLocalDocument(docId);
        if (disposed || !record || record.remoteState === 'local-only' || record.remoteState === 'revoked') return;
        onState?.('connecting');
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = `${protocol}//${window.location.host}/sync?docId=${encodeURIComponent(docId)}&actor=${encodeURIComponent(record.actorId)}`;
        const ws = new WebSocket(url);
        socket = ws;
        ws.addEventListener('open', () => {
            if (disposed || socket !== ws) return;
            retry = 1_000;
            onState?.('connected');
            ws.send(JSON.stringify(message(record, userId, 'hello', {
                appId: authenticatedNotesApp.id,
                schemaVersion: authenticatedNotesApp.schemaVersion,
                schemaFingerprint: authenticatedNotesSchemaFingerprint,
                schemaFingerprintHash: authenticatedNotesSchemaFingerprintHash,
            })));
        });
        ws.addEventListener('message', event => void receive(ws, record.actorId, String(event.data)));
        ws.addEventListener('close', event => {
            if (socket === ws) socket = null;
            inFlight = null;
            if (disposed) return;
            if (event.code === 1008) {
                onState?.('revoked', event.reason || 'Document access was revoked.');
                void updateLocalDocument(docId, current => ({
                    ...current,
                    remoteState: 'revoked',
                    error: event.reason || 'Document access was revoked. Sync is disabled.',
                })).then(document => onDocument?.(document));
                return;
            }
            void handleRetryableClose();
        });
        ws.addEventListener('error', () => onState?.('offline'));
    };

    const handleRetryableClose = async () => {
        try {
            const response = await fetch('/api/documents', {credentials: 'same-origin'});
            if (response.ok) {
                const body = await response.json() as {documents?: Array<{docId?: string}>};
                if (Array.isArray(body.documents) && !body.documents.some(document => document.docId === docId)) {
                    const document = await updateLocalDocument(docId, current => ({
                        ...current,
                        remoteState: 'revoked',
                        error: 'Document access was revoked. Sync is disabled; this local copy is retained.',
                    }));
                    onDocument?.(document);
                    onState?.('revoked', document.error);
                    return;
                }
            }
        } catch {
            // The backend is unavailable; normal reconnect backoff applies.
        }
        if (disposed) return;
        onState?.('offline');
        timer = window.setTimeout(() => void connect(), retry);
        retry = Math.min(retry * 2, 30_000);
    };

    const receive = async (ws: WebSocket, actorId: string, raw: string) => {
        if (disposed || socket !== ws) return;
        let payload: Record<string, unknown>;
        try {
            payload = JSON.parse(raw) as Record<string, unknown>;
        } catch {
            onState?.('error', 'Server returned an invalid sync message.');
            return;
        }
        if (payload.kind === 'hello') {
            const current = await loadLocalDocument(docId);
            if (!current) return;
            ws.send(JSON.stringify(message(current, userId, 'branchSubscribe', {
                appId: authenticatedNotesApp.id,
                branchId: 'main',
                lastSeenEventIndex: current.lastSeenEventIndex,
            })));
            if (current.accessLevel !== 'read') {
                ws.send(JSON.stringify(message(current, userId, 'presenceHello', {
                    branchId: 'main', nickname: displayName || 'Editor', color: '#407e55',
                })));
            }
        } else if (payload.kind === 'branchEvents' && Array.isArray(payload.events)) {
            const events = payload.events.filter(isUpdateEvent);
            let current = await mergeServerEvents(docId, events);
            current = {...current, downloaded: true, remoteState: 'synced', lastAuthorizedAt: new Date().toISOString(), error: undefined};
            await saveLocalDocument(current);
            onDocument?.(current);
            await flush(ws, actorId);
        } else if (payload.kind === 'ack' && typeof payload.hlcTimestamp === 'string' && typeof payload.eventIndex === 'number') {
            inFlight = null;
            const current = await acknowledgeUpdate(docId, payload.hlcTimestamp, payload.eventIndex);
            onDocument?.(current);
            await flush(ws, actorId);
        } else if (payload.kind === 'error') {
            inFlight = null;
            const text = typeof payload.message === 'string' ? payload.message : 'Sync failed.';
            onState?.('error', text);
            await updateLocalDocument(docId, current => ({...current, remoteState: 'sync-error', error: text}));
        }
    };

    const flush = async (ws: WebSocket, actorId: string) => {
        if (disposed || socket !== ws || ws.readyState !== WebSocket.OPEN || inFlight) return;
        const current = await loadLocalDocument(docId);
        const update = current?.pendingUpdates[0];
        if (!current || !update || current.accessLevel === 'read') return;
        const timestamp = latestCrdtUpdateTimestamp(update);
        if (!timestamp) return;
        inFlight = timestamp;
        ws.send(JSON.stringify(message(current, userId, 'clientUpdate', {
            appId: authenticatedNotesApp.id,
            branchId: 'main',
            schemaVersion: authenticatedNotesApp.schemaVersion,
            schemaFingerprint: authenticatedNotesSchemaFingerprint,
            schemaFingerprintHash: authenticatedNotesSchemaFingerprintHash,
            hlcTimestamp: timestamp,
            update,
        }, actorId)));
    };

    const onOnline = () => {
        window.clearTimeout(timer);
        if (!socket) void connect();
    };
    window.addEventListener('online', onOnline);
    void connect();
    return {
        requestSync() {
            if (socket?.readyState === WebSocket.OPEN) void flush(socket, socketUrlActor(socket.url));
            else void connect();
        },
        dispose() {
            disposed = true;
            window.clearTimeout(timer);
            window.removeEventListener('online', onOnline);
            socket?.close();
            socket = null;
        },
    };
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

function message(
    document: LocalDocumentRecord,
    userId: string,
    kind: string,
    fields: Record<string, unknown>,
    actor = document.actorId,
) {
    return {kind, version: VERSION, actor, userId, docId: document.docId, ...fields};
}

function isUpdateEvent(input: unknown): input is LocalServerEvent {
    if (!input || typeof input !== 'object') return false;
    const event = input as Record<string, unknown>;
    return event.kind === 'update' && event.branchId === 'main' &&
        typeof event.eventIndex === 'number' && typeof event.origin === 'string' &&
        typeof event.hlcTimestamp === 'string' && Boolean(event.update) && typeof event.update === 'object';
}

function socketUrlActor(url: string) {
    return new URL(url).searchParams.get('actor') ?? '';
}
