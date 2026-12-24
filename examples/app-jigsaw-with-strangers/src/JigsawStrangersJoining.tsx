import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {jigsawCrdtRuntime} from '@umkehr/react-jigsaw-app';
import type {JigsawState} from '@umkehr/react-jigsaw-app';
import {usePeerJsMeshSync, type PeerMeshState} from '@umkehr/react-crdt-architecture-peerjs-mesh';
import {useStore} from '@umkehr/react-crdt-app';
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
        Promise.all([loadPrivateJigsawMeshMetadata(gameId), loadJigsawGameSession(gameId)])
            .then(([metadata, savedSession]) => {
                if (cancelled) return;
                if (metadata?.lastLocalPeerId === peerId) {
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
                setInit({
                    kind: 'ready',
                    metadata: metadata ?? createPrivateJigsawMeshMetadata({gameId}),
                    savedSession,
                });
            })
            .catch(() => {
                if (!cancelled) {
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

    const mesh = usePeerJsMeshSync<JigsawState>({
        actor: init.metadata.localActor,
        docId: gameId,
        initialDocument: init.savedSession?.history.doc,
        initialArtifacts,
        protocol: jigsawMeshProtocol(gameId),
        invitePeerId: peerId,
        onKnownPeersChange(peers) {
            const next = mergePrivateJigsawMeshMetadata(init.metadata, {
                gameId,
                localActor: init.metadata.localActor,
                localPeerId: mesh.localPeerIdStore.getSnapshot(),
                knownPeers: peers.map((peer) => ({...peer, connected: peer.peerId === peerId})),
                lastBootstrapPeerId: peerId,
            });
            savePrivateJigsawMeshMetadata(next).catch(() => {});
        },
        onArtifacts(artifacts) {
            if (!artifacts.length || !sessionRef.current) return;
            sessionRef.current = {
                ...sessionRef.current,
                artifacts: artifactsForSave(sessionRef.current.artifacts, artifacts),
            };
        },
        onSnapshotReady(document, artifacts) {
            try {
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
                        setSaveError(null);
                    })
                    .catch((error) => {
                        setSaveError('Could not save the joined puzzle.');
                    });
                setSession(nextSession);
                setJoinStage({kind: 'playing'});
            } catch (error) {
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

    useEffect(() => {
        if (!localPeerId) return;
        const next = mergePrivateJigsawMeshMetadata(init.metadata, {
            gameId,
            localActor: init.metadata.localActor,
            localPeerId,
            lastBootstrapPeerId: peerId,
        });
        savePrivateJigsawMeshMetadata(next).catch(() => {});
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
        savePrivateJigsawMeshMetadata(next).catch(() => {});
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
            .catch(() => {
                setSaveError('Could not save the latest move.');
            });
    }, [mesh]);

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
