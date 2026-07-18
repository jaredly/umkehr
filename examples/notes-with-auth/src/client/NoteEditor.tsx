import {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowLeft, Cloud, CloudOff, Eye, Save} from 'lucide-react';
import {
    authenticatedNotesApp,
    authenticatedNotesSchemaFingerprint,
    authenticatedNotesSchemaFingerprintHash,
} from '../app/authenticatedNotes';

type AccessLevel = 'read' | 'write' | 'admin';

export type EditableDocument = {
    docId: string;
    title: string;
    accessLevel: AccessLevel;
    public: boolean;
};

type ServerEvent = {
    kind: 'update';
    eventIndex: number;
    update: {op: string; value?: unknown};
};

const VERSION = 4;
const APP_ID = authenticatedNotesApp.id;
const SCHEMA = authenticatedNotesSchemaFingerprint;
const SCHEMA_HASH = authenticatedNotesSchemaFingerprintHash;

export function NoteEditor({
    document,
    userId,
    displayName,
    onBack,
}: {
    document: EditableDocument;
    userId?: string;
    displayName?: string;
    onBack(): void;
}) {
    const writable = document.accessLevel === 'write' || document.accessLevel === 'admin';
    const clientId = useMemo(() => crypto.randomUUID(), []);
    const claimedUserId = userId ?? 'public';
    const actor = `${claimedUserId}:${clientId}`;
    const socket = useRef<WebSocket | null>(null);
    const nextClock = useRef(0);
    const dirty = useRef(false);
    const [text, setText] = useState('');
    const [connected, setConnected] = useState(false);
    const [saved, setSaved] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let disposed = false;
        let terminal = false;
        let retryTimer: number | undefined;
        let retryAttempt = 0;

        dirty.current = false;
        setText('');
        setConnected(false);
        setSaved(true);
        setError(null);
        scheduleConnect();
        window.addEventListener('online', reconnectOnline);

        return () => {
            disposed = true;
            window.removeEventListener('online', reconnectOnline);
            window.clearTimeout(retryTimer);
            const ws = socket.current;
            socket.current = null;
            if (!ws) return;
            ws.onmessage = null;
            ws.onerror = null;
            ws.onclose = null;
            if (ws.readyState === WebSocket.CONNECTING) {
                ws.onopen = () => ws.close(1000, 'Editor closed');
            } else {
                ws.onopen = null;
                if (ws.readyState === WebSocket.OPEN) ws.close(1000, 'Editor closed');
            }
        };

        function scheduleConnect(delay = 0) {
            window.clearTimeout(retryTimer);
            if (disposed || terminal || socket.current || !navigator.onLine) return;
            retryTimer = window.setTimeout(() => {
                retryTimer = undefined;
                connect();
            }, delay);
        }

        function connect() {
            if (disposed || terminal || socket.current || !navigator.onLine) return;
            const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
            const ws = new WebSocket(
                `${protocol}//${window.location.host}/sync?docId=${encodeURIComponent(document.docId)}`,
            );
            socket.current = ws;
            ws.onopen = () => {
                if (!isCurrent(ws)) return;
                retryAttempt = 0;
                setConnected(true);
                setError(null);
                ws.send(
                    JSON.stringify(
                        baseMessage('hello', {
                            appId: APP_ID,
                            schemaVersion: authenticatedNotesApp.schemaVersion,
                            schemaFingerprint: SCHEMA,
                            schemaFingerprintHash: SCHEMA_HASH,
                        }),
                    ),
                );
            };
            ws.onmessage = (event) => {
                if (!isCurrent(ws)) return;
                const message = JSON.parse(String(event.data)) as Record<string, unknown>;
                if (message.kind === 'hello') {
                    ws.send(
                        JSON.stringify(
                            baseMessage('branchSubscribe', {
                                appId: APP_ID,
                                branchId: 'main',
                                lastSeenEventIndex: 0,
                            }),
                        ),
                    );
                    if (writable && userId) {
                        ws.send(
                            JSON.stringify(
                                baseMessage('presenceHello', {
                                    branchId: 'main',
                                    nickname: displayName || 'Editor',
                                    color: '#407e55',
                                }),
                            ),
                        );
                    }
                }
                if (message.kind === 'branchEvents' && Array.isArray(message.events)) {
                    const updates = (message.events as ServerEvent[])
                        .filter((item) => item.kind === 'update' && item.update?.op === 'set')
                        .sort((left, right) => left.eventIndex - right.eventIndex);
                    const latest = updates.at(-1)?.update.value;
                    if (!dirty.current && typeof latest === 'string') setText(latest);
                }
                if (message.kind === 'ack') {
                    dirty.current = false;
                    setSaved(true);
                }
                if (message.kind === 'error') setError(String(message.message || 'Sync failed.'));
            };
            ws.onerror = () => {
                if (!isCurrent(ws)) return;
                setConnected(false);
                setError('Unable to connect to document sync.');
            };
            ws.onclose = (event) => {
                if (!isCurrent(ws)) return;
                socket.current = null;
                setConnected(false);
                if (event.code === 1008) {
                    terminal = true;
                    setError(event.reason || 'Document access was revoked.');
                    return;
                }
                setError('Unable to connect to document sync.');
                if (navigator.onLine) scheduleConnect(retryDelay(retryAttempt++));
            };
        }

        function reconnectOnline() {
            if (disposed || terminal || socket.current) return;
            scheduleConnect();
        }

        function isCurrent(ws: WebSocket) {
            return !disposed && socket.current === ws;
        }

        function baseMessage(kind: string, fields: Record<string, unknown>) {
            return {
                kind,
                version: VERSION,
                actor,
                userId: claimedUserId,
                docId: document.docId,
                ...fields,
            };
        }
    }, [actor, claimedUserId, displayName, document.docId, userId, writable]);

    function updateText(next: string) {
        setText(next);
        dirty.current = true;
        setSaved(false);
    }

    function save() {
        if (!writable || socket.current?.readyState !== WebSocket.OPEN) return;
        const timestamp = hlcTimestamp(actor, nextClock.current++);
        socket.current.send(
            JSON.stringify({
                kind: 'clientUpdate',
                version: VERSION,
                actor,
                userId: claimedUserId,
                docId: document.docId,
                appId: APP_ID,
                branchId: 'main',
                schemaVersion: authenticatedNotesApp.schemaVersion,
                schemaFingerprint: SCHEMA,
                schemaFingerprintHash: SCHEMA_HASH,
                hlcTimestamp: timestamp,
                update: {op: 'set', path: [], value: text, ts: timestamp},
            }),
        );
    }

    return (
        <section className="editorPage" aria-labelledby="editor-title">
            <header className="editorToolbar">
                <button
                    className="iconButton"
                    type="button"
                    title="Back to documents"
                    onClick={onBack}
                >
                    <ArrowLeft aria-hidden="true" />
                </button>
                <div className="editorTitle">
                    <h1 id="editor-title">{document.title}</h1>
                    <span>
                        {connected ? <Cloud aria-hidden="true" /> : <CloudOff aria-hidden="true" />}
                        {connected ? (saved ? 'Saved' : 'Unsaved') : 'Offline'}
                    </span>
                </div>
                {writable ? (
                    <button
                        className="primaryButton"
                        type="button"
                        disabled={!connected || saved}
                        onClick={save}
                    >
                        <Save aria-hidden="true" /> Save
                    </button>
                ) : (
                    <span className="readOnlyLabel">
                        <Eye aria-hidden="true" /> Read only
                    </span>
                )}
            </header>
            {error ? (
                <p className="notice error" role="alert">
                    {error}
                </p>
            ) : null}
            <textarea
                className="noteEditor"
                aria-label="Document text"
                value={text}
                onChange={(event) => updateText(event.target.value)}
                readOnly={!writable}
                placeholder={writable ? 'Start writing…' : 'This document is empty.'}
            />
        </section>
    );
}

