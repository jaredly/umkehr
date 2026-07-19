import {useEffect, useRef, useState} from 'react';
import {ArrowLeft, Cloud, CloudOff, Eye, Save} from 'lucide-react';
import {saveLocalText, type LocalDocumentRecord} from './localDocuments';
import {startNoteSync, type NoteSyncState} from './noteSync';

export type EditableDocument = LocalDocumentRecord;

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
    const writable = document.remoteState === 'revoked' || document.remoteState === 'local-only' ||
        document.accessLevel === 'write' || document.accessLevel === 'admin';
    const sync = useRef<ReturnType<typeof startNoteSync> | null>(null);
    const dirty = useRef(false);
    const [current, setCurrent] = useState(document);
    const [text, setText] = useState(document.history.doc.state);
    const [savedLocally, setSavedLocally] = useState(true);
    const [syncState, setSyncState] = useState<NoteSyncState>(
        document.remoteState === 'local-only' || document.remoteState === 'revoked' ? 'offline' : 'connecting',
    );
    const [error, setError] = useState<string | null>(document.error ?? null);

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
            onDocument(next) {
                setCurrent(next);
                if (!dirty.current) setText(next.history.doc.state);
            },
        });
        sync.current = controller;
        return () => {
            sync.current = null;
            controller.dispose();
        };
    }, [displayName, document.docId, document.remoteState, userId]);

    function updateText(next: string) {
        dirty.current = true;
        setText(next);
        setSavedLocally(false);
    }

    async function save() {
        if (!writable) return;
        const next = await saveLocalText(document.docId, text);
        setCurrent(next);
        dirty.current = false;
        setSavedLocally(true);
        sync.current?.requestSync();
    }

    const status = current.remoteState === 'revoked' ? 'Sync disabled' :
        !savedLocally ? 'Unsaved' : current.pendingUpdates.length ? 'Saved locally - pending sync' :
        current.remoteState === 'local-only' ? 'Saved locally' : syncState === 'connected' ? 'Synced' : 'Backend unavailable';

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
                        {syncState === 'connected' && !current.pendingUpdates.length ? <Cloud aria-hidden="true" /> : <CloudOff aria-hidden="true" />}
                        {status}
                    </span>
                </div>
                {writable ? (
                    <button
                        className="primaryButton"
                        type="button"
                        disabled={savedLocally}
                        onClick={() => void save()}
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
