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
import {ensureJigsawSessionArtifactsLoaded} from './privateGame';
import {loadJigsawGameSession, saveJigsawGameSession} from './privateGamePersistence';
import {
    JigsawStrangersGame,
    jigsawMeshProtocol,
    replaceCurrentUrlWithGame,
    type PublicJigsawProgressReport,
} from './JigsawStrangersPlaying';
import {publicLobbyClient} from './publicLobbyClientForApp';
import type {JoinPublicGameResponse} from './publicLobbyTypes';
import type {JigsawGameSession, JigsawStrangersRoute} from './types';

type PublicJoinInit =
    | {
          kind: 'ready';
          admission: JoinPublicGameResponse;
          metadata: PrivateJigsawMeshMetadata;
          savedSession: JigsawGameSession | null;
      }
    | {kind: 'error'; message: string};

export function JigsawStrangersPublicJoining({
    gameId,
    setRoute,
}: {
    gameId: string;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [init, setInit] = useState<PublicJoinInit | null>(null);

    useEffect(() => {
        let cancelled = false;
        console.info('[Jigsaw public lobby] Joining public game', {gameId});
        Promise.all([
            publicLobbyClient().joinGame(gameId),
            loadPrivateJigsawMeshMetadata(gameId),
            loadJigsawGameSession(gameId),
        ]).then(([admission, metadata, savedSession]) => {
            if (cancelled) return;
            console.info('[Jigsaw public lobby] Public join admitted', {
                requestedGameId: gameId,
                admittedGameId: admission.game.gameId,
                bootstrapPeers: admission.bootstrapPeers.map((peer) => ({
                    peerId: peer.peerId,
                    actor: peer.actor,
                    lastSeenAt: peer.lastSeenAt,
                })),
                savedSessionGameId: savedSession?.gameId,
                savedSessionVisibility: savedSession?.visibility,
            });
            if (admission.game.gameId !== gameId) {
                throw new Error(`Lobby admitted mismatched game id ${admission.game.gameId}; expected ${gameId}.`);
            }
            setInit({
                kind: 'ready',
                admission,
                metadata: metadata ?? createPrivateJigsawMeshMetadata({gameId}),
                savedSession,
            });
        }).catch((error) => {
            console.warn('[Jigsaw public lobby] Public join failed', {gameId, error});
            if (!cancelled) setInit({kind: 'error', message: errorMessage(error)});
        });
        return () => {
            cancelled = true;
        };
    }, [gameId]);

    if (!init) return <PublicJoinStatus gameId={gameId} status="Joining public lobby..." setRoute={setRoute} />;
    if (init.kind === 'error') {
        return <PublicJoinStatus gameId={gameId} status={init.message} error setRoute={setRoute} />;
    }
    return <JigsawStrangersPublicJoiningLoaded gameId={gameId} init={init} setRoute={setRoute} />;
}

function JigsawStrangersPublicJoiningLoaded({
    gameId,
    init,
    setRoute,
}: {
    gameId: string;
    init: Extract<PublicJoinInit, {kind: 'ready'}>;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const [session, setSession] = useState<JigsawGameSession | null>(() => init.savedSession);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [publicLobbyStatus, setPublicLobbyStatus] = useState<string | null>(null);
    const [inviteCopyStatus, setInviteCopyStatus] = useState<'idle' | 'copied' | 'fallback'>('idle');
    const sessionRef = useRef<JigsawGameSession | null>(init.savedSession);
    const latestPublicProgressRef = useRef<PublicJigsawProgressReport>({completed: false, completionPercent: 0});
    const lastProgressReportRef = useRef<{
        gameId: string;
        peerId: string;
        admissionToken: string;
        completed: boolean;
        completionPercent: number;
    } | null>(null);
    const bootstrapPeers = useMemo(
        () => init.admission.bootstrapPeers
            .filter((peer) => peer.actor)
            .map((peer) => ({peerId: peer.peerId, actor: peer.actor!})),
        [init.admission.bootstrapPeers],
    );
    const initialArtifacts = useMemo(() => init.savedSession?.artifacts ?? [], [init.savedSession]);

    const mesh = usePeerJsMeshSync<JigsawState>({
        actor: init.metadata.localActor,
        docId: gameId,
        initialDocument: init.savedSession?.history.doc,
        initialArtifacts,
        protocol: jigsawMeshProtocol(gameId),
        bootstrapPeers,
        onKnownPeersChange(peers) {
            const next = mergePrivateJigsawMeshMetadata(init.metadata, {
                gameId,
                localActor: init.metadata.localActor,
                localPeerId: mesh.localPeerIdStore.getSnapshot(),
                knownPeers: peers.map((peer) => ({...peer, connected: true})),
                publicLobbyAdmissionToken: init.admission.admissionToken,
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
                const nextSession = privateJigsawSessionFromRemoteSnapshot({
                    gameId,
                    document,
                    artifacts,
                    savedSession: init.savedSession,
                    visibility: 'public',
                });
                const publicSession: JigsawGameSession = {
                    ...nextSession,
                    publicCreatedAt: init.admission.game.createdAt,
                    publicExpiresAt: init.admission.game.expiresAt,
                    publicLobby: {
                        kind: 'jigsaw',
                        metadata: init.admission.game.metadata,
                    },
                };
                ensureJigsawSessionArtifactsLoaded(publicSession);
                sessionRef.current = publicSession;
                setSession(publicSession);
                saveJigsawGameSession(publicSession)
                    .then(() => setSaveError(null))
                    .catch(() => setSaveError('Could not save the joined public puzzle.'));
            } catch (error) {
                setSaveError(`Could not load the public puzzle: ${errorMessage(error)}`);
            }
        },
    });
    const meshState = useStore(mesh.stateStore);
    const localPeerId = useStore(mesh.localPeerIdStore);

    useEffect(() => {
        if (!session) return;
        replaceCurrentUrlWithGame(gameId);
    }, [gameId, session]);

    useEffect(() => {
        if (!localPeerId) return;
        const next = mergePrivateJigsawMeshMetadata(init.metadata, {
            gameId,
            localActor: init.metadata.localActor,
            localPeerId,
            knownPeers: bootstrapPeers.map((peer) => ({...peer, connected: false})),
            publicLobbyAdmissionToken: init.admission.admissionToken,
        });
        savePrivateJigsawMeshMetadata(next).catch(() => {});
    }, [bootstrapPeers, gameId, init.metadata, localPeerId]);

    const sendPublicHeartbeat = useCallback((options: {dedupeProgress?: boolean} = {}) => {
        if (!localPeerId) return;
        if (Date.parse(init.admission.game.expiresAt) <= Date.now()) return;
        const progress = latestPublicProgressRef.current;
        const report = {
            gameId,
            peerId: localPeerId,
            admissionToken: init.admission.admissionToken,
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
        publicLobbyClient().upsertPeer(gameId, {
            peerId: localPeerId,
            actor: init.metadata.localActor,
            admissionToken: init.admission.admissionToken,
            completed: progress.completed,
            completionPercent: progress.completionPercent,
        }).catch((error) => {
            if (options.dedupeProgress) lastProgressReportRef.current = null;
            const code = errorCode(error);
            if (progress.completed && (code === 'archived' || code === 'expired' || code === 'not_found' || code === 'full')) {
                setPublicLobbyStatus('Public lobby listing closed');
            }
        });
    }, [
        gameId,
        init.admission.admissionToken,
        init.admission.game.expiresAt,
        init.metadata.localActor,
        localPeerId,
    ]);

    useEffect(() => {
        if (!localPeerId) return;
        if (Date.parse(init.admission.game.expiresAt) <= Date.now()) return;
        let cancelled = false;
        const heartbeat = () => {
            if (!cancelled) sendPublicHeartbeat();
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
    }, [init.admission.game.expiresAt, localPeerId, sendPublicHeartbeat]);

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
            .catch(() => setSaveError('Could not save the latest move.'));
    }, [mesh]);

    const handlePublicProgressChange = useCallback((progress: PublicJigsawProgressReport) => {
        latestPublicProgressRef.current = progress;
        sendPublicHeartbeat({dedupeProgress: true});
    }, [sendPublicHeartbeat]);

    if (!session) {
        return (
            <PublicJoinStatus
                gameId={gameId}
                status={publicJoinStatus(meshState)}
                error={Boolean(saveError)}
                message={saveError ?? undefined}
                setRoute={setRoute}
            />
        );
    }

    return (
        <jigsawCrdtRuntime.Provider initial={session.history} transport={mesh.transport} save={saveHistory}>
            <JigsawStrangersGame
                session={session}
                source="joined-public"
                mesh={mesh}
                saveError={saveError}
                publicLobbyStatus={publicLobbyStatus}
                inviteCopyStatus={inviteCopyStatus}
                setInviteCopyStatus={setInviteCopyStatus}
                localActor={init.metadata.localActor}
                onPublicProgressChange={handlePublicProgressChange}
                setRoute={setRoute}
            />
        </jigsawCrdtRuntime.Provider>
    );
}

function PublicJoinStatus({
    gameId,
    status,
    error,
    message,
    setRoute,
}: {
    gameId: string;
    status: string;
    error?: boolean;
    message?: string;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    return (
        <main className="jigsawStrangersScreen">
            <section className="jigsawStrangersPanel" aria-labelledby="jigsaw-strangers-public-joining-title">
                <div className="jigsawStrangersTitleRow">
                    <button type="button" className="jigsawStrangersTextButton" onClick={() => setRoute({kind: 'home'})}>
                        Cancel
                    </button>
                    <h1 id="jigsaw-strangers-public-joining-title">Joining Public Game</h1>
                </div>
                <dl className="jigsawStrangersFacts">
                    <div>
                        <dt>Game</dt>
                        <dd>{gameId}</dd>
                    </div>
                    <div>
                        <dt>Status</dt>
                        <dd>{status}</dd>
                    </div>
                </dl>
                {error ? <p role="alert">{message ?? status}</p> : null}
            </section>
        </main>
    );
}

function publicJoinStatus(meshState: PeerMeshState) {
    if (meshState.kind === 'error') return meshState.message;
    if (meshState.kind === 'joining') return 'Waiting for public puzzle snapshot';
    if (meshState.kind === 'ready') return 'Waiting for public puzzle snapshot';
    return 'Opening peer connection';
}

function artifactsForSave<T extends {id: string}>(current: readonly T[], incoming: readonly T[]) {
    const byId = new Map(current.map((artifact) => [artifact.id, artifact]));
    for (const artifact of incoming) byId.set(artifact.id, artifact);
    return [...byId.values()];
}

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
}

function errorCode(error: unknown) {
    return typeof error === 'object' && error !== null && 'code' in error
        ? (error as {code?: unknown}).code
        : undefined;
}
