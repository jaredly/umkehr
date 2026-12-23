import {useCallback, useEffect, useMemo, useState} from 'react';
import {blankHistory} from '@umkehr/core';
import {
    withDisabledEphemeral,
    type AppShellControls,
    type HistoryEditorContext,
    type HistoryRuntime,
    type RenderAppShellHeader,
} from '@umkehr/react-crdt-app';
import {createInitialHistory, initialArtifactsForApp, prepareDocumentInitParamsForApp} from '@umkehr/crdt-app';
import {AppDefinition} from '@umkehr/react-crdt-app';
import {
    assertArchiveForApp,
    DocumentManagerModal,
    filterUnrealizedSeeds,
    localDocumentModalItems,
    validateHistoryForApp,
    type DocumentArchive,
    type DocumentModalItem,
    type LocalDocumentSummary,
    type AppSeedService,
    type SeedModalItem,
} from '@umkehr/react-crdt-document';
import {schemaFingerprint, schemaFingerprintHash} from '@umkehr/crdt-app';
import {
    readActiveDocIdFromSearch,
    readOptionalActiveDocIdFromSearch,
    urlWithActiveDocId,
} from '@umkehr/react-crdt-app';
import {HistoryView} from './HistoryView.js';
import {
    loadSerializedArtifacts,
    serializedArtifactsForStore,
} from '@umkehr/crdt-app';
import {
    listSoloDocumentSummaries,
    loadSoloDocument,
    saveSoloDocument,
    deleteSoloDocument,
    type PersistedSoloDocument,
} from './persistence.js';

