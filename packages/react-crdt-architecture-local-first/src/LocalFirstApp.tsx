import {useCallback, useEffect, useMemo, useState} from 'react';
import type {CrdtLocalHistory} from '@umkehr/crdt';
import type {CrdtRuntime, RenderAppShellHeader} from '@umkehr/react-crdt-app';
import {createInitialCrdtHistory, hydrateCrdtLocalHistoryForApp, initialArtifactsForApp, prepareDocumentInitParamsForApp} from '@umkehr/crdt-app';
import {AppDefinition} from '@umkehr/react-crdt-app';
import {LocalFirstControls} from './LocalFirstControls.js';
import {
    clearReplica,
    hasReplica,
    listReplicas,
    listBatches,
    loadOrCreateIdentity,
    loadReplica,
    replaceReplicaState,
    saveIdentity,
    saveReplica,
} from './persistence.js';
import {
    DocumentManagerModal,
    filterUnrealizedSeeds,
    localDocumentModalItems,
    type DocumentArchive,
    type DocumentModalItem,
    type LocalDocumentSummary,
    type AppSeedService,
    type SeedModalItem,
} from '@umkehr/react-crdt-document';
import {
    readActiveDocIdFromSearch,
    readOptionalActiveDocIdFromSearch,
    urlWithActiveDocId,
} from '@umkehr/react-crdt-app';
import {
    initialArtifactsForStore,
    loadSerializedArtifacts,
    serializedArtifactsForStore,
} from '@umkehr/crdt-app';
import {schemaFingerprint, schemaFingerprintHash} from '@umkehr/crdt-app';
import {acquireReplicaTabLock, type TabLock} from './tabLock.js';
import type {
    DocumentLineage,
    PersistedBatch,
    PersistedReplica,
    ReplicaIdentity,
    VersionVector,
} from './types.js';
import {useLocalFirstSync} from './useLocalFirstSync.js';
import {defaultLocalFirstSchemaConfig, type LocalFirstSchemaConfig} from './schemaConfig.js';
import {
    createMigratedReplica,
    findMigrationCandidate,
    normalizePersistedReplica,
    retainedHistory,
    vectorForBatches,
    type MigrationCandidate,
} from './migration.js';

type Loaded<TState> = {
    identity: ReplicaIdentity;
    docId: string;
    title: string;
    schemaVersion: number;
    schemaFingerprint: string;
    schemaFingerprintHash: string;
    history: CrdtLocalHistory<TState>;
    vector: VersionVector;
    compactedThrough?: VersionVector;
    lineage?: DocumentLineage;
    source: 'created' | 'loaded' | 'migrated';
    lock: Extract<TabLock, {kind: 'acquired'}>;
};

type LoadState<TState> =
    | {kind: 'loading'}
    | {kind: 'ready'; loaded: Loaded<TState>}
    | {kind: 'needsDocument'; identity: ReplicaIdentity}
    | {
          kind: 'migratable';
          identity: ReplicaIdentity;
          source: PersistedReplica<unknown>;
          candidate: MigrationCandidate<TState>;
          lock: Extract<TabLock, {kind: 'acquired'}>;
      }
    | {kind: 'incompatible'; message: string}
    | {kind: 'error'; message: string};