export function PublicNoteViewer({
    snapshot,
    refreshDelayed,
    onBack,
}: {
    snapshot: {title: string; branchName: string; text: string; generatedAt: string};
    refreshDelayed: boolean;
    onBack(): void;
}) {
    const generatedAt = new Date(snapshot.generatedAt);
    const updatedLabel = Number.isNaN(generatedAt.getTime())
        ? 'Snapshot loaded'
        : `Updated ${generatedAt.toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})}`;
    return (
        <section className="editorPage" aria-labelledby="editor-title">
            <header className="editorToolbar">
                <button className="iconButton" type="button" title="Back to sign in" onClick={onBack}>
                    <ArrowLeft aria-hidden="true" />
                </button>
                <div className="editorTitle">
                    <h1 id="editor-title">{snapshot.title}</h1>
                    <span><Eye aria-hidden="true" /> {snapshot.branchName} - {refreshDelayed ? 'Refresh delayed' : updatedLabel}</span>
                </div>
                <span className="readOnlyLabel"><Eye aria-hidden="true" /> Read only</span>
            </header>
            <textarea className="noteEditor" aria-label="Document text" value={snapshot.text} readOnly />
        </section>
    );
}

function hlcTimestamp(actor: string, sequence: number) {
    const time = String(Date.now()).padStart(15, '0');
    const count = sequence.toString(36).padStart(5, '0');
    return `${time}:${count}:${actor}`;
}

function retryDelay(attempt: number) {
    const base = Math.min(30_000, 500 * 2 ** Math.min(attempt, 16));
    return base + Math.floor(Math.random() * 250);
}