export function SoloApp<TState, TAnnotations = never, EphemeralData = never>({
    app,
    runtime,
    topBar,
    seeds,
}: {
    app: AppDefinition<TState, EphemeralData>;
    runtime: HistoryRuntime<TState, TAnnotations>;
    topBar: RenderAppShellHeader;
    seeds?: AppSeedService;
}) {
    const defaultDocId = `${app.id}-solo`;
    const requiresDocumentInit = app.documentInit?.required === true;
    const [hasExplicitDoc, setHasExplicitDoc] = useState(
        () => readOptionalActiveDocIdFromSearch(window.location.search) !== undefined,
    );
    const [activeDocId, setActiveDocId] = useState(() =>
        readActiveDocIdFromSearch(window.location.search, defaultDocId),
    );
    const fingerprint = useMemo(() => schemaFingerprint(app), [app]);
    const fingerprintHash = useMemo(() => schemaFingerprintHash(app), [app]);
    const [documents, setDocuments] = useState<LocalDocumentSummary[]>([]);
    const [needsDocument, setNeedsDocument] = useState(() => requiresDocumentInit && !hasExplicitDoc);
    const [historySnapshot, setHistorySnapshot] = useState(() =>
        createInitialHistory<TState, TAnnotations>(app),
    );
    const {Provider} = runtime;
    const activeTitle =
        documents.find((document) => document.docId === activeDocId)?.title ?? activeDocId;

    const refreshDocuments = useCallback(() => {
        void listSoloDocumentSummaries().then(setDocuments);
    }, []);

    useEffect(() => {
        let alive = true;
        if (requiresDocumentInit && !hasExplicitDoc) {
            setNeedsDocument(true);
            refreshDocuments();
            return () => {
                alive = false;
            };
        }
        loadOrCreateSoloDocument<TState, TAnnotations>(
            app,
            activeDocId,
            fingerprintHash,
            !requiresDocumentInit,
            seeds,
        ).then(
            (document) => {
                if (!alive) return;
                if (!document) {
                    setNeedsDocument(true);
                    refreshDocuments();
                    return;
                }
                loadSerializedArtifacts(app.artifacts, document.artifacts);
                setNeedsDocument(false);
                setHistorySnapshot(document.history as any);
                refreshDocuments();
            },
        );
        return () => {
            alive = false;
        };
    }, [activeDocId, app, fingerprintHash, hasExplicitDoc, refreshDocuments, requiresDocumentInit]);

    const saveHistory = useCallback(
        (history: typeof historySnapshot) => {
            const now = new Date().toISOString();
            void saveSoloDocument({
                docId: activeDocId,
                appId: app.id,
                title: activeTitle,
                schemaVersion: app.schemaVersion,
                schemaFingerprintHash: fingerprintHash,
                history: history as any,
                artifacts: serializedArtifactsForStore(app.artifacts),
                createdAt: now,
                updatedAt: now,
            });
        },
        [activeDocId, activeTitle, app.id, app.schemaVersion, fingerprintHash],
    );

    const switchDocument = useCallback((docId: string) => {
        setHasExplicitDoc(true);
        setNeedsDocument(false);
        window.history.pushState(
            window.history.state,
            '',
            urlWithActiveDocId(window.location.href, docId),
        );
        setActiveDocId(docId);
    }, []);

    const importedDocument = useCallback(
        (docId: string, history: any) => {
            setHistorySnapshot(history as any);
            switchDocument(docId);
            refreshDocuments();
        },
        [refreshDocuments, switchDocument],
    );
    const documentItems = useMemo(
        () => localDocumentModalItems(documents, app.id, 'solo'),
        [app.id, documents],
    );
    const seedItems = useMemo(
        () => filterUnrealizedSeeds(seeds?.list(app, 'solo') ?? [], documentItems),
        [app, documentItems, seeds],
    );
    const createBlankDocument = useCallback(
        async ({docId, title, initParams}: {docId: string; title: string; initParams?: unknown}) => {
            const now = new Date().toISOString();
            const preparedInitParams = await prepareDocumentInitParamsForApp(app, initParams);
            await saveSoloDocument({
                docId,
                appId: app.id,
                title,
                schemaVersion: app.schemaVersion,
                schemaFingerprintHash: fingerprintHash,
                history: createInitialHistory<TState, TAnnotations>(app, preparedInitParams) as any,
                artifacts: initialArtifactsForApp(app, preparedInitParams),
                createdAt: now,
                updatedAt: now,
            });
            refreshDocuments();
        },
        [app, fingerprintHash, refreshDocuments],
    );
    const createSeedDocument = useCallback(
        async (seed: SeedModalItem) => {
            const fixture = seeds?.loadHistory(app, seed.docId);
            if (!fixture) throw new Error(`No seed document exists for "${seed.docId}".`);
            const now = new Date().toISOString();
            await saveSoloDocument({
                docId: fixture.docId,
                appId: app.id,
                title: fixture.title || fixture.docId,
                schemaVersion: fixture.schemaVersion,
                schemaFingerprintHash: fixture.schemaFingerprintHash,
                history: blankHistory<TState, TAnnotations>(structuredClone(fixture.history.doc.state)),
                artifacts: fixture.artifacts ?? initialArtifactsForApp(app),
                createdAt: fixture.createdAt || now,
                updatedAt: now,
            });
            refreshDocuments();
        },
        [app, refreshDocuments, seeds],
    );
    const deleteLocalDocument = useCallback(
        async (document: DocumentModalItem) => {
            await deleteSoloDocument(document.docId);
            const remaining = (await listSoloDocumentSummaries()).filter(
                (summary) =>
                    summary.appId === app.id &&
                    summary.payloadKind === 'solo' &&
                    summary.docId !== document.docId,
            );
            setDocuments(remaining);
            if (document.docId === activeDocId) switchDocument(remaining[0]?.docId ?? defaultDocId);
        },
        [activeDocId, app.id, defaultDocId, switchDocument],
    );
    const topBarControls = useMemo<AppShellControls>(() => ({}), []);

    return (
        <Provider initial={historySnapshot} save={saveHistory}>
            <SoloDocument
                app={app}
                runtime={runtime}
                activeDocId={activeDocId}
                schemaFingerprint={fingerprint}
                schemaFingerprintHash={fingerprintHash}
                topBar={topBar}
                topBarControls={topBarControls}
                documents={documentItems}
                seeds={seedItems}
                needsDocument={needsDocument}
                onCreateDocument={createBlankDocument}
                onCreateSeed={createSeedDocument}
                onDeleteLocal={deleteLocalDocument}
                onSwitchDocument={switchDocument}
                onDocumentsChanged={refreshDocuments}
                onImported={importedDocument}
            />
        </Provider>
    );
}

