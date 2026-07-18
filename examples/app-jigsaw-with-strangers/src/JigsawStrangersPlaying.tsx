import {
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
    type MutableRefObject,
} from 'react';
import {
    createInitialJigsawBoardLocalLayout,
    createInitialJigsawSubBoardLocalState,
    JigsawBoard,
    reshuffleJigsawBoardLocalLayout,
    saveJigsawSubBoardLocalState,
    type JigsawBoardBackgroundMode,
    type JigsawBoardLocalLayout,
    type JigsawBoardStats,
    type JigsawSubBoardLocalState,
} from '@umkehr/react-jigsaw-app';
import {
    formatJigsawCompletionPercent,
    jigsawLobbyCompletionPercent,
} from '@umkehr/react-jigsaw-app';
import {jigsawCrdtRuntime} from '@umkehr/react-jigsaw-app';
import {jigsawApp} from '@umkehr/react-jigsaw-app';
import {createInviteUrl} from './inviteUrl';
import {
    createPrivateJigsawMeshMetadata,
    loadPrivateJigsawMeshMetadata,
    mergePrivateJigsawMeshMetadata,
    savePrivateJigsawMeshMetadata,
    type PrivateJigsawMeshMetadata,
} from './meshPersistence';
import {ensureJigsawSessionArtifactsLoaded} from './privateGame';
import {saveJigsawGameSession} from './privateGamePersistence';
import {publicLobbyClient} from './publicLobbyClientForApp';
import {
    JigsawStrangersChat,
    JigsawStrangersCursors,
    JigsawStrangersPresence,
    useJigsawStrangersSocialLayer,
} from './JigsawStrangersSocial';
import {
    usePeerJsMeshSync,
    type MeshPeerInfo,
    type PeerMeshConnectionInfo,
    type PeerJsMeshSync,
    type PeerMeshState,
} from '@umkehr/react-crdt-architecture-peerjs-mesh';
import {runCachedPeerSelfTest, type PeerSelfTestStatus} from '@umkehr/peerjs';
import {useStore} from '@umkehr/react-crdt-app';
import type {ExternalStore, SerializedArtifact} from '@umkehr/crdt-app';
import {currentJigsawImage, type JigsawState} from '@umkehr/react-jigsaw-app';
import type {JigsawGameSession, JigsawGameSource, JigsawStrangersRoute} from './types';
import {peerSelfTestFailureMessage} from './peerSelfTestUi';
import {
    usePersistedGameSync,
    type PersistedGameSync,
    type PersistedSyncState,
} from './usePersistedGameSync';
import {PersistedGameClient} from './persistedGameClient';
import {
    loadPersistedCapability,
    persistedActorId,
    storePersistedCapability,
} from './persistedLocalState';

type JigsawHeaderNotice = {
    title: string;
    detail?: string;
};

export type PublicJigsawProgressReport = {
    completed: boolean;
    completionPercent: number;
};

const initialPublicProgressReport: PublicJigsawProgressReport = {
    completed: false,
    completionPercent: 0,
};

