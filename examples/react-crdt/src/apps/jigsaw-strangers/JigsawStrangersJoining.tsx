import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {jigsawCrdtRuntime} from '../jigsaw/JigsawApp';
import type {JigsawState} from '../jigsaw/model';
import {usePeerJsMeshSync, type PeerMeshState} from '../../lib/peerjs/usePeerJsMeshSync';
import {useStore} from '../../lib/store';
import type {SerializedArtifact} from '../../lib/artifacts';
import {
    createPrivateJigsawMeshMetadata,
    loadPrivateJigsawMeshMetadata,
    mergePrivateJigsawMeshMetadata,
    savePrivateJigsawMeshMetadata,
    type PrivateJigsawMeshMetadata,
} from './meshPersistence';
import {privateJigsawSessionFromRemoteSnapshot} from './meshSession';
import {ensurePrivateJigsawSessionArtifactsLoaded} from './privateGame';
import {
    loadJigsawGameSession,
    saveJigsawGameSession,
} from './privateGamePersistence';
import {JigsawStrangersGame, jigsawMeshProtocol} from './JigsawStrangersPlaying';
import type {JigsawGameSession, JigsawStrangersRoute} from './types';

type JoinInit = {
    kind: 'ready';
    metadata: PrivateJigsawMeshMetadata;
    savedSession: JigsawGameSession | null;
} | {
    kind: 'error';
    stage: PrivateJoinStage;
};

type ReadyJoinInit = Extract<JoinInit, {kind: 'ready'}>;

type PrivateJoinStage =
    | {kind: 'loading-local'; gameId: string; peerId: string}
    | {kind: 'opening-peer'; gameId: string; peerId: string}
    | {kind: 'connecting'; gameId: string; peerId: string; localPeerId?: string}
    | {kind: 'waiting-for-snapshot'; gameId: string; peerId: string; localPeerId: string}
    | {kind: 'requesting-artifacts'; gameId: string; peerId: string; missingCount?: number}
    | {kind: 'saving'; gameId: string}
    | {kind: 'playing'}
    | {kind: 'error'; gameId: string; peerId: string; message: string};

const privateJoinLogPrefix = '[Jigsaw private join]';

