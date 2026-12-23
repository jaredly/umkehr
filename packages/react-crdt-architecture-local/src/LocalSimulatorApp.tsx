import {useCallback, useEffect, useMemo, useState} from 'react';
import type {CrdtLocalHistory} from '@umkehr/crdt';
import type {CrdtRuntime, RenderAppShellHeader} from '@umkehr/react-crdt-app';
import {cloneSerializableCrdtLocalHistory, createInitialCrdtHistory, hydrateCrdtLocalHistoryForApp, initialArtifactsForApp, prepareDocumentInitParamsForApp} from '@umkehr/crdt-app';
import {AppDefinition} from '@umkehr/react-crdt-app';
import {
    assertArchiveForApp,
    DocumentManagerModal,
    filterUnrealizedSeeds,
    localDocumentModalItems,
    validateCrdtLocalHistoryForApp,
    validateCrdtUpdatesForApp,
    type DocumentArchive,
    type DocumentModalItem,
    type LocalDocumentSummary,
    type AppSeedService,
    type SeedHistoryDocument,
    type SeedModalItem,
} from '@umkehr/react-crdt-document';
import {schemaFingerprint, schemaFingerprintHash} from '@umkehr/crdt-app';
import {useStore} from '@umkehr/react-crdt-app';
import {
    readActiveDocIdFromSearch,
    readOptionalActiveDocIdFromSearch,
    urlWithActiveDocId,
} from '@umkehr/react-crdt-app';
import {cloneTransportState, deleteLocalSimulatorDocument, listLocalSimulatorDocumentSummaries, loadLocalSimulatorDocument, saveLocalSimulatorDocument, type PersistedLocalSimulatorDocument} from './persistence.js';
import {replicas} from './model.js';
import {SyncControls} from './SyncControls.js';
import {type DemoSync, useLocalDemoSync} from './useLocalDemoSync.js';
import {
    initialArtifactsForStore,
    loadSerializedArtifacts,
    serializedArtifactsForStore,
} from '@umkehr/crdt-app';

type ReplicaHistories<TState> = Record<string, CrdtLocalHistory<TState>>;

