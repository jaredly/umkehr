import {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowLeft, Cloud, CloudOff, Eye} from 'lucide-react';
import {createSyncedContext} from '@umkehr/react-crdt';
import {useServerReplica} from '@umkehr/react-crdt-architecture-server';
import {controllerForDocument, recordFromEntry, type LocalDocumentRecord} from './replicaDocuments';
import {startNoteSync, type NoteSyncState} from './authenticatedNoteRemote';

export type EditableDocument = LocalDocumentRecord;

const [NoteProvider, useNoteEditor] = createSyncedContext<string>('type');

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
    const sync = useRef<ReturnType<typeof startNoteSync> | null>(null);
    const [controller, setController] = useState<Awaited<ReturnType<typeof controllerForDocument>> | null>(null);
    const [syncState, setSyncState] = useState<NoteSyncState>(
        document.remoteState === 'local-only' || document.remoteState === 'revoked' ? 'offline' : 'connecting',
    );
    const [error, setError] = useState<string | null>(document.error ?? null);

    useEffect(() => {
        let alive = true;
        let unsubscribe: (() => void) | undefined;
        void controllerForDocument(document).then(controller => {
            if (!alive) return;
            setController(controller);
            unsubscribe = controller.subscribe(() => {
                const snapshot = controller.getSnapshot();
                if (snapshot.durability === 'error' && snapshot.error) setError(snapshot.error);
            });
        });
        return () => {
            alive = false;
            unsubscribe?.();
            setController(null);
        };
    }, [document]);

    useEffect(() => {
        if (!userId || document.remoteState === 'local-only' || document.remoteState === 'revoked') return;
        const controller = startNoteSync({
            docId: document.docId,
            userId,
            displayName: displayName || 'Editor',
            onState(state, message) {
                setSyncState(state);
                if (message) setError(message);
                else if (state === 'connected') setError(null);
            },
        });
        sync.current = controller;
        return () => {
            sync.current = null;
            controller.dispose();
        };
    }, [displayName, document.docId, document.remoteState, userId]);

    if (!controller) return null;

    return <ConnectedNoteEditor
        controller={controller}
        sync={sync}
        syncState={syncState}
        error={error}
        onBack={onBack}
    />;
}

function ConnectedNoteEditor({
    controller,
    sync,
    syncState,
    error,
    onBack,
}: {
    controller: Awaited<ReturnType<typeof controllerForDocument>>;
    sync: React.RefObject<ReturnType<typeof startNoteSync> | null>;
    syncState: NoteSyncState;
    error: string | null;
    onBack(): void;
}) {
    const live = useMemo(() => ({requestSync: () => sync.current?.requestSync()}), [sync]);
    const {transport, snapshot} = useServerReplica(controller, {live});
    const current = recordFromEntry(snapshot.entry);
    const writable = current.remoteState === 'revoked' || current.remoteState === 'local-only' ||
        current.accessLevel === 'write' || current.accessLevel === 'admin';
    const status = current.remoteState === 'revoked' ? 'Sync disabled' :
        snapshot.durability === 'saving' ? 'Saving locally' : !writable ? 'Read only' :
        current.remoteState === 'local-only' ? 'Saved locally' : current.pendingUpdates.length ?
            (syncState === 'connected' ? 'Pending sync' : 'Backend unavailable') :
        syncState === 'connected' ? 'Synced' : 'Backend unavailable';

    return (
        <NoteProvider initial={current.history} transport={transport}>
            <NoteEditorSurface
                current={current}
                writable={writable}
                syncState={syncState}
                status={status}
                error={error}
                onBack={onBack}
            />
        </NoteProvider>
    );
}

function NoteEditorSurface({
    current,
    writable,
    syncState,
    status,
    error,
    onBack,
}: {
    current: LocalDocumentRecord;
    writable: boolean;
    syncState: NoteSyncState;
    status: string;
    error: string | null;
    onBack(): void;
}) {
    const editor = useNoteEditor();
    const history = editor.useLocalHistory();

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
                    <h1 id="editor-title">{current.title}</h1>
                    <span>
                        {syncState === 'connected' && !current.pendingUpdates.length ? <Cloud aria-hidden="true" /> : <CloudOff aria-hidden="true" />}
                        {status}
                    </span>
                </div>
                {!writable ? (
                    <span className="readOnlyLabel">
                        <Eye aria-hidden="true" /> Read only
                    </span>
                ) : null}
            </header>
            {error ? (
                <p className="notice error" role="alert">
                    {error}
                </p>
            ) : null}
            <textarea
                className="noteEditor"
                aria-label="Document text"
                value={history.doc.state}
                onChange={(event) => editor.dispatch({op: 'replace', path: [], value: event.target.value})}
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