export function LocalFirstApp<TState, EphemeralData = never>({
    app,
    runtime,
    schemaConfig: schemaConfigProp,
    topBar,
    seeds,
}: {
    app: AppDefinition<TState, EphemeralData>;
    runtime: CrdtRuntime<TState, EphemeralData>;
    schemaConfig?: LocalFirstSchemaConfig<TState>;
    topBar: RenderAppShellHeader;
    seeds?: AppSeedService;
}) {
    const initialPeerId = readInvitePeerId();
    const requiresDocumentInit = app.documentInit?.required === true;
    const hasExplicitDoc = readOptionalActiveDocIdFromSearch(window.location.search) !== undefined;
    const activeDocId = readActiveDocIdFromSearch(window.location.search, runtime.docId);
    const fingerprint = useMemo(() => schemaFingerprint(app), [app]);
    const fingerprintHash = useMemo(() => schemaFingerprintHash(app), [app]);
    const schemaConfig = useMemo(
        () => schemaConfigProp ?? defaultLocalFirstSchemaConfig<TState>(),
        [schemaConfigProp],
    );
    const [loadState, setLoadState] = useState<LoadState<TState>>({kind: 'loading'});

    useEffect(() => {
        let alive = true;
        let lock: Extract<TabLock, {kind: 'acquired'}> | null = null;
        setLoadState({kind: 'loading'});
        loadInitialState(
            app,
            activeDocId,
            fingerprint,
            fingerprintHash,
            schemaConfig,
            !requiresDocumentInit,
            requiresDocumentInit && !hasExplicitDoc,
            seeds,
        )
            .then((loaded) => {
                lock =
                    loaded.kind === 'ready'
                        ? loaded.loaded.lock
                        : loaded.kind === 'migratable'
                          ? loaded.lock
                          : null;
                if (alive) setLoadState(loaded.kind === 'ready' ? loaded : loaded);
                else lock?.release();
            })
            .catch((error) => {
                if (!alive) return;
                setLoadState({
                    kind: 'error',
                    message: error instanceof Error ? error.message : String(error),
                });
            });
        return () => {
            alive = false;
            lock?.release();
        };
    }, [activeDocId, app, fingerprint, fingerprintHash, hasExplicitDoc, requiresDocumentInit, runtime, schemaConfig, seeds]);

    if (loadState.kind === 'loading') {
        return (
            <>
                {topBar()}
                <main className="localFirstShell">
                    <section className="waitingPanel">
                        <h1>Loading local replica</h1>
                        <p>Reading durable state from this browser.</p>
                    </section>
                </main>
            </>
        );
    }

    if (loadState.kind === 'migratable') {
        return (
            <MigrationPanel
                app={app}
                schemaConfig={schemaConfig}
                schemaFingerprint={fingerprint}
                loadState={loadState}
                topBar={topBar}
            />
        );
    }

    if (loadState.kind === 'needsDocument') {
        return (
            <LocalFirstNeedsDocumentApp
                app={app}
                runtime={runtime}
                identity={loadState.identity}
                schemaConfig={schemaConfig}
                schemaFingerprint={fingerprint}
                schemaFingerprintHash={fingerprintHash}
                topBar={topBar}
                seeds={seeds}
            />
        );
    }

    if (loadState.kind === 'incompatible' || loadState.kind === 'error') {
        return (
            <>
                {topBar()}
                <main className="localFirstShell">
                    <section className="waitingPanel">
                        <h1>Local replica unavailable</h1>
                        <p>{loadState.message}</p>
                    </section>
                </main>
            </>
        );
    }

    return (
        <LocalFirstReadyApp
            app={app}
            runtime={runtime}
            loaded={loadState.loaded}
            initialPeerId={initialPeerId}
            topBar={topBar}
            seeds={seeds}
        />
    );
}

