import {useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject} from 'react';
import {
    createInitialJigsawBoardLocalLayout,
    JigsawBoard,
    reshuffleJigsawBoardLocalLayout,
    type JigsawBoardLocalLayout,
    type JigsawBoardStats,
} from '../jigsaw/JigsawBoard';
import {jigsawCrdtRuntime} from '../jigsaw/JigsawApp';
import {jigsawApp} from '../jigsaw/JigsawApp';
import {createInviteUrl} from './inviteUrl';
import {
    createPrivateJigsawMeshMetadata,
    loadPrivateJigsawMeshMetadata,
    mergePrivateJigsawMeshMetadata,
    savePrivateJigsawMeshMetadata,
    type PrivateJigsawMeshMetadata,
} from './meshPersistence';
import {ensurePrivateJigsawSessionArtifactsLoaded} from './privateGame';
import {savePrivateJigsawGameSession} from './privateGamePersistence';
import {usePeerJsMeshSync, type PeerJsMeshSync, type PeerMeshState} from '../../lib/peerjs/usePeerJsMeshSync';
import {useStore} from '../../lib/store';
import type {SerializedArtifact} from '../../lib/artifacts';
import type {JigsawState} from '../jigsaw/model';
import type {JigsawStrangersRoute, PrivateJigsawGameSession} from './types';