export function LocalSimulatorApp<TState, EphemeralData = never>({
    app,
    runtime,
    topBar,
    seeds,
}: {
    app: AppDefinition<TState, EphemeralData>;
    runtime: CrdtRuntime<TState, EphemeralData>;
    topBar: RenderAppShellHeader;
    seeds?: AppSeedService;
}) {
    const defaultDocId = `${runtime.docId}-local`;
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
    const [histories, setHistories] = useState<ReplicaHistories<TState> | null>(null);
    const [needsDocument, setNeedsDocument] = useState(() => requiresDocumentInit && !hasExplicitDoc);
    const sync = useLocalDemoSync();
    const activeTitle = documents.find((document) => document.docId === activeDocId)?.title ?? activeDocId;

    const refreshDocuments = useCallback(() => {
        return listLocalSimulatorDocumentSummaries().then((nextDocuments) => {
            setDocuments(nextDocuments);
            return nextDocuments;
        });
    }, []);

    useEffect(() => {
        let alive = true;
        if (requiresDocumentInit && !hasExplicitDoc) {
            setNeedsDocument(true);
            setHistories(null);
            void refreshDocuments();
            return () => {
                alive = false;
            };
        }
        loadOrCreateLocalSimulatorDocument(app, activeDocId, fingerprintHash, !requiresDocumentInit, seeds).then((document) => {
            if (!alive) return;
            if (!document) {
                setNeedsDocument(true);
                setHistories(null);
                void refreshDocuments();
                return;
            }
            loadSerializedArtifacts(app.artifacts, document.artifacts);
            setNeedsDocument(false);
            setHistories(document.replicas);
            sync.replaceTransportState(document.transportState as any);
            void refreshDocuments();
        });
        return () => {
            alive = false;
        };
    }, [activeDocId, app, fingerprintHash, hasExplicitDoc, refreshDocuments, requiresDocumentInit, sync]);

    const persist = useCallback(
        (nextHistories: ReplicaHistories<TState>) => {
            const now = new Date().toISOString();
            void saveLocalSimulatorDocument({
                docId: activeDocId,
                appId: app.id,
                title: activeTitle,
                schemaVersion: app.schemaVersion,
                schemaFingerprintHash: fingerprintHash,
                replicas: nextHistories,
                transportState: cloneTransportState(sync.exportTransportState()),
                artifacts: serializedArtifactsForStore(app.artifacts),
                createdAt: now,
                updatedAt: now,
            }).then(refreshDocuments);
        },
        [activeDocId, activeTitle, app.id, app.schemaVersion, fingerprintHash, refreshDocuments, sync],
    );

    const saveReplicaHistory = useCallback(
        (replicaId: string, history: CrdtLocalHistory<TState>) => {
            setHistories((current) => {
                if (!current) return current;
                const next = {...current, [replicaId]: history};
                persist(next);
                return next;
            });
        },
        [persist],
    );

    const switchDocument = useCallback((docId: string) => {
        if (docId !== activeDocId) setHistories(null);
        setHasExplicitDoc(true);
        setNeedsDocument(false);
        window.history.pushState(
            window.history.state,
            '',
            urlWithActiveDocId(window.location.href, docId),
        );
        setActiveDocId(docId);
    }, [activeDocId]);

    const archiveAdapter = useMemo(
        () => ({
            async exportArchive(): Promise<DocumentArchive> {
                return {
                    kind: 'umkehr.react-crdt.document',
                    archiveVersion: 1,
                    exportedAt: new Date().toISOString(),
                    appId: app.id,
                    docId: activeDocId,
                    schemaFingerprint: fingerprint,
                    schemaFingerprintHash: fingerprintHash,
                    exportedBy: {actor: 'local-simulator'},
                    payload: {
                        kind: 'local-simulator',
                        replicas: (histories ?? initialReplicaHistories(app)) as any,
                        transportState: cloneTransportState(sync.exportTransportState()) as any,
                        artifacts: serializedArtifactsForStore(app.artifacts),
                    },
                };
            },
            async importArchive(archive: DocumentArchive) {
                assertArchiveForApp(archive, app as any, 'local-simulator');
                const imported: ReplicaHistories<TState> = {};
                for (const [replicaId, history] of Object.entries(archive.payload.replicas)) {
                    imported[replicaId] = validateCrdtLocalHistoryForApp(history, app);
                }
                for (const updates of Object.values(archive.payload.transportState.outbox)) {
                    validateCrdtUpdatesForApp(updates, app);
                }
                const now = new Date().toISOString();
                await saveLocalSimulatorDocument({
                    docId: archive.docId,
                    appId: app.id,
                    title: archive.docId,
                    schemaVersion: app.schemaVersion,
                    schemaFingerprintHash: fingerprintHash,
                    replicas: imported,
                    transportState: archive.payload.transportState as any,
                    artifacts:
                        archive.payload.artifacts ?? serializedArtifactsForStore(app.artifacts),
                    createdAt: now,
                    updatedAt: now,
                });
                setHistories(imported);
                sync.replaceTransportState(archive.payload.transportState);
                switchDocument(archive.docId);
                refreshDocuments();
            },
        }),
        [
            activeDocId,
            app,
            fingerprint,
            fingerprintHash,
            histories,
            refreshDocuments,
            switchDocument,
            sync,
        ],
    );
    const documentItems = useMemo(
        () => localDocumentModalItems(documents, app.id, 'local-simulator'),
        [app.id, documents],
    );
    const seedItems = useMemo(
        () => filterUnrealizedSeeds(seeds?.list(app, 'local-simulator') ?? [], documentItems),
        [app, documentItems, seeds],
    );
    const createBlankDocument = useCallback(
        async ({docId, title, initParams}: {docId: string; title: string; initParams?: unknown}) => {
            const now = new Date().toISOString();
            const preparedInitParams = await prepareDocumentInitParamsForApp(app, initParams);
            await saveLocalSimulatorDocument({
                docId,
                appId: app.id,
                title,
                schemaVersion: app.schemaVersion,
                schemaFingerprintHash: fingerprintHash,
                replicas: initialReplicaHistories(app, preparedInitParams),
                transportState: emptyTransportState(),
                artifacts: initialArtifactsForApp(app, preparedInitParams),
                createdAt: now,
                updatedAt: now,
            });
            await refreshDocuments();
        },
        [app, fingerprintHash, refreshDocuments],
    );
    const createSeedDocument = useCallback(
        async (seed: SeedModalItem) => {
            const fixture = seeds?.loadHistory(app, seed.docId);
            if (!fixture) throw new Error(`No seed document exists for "${seed.docId}".`);
            const now = new Date().toISOString();
            await saveLocalSimulatorDocument({
                docId: fixture.docId,
                appId: app.id,
                title: fixture.title || fixture.docId,
                schemaVersion: fixture.schemaVersion,
                schemaFingerprintHash: fixture.schemaFingerprintHash,
                replicas: seededReplicaHistories(app, fixture),
                transportState: emptyTransportState(),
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
            await deleteLocalSimulatorDocument(document.docId);
            const remaining = (await listLocalSimulatorDocumentSummaries()).filter(
                (summary) =>
                    summary.appId === app.id &&
                    summary.payloadKind === 'local-simulator' &&
                    summary.docId !== document.docId,
            );
            setDocuments(remaining);
            if (document.docId === activeDocId) switchDocument(remaining[0]?.docId ?? defaultDocId);
        },
        [activeDocId, app.id, defaultDocId, switchDocument],
    );
    const topBarControls = useMemo(
        () => ({
            documentPicker: (
                <DocumentManagerModal
                    documents={documentItems}
                    seeds={seedItems}
                    activeDocId={activeDocId}
                    createOptions={app.documentInit}
                    renderCreateFields={app.renderDocumentInitFields}
                    initialOpen={needsDocument}
                    onSwitchDocument={switchDocument}
                    onCreateDocument={createBlankDocument}
                    onCreateSeed={createSeedDocument}
                    onDeleteLocal={deleteLocalDocument}
                    archiveAdapter={histories ? archiveAdapter : undefined}
                    onChanged={refreshDocuments}
                />
            ),
        }),
        [
            activeDocId,
            archiveAdapter,
            createBlankDocument,
            createSeedDocument,
            deleteLocalDocument,
            documentItems,
            histories,
            refreshDocuments,
            seedItems,
            switchDocument,
        ],
    );
    return (
        <>
            {topBar(topBarControls)}
            <main className="collabShell">
                {histories
                    ? replicas.map((replica, index) => (
                          <LocalReplicaPanel
                              key={`${activeDocId}:${replica.id}`}
                              index={index}
                              sync={sync}
                              replica={replica}
                              initial={histories[replica.id] ?? createInitialCrdtHistory(app)}
                              app={app}
                              runtime={runtime}
                              save={(history) => saveReplicaHistory(replica.id, history)}
                          />
                      ))
                    : null}
                {histories ? null : (
                    <section className="waitingPanel">
                        <h1>{needsDocument ? 'Choose a document' : 'Loading document'}</h1>
                        <p>
                            {needsDocument
                                ? 'Create or open a document to start.'
                                : 'Reading durable state from this browser.'}
                        </p>
                    </section>
                )}
                <LocalSyncControls sync={sync} />
            </main>
        </>
    );
}

function LocalReplicaPanel<TState, EphemeralData>({
    index,
    sync,
    replica,
    initial,
    app,
    runtime,
    save,
}: {
    index: number;
    sync: DemoSync;
    replica: (typeof replicas)[number];
    initial: CrdtLocalHistory<TState>;
    app: AppDefinition<TState, EphemeralData>;
    runtime: CrdtRuntime<TState, EphemeralData>;
    save(history: CrdtLocalHistory<TState>): void;
}) {
    const {Provider} = runtime;

    return (
        <Provider
            initial={initial}
            transport={sync.transports[replica.id]}
            statuses={sync.statusStores[replica.id]}
            save={save}
        >
            <LocalReplicaDocument
                actor={replica.id}
                app={app}
                gridSlot={index === 0 ? 'left' : 'right'}
                runtime={runtime}
                sync={sync}
                title={replica.title}
            />
        </Provider>
    );
}

function LocalReplicaDocument<TState, EphemeralData>({
    actor,
    app,
    gridSlot,
    runtime,
    sync,
    title,
}: {
    actor: string;
    app: AppDefinition<TState, EphemeralData>;
    gridSlot: 'left' | 'right';
    runtime: CrdtRuntime<TState, EphemeralData>;
    sync: DemoSync;
    title: string;
}) {
    const editor = runtime.useEditorContext();

    return app.renderPanel({
        actor,
        editor,
        title,
        gridSlot,
        localUiStorageKey: `local:${app.id}:${title}:${actor}`,
        setPresenceSelection: (elementId) => sync.setPresenceSelection(actor, elementId),
    });
}

function LocalSyncControls({sync}: {sync: DemoSync}) {
    const state = useStore(sync.stateStore);

    return (
        <SyncControls
            syncEnabled={state.syncEnabled}
            queueCounts={replicas.map((replica) => ({
                label: replica.label,
                count: state.outbox[replica.id]?.length ?? 0,
            }))}
            toggleSync={sync.toggleSync}
        />
    );
}

function initialReplicaHistories<TState, EphemeralData>(
    app: AppDefinition<TState, EphemeralData>,
    initParams?: unknown,
): ReplicaHistories<TState> {
    return Object.fromEntries(
        replicas.map((replica) => [replica.id, createInitialCrdtHistory(app, initParams)]),
    );
}

function seededReplicaHistories<TState, EphemeralData>(
    app: AppDefinition<TState, EphemeralData>,
    fixture: SeedHistoryDocument<TState>,
): ReplicaHistories<TState> {
    const history = fixture.history;
    return Object.fromEntries(
        replicas.map((replica) => [
            replica.id,
            hydrateCrdtLocalHistoryForApp(cloneSerializableCrdtLocalHistory(history), app),
        ]),
    ) as ReplicaHistories<TState>;
}

function emptyTransportState(): PersistedLocalSimulatorDocument<unknown>['transportState'] {
    return {
        syncEnabled: true,
        outbox: Object.fromEntries(replicas.map((replica) => [replica.id, []])),
    };
}

async function loadOrCreateLocalSimulatorDocument<TState, EphemeralData>(
    app: AppDefinition<TState, EphemeralData>,
    docId: string,
    schemaFingerprintHash: string,
    allowCreate = true,
    seeds?: AppSeedService,
): Promise<PersistedLocalSimulatorDocument<TState> | null> {
    const existing = await loadLocalSimulatorDocument<TState>(docId);
    if (existing && existing.appId === app.id && isUsableLocalSimulatorDocument(existing)) {
        return hydrateLocalSimulatorDocument(existing, app);
    }
    const fixture = seeds?.loadHistory(app, docId);
    if (fixture) {
        const now = new Date().toISOString();
        const document: PersistedLocalSimulatorDocument<TState> = {
            docId,
            appId: app.id,
            title: fixture.title || fixture.docId,
            schemaVersion: fixture.schemaVersion,
            schemaFingerprintHash: fixture.schemaFingerprintHash || schemaFingerprintHash,
            replicas: seededReplicaHistories(app, fixture),
            transportState: emptyTransportState(),
            artifacts: fixture.artifacts ?? initialArtifactsForApp(app),
            createdAt: fixture.createdAt || now,
            updatedAt: now,
        };
        await saveLocalSimulatorDocument(document);
        return document;
    }
    if (!allowCreate) return null;
    const now = new Date().toISOString();
    const document: PersistedLocalSimulatorDocument<TState> = {
        docId,
        appId: app.id,
        title: docId,
        schemaVersion: app.schemaVersion,
        schemaFingerprintHash,
        replicas: initialReplicaHistories(app),
        transportState: emptyTransportState(),
        artifacts: initialArtifactsForApp(app),
        createdAt: now,
        updatedAt: now,
    };
    await saveLocalSimulatorDocument(document);
    return document;
}

function hydrateLocalSimulatorDocument<TState, EphemeralData>(
    document: PersistedLocalSimulatorDocument<TState>,
    app: AppDefinition<TState, EphemeralData>,
): PersistedLocalSimulatorDocument<TState> {
    const artifacts = document.artifacts ?? initialArtifactsForStore(app.artifacts);
    loadSerializedArtifacts(app.artifacts, artifacts);
    return {
        ...document,
        artifacts,
        replicas: Object.fromEntries(
            Object.entries(document.replicas).map(([replicaId, history]) => [
                replicaId,
                hydrateCrdtLocalHistoryForApp(history as CrdtLocalHistory<TState>, app),
            ]),
        ) as ReplicaHistories<TState>,
    };
}

function isUsableLocalSimulatorDocument<TState>(
    document: PersistedLocalSimulatorDocument<TState>,
) {
    return (
        isRecord(document.replicas) &&
        replicas.every((replica) => isRecord(document.replicas[replica.id])) &&
        isRecord(document.transportState) &&
        typeof document.transportState.syncEnabled === 'boolean' &&
        isRecord(document.transportState.outbox) &&
        replicas.every((replica) => Array.isArray(document.transportState.outbox[replica.id]))
    );
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
