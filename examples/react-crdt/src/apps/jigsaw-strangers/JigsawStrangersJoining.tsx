import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {jigsawCrdtRuntime} from '../jigsaw/JigsawApp';
import type {JigsawState} from '../jigsaw/model';
import {usePeerJsMeshSync, type PeerMeshState} from '../../lib/peerjs/usePeerJsMeshSync';
import {useStore} from '../../lib/store';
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
    loadPrivateJigsawGameSession,
    savePrivateJigsawGameSession,
} from './privateGamePersistence';
import {JigsawStrangersGame, jigsawMeshProtocol} from './JigsawStrangersPlaying';
import type {JigsawStrangersRoute, PrivateJigsawGameSession} from './types';

type JoinInit = {
    metadata: PrivateJigsawMeshMetadata;
    savedSession: PrivateJigsawGameSession | null;
};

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
        Promise.all([loadPrivateJigsawMeshMetadata(gameId), loadPrivateJigsawGameSession(gameId)])
            .then(([metadata, savedSession]) => {
                if (cancelled) return;
                setInit({
                    metadata: metadata ?? createPrivateJigsawMeshMetadata({gameId}),
                    savedSession,
                });
            })
            .catch(() => {
                if (!cancelled) {
                    setInit({
                        metadata: createPrivateJigsawMeshMetadata({gameId}),
                        savedSession: null,
                    });
                }
            });
        return () => {
            cancelled = true;
        };
    }, [gameId]);

    if (!init) {
        return <JoiningStatus gameId={gameId} peerId={peerId} status="Loading saved puzzle data" setRoute={setRoute} />;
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
    init: JoinInit;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [session, setSession] = useState<PrivateJigsawGameSession | null>(null);
    const [saveError, setSaveError] = useState<string | null>(null);
    const sessionRef = useRef<PrivateJigsawGameSession | null>(null);
    const initialArtifacts = useMemo(() => init.savedSession?.artifacts ?? [], [init.savedSession]);

    const mesh = usePeerJsMeshSync<JigsawState>({
        actor: init.metadata.localActor,
        docId: gameId,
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
            const nextSession = privateJigsawSessionFromRemoteSnapshot({
                gameId,
                document,
                artifacts,
                savedSession: init.savedSession,
            });
            ensurePrivateJigsawSessionArtifactsLoaded(nextSession);
            sessionRef.current = nextSession;
            savePrivateJigsawGameSession(nextSession)
                .then(() => setSaveError(null))
                .catch(() => setSaveError('Could not save the joined puzzle.'));
            setSession(nextSession);
        },
    });

    const meshState = useStore(mesh.stateStore);
    const localPeerId = useStore(mesh.localPeerIdStore);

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

    const saveHistory = useCallback((history: PrivateJigsawGameSession['history']) => {
        if (!sessionRef.current) return;
        const nextSession: PrivateJigsawGameSession = {
            ...sessionRef.current,
            updatedAt: new Date().toISOString(),
            history,
        };
        sessionRef.current = nextSession;
        mesh.setSnapshotDocument(history.doc);
        savePrivateJigsawGameSession(nextSession)
            .then(() => setSaveError(null))
            .catch(() => setSaveError('Could not save the latest move.'));
    }, [mesh]);

    if (!session) {
        return (
            <JoiningStatus
                gameId={gameId}
                peerId={peerId}
                status={joiningStatus(meshState)}
                error={meshState.kind === 'error' ? meshState.message : null}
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
                setRoute={setRoute}
            />
        </jigsawCrdtRuntime.Provider>
    );
}

function JoiningStatus({
    gameId,
    peerId,
    status,
    error,
    setRoute,
}: {
    gameId: string;
    peerId: string;
    status: string;
    error?: string | null;
    setRoute(route: JigsawStrangersRoute): void;
}) {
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
                        <dd>{status}</dd>
                    </div>
                </dl>
                {error ? <p role="alert">{error}</p> : null}
                {error ? (
                    <div className="jigsawStrangersActions">
                        <button type="button" onClick={() => setRoute({kind: 'home'})}>
                            Home
                        </button>
                        <button type="button" onClick={() => setRoute({kind: 'saved-games'})}>
                            Saved games
                        </button>
                    </div>
                ) : null}
            </section>
        </main>
    );
}

function joiningStatus(state: PeerMeshState) {
    if (state.kind === 'initializing') return 'Connecting to peer';
    if (state.kind === 'error') return 'Could not join';
    if (state.kind === 'ready') return 'Loading puzzle';
    if (state.stage === 'connecting') return 'Connecting to peer';
    if (state.stage === 'waiting-for-snapshot') return 'Waiting for snapshot';
    if (state.stage === 'requesting-artifacts') return 'Requesting artifacts';
    return 'Loading puzzle';
}

function artifactsForSave<T extends {id: string}>(current: readonly T[], incoming: readonly T[]) {
    const byId = new Map(current.map((artifact) => [artifact.id, artifact]));
    for (const artifact of incoming) byId.set(artifact.id, artifact);
    return [...byId.values()];
}