export function JigsawStrangersJoining({
    gameId,
    peerId,
    setRoute,
}: {
    gameId: string;
    peerId: string;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [init, setInit] = useState<JoinInit | null>(null);

    useEffect(() => {
        let cancelled = false;
        console.info(`${privateJoinLogPrefix} Loading local join state`, {gameId, invitePeerId: peerId});
        Promise.all([loadPrivateJigsawMeshMetadata(gameId), loadJigsawGameSession(gameId)])
            .then(([metadata, savedSession]) => {
                if (cancelled) return;
                if (metadata?.lastLocalPeerId === peerId) {
                    console.warn(`${privateJoinLogPrefix} Invite points at this browser session`, {
                        gameId,
                        invitePeerId: peerId,
                        lastLocalPeerId: metadata.lastLocalPeerId,
                    });
                    setInit({
                        kind: 'error',
                        stage: {
                            kind: 'error',
                            gameId,
                            peerId,
                            message: 'This invite points at this browser session. Open it in a separate browser profile or copy an invite from another connected player.',
                        },
                    });
                    return;
                }
                console.info(`${privateJoinLogPrefix} Local join state loaded`, {
                    gameId,
                    invitePeerId: peerId,
                    hasSavedSession: Boolean(savedSession),
                    savedArtifactCount: savedSession?.artifacts.length ?? 0,
                    savedTitle: savedSession?.title,
                    knownPeerCount: metadata?.knownPeers.length ?? 0,
                    lastLocalPeerId: metadata?.lastLocalPeerId,
                    lastBootstrapPeerId: metadata?.lastBootstrapPeerId,
                });
                setInit({
                    kind: 'ready',
                    metadata: metadata ?? createPrivateJigsawMeshMetadata({gameId}),
                    savedSession,
                });
            })
            .catch((error) => {
                if (!cancelled) {
                    console.warn(`${privateJoinLogPrefix} Could not load local join state; starting fresh`, {
                        gameId,
                        invitePeerId: peerId,
                        error: errorMessage(error),
                    });
                    setInit({
                        kind: 'ready',
                        metadata: createPrivateJigsawMeshMetadata({gameId}),
                        savedSession: null,
                    });
                }
            });
        return () => {
            cancelled = true;
        };
    }, [gameId, peerId]);

    if (!init) {
        return (
            <JoiningStatus
                stage={{kind: 'loading-local', gameId, peerId}}
                setRoute={setRoute}
            />
        );
    }

    if (init.kind === 'error') {
        return <JoiningStatus stage={init.stage} setRoute={setRoute} />;
    }

    return <JigsawStrangersJoiningLoaded gameId={gameId} peerId={peerId} init={init} setRoute={setRoute} />;
}

function JigsawStrangersJoiningLoaded({
    gameId,
    peerId,
    init,
    setRoute,
}: {
    gameId: string;
    peerId: string;
    init: ReadyJoinInit;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [session, setSession] = useState<JigsawGameSession | null>(() => init.savedSession);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [inviteCopyStatus, setInviteCopyStatus] = useState<'idle' | 'copied' | 'fallback'>('idle');
    const [joinStage, setJoinStage] = useState<PrivateJoinStage | null>(() =>
        init.savedSession ? {kind: 'playing'} : null,
    );
    const sessionRef = useRef<JigsawGameSession | null>(init.savedSession);
    const initialArtifacts = useMemo(() => init.savedSession?.artifacts ?? [], [init.savedSession]);
    const joinStartLogged = useRef(false);

    const mesh = usePeerJsMeshSync<JigsawState>({
        actor: init.metadata.localActor,
        docId: gameId,
        initialDocument: init.savedSession?.history.doc,
        initialArtifacts,
        protocol: jigsawMeshProtocol(gameId),
        invitePeerId: peerId,
        onKnownPeersChange(peers) {
            console.info(`${privateJoinLogPrefix} Known peers changed`, {
                gameId,
                invitePeerId: peerId,
                peers: peers.map((peer) => ({peerId: peer.peerId, actor: peer.actor})),
            });
            const next = mergePrivateJigsawMeshMetadata(init.metadata, {
                gameId,
                localActor: init.metadata.localActor,
                localPeerId: mesh.localPeerIdStore.getSnapshot(),
                knownPeers: peers.map((peer) => ({...peer, connected: peer.peerId === peerId})),
                lastBootstrapPeerId: peerId,
            });
            savePrivateJigsawMeshMetadata(next).catch((error) => {
                console.warn(`${privateJoinLogPrefix} Could not save known peer metadata`, {
                    gameId,
                    invitePeerId: peerId,
                    error: errorMessage(error),
                });
            });
        },
        onArtifacts(artifacts) {
            console.info(`${privateJoinLogPrefix} Received requested artifacts`, {
                gameId,
                invitePeerId: peerId,
                hasSession: Boolean(sessionRef.current),
                artifacts: summarizeArtifacts(artifacts),
            });
            if (!artifacts.length || !sessionRef.current) return;
            sessionRef.current = {
                ...sessionRef.current,
                artifacts: artifactsForSave(sessionRef.current.artifacts, artifacts),
            };
        },
        onSnapshotReady(document, artifacts) {
            try {
                console.info(`${privateJoinLogPrefix} Snapshot ready`, {
                    gameId,
                    invitePeerId: peerId,
                    pendingUpdateCount: document.pending.length,
                    artifacts: summarizeArtifacts(artifacts),
                });
                setJoinStage({kind: 'saving', gameId});
                const nextSession = privateJigsawSessionFromRemoteSnapshot({
                    gameId,
                    document,
                    artifacts,
                    savedSession: init.savedSession,
                });
                ensurePrivateJigsawSessionArtifactsLoaded(nextSession);
                sessionRef.current = nextSession;
                saveJigsawGameSession(nextSession)
                    .then(() => {
                        console.info(`${privateJoinLogPrefix} Saved joined puzzle`, {
                            gameId,
                            title: nextSession.title,
                            artifactCount: nextSession.artifacts.length,
                        });
                        setSaveError(null);
                    })
                    .catch((error) => {
                        console.warn(`${privateJoinLogPrefix} Could not save joined puzzle`, {
                            gameId,
                            invitePeerId: peerId,
                            error: errorMessage(error),
                        });
                        setSaveError('Could not save the joined puzzle.');
                    });
                setSession(nextSession);
                setJoinStage({kind: 'playing'});
            } catch (error) {
                console.warn(`${privateJoinLogPrefix} Could not load puzzle snapshot`, {
                    gameId,
                    invitePeerId: peerId,
                    error: errorMessage(error),
                });
                setJoinStage({
                    kind: 'error',
                    gameId,
                    peerId,
                    message: `Could not load the puzzle snapshot: ${errorMessage(error)}`,
                });
            }
        },
    });

    const meshState = useStore(mesh.stateStore);
    const localPeerId = useStore(mesh.localPeerIdStore);
    const knownPeers = useStore(mesh.knownPeersStore);
    const connections = useStore(mesh.connectionsStore);
    const effectiveJoinStage: PrivateJoinStage = session
        ? {kind: 'playing'}
        : joinStage ?? joiningStage({gameId, peerId, localPeerId, meshState});
    const joinStageLogKey = JSON.stringify({
        stage: summarizePrivateJoinStage(effectiveJoinStage),
        meshState: summarizeMeshState(meshState),
    });
    const connectionLog = useMemo(
        () => connections.map(summarizeConnection),
        [connections],
    );
    const connectionLogKey = useMemo(() => JSON.stringify(connectionLog), [connectionLog]);

    useEffect(() => {
        if (joinStartLogged.current) return;
        joinStartLogged.current = true;
        console.info(`${privateJoinLogPrefix} Starting invite mesh join`, {
            gameId,
            invitePeerId: peerId,
            hasSavedSession: Boolean(init.savedSession),
            initialArtifactCount: initialArtifacts.length,
            knownPeerCount: init.metadata.knownPeers.length,
            localActor: init.metadata.localActor,
            lastLocalPeerId: init.metadata.lastLocalPeerId,
            lastBootstrapPeerId: init.metadata.lastBootstrapPeerId,
        });
    }, [gameId, init.metadata, init.savedSession, initialArtifacts.length, peerId]);

    useEffect(() => {
        const joinStageLog = JSON.parse(joinStageLogKey) as {
            stage: ReturnType<typeof summarizePrivateJoinStage>;
            meshState: ReturnType<typeof summarizeMeshState>;
        };
        const payload = {
            gameId,
            invitePeerId: peerId,
            ...joinStageLog,
        };
        if (effectiveJoinStage.kind === 'error') {
            console.warn(`${privateJoinLogPrefix} Join stage changed`, payload);
            return;
        }
        console.info(`${privateJoinLogPrefix} Join stage changed`, payload);
    }, [effectiveJoinStage.kind, gameId, joinStageLogKey, peerId]);

    useEffect(() => {
        if (!localPeerId) return;
        console.info(`${privateJoinLogPrefix} Local PeerJS id opened`, {
            gameId,
            invitePeerId: peerId,
            localPeerId,
        });
    }, [gameId, localPeerId, peerId]);

    useEffect(() => {
        console.info(`${privateJoinLogPrefix} Connections changed`, {
            gameId,
            invitePeerId: peerId,
            connections: connectionLog,
        });
    }, [connectionLog, connectionLogKey, gameId, peerId]);

    useEffect(() => {
        if (!localPeerId) return;
        const next = mergePrivateJigsawMeshMetadata(init.metadata, {
            gameId,
            localActor: init.metadata.localActor,
            localPeerId,
            lastBootstrapPeerId: peerId,
        });
        savePrivateJigsawMeshMetadata(next).catch((error) => {
            console.warn(`${privateJoinLogPrefix} Could not save local peer metadata`, {
                gameId,
                invitePeerId: peerId,
                localPeerId,
                error: errorMessage(error),
            });
        });
    }, [gameId, init.metadata, localPeerId, peerId]);

    useEffect(() => {
        if (!localPeerId || knownPeers.length === 0) return;
        const openPeerIds = new Set(connections.filter((connection) => connection.open).map((connection) => connection.peerId));
        const next = mergePrivateJigsawMeshMetadata(init.metadata, {
            gameId,
            localActor: init.metadata.localActor,
            localPeerId,
            knownPeers: knownPeers.map((peer) => ({...peer, connected: openPeerIds.has(peer.peerId)})),
            lastBootstrapPeerId: peerId,
        });
        savePrivateJigsawMeshMetadata(next).catch((error) => {
            console.warn(`${privateJoinLogPrefix} Could not save peer connection metadata`, {
                gameId,
                invitePeerId: peerId,
                localPeerId,
                error: errorMessage(error),
            });
        });
    }, [connections, gameId, init.metadata, knownPeers, localPeerId, peerId]);

    const saveHistory = useCallback((history: JigsawGameSession['history']) => {
        if (!sessionRef.current) return;
        const nextSession: JigsawGameSession = {
            ...sessionRef.current,
            updatedAt: new Date().toISOString(),
            history,
        };
        sessionRef.current = nextSession;
        mesh.setSnapshotDocument(history.doc);
        saveJigsawGameSession(nextSession)
            .then(() => setSaveError(null))
            .catch((error) => {
                console.warn(`${privateJoinLogPrefix} Could not save joined puzzle move`, {
                    gameId,
                    invitePeerId: peerId,
                    error: errorMessage(error),
                });
                setSaveError('Could not save the latest move.');
            });
    }, [gameId, mesh, peerId]);

    if (!session) {
        return (
            <JoiningStatus
                stage={effectiveJoinStage}
                setRoute={setRoute}
            />
        );
    }

    return (
        <jigsawCrdtRuntime.Provider initial={session.history} transport={mesh.transport} save={saveHistory}>
            <JigsawStrangersGame
                session={session}
                source="joined"
                mesh={mesh}
                saveError={saveError}
                inviteCopyStatus={inviteCopyStatus}
                setInviteCopyStatus={setInviteCopyStatus}
                localActor={init.metadata.localActor}
                setRoute={setRoute}
            />
        </jigsawCrdtRuntime.Provider>
    );
}

function JoiningStatus({
    stage,
    setRoute,
}: {
    stage: PrivateJoinStage;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const gameId = 'gameId' in stage ? stage.gameId : '';
    const peerId = 'peerId' in stage ? stage.peerId : '';
    const error = stage.kind === 'error' ? stage.message : null;
    return (
        <main className="jigsawStrangersScreen">
            <section className="jigsawStrangersPanel" aria-labelledby="jigsaw-strangers-joining-title">
                <div className="jigsawStrangersTitleRow">
                    <button type="button" className="jigsawStrangersTextButton" onClick={() => setRoute({kind: 'home'})}>
                        Cancel
                    </button>
                    <h1 id="jigsaw-strangers-joining-title">Joining Game</h1>
                </div>
                <dl className="jigsawStrangersFacts">
                    <div>
                        <dt>Game</dt>
                        <dd>{gameId}</dd>
                    </div>
                    <div>
                        <dt>Peer</dt>
                        <dd>{peerId}</dd>
                    </div>
                    <div>
                        <dt>Status</dt>
                        <dd>{joiningStatus(stage)}</dd>
                    </div>
                </dl>
                {error ? <p role="alert">{error}</p> : null}
                {error ? (
                    <div className="jigsawStrangersActions">
                        <button type="button" onClick={() => setRoute({kind: 'home'})}>
                            Home
                        </button>
                    </div>
                ) : null}
            </section>
        </main>
    );
}

function joiningStage(input: {
    gameId: string;
    peerId: string;
    localPeerId: string | null;
    meshState: PeerMeshState;
}): PrivateJoinStage {
    const {gameId, peerId, localPeerId, meshState} = input;
    if (meshState.kind === 'initializing') return {kind: 'opening-peer', gameId, peerId};
    if (meshState.kind === 'error') return {kind: 'error', gameId, peerId, message: meshState.message};
    if (meshState.kind === 'ready') return {kind: 'saving', gameId};
    if (meshState.stage === 'connecting') {
        return {kind: 'connecting', gameId, peerId, localPeerId: meshState.peerId || localPeerId || undefined};
    }
    if (meshState.stage === 'waiting-for-snapshot') {
        return {kind: 'waiting-for-snapshot', gameId, peerId, localPeerId: meshState.peerId || localPeerId || ''};
    }
    if (meshState.stage === 'requesting-artifacts') return {kind: 'requesting-artifacts', gameId, peerId};
    return {kind: 'saving', gameId};
}

function joiningStatus(stage: PrivateJoinStage) {
    if (stage.kind === 'loading-local') return 'Loading saved puzzle data';
    if (stage.kind === 'opening-peer') return 'Connecting to peer';
    if (stage.kind === 'connecting') return 'Connecting to peer';
    if (stage.kind === 'waiting-for-snapshot') return 'Waiting for snapshot';
    if (stage.kind === 'requesting-artifacts') return 'Requesting artifacts';
    if (stage.kind === 'saving') return 'Loading puzzle';
    if (stage.kind === 'error') return 'Could not join';
    return 'Loading puzzle';
}

function artifactsForSave<T extends {id: string}>(current: readonly T[], incoming: readonly T[]) {
    const byId = new Map(current.map((artifact) => [artifact.id, artifact]));
    for (const artifact of incoming) byId.set(artifact.id, artifact);
    return [...byId.values()];
}

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
}

function summarizePrivateJoinStage(stage: PrivateJoinStage) {
    if (stage.kind === 'playing') return {kind: stage.kind};
    return stage;
}

function summarizeMeshState(state: PeerMeshState) {
    if (state.kind === 'joining') {
        return {
            kind: state.kind,
            peerId: state.peerId,
            invitePeerId: state.invitePeerId,
            stage: state.stage,
        };
    }
    return state;
}

function summarizeConnection(connection: {
    peerId: string;
    actor?: string;
    open: boolean;
    queuedOutgoing: number;
    gotSnapshot: boolean;
    error?: string;
}) {
    return {
        peerId: connection.peerId,
        actor: connection.actor,
        open: connection.open,
        queuedOutgoing: connection.queuedOutgoing,
        gotSnapshot: connection.gotSnapshot,
        error: connection.error,
    };
}

function summarizeArtifacts(artifacts: readonly SerializedArtifact[]) {
    return artifacts.map((artifact) => ({
        id: artifact.id,
        kind: artifact.kind,
        version: artifact.version,
        fingerprintHash: artifact.fingerprintHash,
        dataBytes: serializedDataBytes(artifact.data),
    }));
}

function serializedDataBytes(data: unknown) {
    try {
        return new TextEncoder().encode(JSON.stringify(data)).byteLength;
    } catch {
        return null;
    }
}