function LocalFirstNeedsDocumentApp<TState, EphemeralData>({
    app,
    runtime,
    identity,
    schemaConfig,
    schemaFingerprint,
    schemaFingerprintHash,
    topBar,
    seeds,
}: {
    app: AppDefinition<TState, EphemeralData>;
    runtime: CrdtRuntime<TState, EphemeralData>;
    identity: ReplicaIdentity;
    schemaConfig: LocalFirstSchemaConfig<TState>;
    schemaFingerprint: string;
    schemaFingerprintHash: string;
    topBar: RenderAppShellHeader;
    seeds?: AppSeedService;
}) {
    const [documents, setDocuments] = useState<LocalDocumentSummary[]>([]);
    const refreshDocuments = useCallback(() => {
        void listReplicas().then((replicas) =>
            setDocuments(
                replicas.map((replica) => ({
                    docId: replica.docId,
                    appId: app.id,
                    title: replica.title || replica.docId,
                    payloadKind: 'local-first',
                    schemaVersion: replica.schemaVersion,
                    schemaFingerprintHash: replica.schemaFingerprintHash,
                    createdAt: replica.updatedAt,
                    updatedAt: replica.updatedAt,
                })),
            ),
        );
    }, [app.id]);
    useEffect(() => {
        refreshDocuments();
    }, [refreshDocuments]);
    const switchDocument = useCallback((docId: string) => {
        window.history.pushState(window.history.state, '', urlWithActiveDocId(window.location.href, docId));
        window.location.reload();
    }, []);
    const documentItems = useMemo(
        () => localDocumentModalItems(documents, app.id, 'local-first'),
        [app.id, documents],
    );
    const seedItems = useMemo(
        () => filterUnrealizedSeeds(seeds?.list(app, 'local-first') ?? [], documentItems),
        [app, documentItems, seeds],
    );
    const createBlankDocument = useCallback(
        async ({docId, title, initParams}: {docId: string; title: string; initParams?: unknown}) => {
            const now = new Date().toISOString();
            const preparedInitParams = await prepareDocumentInitParamsForApp(app, initParams);
            await saveReplica({
                docId,
                title,
                storageVersion: 1,
                protocolVersion: 1,
                schemaVersion: schemaConfig.version,
                schemaFingerprint,
                schemaFingerprintHash,
                replicaId: identity.replicaId,
                history: createInitialCrdtHistory(app, preparedInitParams),
                vector: {},
                artifacts: initialArtifactsForApp(app, preparedInitParams),
                updatedAt: now,
            });
            refreshDocuments();
        },
        [app, identity.replicaId, refreshDocuments, schemaConfig.version, schemaFingerprint, schemaFingerprintHash],
    );
    const createSeedDocument = useCallback(
        async (seed: SeedModalItem) => {
            const seeded = seeds?.loadLocalFirst?.(app, seed.docId) as
                | {replica: PersistedReplica<TState>; batches: PersistedBatch[]; title?: string}
                | null
                | undefined;
            if (!seeded) throw new Error(`No seed document exists for "${seed.docId}".`);
            await replaceReplicaState(
                {...seeded.replica, title: seeded.title || seeded.replica.docId},
                seeded.batches,
            );
            refreshDocuments();
        },
        [app, refreshDocuments, seeds],
    );
    const deleteLocalDocument = useCallback(
        async (document: DocumentModalItem) => {
            await clearReplica(document.docId);
            refreshDocuments();
        },
        [refreshDocuments],
    );
    const topBarControls = useMemo(
        () => ({
            documentPicker: (
                <DocumentManagerModal
                    documents={documentItems}
                    seeds={seedItems}
                    activeDocId={runtime.docId}
                    createOptions={app.documentInit}
                    renderCreateFields={app.renderDocumentInitFields}
                    initialOpen
                    onSwitchDocument={switchDocument}
                    onCreateDocument={createBlankDocument}
                    onCreateSeed={createSeedDocument}
                    onDeleteLocal={deleteLocalDocument}
                    onChanged={refreshDocuments}
                />
            ),
        }),
        [
            app.documentInit,
            createBlankDocument,
            createSeedDocument,
            deleteLocalDocument,
            documentItems,
            refreshDocuments,
            runtime.docId,
            seedItems,
            switchDocument,
        ],
    );
    return (
        <>
            {topBar(topBarControls)}
            <main className="localFirstShell">
                <section className="waitingPanel">
                    <h1>Choose a document</h1>
                    <p>Create or open a document to start.</p>
                </section>
            </main>
        </>
    );
}