export function JigsawStrangersPlaying({
    session,
    source,
    persistedInviteToken,
    setRoute,
}: {
    session: JigsawGameSession;
    source: JigsawGameSource;
    persistedInviteToken?: string;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    if (session.transport === 'persisted') {
        return (
            <JigsawStrangersPersistedPlaying
                session={session}
                source={source}
                initialInviteToken={persistedInviteToken}
                setRoute={setRoute}
            />
        );
    }
    return <JigsawStrangersPeerPlaying session={session} source={source} setRoute={setRoute} />;
}

function JigsawStrangersPeerPlaying({
    session,
    source,
    setRoute,
}: {
    session: JigsawGameSession;
    source: JigsawGameSource;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const initialSession = useMemo(() => {
        ensureJigsawSessionArtifactsLoaded(session);
        return session;
    }, [session]);
    const sessionRef = useRef(initialSession);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [publicLobbyStatus, setPublicLobbyStatus] = useState<string | null>(null);
    const [inviteCopyStatus, setInviteCopyStatus] = useState<'idle' | 'copied' | 'fallback'>(
        'idle',
    );
    const [meshMetadata, setMeshMetadata] = useState<PrivateJigsawMeshMetadata | null>(() =>
        source === 'created' || source === 'created-private' || source === 'created-public'
            ? createPrivateJigsawMeshMetadata({gameId: initialSession.gameId})
            : null,
    );

    useEffect(() => {
        sessionRef.current = initialSession;
    }, [initialSession]);

    useEffect(() => {
        replaceCurrentUrlWithGame(initialSession.gameId);
    }, [initialSession.gameId]);

    useEffect(() => {
        if (
            !(
                source === 'created' ||
                source === 'created-private' ||
                source === 'created-public'
            ) ||
            !meshMetadata
        )
            return;
        savePrivateJigsawMeshMetadata(meshMetadata).catch(() => {});
    }, [meshMetadata, source]);

    useEffect(() => {
        if (meshMetadata) return;
        let cancelled = false;
        loadPrivateJigsawMeshMetadata(initialSession.gameId)
            .then((metadata) => {
                if (cancelled) return;
                setMeshMetadata(
                    metadata ?? createPrivateJigsawMeshMetadata({gameId: initialSession.gameId}),
                );
            })
            .catch(() => {
                if (!cancelled) {
                    setMeshMetadata(
                        createPrivateJigsawMeshMetadata({gameId: initialSession.gameId}),
                    );
                }
            });
        return () => {
            cancelled = true;
        };
    }, [initialSession.gameId, meshMetadata]);

    if (!meshMetadata) {
        return (
            <main className="jigsawStrangersScreen">
                <section className="jigsawStrangersPanel">
                    <p>Restoring private game...</p>
                </section>
            </main>
        );
    }

    return (
        <JigsawStrangersMeshPlaying
            initialSession={initialSession}
            source={source}
            meshMetadata={meshMetadata}
            saveError={saveError}
            setSaveError={setSaveError}
            publicLobbyStatus={publicLobbyStatus}
            setPublicLobbyStatus={setPublicLobbyStatus}
            inviteCopyStatus={inviteCopyStatus}
            setInviteCopyStatus={setInviteCopyStatus}
            sessionRef={sessionRef}
            setRoute={setRoute}
        />
    );
}

export function JigsawStrangersMeshPlaying({
    initialSession,
    source,
    meshMetadata,
    saveError,
    setSaveError,
    publicLobbyStatus,
    setPublicLobbyStatus,
    inviteCopyStatus,
    setInviteCopyStatus,
    sessionRef,
    setRoute,
}: {
    initialSession: JigsawGameSession;
    source: JigsawGameSource;
    meshMetadata: PrivateJigsawMeshMetadata;
    saveError: string | null;
    setSaveError(message: string | null): void;
    publicLobbyStatus: string | null;
    setPublicLobbyStatus(message: string | null): void;
    inviteCopyStatus: 'idle' | 'copied' | 'fallback';
    setInviteCopyStatus(status: 'idle' | 'copied' | 'fallback'): void;
    sessionRef: MutableRefObject<JigsawGameSession>;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [lobbyBootstrapPeers, setLobbyBootstrapPeers] = useState<
        Array<{peerId: string; actor: string}>
    >([]);
    const [publicLobbyAdmissionToken, setPublicLobbyAdmissionToken] = useState(
        meshMetadata.publicLobbyAdmissionToken,
    );
    const bootstrapPeers = useMemo(
        () => mergeBootstrapPeers(privateJigsawBootstrapPeers(meshMetadata), lobbyBootstrapPeers),
        [lobbyBootstrapPeers, meshMetadata],
    );
    const mesh = usePeerJsMeshSync<JigsawState>({
        actor: meshMetadata.localActor,
        docId: initialSession.gameId,
        initialDocument: initialSession.history.doc,
        initialArtifacts: initialSession.artifacts,
        protocol: jigsawMeshProtocol(initialSession.gameId),
        bootstrapPeers,
        onKnownPeersChange(peers) {
            const next = mergePrivateJigsawMeshMetadata(meshMetadata, {
                gameId: initialSession.gameId,
                localActor: meshMetadata.localActor,
                localPeerId: mesh.localPeerIdStore.getSnapshot(),
                knownPeers: peers.map((peer) => ({...peer, connected: true})),
                ...(publicLobbyAdmissionToken ? {publicLobbyAdmissionToken} : {}),
            });
            savePrivateJigsawMeshMetadata(next).catch(() => {});
        },
        onArtifacts(artifacts) {
            if (!artifacts.length) return;
            updatePrivateJigsawSessionRef(sessionRef, {
                artifacts: artifactsForSave(sessionRef.current.artifacts, artifacts),
            });
        },
    });
    const localPeerId = useStore(mesh.localPeerIdStore);
    const meshState = useStore(mesh.stateStore);
    const [publicExpiresAt, setPublicExpiresAt] = useState(initialSession.publicExpiresAt);
    const [publicCreateReady, setPublicCreateReady] = useState(
        source !== 'created-public' || Boolean(initialSession.publicCreatedAt),
    );
    const [publicCreateError, setPublicCreateError] = useState<string | null>(null);
    const publicCreateStarted = useRef(false);
    const publicResumeStarted = useRef(false);
    const latestPublicProgressRef = useRef<PublicJigsawProgressReport>(initialPublicProgressReport);
    const lastProgressReportRef = useRef<{
        gameId: string;
        peerId: string;
        admissionToken: string;
        completed: boolean;
        completionPercent: number;
    } | null>(null);

    useEffect(() => {
        if (!localPeerId) return;
        const next = mergePrivateJigsawMeshMetadata(meshMetadata, {
            gameId: initialSession.gameId,
            localActor: meshMetadata.localActor,
            localPeerId,
            ...(publicLobbyAdmissionToken ? {publicLobbyAdmissionToken} : {}),
        });
        savePrivateJigsawMeshMetadata(next).catch(() => {});
    }, [initialSession.gameId, localPeerId, meshMetadata, publicLobbyAdmissionToken]);

    useEffect(() => {
        if (source !== 'created-public') return;
        if (!localPeerId || publicCreateStarted.current || sessionRef.current.publicCreatedAt)
            return;
        const publicLobby = sessionRef.current.publicLobby;
        if (!publicLobby) {
            const message = 'Public lobby metadata is missing.';
            setPublicCreateError(message);
            setPublicLobbyStatus(message);
            return;
        }
        publicCreateStarted.current = true;
        const requestedGameId = initialSession.gameId;
        const createRequest = {
            kind: publicLobby.kind,
            gameId: requestedGameId,
            creatorPeerId: localPeerId,
            actor: meshMetadata.localActor,
            metadata: publicLobby.metadata,
        };
        publicLobbyClient()
            .createGame(createRequest)
            .then((result) => {
                const {game} = result;
                if (game.gameId !== requestedGameId) {
                    throw new Error(
                        `Lobby returned mismatched game id ${game.gameId}; expected ${requestedGameId}.`,
                    );
                }
                const next = updatePrivateJigsawSessionRef(sessionRef, {
                    publicCreatedAt: game.createdAt,
                    publicExpiresAt: game.expiresAt,
                });
                setPublicExpiresAt(game.expiresAt);
                setPublicLobbyAdmissionToken(result.admissionToken);
                setPublicLobbyStatus('Listed in public lobby');
                const nextMeshMetadata = mergePrivateJigsawMeshMetadata(meshMetadata, {
                    gameId: initialSession.gameId,
                    localActor: meshMetadata.localActor,
                    localPeerId,
                    publicLobbyAdmissionToken: result.admissionToken,
                });
                return saveJigsawGameSession(next)
                    .then(() => {
                        return savePrivateJigsawMeshMetadata(nextMeshMetadata);
                    })
                    .then(() => {
                        setPublicCreateReady(true);
                    });
            })
            .catch((error) => {
                const message = errorMessage(error);
                setPublicCreateError(message);
                setPublicLobbyStatus(`Public lobby setup failed: ${message}`);
            });
    }, [
        initialSession.gameId,
        localPeerId,
        meshMetadata,
        sessionRef,
        setPublicLobbyStatus,
        source,
    ]);

    useEffect(() => {
        if (source !== 'resumed-public' || initialSession.visibility !== 'public') return;
        if (!localPeerId || publicResumeStarted.current) return;
        if (publicExpiresAt && Date.parse(publicExpiresAt) <= Date.now()) return;
        if (!publicLobbyAdmissionToken) return;
        publicResumeStarted.current = true;
        publicLobbyClient()
            .resumeGame(initialSession.gameId, {
                peerId: localPeerId,
                actor: meshMetadata.localActor,
                admissionToken: publicLobbyAdmissionToken,
            })
            .then((result) => {
                if (result.game.gameId !== initialSession.gameId) {
                    throw new Error(
                        `Lobby returned mismatched game id ${result.game.gameId}; expected ${initialSession.gameId}.`,
                    );
                }
                const peers = result.bootstrapPeers
                    .filter((peer) => peer.actor)
                    .map((peer) => ({peerId: peer.peerId, actor: peer.actor!}));
                setLobbyBootstrapPeers(peers);
                setPublicExpiresAt(result.game.expiresAt);
                setPublicLobbyAdmissionToken(result.admissionToken);
                setPublicLobbyStatus('Rejoined public lobby');
                const next = mergePrivateJigsawMeshMetadata(meshMetadata, {
                    gameId: initialSession.gameId,
                    localActor: meshMetadata.localActor,
                    localPeerId,
                    knownPeers: peers.map((peer) => ({...peer, connected: false})),
                    publicLobbyAdmissionToken: result.admissionToken,
                });
                savePrivateJigsawMeshMetadata(next).catch(() => {});
            })
            .catch(() => {});
    }, [
        initialSession.gameId,
        initialSession.visibility,
        localPeerId,
        meshMetadata,
        publicExpiresAt,
        publicLobbyAdmissionToken,
        setPublicLobbyStatus,
        source,
    ]);

    const sendPublicHeartbeat = useCallback(
        (options: {dedupeProgress?: boolean} = {}) => {
            if (initialSession.visibility !== 'public') return;
            if (!localPeerId || !publicLobbyAdmissionToken) return;
            if (publicExpiresAt && Date.parse(publicExpiresAt) <= Date.now()) return;
            const progress = latestPublicProgressRef.current;
            const report = {
                gameId: initialSession.gameId,
                peerId: localPeerId,
                admissionToken: publicLobbyAdmissionToken,
                completed: progress.completed,
                completionPercent: progress.completionPercent,
            };
            const previous = lastProgressReportRef.current;
            if (
                options.dedupeProgress &&
                previous &&
                previous.gameId === report.gameId &&
                previous.peerId === report.peerId &&
                previous.admissionToken === report.admissionToken &&
                previous.completed === report.completed &&
                previous.completionPercent === report.completionPercent
            ) {
                return;
            }
            lastProgressReportRef.current = report;
            publicLobbyClient()
                .upsertPeer(initialSession.gameId, {
                    peerId: localPeerId,
                    actor: meshMetadata.localActor,
                    admissionToken: publicLobbyAdmissionToken,
                    completed: progress.completed,
                    completionPercent: progress.completionPercent,
                })
                .catch((error) => {
                    if (options.dedupeProgress) lastProgressReportRef.current = null;
                    const code = errorCode(error);
                    if (
                        progress.completed &&
                        (code === 'archived' ||
                            code === 'expired' ||
                            code === 'not_found' ||
                            code === 'full')
                    ) {
                        setPublicLobbyStatus('Public lobby listing closed');
                    }
                });
        },
        [
            initialSession.gameId,
            initialSession.visibility,
            localPeerId,
            meshMetadata.localActor,
            publicExpiresAt,
            publicLobbyAdmissionToken,
            setPublicLobbyStatus,
        ],
    );

    useEffect(() => {
        if (initialSession.visibility !== 'public' || !localPeerId || !publicExpiresAt) return;
        if (Date.parse(publicExpiresAt) <= Date.now()) return;
        if (!publicLobbyAdmissionToken) return;
        let cancelled = false;
        const heartbeat = () => {
            if (cancelled) return;
            sendPublicHeartbeat();
        };
        heartbeat();
        const interval = window.setInterval(heartbeat, 25_000);
        const onVisibility = () => {
            if (document.visibilityState === 'visible') heartbeat();
        };
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            cancelled = true;
            window.clearInterval(interval);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [
        initialSession.visibility,
        localPeerId,
        publicExpiresAt,
        publicLobbyAdmissionToken,
        sendPublicHeartbeat,
    ]);

    const saveHistory = useCallback(
        (history: JigsawGameSession['history']) => {
            const nextSession = updatePrivateJigsawSessionRef(sessionRef, {
                updatedAt: new Date().toISOString(),
                history,
            });
            mesh.setSnapshotDocument(history.doc);
            saveJigsawGameSession(nextSession)
                .then(() => setSaveError(null))
                .catch(() => setSaveError('Could not save the latest move.'));
        },
        [mesh, sessionRef, setSaveError],
    );

    const handlePublicProgressChange = useCallback(
        (progress: PublicJigsawProgressReport) => {
            latestPublicProgressRef.current = progress;
            sendPublicHeartbeat({dedupeProgress: true});
        },
        [sendPublicHeartbeat],
    );

    if (source === 'created-public' && !publicCreateReady) {
        return (
            <PublicGameSetupStatus
                gameId={initialSession.gameId}
                localPeerId={localPeerId}
                meshState={meshState}
                status={publicLobbyStatus}
                error={publicCreateError}
                continueUnlisted={() => setPublicCreateReady(true)}
                setRoute={setRoute}
            />
        );
    }

    return (
        <jigsawCrdtRuntime.Provider
            initial={initialSession.history}
            transport={mesh.transport}
            save={saveHistory}
        >
            <JigsawStrangersGame
                session={initialSession}
                source={source}
                mesh={mesh}
                saveError={saveError}
                publicLobbyStatus={publicLobbyStatus}
                inviteCopyStatus={inviteCopyStatus}
                setInviteCopyStatus={setInviteCopyStatus}
                localActor={meshMetadata.localActor}
                onPublicProgressChange={handlePublicProgressChange}
                setRoute={setRoute}
            />
        </jigsawCrdtRuntime.Provider>
    );
}

function JigsawStrangersPersistedPlaying({
    session,
    source,
    initialInviteToken,
    setRoute,
}: {
    session: JigsawGameSession;
    source: JigsawGameSource;
    initialInviteToken?: string;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const client = useMemo(() => new PersistedGameClient(), []);
    const [actor, setActor] = useState<string | null>(null);
    const [inviteToken, setInviteToken] = useState<string | null>(initialInviteToken ?? null);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [inviteCopyStatus, setInviteCopyStatus] = useState<'idle' | 'copied' | 'fallback'>(
        'idle',
    );
    const sessionRef = useRef(session);

    useEffect(() => {
        ensureJigsawSessionArtifactsLoaded(session);
        sessionRef.current = session;
        replaceCurrentUrlWithGame(session.gameId);
        void Promise.all([
            persistedActorId(client.baseUrl, session.gameId),
            initialInviteToken
                ? storePersistedCapability(client.baseUrl, session.gameId, initialInviteToken).then(
                      () => initialInviteToken,
                  )
                : loadPersistedCapability(client.baseUrl, session.gameId),
        ]).then(([nextActor, storedInvite]) => {
            setActor(nextActor);
            setInviteToken(storedInvite);
        });
    }, [client.baseUrl, initialInviteToken, session]);

    if (!actor) {
        return (
            <main className="jigsawStrangersScreen">
                <section className="jigsawStrangersPanel">
                    <p>Restoring persisted game...</p>
                </section>
            </main>
        );
    }

    return (
        <JigsawStrangersPersistedRuntime
            session={session}
            source={source}
            actor={actor}
            client={client}
            inviteToken={inviteToken}
            setInviteToken={setInviteToken}
            sessionRef={sessionRef}
            saveError={saveError}
            setSaveError={setSaveError}
            inviteCopyStatus={inviteCopyStatus}
            setInviteCopyStatus={setInviteCopyStatus}
            setRoute={setRoute}
        />
    );
}

function JigsawStrangersPersistedRuntime({
    session,
    source,
    actor,
    client,
    inviteToken,
    setInviteToken,
    sessionRef,
    saveError,
    setSaveError,
    inviteCopyStatus,
    setInviteCopyStatus,
    setRoute,
}: {
    session: JigsawGameSession;
    source: JigsawGameSource;
    actor: string;
    client: PersistedGameClient;
    inviteToken: string | null;
    setInviteToken(token: string): void;
    sessionRef: MutableRefObject<JigsawGameSession>;
    saveError: string | null;
    setSaveError(message: string | null): void;
    inviteCopyStatus: 'idle' | 'copied' | 'fallback';
    setInviteCopyStatus(status: 'idle' | 'copied' | 'fallback'): void;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const sync = usePersistedGameSync({
        gameId: session.gameId,
        actor,
        initialDocument: session.history.doc,
        client,
        inviteToken,
    });
    const saveHistory = useCallback(
        (history: JigsawGameSession['history']) => {
            const next = updatePrivateJigsawSessionRef(sessionRef, {
                updatedAt: new Date().toISOString(),
                history,
            });
            sync.setSnapshotDocument(history.doc);
            saveJigsawGameSession(next)
                .then(() => setSaveError(null))
                .catch(() => setSaveError('Could not save the latest move.'));
        },
        [sessionRef, setSaveError, sync],
    );
    const createInvite = useCallback(async () => {
        const {invite} = await client.createInvite(session.gameId);
        await storePersistedCapability(client.baseUrl, session.gameId, invite.token);
        setInviteToken(invite.token);
        return client.inviteUrl(window.location.href, session.gameId, invite.token);
    }, [client, session.gameId, setInviteToken]);
    const inviteUrl = inviteToken
        ? client.inviteUrl(window.location.href, session.gameId, inviteToken)
        : null;

    return (
        <jigsawCrdtRuntime.Provider
            initial={session.history}
            transport={sync.transport}
            save={saveHistory}
        >
            <JigsawStrangersGame
                session={session}
                source={source}
                mesh={sync}
                persistedInvite={{url: inviteUrl, create: createInvite}}
                saveError={saveError}
                inviteCopyStatus={inviteCopyStatus}
                setInviteCopyStatus={setInviteCopyStatus}
                localActor={actor}
                setRoute={setRoute}
            />
        </jigsawCrdtRuntime.Provider>
    );
}

function PublicGameSetupStatus({
    gameId,
    localPeerId,
    meshState,
    status,
    error,
    continueUnlisted,
    setRoute,
}: {
    gameId: string;
    localPeerId: string | null;
    meshState: PeerMeshState;
    status: string | null;
    error: string | null;
    continueUnlisted(): void;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    return (
        <main className="jigsawStrangersScreen">
            <section
                className="jigsawStrangersPanel"
                aria-labelledby="jigsaw-strangers-public-setup-title"
            >
                <div className="jigsawStrangersTitleRow">
                    <button
                        type="button"
                        className="jigsawStrangersTextButton"
                        onClick={() => setRoute({kind: 'home'})}
                    >
                        Cancel
                    </button>
                    <h1 id="jigsaw-strangers-public-setup-title">Setting Up Public Game</h1>
                </div>
                <dl className="jigsawStrangersFacts">
                    <div>
                        <dt>Game</dt>
                        <dd>{gameId}</dd>
                    </div>
                    <div>
                        <dt>Peer</dt>
                        <dd>{localPeerId ?? 'Opening...'}</dd>
                    </div>
                    <div>
                        <dt>Status</dt>
                        <dd>
                            {error
                                ? 'Could not list game'
                                : (status ?? publicSetupStatus(meshState, localPeerId))}
                        </dd>
                    </div>
                </dl>
                {error ? (
                    <p className="jigsawStrangersFormError" role="alert">
                        {error}
                    </p>
                ) : (
                    <p className="jigsawStrangersFormStatus" role="status">
                        {status ?? publicSetupStatus(meshState, localPeerId)}
                    </p>
                )}
                {error ? (
                    <div className="jigsawStrangersActions">
                        <button type="button" onClick={continueUnlisted}>
                            Continue unlisted
                        </button>
                        <button
                            type="button"
                            onClick={() => setRoute({kind: 'create', visibility: 'public'})}
                        >
                            Try again
                        </button>
                        <button type="button" onClick={() => setRoute({kind: 'home'})}>
                            Home
                        </button>
                    </div>
                ) : null}
            </section>
        </main>
    );
}

function publicSetupStatus(meshState: PeerMeshState, localPeerId: string | null) {
    if (meshState.kind === 'error') return meshState.message;
    if (!localPeerId) return 'Opening PeerJS...';
    return 'Listing game in public lobby...';
}

export function JigsawStrangersGame({
    session,
    source,
    mesh,
    persistedInvite,
    saveError,
    publicLobbyStatus,
    inviteCopyStatus,
    setInviteCopyStatus,
    localActor,
    onPublicProgressChange,
    setRoute,
}: {
    session: JigsawGameSession;
    source: JigsawGameSource;
    mesh: PeerJsMeshSync<JigsawState> | PersistedGameSync;
    persistedInvite?: {url: string | null; create(): Promise<string>};
    saveError: string | null;
    publicLobbyStatus?: string | null;
    inviteCopyStatus: 'idle' | 'copied' | 'fallback';
    setInviteCopyStatus(status: 'idle' | 'copied' | 'fallback'): void;
    localActor: string;
    onPublicProgressChange?(progress: PublicJigsawProgressReport): void;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const editor = jigsawCrdtRuntime.useEditorContext();
    const meshState = useStore(
        mesh.stateStore as ExternalStore<PeerMeshState | PersistedSyncState>,
    );
    const reconciledSnapshot = useStore(mesh.snapshotStore);
    const connections = useStore(mesh.connectionsStore as ExternalStore<PeerMeshConnectionInfo[]>);
    const knownPeers = useStore(mesh.knownPeersStore as ExternalStore<MeshPeerInfo[]>);
    const localPeerId = useStore(mesh.localPeerIdStore);
    const [showPreviewImage, setShowPreviewImage] = useState(false);
    const [localLayout, setLocalLayout] = useState<JigsawBoardLocalLayout>(() =>
        createInitialJigsawBoardLocalLayout(),
    );
    const subBoardLocalStorageKey = `jigsaw-strangers:${session.gameId}`;
    const [subBoardLocalState, setSubBoardLocalState] = useState<JigsawSubBoardLocalState>(() =>
        createInitialJigsawSubBoardLocalState(subBoardLocalStorageKey),
    );
    const [stats, setStats] = useState<JigsawBoardStats | null>(null);
    const previousPublicProgressRef = useRef<PublicJigsawProgressReport | null>(null);
    const [clueRequestId, setClueRequestId] = useState(0);
    const [boardBackgroundMode, setBoardBackgroundMode] =
        useState<JigsawBoardBackgroundMode>('light');
    const [peerSelfTest, setPeerSelfTest] = useState<PeerSelfTestStatus | null>(null);
    const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
    const headerMenuId = useId();
    const inviteUrl = persistedInvite
        ? (persistedInvite.url ?? '')
        : createInviteUrl(
              typeof window === 'undefined' ? 'http://localhost/' : window.location.href,
              {gameId: session.gameId, peerId: localPeerId ?? 'peer-pending'},
          );
    const openConnections = connections.filter((connection) => connection.open).length;
    const inviteReady = persistedInvite ? true : Boolean(localPeerId);
    const peerSelfTestFailure = peerSelfTest?.kind === 'failed' ? peerSelfTest : null;
    const inviteDisabledByPeerSelfTest = !persistedInvite && Boolean(peerSelfTestFailure);
    const inviteDisabled = !inviteReady || inviteDisabledByPeerSelfTest;
    const inviteTitle = peerSelfTestFailure
        ? peerSelfTestFailureMessage(peerSelfTestFailure)
        : persistedInvite && !persistedInvite.url
          ? 'Create a new server invite.'
          : inviteReady
            ? inviteUrl
            : 'Invite will be ready after PeerJS connects.';
    const statusNotices = headerStatusNotices({
        inviteCopyStatus,
        publicLobbyStatus,
    });
    const errorNotices = headerErrorNotices({
        inviteReady,
        inviteCopyStatus,
        inviteUrl,
        saveError,
        publicLobbyStatus,
        meshState,
        peerSelfTestFailure,
    });
    const history = editor.useLocalHistory();
    const social = useJigsawStrangersSocialLayer({
        editor,
        localActor,
        connections,
        knownPeers,
        enabled: meshState.kind === 'ready' || meshState.kind === 'joining',
    });
    const attribution = currentJigsawImage()?.catalogAttribution;

    useEffect(() => {
        if (!reconciledSnapshot) return;
        if (!sameCrdtDocumentContents(history.doc, reconciledSnapshot)) {
            editor.replaceRemoteDocument(reconciledSnapshot);
        }
        mesh.consumeSnapshotDocument();
    }, [editor, history.doc, mesh, reconciledSnapshot]);

    useEffect(() => {
        const timeout = window.setTimeout(
            () => saveJigsawSubBoardLocalState(subBoardLocalStorageKey, subBoardLocalState),
            150,
        );
        return () => window.clearTimeout(timeout);
    }, [subBoardLocalState, subBoardLocalStorageKey]);

    useEffect(() => {
        const flush = () =>
            saveJigsawSubBoardLocalState(subBoardLocalStorageKey, subBoardLocalState);
        const onVisibility = () => {
            if (document.visibilityState === 'hidden') flush();
        };
        window.addEventListener('pagehide', flush);
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            window.removeEventListener('pagehide', flush);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [subBoardLocalState, subBoardLocalStorageKey]);

    useEffect(() => {
        if (!stats) return;
        const progress = publicProgressReportFromStats(stats);
        const previous = previousPublicProgressRef.current;
        previousPublicProgressRef.current = progress;
        if (
            !previous ||
            previous.completed !== progress.completed ||
            previous.completionPercent !== progress.completionPercent
        ) {
            onPublicProgressChange?.(progress);
        }
    }, [onPublicProgressChange, stats]);

    useEffect(() => {
        let cancelled = false;
        if (persistedInvite) return;
        runCachedPeerSelfTest().then((result) => {
            if (!cancelled) setPeerSelfTest(result);
        });
        return () => {
            cancelled = true;
        };
    }, [persistedInvite]);

    return (
        <main className="jigsawStrangersGameShell">
            <header className="jigsawStrangersHeader">
                <strong className="jigsawStrangersHeaderTitle">{session.title}</strong>
                <button
                    type="button"
                    className="jigsawStrangersMenuButton"
                    aria-label="Jigsaw menu"
                    aria-expanded={headerMenuOpen}
                    aria-controls={headerMenuId}
                    onClick={() => setHeaderMenuOpen((current) => !current)}
                >
                    <span aria-hidden="true" />
                    <span aria-hidden="true" />
                    <span aria-hidden="true" />
                </button>
                <div
                    id={headerMenuId}
                    className={
                        headerMenuOpen
                            ? 'jigsawStrangersHeaderMenu open'
                            : 'jigsawStrangersHeaderMenu'
                    }
                >
                    <div className="jigsawStrangersHeaderInfo">
                        <span>{sourceLabel(source)}</span>
                        {stats ? (
                            <span>{formatJigsawCompletionPercent(stats.completionRatio)}</span>
                        ) : null}
                        {stats?.contribution ? (
                            <span>
                                You: {stats.contribution.localCreatedConnections}/
                                {stats.contribution.totalCreatedConnections} joins
                            </span>
                        ) : null}
                        {stats?.completed ? (
                            <span className="jigsawCompletedBadge">Completed</span>
                        ) : null}
                        <span>{meshStatusLabel(meshState, openConnections)}</span>
                    </div>
                    <div className="jigsawStrangersHeaderActions">
                        <JigsawStrangersHeaderNotices
                            statuses={statusNotices}
                            errors={errorNotices}
                        />
                        <JigsawStrangersPresence
                            state={social.state}
                            localActor={localActor}
                            localProfile={social.localProfile}
                            updateLocalName={social.updateLocalName}
                        />
                        <JigsawStrangersChat
                            state={social.state}
                            localActor={localActor}
                            open={social.chatOpen}
                            setOpen={social.setChatOpen}
                            sendChat={social.sendChat}
                        />
                        <button
                            type="button"
                            className={showPreviewImage ? 'active' : undefined}
                            aria-pressed={showPreviewImage}
                            onClick={() => setShowPreviewImage((current) => !current)}
                        >
                            {showPreviewImage ? 'Hide preview' : 'Show preview'}
                        </button>
                        <button
                            type="button"
                            onClick={() =>
                                setLocalLayout((current) =>
                                    reshuffleJigsawBoardLocalLayout(current, editor.latest()),
                                )
                            }
                        >
                            Reshuffle
                        </button>
                        {/* Disabling for now
                            <button
                            type="button"
                            onClick={() => setClueRequestId((current) => current + 1)}
                            disabled={!stats?.hasClue}
                        >
                            Clue
                        </button>*/}
                        <button
                            type="button"
                            className={
                                inviteDisabledByPeerSelfTest
                                    ? 'jigsawStrangersInviteBlocked'
                                    : undefined
                            }
                            disabled={inviteDisabled}
                            title={inviteTitle}
                            onClick={() => {
                                if (persistedInvite && !persistedInvite.url) {
                                    void persistedInvite
                                        .create()
                                        .then((createdUrl) =>
                                            copyInvite(createdUrl, setInviteCopyStatus),
                                        )
                                        .catch(() => setInviteCopyStatus('fallback'));
                                    return;
                                }
                                copyInvite(inviteUrl, setInviteCopyStatus);
                            }}
                        >
                            {persistedInvite && !persistedInvite.url
                                ? 'Create invite'
                                : 'Copy invite'}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                replaceCurrentUrlWithHome();
                                setRoute({kind: 'home'});
                            }}
                        >
                            Home
                        </button>
                    </div>
                </div>
            </header>
            <JigsawBoard
                editor={editor}
                showPreviewImage={showPreviewImage}
                localLayout={localLayout}
                onLocalLayoutChange={setLocalLayout}
                subBoardLocalState={subBoardLocalState}
                onSubBoardLocalStateChange={setSubBoardLocalState}
                clueRequestId={clueRequestId}
                onStatsChange={setStats}
                onPieceMoved={({piece: _piece, ...event}) =>
                    social.sendCursor({...event, dragging: false})
                }
                boardBackgroundMode={boardBackgroundMode}
                onBoardBackgroundModeChange={setBoardBackgroundMode}
                localActor={localActor}
                overlay={({boardToViewport, subBoardToViewport, viewportSize}) => (
                    <JigsawStrangersCursors
                        state={social.state}
                        localActor={localActor}
                        boardToViewport={boardToViewport}
                        subBoardToViewport={subBoardToViewport}
                        viewportSize={viewportSize}
                    />
                )}
                className="jigsawStrangersBoard"
            />
            {attribution ? (
                <aside className="jigsawStrangersAttribution" aria-label="Image attribution">
                    <a href={attribution.sourceUrl} target="_blank" rel="noreferrer">
                        {attribution.title}
                    </a>
                    <span>{attribution.credit}</span>
                    <span>{attribution.license}</span>
                </aside>
            ) : null}
        </main>
    );
}

function JigsawStrangersHeaderNotices({
    statuses,
    errors,
}: {
    statuses: readonly JigsawHeaderNotice[];
    errors: readonly JigsawHeaderNotice[];
}) {
    const hasErrors = errors.length > 0;
    const notices = hasErrors ? errors : statuses;
    if (!notices.length) return null;

    const summary = hasErrors
        ? `${errors.length} ${errors.length === 1 ? 'error' : 'errors'}`
        : statuses.length === 1
          ? statuses[0]!.title
          : `${statuses.length} updates`;
    const detailSummary = notices.map(noticeText).join('; ');
    const accessibleSummary =
        hasErrors || notices.length > 1 || notices.some((notice) => notice.detail)
            ? `${summary}: ${detailSummary}`
            : summary;

    return (
        <div
            className={
                hasErrors ? 'jigsawStrangersHeaderNotices error' : 'jigsawStrangersHeaderNotices'
            }
        >
            <div
                className="jigsawStrangersHeaderNoticeSummary"
                role={hasErrors ? 'alert' : 'status'}
                tabIndex={0}
                aria-label={accessibleSummary}
            >
                {summary}
            </div>
            <div className="jigsawStrangersHeaderNoticePanel">
                <strong>{hasErrors ? 'Errors' : 'Updates'}</strong>
                <ul>
                    {notices.map((notice, index) => (
                        <li key={`${notice.title}:${index}`}>
                            <span className="jigsawStrangersHeaderNoticeTitle">
                                {notice.title}
                                {notice.detail ? ':' : null}
                            </span>
                            {notice.detail ? (
                                <span className="jigsawStrangersHeaderNoticeDetail">
                                    {notice.detail}
                                </span>
                            ) : null}
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    );
}

function headerStatusNotices({
    inviteCopyStatus,
    publicLobbyStatus,
}: {
    inviteCopyStatus: 'idle' | 'copied' | 'fallback';
    publicLobbyStatus?: string | null;
}) {
    const notices: JigsawHeaderNotice[] = [];
    if (inviteCopyStatus === 'copied') notices.push({title: 'Invite copied'});
    if (publicLobbyStatus && !publicLobbyStatusIsError(publicLobbyStatus)) {
        notices.push({title: publicLobbyStatus});
    }
    return notices;
}

function headerErrorNotices({
    inviteReady,
    inviteCopyStatus,
    inviteUrl,
    saveError,
    publicLobbyStatus,
    meshState,
    peerSelfTestFailure,
}: {
    inviteReady: boolean;
    inviteCopyStatus: 'idle' | 'copied' | 'fallback';
    inviteUrl: string;
    saveError: string | null;
    publicLobbyStatus?: string | null;
    meshState: PeerMeshState | PersistedSyncState;
    peerSelfTestFailure: Extract<PeerSelfTestStatus, {kind: 'failed'}> | null;
}) {
    const notices: JigsawHeaderNotice[] = [];
    if (inviteCopyStatus === 'fallback' && inviteReady) {
        notices.push({title: 'Copy failed', detail: inviteUrl});
    }
    if (saveError) notices.push({title: saveError});
    if (publicLobbyStatus && publicLobbyStatusIsError(publicLobbyStatus)) {
        notices.push({title: publicLobbyStatus});
    }
    if (meshState.kind === 'error') {
        notices.push({title: 'Connection issue', detail: meshState.message});
    }
    if (peerSelfTestFailure) {
        notices.push({
            title: 'Peer-to-peer unavailable',
            detail: peerSelfTestFailureMessage(peerSelfTestFailure),
        });
    }
    return notices;
}

function publicLobbyStatusIsError(message: string) {
    return (
        message === 'Public lobby metadata is missing.' ||
        message.startsWith('Public lobby setup failed:')
    );
}

function noticeText(notice: JigsawHeaderNotice) {
    return notice.detail ? `${notice.title}: ${notice.detail}` : notice.title;
}

function sameCrdtDocumentContents<TState>(
    left: import('@umkehr/crdt').CrdtDocument<TState>,
    right: import('@umkehr/crdt').CrdtDocument<TState>,
) {
    return (
        JSON.stringify(left.state) === JSON.stringify(right.state) &&
        JSON.stringify(left.meta) === JSON.stringify(right.meta) &&
        JSON.stringify(left.pending) === JSON.stringify(right.pending)
    );
}

export function jigsawMeshProtocol(gameId: string) {
    return {
        docId: gameId,
        tagKey: jigsawApp.tagKey,
        schema: jigsawApp.schema,
        leafPlugins: jigsawApp.leafPlugins,
        validateState: jigsawApp.validateState,
    };
}

export function privateJigsawBootstrapPeers(meshMetadata: PrivateJigsawMeshMetadata) {
    return meshMetadata.knownPeers
        .filter((peer) => peer.actor && peer.peerId !== meshMetadata.lastLocalPeerId)
        .map((peer) => ({peerId: peer.peerId, actor: peer.actor!}));
}

function mergeBootstrapPeers(
    saved: Array<{peerId: string; actor: string}>,
    lobby: Array<{peerId: string; actor: string}>,
) {
    const peers = new Map<string, {peerId: string; actor: string}>();
    for (const peer of saved) peers.set(peer.peerId, peer);
    for (const peer of lobby) peers.set(peer.peerId, peer);
    return [...peers.values()];
}

function sourceLabel(source: JigsawGameSource) {
    if (source === 'created') return 'Created locally';
    if (source === 'created-private') return 'Created privately';
    if (source === 'created-public') return 'Created public locally';
    if (source === 'resumed') return 'Resumed locally';
    if (source === 'resumed-private') return 'Resumed private save';
    if (source === 'resumed-public') return 'Resumed public save';
    if (source === 'joined-public') return 'Joined public game';
    if (source === 'created-persisted') return 'Created persisted game';
    if (source === 'resumed-persisted') return 'Resumed persisted game';
    if (source === 'joined-persisted') return 'Joined persisted game';
    return 'Joined by invite';
}

function meshStatusLabel(state: PeerMeshState | PersistedSyncState, openConnections: number) {
    if (state.kind === 'initializing') return 'Connecting';
    if (state.kind === 'error') return 'Connection issue';
    if (state.kind === 'offline') return 'Offline';
    if (state.kind === 'reconnecting') return 'Reconnecting';
    if (!('peerId' in state)) return openConnections ? 'Server connected' : 'Server connection';
    if (openConnections > 0) return `${openConnections + 1} peers`;
    return 'Invite ready';
}

export function publicProgressReportFromStats(
    stats: Pick<JigsawBoardStats, 'completed' | 'completionRatio'>,
) {
    return {
        completed: stats.completed,
        completionPercent: jigsawLobbyCompletionPercent(stats.completionRatio, stats.completed),
    };
}

function copyInvite(
    url: string,
    setInviteCopyStatus: (status: 'idle' | 'copied' | 'fallback') => void,
) {
    if (!navigator.clipboard?.writeText) {
        setInviteCopyStatus('fallback');
        return;
    }
    navigator.clipboard
        .writeText(url)
        .then(() => setInviteCopyStatus('copied'))
        .catch(() => setInviteCopyStatus('fallback'));
}

export function replaceCurrentUrlWithGame(gameId: string) {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('game', gameId);
    window.history.replaceState(window.history.state, '', url);
}

function replaceCurrentUrlWithHome() {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    window.history.replaceState(window.history.state, '', url);
}

function errorMessage(error: unknown) {
    return error instanceof Error && error.message ? error.message : String(error);
}

function errorCode(error: unknown) {
    return typeof error === 'object' && error !== null && 'code' in error
        ? (error as {code?: unknown}).code
        : undefined;
}

function artifactsForSave(
    current: readonly SerializedArtifact[],
    incoming: readonly SerializedArtifact[],
) {
    const byId = new Map(current.map((artifact) => [artifact.id, artifact]));
    for (const artifact of incoming) byId.set(artifact.id, artifact);
    return [...byId.values()];
}

function updatePrivateJigsawSessionRef(
    sessionRef: MutableRefObject<JigsawGameSession>,
    patch: Partial<JigsawGameSession>,
) {
    const nextSession = {
        ...sessionRef.current,
        ...patch,
    };
    sessionRef.current = nextSession;
    return nextSession;
}