export function JigsawStrangersPlaying({
    session,
    source,
    setRoute,
}: {
    session: PrivateJigsawGameSession;
    source: 'created' | 'resumed' | 'joined';
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const initialSession = useMemo(() => {
        ensurePrivateJigsawSessionArtifactsLoaded(session);
        return session;
    }, [session]);
    const sessionRef = useRef(initialSession);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [meshMetadata, setMeshMetadata] = useState<PrivateJigsawMeshMetadata | null>(() =>
        source === 'created'
            ? createPrivateJigsawMeshMetadata({gameId: initialSession.gameId})
            : null,
    );

    useEffect(() => {
        sessionRef.current = initialSession;
    }, [initialSession]);

    useEffect(() => {
        if (meshMetadata) return;
        let cancelled = false;
        loadPrivateJigsawMeshMetadata(initialSession.gameId)
            .then((metadata) => {
                if (cancelled) return;
                setMeshMetadata(metadata ?? createPrivateJigsawMeshMetadata({gameId: initialSession.gameId}));
            })
            .catch(() => {
                if (!cancelled) {
                    setMeshMetadata(createPrivateJigsawMeshMetadata({gameId: initialSession.gameId}));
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
    sessionRef,
    setRoute,
}: {
    initialSession: PrivateJigsawGameSession;
    source: 'created' | 'resumed' | 'joined';
    meshMetadata: PrivateJigsawMeshMetadata;
    saveError: string | null;
    setSaveError(message: string | null): void;
    sessionRef: MutableRefObject<PrivateJigsawGameSession>;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const mesh = usePeerJsMeshSync<JigsawState>({
        actor: meshMetadata.localActor,
        docId: initialSession.gameId,
        initialDocument: initialSession.history.doc,
        initialArtifacts: initialSession.artifacts,
        protocol: jigsawMeshProtocol(initialSession.gameId),
        bootstrapPeers: meshMetadata.knownPeers
            .filter((peer) => peer.actor && peer.peerId !== meshMetadata.lastLocalPeerId)
            .map((peer) => ({peerId: peer.peerId, actor: peer.actor!})),
        onKnownPeersChange(peers) {
            const next = mergePrivateJigsawMeshMetadata(meshMetadata, {
                gameId: initialSession.gameId,
                localActor: meshMetadata.localActor,
                localPeerId: mesh.localPeerIdStore.getSnapshot(),
                knownPeers: peers.map((peer) => ({...peer, connected: true})),
            });
            savePrivateJigsawMeshMetadata(next).catch(() => {});
        },
        onArtifacts(artifacts) {
            if (!artifacts.length) return;
            sessionRef.current = {
                ...sessionRef.current,
                artifacts: artifactsForSave(sessionRef.current.artifacts, artifacts),
            };
        },
    });
    const localPeerId = useStore(mesh.localPeerIdStore);

    useEffect(() => {
        if (!localPeerId) return;
        const next = mergePrivateJigsawMeshMetadata(meshMetadata, {
            gameId: initialSession.gameId,
            localActor: meshMetadata.localActor,
            localPeerId,
        });
        savePrivateJigsawMeshMetadata(next).catch(() => {});
    }, [initialSession.gameId, localPeerId, meshMetadata]);

    const saveHistory = useCallback((history: PrivateJigsawGameSession['history']) => {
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
    }, [mesh, sessionRef, setSaveError]);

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
                setRoute={setRoute}
            />
        </jigsawCrdtRuntime.Provider>
    );
}

export function JigsawStrangersGame({
    session,
    source,
    mesh,
    saveError,
    setRoute,
}: {
    session: PrivateJigsawGameSession;
    source: 'created' | 'resumed' | 'joined';
    mesh: PeerJsMeshSync<JigsawState>;
    saveError: string | null;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const editor = jigsawCrdtRuntime.useEditorContext();
    const meshState = useStore(mesh.stateStore);
    const connections = useStore(mesh.connectionsStore);
    const localPeerId = useStore(mesh.localPeerIdStore);
    const [showPreviewImage, setShowPreviewImage] = useState(false);
    const [localLayout, setLocalLayout] = useState<JigsawBoardLocalLayout>(() =>
        createInitialJigsawBoardLocalLayout(),
    );
    const [stats, setStats] = useState<JigsawBoardStats | null>(null);
    const [clueRequestId, setClueRequestId] = useState(0);
    const inviteUrl = createInviteUrl(
        typeof window === 'undefined' ? 'http://localhost/jigsaw-strangers.html' : window.location.href,
        {gameId: session.gameId, peerId: localPeerId ?? 'peer-pending'},
    );
    const openConnections = connections.filter((connection) => connection.open).length;

    return (
        <main className="jigsawStrangersGameShell">
            <header className="jigsawStrangersHeader">
                <div>
                    <strong>{session.title}</strong>
                    <span>{sourceLabel(source)}</span>
                    {stats ? <span>{stats.solvedConnections}/{stats.totalConnections} joins</span> : null}
                    <span>{meshStatusLabel(meshState, openConnections)}</span>
                    {saveError ? <span role="alert">{saveError}</span> : null}
                    {meshState.kind === 'error' ? <span role="alert">{meshState.message}</span> : null}
                </div>
                <div className="jigsawStrangersHeaderActions">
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
                    <button
                        type="button"
                        onClick={() => setClueRequestId((current) => current + 1)}
                        disabled={!stats?.hasClue}
                    >
                        Clue
                    </button>
                    <button
                        type="button"
                        disabled={!localPeerId}
                        title={inviteUrl}
                        onClick={() => copyInvite(inviteUrl)}
                    >
                        Copy invite
                    </button>
                    <button type="button" onClick={() => setRoute({kind: 'home'})}>
                        Home
                    </button>
                </div>
            </header>
            <JigsawBoard
                editor={editor}
                showPreviewImage={showPreviewImage}
                localLayout={localLayout}
                onLocalLayoutChange={setLocalLayout}
                clueRequestId={clueRequestId}
                onStatsChange={setStats}
                className="jigsawStrangersBoard"
            />
        </main>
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

function sourceLabel(source: 'created' | 'resumed' | 'joined') {
    if (source === 'created') return 'Created locally';
    if (source === 'resumed') return 'Resumed locally';
    return 'Joined by invite';
}

function meshStatusLabel(state: PeerMeshState, openConnections: number) {
    if (state.kind === 'initializing') return 'Connecting';
    if (state.kind === 'error') return 'Connection issue';
    if (openConnections > 0) return `${openConnections + 1} peers`;
    return 'Invite ready';
}

function copyInvite(url: string) {
    navigator.clipboard?.writeText(url).catch(() => {});
}

function artifactsForSave(current: readonly SerializedArtifact[], incoming: readonly SerializedArtifact[]) {
    const byId = new Map(current.map((artifact) => [artifact.id, artifact]));
    for (const artifact of incoming) byId.set(artifact.id, artifact);
    return [...byId.values()];
}