function LocalFirstReadyApp<TState, EphemeralData>({
    app,
    runtime,
    loaded,
    initialPeerId,
    topBar,
    seeds,
}: {
    app: AppDefinition<TState, EphemeralData>;
    runtime: CrdtRuntime<TState, EphemeralData>;
    loaded: Loaded<TState>;
    initialPeerId: string;
    topBar: RenderAppShellHeader;
    seeds?: AppSeedService;
}) {
    const [currentHistory, setCurrentHistory] = useState(loaded.history);
    const [documents, setDocuments] = useState<LocalDocumentSummary[]>([]);
    const sync = useLocalFirstSync({
        docId: loaded.docId,
        title: loaded.title,
        schema: app.schema,
        leafPlugins: app.leafPlugins,
        tagKey: app.tagKey,
        validateState: app.validateState,
        schemaFingerprint: loaded.schemaFingerprint,
        schemaFingerprintHash: loaded.schemaFingerprintHash,
        schemaVersion: loaded.schemaVersion,
        lineage: loaded.lineage,
        identity: loaded.identity,
        initialHistory: currentHistory,
        initialVector: loaded.vector,
        initialCompactedThrough: loaded.compactedThrough,
        source: loaded.source,
        initialPeerId,
        replaceHistory: setCurrentHistory,
    });
    const {Provider} = runtime;
    const saveHistory = useCallback(
        (history: CrdtLocalHistory<TState>) => {
            setCurrentHistory(history);
            sync.saveHistory(history);
        },
        [sync],
    );
    const refreshDocuments = useCallback(() => {
        void listReplicas().then((replicas) =>
            setDocuments(
                replicas.map((replica) => ({
                    docId: replica.docId,
                    appId: app.id,
                    title: replica.title || replica.docId,
                    payloadKind: 'local-first',
                    schemaVersion: replica.schemaVersion,
                    schemaFingerprintHash: replica.schemaFingerprintHash,
                    createdAt: replica.updatedAt,
                    updatedAt: replica.updatedAt,
                })),
            ),
        );
    }, [app.id]);
    useEffect(() => {
        refreshDocuments();
    }, [refreshDocuments]);
    const switchDocument = useCallback((docId: string) => {
        window.history.pushState(window.history.state, '', urlWithActiveDocId(window.location.href, docId));
        window.location.reload();
    }, []);
    const archiveAdapter = useMemo(
        () => ({
            async exportArchive(): Promise<DocumentArchive> {
                const state = JSON.parse(await sync.exportLocalState()) as {
                    replica: unknown;
                    batches: unknown[];
                };
                return {
                    kind: 'umkehr.react-crdt.document',
                    archiveVersion: 1,
                    exportedAt: new Date().toISOString(),
                    appId: app.id,
                    docId: loaded.docId,
                    schemaVersion: loaded.schemaVersion,
                    schemaFingerprint: loaded.schemaFingerprint,
                    schemaFingerprintHash: loaded.schemaFingerprintHash,
                    exportedBy: {actor: loaded.identity.replicaId},
                    payload: {
                        kind: 'local-first',
                        replica: state.replica as any,
                        batches: state.batches as any,
                        artifacts: serializedArtifactsForStore(app.artifacts),
                    },
                };
            },
            async importArchive(archive: DocumentArchive) {
                if (archive.appId !== app.id || archive.payload.kind !== 'local-first') {
                    throw new Error('Archive cannot be imported into local-first mode.');
                }
                loadSerializedArtifacts(app.artifacts, archive.payload.artifacts);
                await sync.importLocalState(
                    JSON.stringify({
                        replica: archive.payload.replica as PersistedReplica<TState>,
                        batches: archive.payload.batches as PersistedBatch[],
                    }),
                );
            },
        }),
        [app.id, loaded, sync],
    );
    const documentItems = useMemo(
        () => localDocumentModalItems(documents, app.id, 'local-first'),
        [app.id, documents],
    );
    const seedItems = useMemo(
        () => filterUnrealizedSeeds(seeds?.list(app, 'local-first') ?? [], documentItems),
        [app, documentItems, seeds],
    );
    const createBlankDocument = useCallback(
        async ({docId, title, initParams}: {docId: string; title: string; initParams?: unknown}) => {
            const now = new Date().toISOString();
            const preparedInitParams = await prepareDocumentInitParamsForApp(app, initParams);
            await saveReplica({
                docId,
                title,
                storageVersion: 1,
                protocolVersion: 1,
                schemaVersion: loaded.schemaVersion,
                schemaFingerprint: loaded.schemaFingerprint,
                schemaFingerprintHash: loaded.schemaFingerprintHash,
                replicaId: loaded.identity.replicaId,
                history: createInitialCrdtHistory(app, preparedInitParams),
                vector: {},
                artifacts: initialArtifactsForApp(app, preparedInitParams),
                updatedAt: now,
            });
            refreshDocuments();
        },
        [app, loaded, refreshDocuments],
    );
    const createSeedDocument = useCallback(
        async (seed: SeedModalItem) => {
            const seeded = seeds?.loadLocalFirst?.(app, seed.docId) as
                | {replica: PersistedReplica<TState>; batches: PersistedBatch[]; title?: string}
                | null
                | undefined;
            if (!seeded) throw new Error(`No seed document exists for "${seed.docId}".`);
            await replaceReplicaState(
                {...seeded.replica, title: seeded.title || seeded.replica.docId},
                seeded.batches,
            );
            refreshDocuments();
        },
        [app, refreshDocuments, seeds],
    );
    const deleteLocalDocument = useCallback(
        async (document: DocumentModalItem) => {
            await clearReplica(document.docId);
            const remaining = (await listReplicas()).filter((replica) => replica.docId !== document.docId);
            setDocuments(
                remaining.map((replica) => ({
                    docId: replica.docId,
                    appId: app.id,
                    title: replica.title || replica.docId,
                    payloadKind: 'local-first',
                    schemaVersion: replica.schemaVersion,
                    schemaFingerprintHash: replica.schemaFingerprintHash,
                    createdAt: replica.updatedAt,
                    updatedAt: replica.updatedAt,
                })),
            );
            if (document.docId === loaded.docId) switchDocument(remaining[0]?.docId ?? runtime.docId);
        },
        [app.id, loaded.docId, runtime.docId, switchDocument],
    );
    const topBarControls = useMemo(
        () => ({
            documentPicker: (
                <DocumentManagerModal
                    documents={documentItems}
                    seeds={seedItems}
                    activeDocId={loaded.docId}
                    createOptions={app.documentInit}
                    renderCreateFields={app.renderDocumentInitFields}
                    onSwitchDocument={switchDocument}
                    onCreateDocument={createBlankDocument}
                    onCreateSeed={createSeedDocument}
                    onDeleteLocal={deleteLocalDocument}
                    archiveAdapter={archiveAdapter}
                    onChanged={refreshDocuments}
                />
            ),
        }),
        [
            archiveAdapter,
            createBlankDocument,
            createSeedDocument,
            deleteLocalDocument,
            documentItems,
            loaded.docId,
            refreshDocuments,
            seedItems,
            switchDocument,
        ],
    );
    return (
        <>
            {topBar(topBarControls)}
            <main className="localFirstShell">
                <Provider
                    initial={currentHistory}
                    transport={sync.transport}
                    save={saveHistory}
                >
                    <LocalFirstDocument
                        app={app}
                        runtime={runtime}
                        actor={loaded.identity.replicaId}
                        localUiStorageKey={`local-first:${app.id}:${loaded.docId}`}
                    />
                </Provider>
                <LocalFirstControls
                    sync={sync}
                    docId={loaded.docId}
                    schemaVersion={loaded.schemaVersion}
                    schemaFingerprint={loaded.schemaFingerprint}
                    schemaFingerprintHash={loaded.schemaFingerprintHash}
                />
            </main>
        </>
    );
}

