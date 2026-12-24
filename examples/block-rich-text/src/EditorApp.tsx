import {useEffect, useRef} from 'react';

import {formatKeystroke} from './editorAppUtils';
import {KeyPerfMonitor} from './KeyPerfMonitor';
import {
    createEditorStore,
    documentFixtures,
    EditorStoreContext,
    useEditorStore,
    type EditorStore,
} from './editorStore';
import {StoreBlockRichTextEditor} from './StoreBlockRichTextEditor';

export function EditorApp() {
    const storeRef = useRef<EditorStore | null>(null);
    if (!storeRef.current) storeRef.current = createEditorStore();

    useEffect(
        () => () => {
            storeRef.current?.getState().dispose();
        },
        [],
    );

    return (
        <EditorStoreContext.Provider value={storeRef.current}>
            <EditorAppContent />
        </EditorStoreContext.Provider>
    );
}

function EditorAppContent() {
    return (
        <main className="appShell">
            <KeyPerfMonitorContainer />
            <header className="topBar">
                <h1>Block Rich Text CRDT</h1>
                <p>Two local replicas exchange block rich-text operations.</p>
            </header>
            <HistoryControls />
            <KeystrokeLog />
            <section className="editorGrid" aria-label="Synced block editors">
                <StoreBlockRichTextEditor editorId="left" />
                <StoreBlockRichTextEditor editorId="right" />
            </section>
        </main>
    );
}

function KeyPerfMonitorContainer() {
    const samples = useEditorStore((state) => state.keyPerfSamples);
    const rainbowLamportIds = useEditorStore((state) => state.rainbowLamportIds);
    const setRainbowLamportIds = useEditorStore((state) => state.setRainbowLamportIds);

    return (
        <KeyPerfMonitor
            samples={samples}
            rainbowLamportIds={rainbowLamportIds}
            onRainbowLamportIdsChange={setRainbowLamportIds}
        />
    );
}

function HistoryControls() {
    const importInputRef = useRef<HTMLInputElement>(null);
    const cursor = useEditorStore((state) => state.history.cursor);
    const actionCount = useEditorStore((state) => state.history.actions.length);
    const historyStatus = useEditorStore((state) => state.historyStatus);
    const updateCursor = useEditorStore((state) => state.updateCursor);
    const exportHistory = useEditorStore((state) => state.exportHistory);
    const importHistoryFile = useEditorStore((state) => state.importHistoryFile);
    const resetHistory = useEditorStore((state) => state.resetHistory);
    const replaceDocumentFromFixture = useEditorStore(
        (state) => state.replaceDocumentFromFixture,
    );

    return (
        <section className="historyControls" aria-label="History controls">
            <input
                type="range"
                min={0}
                max={actionCount}
                value={cursor}
                aria-label="History position"
                onChange={(event) => updateCursor(Number(event.currentTarget.value))}
            />
            <span className="historyCount">
                {cursor} / {actionCount}
            </span>
            <button type="button" onClick={exportHistory}>
                Export
            </button>
            <button type="button" onClick={() => importInputRef.current?.click()}>
                Import
            </button>
            <button type="button" onClick={resetHistory}>
                Reset
            </button>
            <select
                aria-label="Replace document from fixture"
                value=""
                onChange={(event) => {
                    const fixtureId = event.currentTarget.value;
                    event.currentTarget.value = '';
                    if (fixtureId) void replaceDocumentFromFixture(fixtureId);
                }}
            >
                <option value="">Replace document...</option>
                {documentFixtures.map((fixture) => (
                    <option key={fixture.id} value={fixture.id}>
                        {fixture.label}
                    </option>
                ))}
            </select>
            <input
                ref={importInputRef}
                className="historyImportInput"
                type="file"
                accept="application/json,.json"
                aria-label="Import history file"
                onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (file) void importHistoryFile(file);
                }}
            />
            {historyStatus ? <span className="historyStatus">{historyStatus}</span> : null}
        </section>
    );
}

function KeystrokeLog() {
    const keystrokes = useEditorStore((state) => state.history.keystrokes);

    return (
        <details className="keystrokeLog">
            <summary>Keystrokes ({keystrokes.length})</summary>
            {keystrokes.length ? (
                <ol>
                    {keystrokes.slice(-120).map((keystroke) => (
                        <li key={keystroke.sequence}>
                            <span>#{keystroke.sequence}</span>
                            <span>{keystroke.editorId === 'left' ? 'Editor A' : 'Editor B'}</span>
                            <span>{formatKeystroke(keystroke)}</span>
                            <span>at {keystroke.actionIndex}</span>
                        </li>
                    ))}
                </ol>
            ) : (
                <p>No keystrokes recorded.</p>
            )}
        </details>
    );
}