function SoloDocument<TState, TAnnotations, EphemeralData>({
    app,
    runtime,
    activeDocId,
    schemaFingerprint,
    schemaFingerprintHash,
    topBar,
    topBarControls,
    documents,
    seeds,
    needsDocument,
    onCreateDocument,
    onCreateSeed,
    onDeleteLocal,
    onSwitchDocument,
    onDocumentsChanged,
    onImported,
}: {
    app: AppDefinition<TState, EphemeralData>;
    runtime: HistoryRuntime<TState, TAnnotations>;
    activeDocId: string;
    schemaFingerprint: string;
    schemaFingerprintHash: string;
    topBar: RenderAppShellHeader;
    topBarControls: AppShellControls;
    documents: DocumentModalItem[];
    seeds: SeedModalItem[];
    needsDocument: boolean;
    onCreateDocument(input: {docId: string; title: string; initParams?: unknown}): Promise<void> | void;
    onCreateSeed(seed: SeedModalItem): Promise<void> | void;
    onDeleteLocal(document: DocumentModalItem): Promise<void> | void;
    onSwitchDocument(docId: string): void;
    onDocumentsChanged(): void;
    onImported(docId: string, history: any): void;
}) {
    const editor = runtime.useEditorContext();
    const adapter = useMemo(
        () => ({
            async exportArchive(): Promise<DocumentArchive> {
                const latestHistory = editor.getHistory();
                return {
                    kind: 'umkehr.react-crdt.document',
                    archiveVersion: 1,
                    exportedAt: new Date().toISOString(),
                    appId: app.id,
                    docId: activeDocId,
                    schemaFingerprint,
                    schemaFingerprintHash,
                    exportedBy: {actor: 'solo'},
                    payload: {kind: 'solo', history: latestHistory as any},
                };
            },
            async importArchive(archive: DocumentArchive) {
                assertArchiveForApp(archive, app as any, 'solo');
                const imported = validateHistoryForApp(archive.payload.history, app);
                const now = new Date().toISOString();
                await saveSoloDocument({
                    docId: archive.docId,
                    appId: app.id,
                    title: archive.docId,
                    schemaVersion: app.schemaVersion,
                    schemaFingerprintHash,
                    history: imported as any,
                    createdAt: now,
                    updatedAt: now,
                });
                onImported(archive.docId, imported);
            },
        }),
        [activeDocId, app, editor, onImported, schemaFingerprint, schemaFingerprintHash],
    );
    const panelEditor = useMemo(
        () => withDisabledEphemeral<typeof editor, EphemeralData>(editor),
        [editor],
    );
    const registeredTopBarControls = useMemo(
        () => ({
            ...topBarControls,
            documentPicker: (
                <DocumentManagerModal
                    documents={documents}
                    seeds={seeds}
                    activeDocId={activeDocId}
                    archiveAdapter={adapter}
                    createOptions={app.documentInit}
                    renderCreateFields={app.renderDocumentInitFields}
                    initialOpen={needsDocument}
                    onSwitchDocument={onSwitchDocument}
                    onCreateDocument={onCreateDocument}
                    onCreateSeed={onCreateSeed}
                    onDeleteLocal={onDeleteLocal}
                    onChanged={onDocumentsChanged}
                />
            ),
        }),
        [
            activeDocId,
            adapter,
            documents,
            onCreateDocument,
            onCreateSeed,
            onDeleteLocal,
            onDocumentsChanged,
            onSwitchDocument,
            seeds,
            topBarControls,
        ],
    );
    return (
        <>
            {topBar(registeredTopBarControls)}
            <main className="soloShell">
                <div>
                    {needsDocument ? (
                        <section className="waitingPanel">
                            <h1>Choose a document</h1>
                            <p>Create or open a document to start.</p>
                        </section>
                    ) : (
                        <>
                            <SoloHistoryPanel editor={editor} />
                            {app.renderPanel({
                                actor: 'solo',
                                editor: panelEditor,
                                title: app.title,
                                localUiStorageKey: `solo:${app.id}:${activeDocId}`,
                            })}
                        </>
                    )}
                </div>
            </main>
        </>
    );
}

function SoloHistoryPanel<TState, TAnnotations>({
    editor,
}: {
    editor: HistoryEditorContext<TState, TAnnotations>;
}) {
    const history = editor.useHistory();
    return (
        <HistoryView
            history={history}
            jump={(id) => editor.dispatch({op: 'jump', id})}
            previewJump={(id) => editor.previewJump(id)}
            clearPreview={() => editor.clearPreview()}
        />
    );
}

async function loadOrCreateSoloDocument<TState, TAnnotations>(
    app: AppDefinition<TState, unknown>,
    docId: string,
    schemaFingerprintHash: string,
    allowCreate = true,
    seeds?: AppSeedService,
): Promise<PersistedSoloDocument<TState> | null> {
    const existing = await loadSoloDocument<TState>(docId);
    if (existing && existing.appId === app.id) return existing;
    const fixture = seeds?.loadHistory(app, docId);
    if (fixture) {
        const now = new Date().toISOString();
        const document: PersistedSoloDocument<TState> = {
            docId,
            appId: app.id,
            title: fixture.title || fixture.docId,
            schemaVersion: fixture.schemaVersion,
            schemaFingerprintHash: fixture.schemaFingerprintHash || schemaFingerprintHash,
            history: blankHistory<TState, TAnnotations>(structuredClone(fixture.history.doc.state)),
            artifacts: fixture.artifacts ?? initialArtifactsForApp(app),
            createdAt: fixture.createdAt || now,
            updatedAt: now,
        };
        await saveSoloDocument(document);
        return document;
    }
    if (!allowCreate) return null;
    const now = new Date().toISOString();
    const document: PersistedSoloDocument<TState> = {
        docId,
        appId: app.id,
        title: docId,
        schemaVersion: app.schemaVersion,
        schemaFingerprintHash,
        history: createInitialHistory<TState, TAnnotations>(app) as any,
        artifacts: initialArtifactsForApp(app),
        createdAt: now,
        updatedAt: now,
    };
    await saveSoloDocument(document);
    return document;
}