function readInvitePeerId() {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('peer')?.trim() ?? '';
}

function readActiveDocId() {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('doc')?.trim() || undefined;
}

function LocalFirstDocument<TState, EphemeralData>({
    app,
    runtime,
    actor,
    localUiStorageKey,
}: {
    app: AppDefinition<TState, EphemeralData>;
    runtime: CrdtRuntime<TState, EphemeralData>;
    actor: string;
    localUiStorageKey?: string;
}) {
    const editor = runtime.useEditorContext();

    return app.renderPanel({
        actor,
        editor,
        title: `${app.title}`,
        gridSlot: 'full',
        localUiStorageKey,
    });
}

async function loadInitialState<TState>(
    app: AppDefinition<TState, any>,
    docId: string,
    schemaFingerprint: string,
    schemaFingerprintHash: string,
    schemaConfig: LocalFirstSchemaConfig<TState>,
    allowCreate = true,
    needsExplicitDocument = false,
    seeds?: AppSeedService,
): Promise<LoadState<TState> & {kind: 'ready' | 'migratable' | 'needsDocument'}> {
    const seeded = seeds?.loadLocalFirst?.(app, docId) as
        | {
              identity: ReplicaIdentity;
              replica: PersistedReplica<TState>;
              batches: PersistedBatch[];
              title?: string;
          }
        | null
        | undefined;
    const identity = seeded?.identity ?? await loadOrCreateIdentity();
    if (seeded) await saveIdentity(identity);
    if (needsExplicitDocument) return {kind: 'needsDocument', identity};

    const persisted = await loadReplica<TState>(docId);
    if (!persisted && !seeded && !allowCreate) return {kind: 'needsDocument', identity};

    const lock = await acquireReplicaTabLock(docId, identity.replicaId);
    if (lock.kind === 'blocked') {
        throw new Error(lock.message);
    }

    if (persisted) {
        const normalized = hydrateLocalFirstReplica(normalizePersistedReplica(persisted), app);
        loadSerializedArtifacts(app.artifacts, normalized.artifacts);
        const batches = await listBatches(docId);
        if (normalized.schemaFingerprintHash !== schemaFingerprintHash) {
            const candidate = findMigrationCandidate({
                source: normalized,
                current: schemaConfig,
                currentFingerprint: schemaFingerprint,
                currentFingerprintHash: schemaFingerprintHash,
            });
            if (candidate) {
                return {kind: 'migratable', identity, source: normalized, candidate, lock};
            }
            throw new Error('Persisted document schema does not match this app version.');
        }
        const history = retainedHistory(normalized.history, batches);
        const vector = batches.length ? vectorForBatches(batches) : normalized.vector;
        return {
            kind: 'ready',
            loaded: {
                identity,
                docId,
                title: normalized.title || docId,
                schemaVersion: normalized.schemaVersion,
                schemaFingerprint,
                schemaFingerprintHash,
                history,
                vector,
                compactedThrough: normalized.compactedThrough,
                lineage: normalized.lineage,
                source: normalized.lineage ? 'migrated' : 'loaded',
                lock,
            },
        };
    }

    if (seeded) {
        const artifacts = initialArtifactsForStore(app.artifacts);
        await replaceReplicaState(
            {...seeded.replica, title: seeded.title || seeded.replica.docId, artifacts},
            seeded.batches,
        );
        return {
            kind: 'ready',
            loaded: {
                identity,
                docId,
                title: seeded.replica.title || seeded.title || docId,
                schemaVersion: seeded.replica.schemaVersion,
                schemaFingerprint: seeded.replica.schemaFingerprint,
                schemaFingerprintHash: seeded.replica.schemaFingerprintHash,
                history: seeded.replica.history,
                vector: seeded.replica.vector,
                compactedThrough: seeded.replica.compactedThrough,
                lineage: seeded.replica.lineage,
                source: 'created',
                lock,
            },
        };
    }

    const history = createInitialCrdtHistory(app);
    const vector: VersionVector = {};
    await saveReplica({
        docId,
        title: docId,
        storageVersion: 1,
        protocolVersion: 1,
        schemaVersion: schemaConfig.version,
        schemaFingerprint,
        schemaFingerprintHash,
        replicaId: identity.replicaId,
        history,
        vector,
        artifacts: initialArtifactsForApp(app),
        updatedAt: new Date().toISOString(),
    });
    return {
        kind: 'ready',
        loaded: {
            identity,
            docId,
            title: docId,
            schemaVersion: schemaConfig.version,
            schemaFingerprint,
            schemaFingerprintHash,
            history,
            vector,
            compactedThrough: undefined,
            source: 'created',
            lock,
        },
    };
}

function hydrateLocalFirstReplica<TState, EphemeralData>(
    replica: PersistedReplica<TState>,
    app: AppDefinition<TState, EphemeralData>,
): PersistedReplica<TState> {
    const artifacts = replica.artifacts ?? initialArtifactsForStore(app.artifacts);
    loadSerializedArtifacts(app.artifacts, artifacts);
    return {
        ...replica,
        artifacts,
        history: hydrateCrdtLocalHistoryForApp(replica.history, app),
    };
}

function MigrationPanel<TState>({
    app,
    schemaConfig,
    schemaFingerprint,
    loadState,
    topBar,
}: {
    app: AppDefinition<TState, any>;
    schemaConfig: LocalFirstSchemaConfig<TState>;
    schemaFingerprint: string;
    loadState: Extract<LoadState<TState>, {kind: 'migratable'}>;
    topBar: RenderAppShellHeader;
}) {
    const [error, setError] = useState<string | null>(null);
    return (
        <>
            {topBar()}
            <main className="localFirstShell">
                <section className="waitingPanel">
                    <h1>Schema migration available</h1>
                    <p>
                        This browser has a local document on schema version{' '}
                        {loadState.candidate.sourceSchemaVersion}. A new document can be created on
                        schema version {loadState.candidate.targetSchemaVersion}; the old document will
                        remain unchanged.
                    </p>
                    <dl className="localFirstStats">
                        <dt>Source</dt>
                        <dd>{loadState.candidate.sourceDocId}</dd>
                        <dt>Target</dt>
                        <dd>{loadState.candidate.targetDocId}</dd>
                        <dt>Migration</dt>
                        <dd>{loadState.candidate.migrationIds.join(', ')}</dd>
                        <dt>Current schema</dt>
                        <dd>{schemaFingerprint.slice(0, 16)}</dd>
                    </dl>
                    {error ? <p>{error}</p> : null}
                    <div className="connectionActions">
                        <button
                            type="button"
                            onClick={() =>
                                void createMigratedDocument({
                                    app,
                                    schemaConfig,
                                    schemaFingerprint,
                                    loadState,
                                    setError,
                                })
                            }
                        >
                            Create migrated document
                        </button>
                        <button type="button" onClick={() => openDocument(loadState.candidate.targetDocId)}>
                            Open target document
                        </button>
                    </div>
                </section>
            </main>
        </>
    );
}

async function createMigratedDocument<TState>({
    app,
    schemaConfig,
    schemaFingerprint: _schemaFingerprint,
    loadState,
    setError,
}: {
    app: AppDefinition<TState, any>;
    schemaConfig: LocalFirstSchemaConfig<TState>;
    schemaFingerprint: string;
    loadState: Extract<LoadState<TState>, {kind: 'migratable'}>;
    setError(message: string | null): void;
}) {
    try {
        if (await hasReplica(loadState.candidate.targetDocId)) {
            openDocument(loadState.candidate.targetDocId);
            return;
        }
        const migrated = createMigratedReplica({
            source: loadState.source,
            candidate: loadState.candidate,
            identity: loadState.identity,
            schema: app.schema,
            tagKey: app.tagKey,
            validateState: app.validateState,
            batches: await listBatches(loadState.source.docId),
            previous: schemaConfig.previous,
        });
        await replaceReplicaState(migrated.replica, migrated.batches);
        openDocument(migrated.replica.docId);
    } catch (error) {
        setError(error instanceof Error ? error.message : String(error));
    }
}

function openDocument(docId: string) {
    const url = new URL(window.location.href);
    url.searchParams.set('doc', docId);
    url.hash = 'local-first';
    window.location.href = url.toString();
}
