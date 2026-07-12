import {useCallback, useEffect, useMemo, useRef} from 'react';
import Peer, {type DataConnection} from 'peerjs';
import type {EphemeralMessage} from 'umkehr';
import {
    actorForTimestamp,
    compareTimestamps,
    documentVersionVector,
    hlc,
    latestCrdtUpdateBatchTimestamp,
    mergeCrdtDocuments,
    vectorDominates,
    type CrdtDocument,
    type CrdtUpdate,
    type VersionVector,
} from 'umkehr/crdt';
import type {SyncedTransport} from 'umkehr/react-crdt';
import {type SerializedArtifact} from '../artifacts';
import {createExternalStore, type ExternalStore} from '../store';
import {
    artifactManifestForSerializedArtifacts,
    matchingArtifactsForManifest,
    describeInvalidMeshPeerMessage,
    meshArtifactResponseMessages,
    parseMeshArtifactResponsePayload,
    parseMeshPeerMessage,
    summarizeMeshPeerMessage,
    validateArtifactsForManifest,
    type MeshArtifactManifestEntry,
    type MeshPeerInfo,
    type MeshPeerMessage,
    type MeshProtocolConfig,
    type RetainedUpdateCoverage,
} from './meshProtocol';
import {peerOptions} from './peerOptions';
import {PEER_PROTOCOL_VERSION} from './protocol';

const JOIN_SNAPSHOT_TIMEOUT_MS = 20_000;
const ARTIFACT_RESPONSE_TIMEOUT_MS = 20_000;
const meshLogPrefix = '[PeerJS mesh]';
const loggedPeerConnections = new WeakSet<RTCPeerConnection>();
const loggedDataChannels = new WeakSet<RTCDataChannel>();

export type MeshJoinStage = 'connecting' | 'waiting-for-snapshot' | 'requesting-artifacts' | 'ready';

export type PeerMeshState =
    | {kind: 'initializing'}
    | {kind: 'ready'; peerId: string}
    | {kind: 'joining'; peerId: string; invitePeerId: string; stage: MeshJoinStage}
    | {kind: 'error'; message: string};

export type PeerMeshConnectionInfo = {
    peerId: string;
    actor?: string;
    open: boolean;
    queuedOutgoing: number;
    gotSnapshot: boolean;
    error?: string;
};

type MeshArtifactResponseTransfer = {
    requestId: string;
    total: number;
    totalBytes: number;
    chunks: Array<string | undefined>;
};

export type PeerJsMeshSync<TState> = {
    transport: SyncedTransport;
    stateStore: ExternalStore<PeerMeshState>;
    connectionsStore: ExternalStore<PeerMeshConnectionInfo[]>;
    snapshotStore: ExternalStore<CrdtDocument<TState> | null>;
    localPeerIdStore: ExternalStore<string | null>;
    knownPeersStore: ExternalStore<MeshPeerInfo[]>;
    connect(peerId: string): void;
    destroy(): void;
    setSnapshotDocument(document: CrdtDocument<TState>): void;
    consumeSnapshotDocument(): void;
};

type ConnectionRecord<TState> = {
    conn: DataConnection;
    actor?: string;
    initiatedLocally: boolean;
    open: boolean;
    openHandshakeSent: boolean;
    queued: MeshPeerMessage<TState>[];
    artifactTransfers: Map<string, MeshArtifactResponseTransfer>;
    gotSnapshot: boolean;
    error?: string;
};

type PendingArtifactRequest<TState> = {
    supplierPeerId: string;
    document: CrdtDocument<TState>;
    vector?: VersionVector;
    manifest: MeshArtifactManifestEntry[];
    requestedManifest: MeshArtifactManifestEntry[];
    mode: 'initialize' | 'merge-initialized-snapshot';
    timeout: ReturnType<typeof setTimeout>;
};

type PendingUpdateRequest = {
    peerId: string;
    vector: VersionVector;
};

export function usePeerJsMeshSync<TState>({
    actor,
    docId,
    initialDocument,
    initialArtifacts = [],
    protocol,
    invitePeerId,
    bootstrapPeers = [],
    onKnownPeersChange,
    onSnapshotReady,
    onArtifacts,
}: {
    actor: string;
    docId: string;
    initialDocument?: CrdtDocument<TState>;
    initialArtifacts?: SerializedArtifact[];
    protocol: MeshProtocolConfig<TState>;
    invitePeerId?: string;
    bootstrapPeers?: MeshPeerInfo[];
    onKnownPeersChange?: (peers: MeshPeerInfo[]) => void;
    onSnapshotReady?: (document: CrdtDocument<TState>, artifacts: SerializedArtifact[]) => void;
    onArtifacts?: (artifacts: SerializedArtifact[]) => void;
}): PeerJsMeshSync<TState> {
    const peerRef = useRef<Peer | null>(null);
    const actorRef = useRef(actor);
    const protocolRef = useRef(protocol);
    const invitePeerIdRef = useRef(invitePeerId);
    const clockRef = useRef(hlc.init(actor, Date.now()));
    const snapshotRef = useRef<CrdtDocument<TState> | undefined>(initialDocument);
    const snapshotVectorRef = useRef<VersionVector>(initialDocument ? documentVersionVector(initialDocument) : {});
    const initializedRef = useRef(Boolean(initialDocument));
    const lastInitialDocumentRef = useRef(initialDocument);
    const lastInitialArtifactsRef = useRef(initialArtifacts);
    const artifactsRef = useRef<SerializedArtifact[]>(initialArtifacts);
    const retainedUpdatesRef = useRef<CrdtUpdate[]>([]);
    const retainedUpdateFromRef = useRef<VersionVector | null>(null);
    const connectionsRef = useRef(new Map<string, ConnectionRecord<TState>>());
    const knownPeersRef = useRef(new Map<string, MeshPeerInfo>());
    const seenUpdateBatchesRef = useRef(new Set<string>());
    const seenEphemeralBatchesRef = useRef(new Set<string>());
    const listenersRef = useRef(new Set<(update: CrdtUpdate) => void>());
    const ephemeralListenersRef = useRef(new Set<(message: EphemeralMessage<unknown>) => void>());
    const pendingArtifactRequestsRef = useRef(new Map<string, PendingArtifactRequest<TState>>());
    const pendingUpdateRequestsRef = useRef(new Map<string, PendingUpdateRequest>());
    const onKnownPeersChangeRef = useRef(onKnownPeersChange);
    const onSnapshotReadyRef = useRef(onSnapshotReady);
    const onArtifactsRef = useRef(onArtifacts);
    const bootstrapPeersRef = useRef(bootstrapPeers);
    const bootstrapPeersKey = meshPeerInfosKey(bootstrapPeers);

    const stateStore = useMemo(() => createExternalStore<PeerMeshState>({kind: 'initializing'}), []);
    const connectionsStore = useMemo(() => createExternalStore<PeerMeshConnectionInfo[]>([]), []);
    const snapshotStore = useMemo(() => createExternalStore<CrdtDocument<TState> | null>(null), []);
    const localPeerIdStore = useMemo(() => createExternalStore<string | null>(null), []);
    const knownPeersStore = useMemo(() => createExternalStore<MeshPeerInfo[]>([]), []);
    const logMeshEvent = useCallback(
        (event: string, details: Record<string, unknown> = {}) => {
            const payload = {
                docId,
                localPeerId: localPeerIdStore.getSnapshot(),
                invitePeerId: invitePeerIdRef.current,
                initialized: initializedRef.current,
                ...details,
            };
            console.info(`${meshLogPrefix} ${event} ${jsonSummaryForLog(payload)}`, payload);
        },
        [docId, localPeerIdStore],
    );

    actorRef.current = actor;
    protocolRef.current = protocol;
    invitePeerIdRef.current = invitePeerId;
    if (initialDocument && initialDocument !== lastInitialDocumentRef.current) {
        snapshotRef.current = initialDocument;
        snapshotVectorRef.current = documentVersionVector(initialDocument);
        initializedRef.current = true;
    }
    lastInitialDocumentRef.current = initialDocument;
    if (initialArtifacts.length && initialArtifacts !== lastInitialArtifactsRef.current) {
        artifactsRef.current = initialArtifacts;
    }
    lastInitialArtifactsRef.current = initialArtifacts;
    onKnownPeersChangeRef.current = onKnownPeersChange;
    onSnapshotReadyRef.current = onSnapshotReady;
    onArtifactsRef.current = onArtifacts;
    bootstrapPeersRef.current = bootstrapPeers;

    const publishConnections = useCallback(() => {
        const next = [...connectionsRef.current.entries()].map(([peerId, record]) => ({
            peerId,
            actor: record.actor,
            open: record.open && record.conn.open,
            queuedOutgoing: record.queued.length,
            gotSnapshot: record.gotSnapshot,
            error: record.error,
        }));
        if (connectionInfosEqual(connectionsStore.getSnapshot(), next)) return;
        connectionsStore.setSnapshot(next);
    }, [connectionsStore]);

    const publishKnownPeers = useCallback(() => {
        const localPeerId = localPeerIdStore.getSnapshot();
        const peers = [...knownPeersRef.current.values()].filter((peer) => peer.peerId !== localPeerId);
        if (meshPeerInfosEqual(knownPeersStore.getSnapshot(), peers)) return;
        knownPeersStore.setSnapshot(peers);
        onKnownPeersChangeRef.current?.(peers);
    }, [knownPeersStore, localPeerIdStore]);

    const setError = useCallback(
        (message: string, peerId?: string) => {
            if (peerId) {
                const record = connectionsRef.current.get(peerId);
                if (record) record.error = message;
                publishConnections();
            }
            stateStore.setSnapshot({kind: 'error', message});
        },
        [publishConnections, stateStore],
    );

    const addKnownPeer = useCallback(
        (peer: MeshPeerInfo | null | undefined) => {
            const localPeerId = localPeerIdStore.getSnapshot();
            const next = nextKnownMeshPeers([...knownPeersRef.current.values()], peer, localPeerId);
            if (!next.changed) return false;
            knownPeersRef.current.clear();
            for (const knownPeer of next.peers) knownPeersRef.current.set(knownPeer.peerId, knownPeer);
            publishKnownPeers();
            return true;
        },
        [localPeerIdStore, publishKnownPeers],
    );

    const removeKnownPeer = useCallback(
        (peerId: string) => {
            if (!knownPeersRef.current.delete(peerId)) return;
            publishKnownPeers();
        },
        [publishKnownPeers],
    );

    const sendOrQueue = useCallback(
        (record: ConnectionRecord<TState>, message: MeshPeerMessage<TState>) => {
            if (record.open && record.conn.open) {
                try {
                    if (shouldLogMeshMessage(message.kind)) {
                        logMeshEvent('Sending message', {
                            peerId: record.conn.peer,
                            message: summarizeMeshMessageForLog(message),
                        });
                    }
                    record.conn.send(message);
                } catch (error) {
                    setError(`Failed to send ${message.kind} to ${record.conn.peer}: ${errorMessage(error)}`, record.conn.peer);
                }
                return;
            }
            if (shouldLogMeshMessage(message.kind)) {
                logMeshEvent('Queueing message', {
                    peerId: record.conn.peer,
                    message: summarizeMeshMessageForLog(message),
                    recordOpen: record.open,
                    connOpen: record.conn.open,
                });
            }
            record.queued.push(message);
            publishConnections();
        },
        [logMeshEvent, publishConnections, setError],
    );

    const flushQueued = useCallback(
        (record: ConnectionRecord<TState>) => {
            if (!record.open || !record.conn.open || !record.queued.length) return;
            const queued = record.queued;
            record.queued = [];
            for (const message of queued) sendOrQueue(record, message);
            publishConnections();
        },
        [publishConnections, sendOrQueue],
    );

    const createBaseMessage = useCallback(
        <TKind extends MeshPeerMessage<TState>['kind']>(kind: TKind) => ({
            kind,
            version: PEER_PROTOCOL_VERSION,
            actor: actorRef.current,
            docId,
        }),
        [docId],
    );

    const sendHello = useCallback(
        (record: ConnectionRecord<TState>) => {
            sendOrQueue(record, createBaseMessage('hello') as MeshPeerMessage<TState>);
        },
        [createBaseMessage, sendOrQueue],
    );

    const currentMembers = useCallback((): MeshPeerInfo[] => {
        const localPeerId = localPeerIdStore.getSnapshot();
        return [
            ...(localPeerId ? [{peerId: localPeerId, actor: actorRef.current}] : []),
            ...knownPeersRef.current.values(),
        ];
    }, [localPeerIdStore]);

    const sendMembers = useCallback(
        (record: ConnectionRecord<TState>) => {
            sendOrQueue(record, {
                ...createBaseMessage('members'),
                peers: currentMembers(),
            } as MeshPeerMessage<TState>);
        },
        [createBaseMessage, currentMembers, sendOrQueue],
    );

    const sendSnapshot = useCallback(
        (record: ConnectionRecord<TState>) => {
            const document = snapshotRef.current;
            if (!initializedRef.current || !document) return;
            sendOrQueue(record, {
                ...createBaseMessage('snapshot'),
                document,
                artifacts: artifactManifestForSerializedArtifacts(artifactsRef.current),
                vector: snapshotVectorRef.current,
            } as MeshPeerMessage<TState>);
        },
        [createBaseMessage, sendOrQueue],
    );

    const retainedUpdateCoverage = useCallback((): RetainedUpdateCoverage | undefined => {
        if (!initializedRef.current || retainedUpdatesRef.current.length === 0) return undefined;
        const from = retainedUpdateFromRef.current ?? {};
        const through = snapshotVectorRef.current;
        if (!isValidMeshVersionVector(from) || !isValidMeshVersionVector(through)) return undefined;
        return {
            from,
            through,
        };
    }, []);

    const sendSyncState = useCallback(
        (record: ConnectionRecord<TState>) => {
            if (!initializedRef.current) return;
            const retainedUpdates = retainedUpdateCoverage();
            sendOrQueue(record, {
                ...createBaseMessage('sync-state'),
                vector: snapshotVectorRef.current,
                ...(retainedUpdates ? {retainedUpdates} : {}),
                artifacts: artifactManifestForSerializedArtifacts(artifactsRef.current),
            } as MeshPeerMessage<TState>);
        },
        [createBaseMessage, retainedUpdateCoverage, sendOrQueue],
    );

    const broadcastMembers = useCallback(
        (exceptPeerId?: string) => {
            for (const [peerId, record] of connectionsRef.current) {
                if (peerId === exceptPeerId) continue;
                sendMembers(record);
            }
        },
        [sendMembers],
    );

    const connect = useCallback(
        (peerId: string) => {
            const peer = peerRef.current;
            const localPeerId = localPeerIdStore.getSnapshot();
            const trimmed = peerId.trim();
            if (!peer || !trimmed || trimmed === localPeerId || connectionsRef.current.has(trimmed)) {
                logMeshEvent('Skipped connect', {
                    peerId,
                    reason: !peer
                        ? 'peer-not-open'
                        : !trimmed
                          ? 'empty-peer-id'
                          : trimmed === localPeerId
                            ? 'self'
                            : 'already-tracked',
                    localPeerId,
                });
                return;
            }
            logMeshEvent('Connecting to peer', {peerId: trimmed});
            const conn = peer.connect(trimmed, {serialization: 'binary'});
            trackConnection(conn, true);
        },
        [localPeerIdStore, logMeshEvent],
    );

    const handleSnapshot = useCallback(
        (record: ConnectionRecord<TState>, message: Extract<MeshPeerMessage<TState>, {kind: 'snapshot'}>) => {
            record.gotSnapshot = true;
            const artifacts = reconcileSnapshotArtifactManifest(message.artifacts, artifactsRef.current);
            logMeshEvent('Handling snapshot', {
                peerId: record.conn.peer,
                artifactManifestCount: message.artifacts.length,
                artifactStatus: artifacts.kind,
                vectorActorCount: message.vector ? Object.keys(message.vector).length : undefined,
            });
            if (artifacts.kind === 'conflict') {
                setError(
                    `Artifact ${artifacts.artifactId} from ${record.conn.peer} does not match local game artifacts.`,
                    record.conn.peer,
                );
                publishConnections();
                return;
            }
            if (artifacts.kind === 'missing') {
                const requestId = createMessageId(actorRef.current);
                logMeshEvent('Requesting missing snapshot artifacts', {
                    peerId: record.conn.peer,
                    requestId,
                    missingIds: artifacts.missingIds,
                    requestedManifestCount: artifacts.requestedManifest.length,
                });
                pendingArtifactRequestsRef.current.set(requestId, {
                    supplierPeerId: record.conn.peer,
                    document: message.document,
                    vector: message.vector,
                    manifest: message.artifacts,
                    requestedManifest: artifacts.requestedManifest,
                    mode: initializedRef.current ? 'merge-initialized-snapshot' : 'initialize',
                    timeout: setTimeout(() => {
                        pendingArtifactRequestsRef.current.delete(requestId);
                        setError('Missing artifacts could not be fetched from the invite peer.', record.conn.peer);
                    }, ARTIFACT_RESPONSE_TIMEOUT_MS),
                });
                if (!initializedRef.current) {
                    stateStore.setSnapshot({
                        kind: 'joining',
                        peerId: localPeerIdStore.getSnapshot() ?? '',
                        invitePeerId: invitePeerIdRef.current ?? record.conn.peer,
                        stage: 'requesting-artifacts',
                    });
                }
                sendOrQueue(record, {
                    ...createBaseMessage('artifact-request'),
                    requestId,
                    artifactIds: artifacts.missingIds,
                } as MeshPeerMessage<TState>);
                publishConnections();
                return;
            }

            if (initializedRef.current) {
                const local = snapshotRef.current;
                if (!local) {
                    snapshotRef.current = message.document;
                    snapshotVectorRef.current = message.vector ?? documentVersionVector(message.document);
                    artifactsRef.current = artifacts.artifacts;
                    retainedUpdatesRef.current = [];
                    retainedUpdateFromRef.current = null;
                    snapshotStore.setSnapshot(message.document);
                    publishConnections();
                    return;
                }
                artifactsRef.current = artifacts.artifacts;
                if (message.vector && vectorDominates(snapshotVectorRef.current, message.vector)) {
                    publishConnections();
                    return;
                }
                const merged = mergeCrdtDocuments(local, message.document);
                snapshotRef.current = merged;
                snapshotVectorRef.current = documentVersionVector(merged);
                retainedUpdatesRef.current = [];
                retainedUpdateFromRef.current = null;
                snapshotStore.setSnapshot(merged);
                for (const peerRecord of connectionsRef.current.values()) sendSyncState(peerRecord);
                publishConnections();
                return;
            }

            snapshotStore.setSnapshot(message.document);
            initializedRef.current = true;
            snapshotRef.current = message.document;
            snapshotVectorRef.current = message.vector ?? documentVersionVector(message.document);
            artifactsRef.current = artifacts.artifacts;
            retainedUpdatesRef.current = [];
            retainedUpdateFromRef.current = null;
            logMeshEvent('Snapshot accepted', {
                peerId: record.conn.peer,
                artifactCount: artifacts.artifacts.length,
                pendingUpdateCount: message.document.pending.length,
            });
            onSnapshotReadyRef.current?.(message.document, artifacts.artifacts);
            stateStore.setSnapshot({kind: 'ready', peerId: localPeerIdStore.getSnapshot() ?? ''});
            publishConnections();
        },
        [createBaseMessage, localPeerIdStore, logMeshEvent, publishConnections, sendOrQueue, sendSyncState, setError, snapshotStore, stateStore],
    );

    const handleArtifactResponse = useCallback(
        (
            record: ConnectionRecord<TState>,
            message: Extract<MeshPeerMessage<TState>, {kind: 'artifact-response'}>,
        ) => {
            const pending = pendingArtifactRequestsRef.current.get(message.requestId);
            if (!pending || pending.supplierPeerId !== record.conn.peer) {
                logMeshEvent('Ignored artifact response without matching request', {
                    peerId: record.conn.peer,
                    requestId: message.requestId,
                    artifactCount: message.artifacts.length,
                    hasPendingRequest: Boolean(pending),
                    pendingSupplierPeerId: pending?.supplierPeerId,
                });
                return;
            }
            logMeshEvent('Handling artifact response', {
                peerId: record.conn.peer,
                requestId: message.requestId,
                artifactCount: message.artifacts.length,
                artifacts: summarizeArtifactsForLog(message.artifacts),
            });
            clearTimeout(pending.timeout);
            pendingArtifactRequestsRef.current.delete(message.requestId);
            const received = validateArtifactsForManifest(pending.requestedManifest, message.artifacts);
            if (!received) {
                setError('Artifact response failed validation.', record.conn.peer);
                return;
            }
            const allArtifacts = mergeArtifacts(artifactsRef.current, received);
            const complete = matchingArtifactsForManifest(pending.manifest, allArtifacts);
            if (!complete) {
                setError('Missing artifacts could not be loaded.', record.conn.peer);
                return;
            }
            artifactsRef.current = complete;
            onArtifactsRef.current?.(received);
            logMeshEvent('Artifact response accepted', {
                peerId: record.conn.peer,
                requestId: message.requestId,
                receivedArtifactCount: received.length,
                completeArtifactCount: complete.length,
                mode: pending.mode,
            });
            if (pending.mode === 'initialize') {
                initializedRef.current = true;
                snapshotRef.current = pending.document;
                snapshotVectorRef.current = pending.vector ?? documentVersionVector(pending.document);
                retainedUpdatesRef.current = [];
                retainedUpdateFromRef.current = null;
                onSnapshotReadyRef.current?.(pending.document, complete);
                stateStore.setSnapshot({kind: 'ready', peerId: localPeerIdStore.getSnapshot() ?? ''});
                return;
            }

            const local = snapshotRef.current;
            if (!local) {
                snapshotRef.current = pending.document;
                snapshotVectorRef.current = pending.vector ?? documentVersionVector(pending.document);
                retainedUpdatesRef.current = [];
                retainedUpdateFromRef.current = null;
                snapshotStore.setSnapshot(pending.document);
                return;
            }
            if (pending.vector && vectorDominates(snapshotVectorRef.current, pending.vector)) return;

            const merged = mergeCrdtDocuments(local, pending.document);
            snapshotRef.current = merged;
            snapshotVectorRef.current = documentVersionVector(merged);
            retainedUpdatesRef.current = [];
            retainedUpdateFromRef.current = null;
            snapshotStore.setSnapshot(merged);
            for (const peerRecord of connectionsRef.current.values()) sendSyncState(peerRecord);
        },
        [localPeerIdStore, logMeshEvent, sendSyncState, setError, snapshotStore, stateStore],
    );

    const requestSnapshot = useCallback(
        (record: ConnectionRecord<TState>, have: VersionVector = snapshotVectorRef.current) => {
            const requestId = createMessageId(actorRef.current);
            logMeshEvent('Requesting snapshot', {
                peerId: record.conn.peer,
                requestId,
                haveActorCount: Object.keys(have).length,
            });
            sendOrQueue(record, {
                ...createBaseMessage('snapshot-request'),
                requestId,
                have,
            } as MeshPeerMessage<TState>);
        },
        [createBaseMessage, logMeshEvent, sendOrQueue],
    );

    const requestUpdates = useCallback(
        (record: ConnectionRecord<TState>, vector: VersionVector) => {
            const requestId = createMessageId(actorRef.current);
            pendingUpdateRequestsRef.current.set(requestId, {peerId: record.conn.peer, vector});
            sendOrQueue(record, {
                ...createBaseMessage('update-request'),
                requestId,
                have: snapshotVectorRef.current,
            } as MeshPeerMessage<TState>);
        },
        [createBaseMessage, sendOrQueue],
    );

    const canCoverWithRetainedUpdates = useCallback((coverage: RetainedUpdateCoverage | undefined, have: VersionVector, target: VersionVector) => {
        return retainedUpdateCoverageCovers(coverage, have, target);
    }, []);

    const handleSyncState = useCallback(
        (record: ConnectionRecord<TState>, message: Extract<MeshPeerMessage<TState>, {kind: 'sync-state'}>) => {
            logMeshEvent('Handling sync-state', {
                peerId: record.conn.peer,
                localInitialized: initializedRef.current,
                vectorActorCount: Object.keys(message.vector).length,
                artifactManifestCount: message.artifacts.length,
                hasRetainedUpdateCoverage: Boolean(message.retainedUpdates),
            });
            if (!initializedRef.current) {
                requestSnapshot(record, {});
                return;
            }
            const artifacts = reconcileSnapshotArtifactManifest(message.artifacts, artifactsRef.current);
            if (artifacts.kind === 'conflict') {
                logMeshEvent('Sync-state artifact conflict', {
                    peerId: record.conn.peer,
                    artifactId: artifacts.artifactId,
                });
                setError(
                    `Artifact ${artifacts.artifactId} from ${record.conn.peer} does not match local game artifacts.`,
                    record.conn.peer,
                );
                return;
            }
            if (artifacts.kind === 'missing') {
                logMeshEvent('Sync-state artifacts missing; requesting snapshot', {
                    peerId: record.conn.peer,
                    missingIds: artifacts.missingIds,
                });
                requestSnapshot(record, snapshotVectorRef.current);
                return;
            }
            if (vectorDominates(snapshotVectorRef.current, message.vector)) {
                logMeshEvent('Sync-state already covered locally', {peerId: record.conn.peer});
                return;
            }
            if (canCoverWithRetainedUpdates(message.retainedUpdates, snapshotVectorRef.current, message.vector)) {
                requestUpdates(record, message.vector);
                return;
            }
            requestSnapshot(record, snapshotVectorRef.current);
        },
        [canCoverWithRetainedUpdates, logMeshEvent, requestSnapshot, requestUpdates, setError],
    );

    const handleUpdateRequest = useCallback(
        (record: ConnectionRecord<TState>, message: Extract<MeshPeerMessage<TState>, {kind: 'update-request'}>) => {
            const updates = updatesAfterVector(retainedUpdatesRef.current, message.have);
            sendOrQueue(record, {
                ...createBaseMessage('update-response'),
                requestId: message.requestId,
                updates,
                vector: snapshotVectorRef.current,
                complete: canCoverWithRetainedUpdates(
                    retainedUpdateCoverage(),
                    message.have,
                    snapshotVectorRef.current,
                ) || vectorDominates(message.have, snapshotVectorRef.current),
            } as MeshPeerMessage<TState>);
        },
        [canCoverWithRetainedUpdates, createBaseMessage, retainedUpdateCoverage, sendOrQueue],
    );

    const handleUpdateResponse = useCallback(
        (record: ConnectionRecord<TState>, message: Extract<MeshPeerMessage<TState>, {kind: 'update-response'}>) => {
            const pending = pendingUpdateRequestsRef.current.get(message.requestId);
            if (!pending || pending.peerId !== record.conn.peer) return;
            pendingUpdateRequestsRef.current.delete(message.requestId);
            if (message.updates.length) deliverUpdates(message.updates);
            if (!message.complete) {
                requestSnapshot(record, snapshotVectorRef.current);
            }
        },
        [requestSnapshot],
    );

    const handleMessage = useCallback(
        (conn: DataConnection, input: unknown) => {
            const message = parseMeshPeerMessage(input, protocolRef.current);
            if (!message) {
                const reason = describeInvalidMeshPeerMessage(input, protocolRef.current);
                console.warn(`${meshLogPrefix} Rejected invalid message`, {
                    docId,
                    peerId: conn.peer,
                    localPeerId: localPeerIdStore.getSnapshot(),
                    invitePeerId: invitePeerIdRef.current,
                    reason,
                    expectedDocId: protocolRef.current.docId,
                    message: summarizeMeshPeerMessage(input),
                });
                setError(`Rejected invalid message from ${conn.peer}: ${reason}.`, conn.peer);
                return;
            }
            if (shouldLogMeshMessage(message.kind)) {
                logMeshEvent('Received message', {
                    peerId: conn.peer,
                    message: summarizeMeshMessageForLog(message),
                });
            }
            const record = connectionsRef.current.get(conn.peer) ?? trackConnection(conn, false);
            record.actor = message.actor;
            addKnownPeer({peerId: conn.peer, actor: message.actor});
            publishConnections();

            if (message.kind === 'hello') {
                sendSyncState(record);
                sendMembers(record);
                broadcastMembers(conn.peer);
                return;
            }

            if (message.kind === 'sync-state') {
                handleSyncState(record, message);
                return;
            }

            if (message.kind === 'snapshot-request') {
                sendSnapshot(record);
                return;
            }

            if (message.kind === 'snapshot') {
                handleSnapshot(record, message);
                return;
            }

            if (message.kind === 'members') {
                let changed = false;
                for (const peer of message.peers) changed = addKnownPeer(peer) || changed;
                if (changed) broadcastMembers(conn.peer);
                for (const peer of message.peers) connect(peer.peerId);
                return;
            }

            if (message.kind === 'artifact-request') {
                const artifacts = message.artifactIds
                    .map((id) => artifactsRef.current.find((artifact) => artifact.id === id))
                    .filter((artifact): artifact is SerializedArtifact => Boolean(artifact));
                try {
                    for (const response of meshArtifactResponseMessages<TState>({
                        actor: actorRef.current,
                        docId,
                        requestId: message.requestId,
                        artifacts,
                    })) {
                        sendOrQueue(record, response);
                    }
                } catch (error) {
                    setError(`Failed to send requested artifacts to ${conn.peer}: ${errorMessage(error)}`, conn.peer);
                }
                return;
            }

            if (message.kind === 'artifact-response') {
                handleArtifactResponse(record, message);
                return;
            }

            if (message.kind === 'artifact-response-chunk') {
                const result = acceptMeshArtifactResponseChunk(record, message);
                if (result === 'invalid') {
                    setError(`Rejected invalid artifact response chunk from ${conn.peer}.`, conn.peer);
                    return;
                }
                if (result) {
                    handleArtifactResponse(record, {
                        ...createBaseMessage('artifact-response'),
                        requestId: result.requestId,
                        artifacts: result.artifacts,
                    } as MeshPeerMessage<TState> & Extract<MeshPeerMessage<TState>, {kind: 'artifact-response'}>);
                }
                return;
            }

            if (message.kind === 'updates') {
                if (!markUnseenMeshBatch(seenUpdateBatchesRef.current, message.batchId)) return;
                deliverUpdates(message.updates);
                for (const [peerId, peerRecord] of connectionsRef.current) {
                    if (peerId !== conn.peer) sendOrQueue(peerRecord, message);
                }
                return;
            }

            if (message.kind === 'update-request') {
                handleUpdateRequest(record, message);
                return;
            }

            if (message.kind === 'update-response') {
                handleUpdateResponse(record, message);
                return;
            }

            if (message.kind === 'ephemeral') {
                deliverEphemeral(message.messages);
                const dedupeId = message.messages.map((item) => item.id).join('\0');
                if (!dedupeId || seenEphemeralBatchesRef.current.has(dedupeId)) return;
                seenEphemeralBatchesRef.current.add(dedupeId);
                for (const [peerId, peerRecord] of connectionsRef.current) {
                    if (peerId !== conn.peer) sendOrQueue(peerRecord, message);
                }
            }
        },
        [
            addKnownPeer,
            broadcastMembers,
            connect,
            createBaseMessage,
            handleArtifactResponse,
            handleSnapshot,
            handleSyncState,
            handleUpdateRequest,
            handleUpdateResponse,
            localPeerIdStore,
            logMeshEvent,
            publishConnections,
            sendMembers,
            sendOrQueue,
            sendSnapshot,
            sendSyncState,
            setError,
        ],
    );

    const activateConnection = useCallback(
        (record: ConnectionRecord<TState>, reason: string) => {
            if (connectionsRef.current.get(record.conn.peer) !== record) return;
            record.open = true;
            logMeshEvent('Connection activated', {
                peerId: record.conn.peer,
                reason,
                initiatedLocally: record.initiatedLocally,
                connOpen: record.conn.open,
                openHandshakeSent: record.openHandshakeSent,
                gotSnapshot: record.gotSnapshot,
            });
            if (!record.openHandshakeSent) {
                record.openHandshakeSent = true;
                if (invitePeerIdRef.current && !initializedRef.current) {
                    stateStore.setSnapshot({
                        kind: 'joining',
                        peerId: localPeerIdStore.getSnapshot() ?? '',
                        invitePeerId: invitePeerIdRef.current,
                        stage: 'waiting-for-snapshot',
                    });
                }
                sendHello(record);
                sendSyncState(record);
                sendMembers(record);
            }
            flushQueued(record);
            publishConnections();
        },
        [
            flushQueued,
            localPeerIdStore,
            logMeshEvent,
            publishConnections,
            sendHello,
            sendMembers,
            sendSyncState,
            stateStore,
        ],
    );

    const trackConnection = useCallback(
        (conn: DataConnection, initiatedLocally: boolean): ConnectionRecord<TState> => {
            const existing = connectionsRef.current.get(conn.peer);
            if (existing) {
                const localPeerId = localPeerIdStore.getSnapshot();
                const replaceExisting = shouldReplaceDuplicateMeshConnection({
                    localPeerId,
                    remotePeerId: conn.peer,
                    existingInitiatedLocally: existing.initiatedLocally,
                    nextInitiatedLocally: initiatedLocally,
                });
                if (!replaceExisting) {
                    logMeshEvent('Closing duplicate connection', {
                        peerId: conn.peer,
                        initiatedLocally,
                        existingInitiatedLocally: existing.initiatedLocally,
                        localPeerId,
                    });
                    conn.close();
                    return existing;
                }
                logMeshEvent('Replacing duplicate connection', {
                    peerId: conn.peer,
                    initiatedLocally,
                    existingInitiatedLocally: existing.initiatedLocally,
                    localPeerId,
                });
                existing.conn.close();
                connectionsRef.current.delete(conn.peer);
            }
            const record: ConnectionRecord<TState> = {
                conn,
                actor: existing?.actor,
                initiatedLocally,
                open: conn.open,
                openHandshakeSent: false,
                queued: existing?.queued ?? [],
                artifactTransfers: existing?.artifactTransfers ?? new Map(),
                gotSnapshot: existing?.gotSnapshot ?? initializedRef.current,
                error: existing?.error,
            };
            logMeshEvent('Tracking connection', {
                peerId: conn.peer,
                initiatedLocally,
                connOpen: conn.open,
                peerJsConnection: summarizePeerJsConnectionForLog(conn),
                openHandshakeSent: record.openHandshakeSent,
                gotSnapshot: record.gotSnapshot,
                webRtc: summarizeWebRtcConnectionForLog(conn),
            });
            connectionsRef.current.set(conn.peer, record);
            attachWebRtcDiagnostics(conn, logMeshEvent);
            conn.on('open', () => {
                logMeshEvent('Connection open', {
                    peerId: conn.peer,
                    initiatedLocally: record.initiatedLocally,
                    connOpen: conn.open,
                    peerJsConnection: summarizePeerJsConnectionForLog(conn),
                    gotSnapshot: record.gotSnapshot,
                    webRtc: summarizeWebRtcConnectionForLog(conn),
                });
                activateConnection(record, 'open-event');
            });
            conn.on('data', (data) => handleMessage(conn, data));
            conn.on('close', () => {
                if (connectionsRef.current.get(conn.peer) !== record) return;
                record.open = false;
                logMeshEvent('Connection closed', {
                    peerId: conn.peer,
                    initiatedLocally: record.initiatedLocally,
                    gotSnapshot: record.gotSnapshot,
                    pendingArtifactRequestCount: pendingArtifactRequestsRef.current.size,
                    webRtc: summarizeWebRtcConnectionForLog(conn),
                });
                for (const [requestId, pending] of pendingArtifactRequestsRef.current) {
                    if (pending.supplierPeerId !== conn.peer) continue;
                    clearTimeout(pending.timeout);
                    pendingArtifactRequestsRef.current.delete(requestId);
                    setError('The invite peer disconnected before sending required artifacts.', conn.peer);
                }
                publishConnections();
            });
            conn.on('iceStateChanged', (state) => {
                if (connectionsRef.current.get(conn.peer) !== record) return;
                if (state === 'disconnected' || state === 'failed' || state === 'closed') record.open = false;
                if (state === 'connected' || state === 'completed') record.open = conn.open;
                logMeshEvent('Connection ICE state changed', {
                    peerId: conn.peer,
                    iceState: state,
                    recordOpen: record.open,
                    connOpen: conn.open,
                    gotSnapshot: record.gotSnapshot,
                    webRtc: summarizeWebRtcConnectionForLog(conn),
                });
                logIceCandidatePairForConnection(conn, state, logMeshEvent);
                if ((state === 'connected' || state === 'completed') && conn.open) {
                    activateConnection(record, `ice-${state}`);
                    return;
                }
                publishConnections();
            });
            conn.on('error', (error) => {
                if (connectionsRef.current.get(conn.peer) !== record) return;
                logMeshEvent('Connection error', {
                    peerId: conn.peer,
                    error: errorMessage(error),
                });
                setError(`Peer connection error with ${conn.peer}: ${errorMessage(error)}`, conn.peer);
            });
            if (conn.open) activateConnection(record, 'already-open');
            publishConnections();
            return record;
        },
        [activateConnection, handleMessage, logMeshEvent, publishConnections, setError],
    );

    const deliverUpdates = useCallback((updates: readonly CrdtUpdate[]) => {
        const ts = latestCrdtUpdateBatchTimestamp(updates);
        if (ts) clockRef.current = hlc.recv(clockRef.current, hlc.unpack(ts), Date.now());
        if (retainedUpdatesRef.current.length === 0) retainedUpdateFromRef.current = snapshotVectorRef.current;
        retainedUpdatesRef.current.push(...updates);
        for (const update of updates) {
            for (const listener of listenersRef.current) listener(update);
        }
    }, []);

    const deliverEphemeral = useCallback((messages: readonly EphemeralMessage<unknown>[]) => {
        for (const message of messages) {
            for (const listener of ephemeralListenersRef.current) listener(message);
        }
    }, []);

    const transport = useMemo(
        (): SyncedTransport => ({
            actor,
            tick() {
                clockRef.current = hlc.inc(clockRef.current, Date.now());
                return clockRef.current;
            },
            publish(updates) {
                if (!updates.length) return;
                if (retainedUpdatesRef.current.length === 0) retainedUpdateFromRef.current = snapshotVectorRef.current;
                retainedUpdatesRef.current.push(...updates);
                const message: MeshPeerMessage<TState> = {
                    ...createBaseMessage('updates'),
                    batchId: createMessageId(actorRef.current),
                    updates,
                } as MeshPeerMessage<TState>;
                if ('batchId' in message) seenUpdateBatchesRef.current.add(message.batchId);
                for (const record of connectionsRef.current.values()) sendOrQueue(record, message);
            },
            subscribe(receive) {
                listenersRef.current.add(receive);
                return () => listenersRef.current.delete(receive);
            },
            publishEphemeral<Data>(messages: EphemeralMessage<Data>[]) {
                if (!messages.length) return;
                const byActor = new Map<string, EphemeralMessage<unknown>[]>();
                for (const message of messages) {
                    const group = byActor.get(message.actor);
                    if (group) group.push(message);
                    else byActor.set(message.actor, [message]);
                }
                for (const [messageActor, group] of byActor) {
                    const message: MeshPeerMessage<TState> = {
                        kind: 'ephemeral',
                        version: PEER_PROTOCOL_VERSION,
                        actor: messageActor,
                        docId,
                        messages: group,
                    };
                    for (const record of connectionsRef.current.values()) sendOrQueue(record, message);
                }
            },
            subscribeEphemeral<Data>(receive: (message: EphemeralMessage<Data>) => void) {
                const listener = receive as (message: EphemeralMessage<unknown>) => void;
                ephemeralListenersRef.current.add(listener);
                return () => ephemeralListenersRef.current.delete(listener);
            },
        }),
        [actor, createBaseMessage, docId, sendOrQueue],
    );

    const destroy = useCallback(() => {
        for (const pending of pendingArtifactRequestsRef.current.values()) clearTimeout(pending.timeout);
        pendingArtifactRequestsRef.current.clear();
        for (const record of connectionsRef.current.values()) record.conn.close();
        connectionsRef.current.clear();
        peerRef.current?.destroy();
        peerRef.current = null;
        publishConnections();
    }, [publishConnections]);

    const setSnapshotDocument = useCallback((document: CrdtDocument<TState>) => {
        snapshotRef.current = document;
        snapshotVectorRef.current = documentVersionVector(document);
        initializedRef.current = true;
        for (const record of connectionsRef.current.values()) sendSyncState(record);
    }, [sendSyncState]);

    const consumeSnapshotDocument = useCallback(() => {
        snapshotStore.setSnapshot(null);
    }, [snapshotStore]);

    useEffect(() => {
        for (const peer of bootstrapPeersRef.current) {
            addKnownPeer(peer);
            connect(peer.peerId);
        }
    }, [addKnownPeer, bootstrapPeersKey, connect]);

    useEffect(() => {
        const options = peerOptions();
        const peer = new Peer(options);
        peerRef.current = peer;
        stateStore.setSnapshot({kind: 'initializing'});
        logMeshEvent('Peer created', {
            hasInitialDocument: Boolean(initialDocument),
            initialArtifactCount: initialArtifacts.length,
            bootstrapPeerCount: bootstrapPeersRef.current.length,
            peerOptions: summarizePeerOptionsForLog(options),
        });

        const snapshotTimeout =
            invitePeerId && !initialDocument
                ? setTimeout(() => {
                      const timeoutDetails = {
                          connections: summarizeConnectionRecordsForLog(connectionsRef.current.values()),
                          pendingArtifactRequestCount: pendingArtifactRequestsRef.current.size,
                      };
                      if (
                          shouldReportJoinSnapshotTimeout({
                              initialized: initializedRef.current,
                              connections: connectionsRef.current.values(),
                              pendingArtifactRequestCount: pendingArtifactRequestsRef.current.size,
                          })
                      ) {
                          logMeshEvent('Join snapshot timeout', timeoutDetails);
                          setError('Connection opened, but no valid snapshot arrived.');
                      } else {
                          logMeshEvent('Join snapshot timeout skipped', timeoutDetails);
                      }
                  }, JOIN_SNAPSHOT_TIMEOUT_MS)
                : null;

        peer.on('open', (peerId) => {
            logMeshEvent('Peer opened', {peerId});
            localPeerIdStore.setSnapshot(peerId);
            if (initializedRef.current || !invitePeerId) {
                stateStore.setSnapshot({kind: 'ready', peerId});
                if (invitePeerId) connect(invitePeerId);
            } else {
                stateStore.setSnapshot({kind: 'joining', peerId, invitePeerId, stage: 'connecting'});
                connect(invitePeerId);
            }
            const bootstrap = bootstrapMeshPeerIds(bootstrapPeersRef.current, peerId);
            for (const bootstrapPeerId of bootstrap) connect(bootstrapPeerId);
        });
        peer.on('connection', (conn) => {
            logMeshEvent('Incoming connection', {peerId: conn.peer, connOpen: conn.open});
            trackConnection(conn, false);
        });
        peer.on('error', (error) => {
            const message = errorMessage(error);
            const unavailablePeerId = peerUnavailableErrorPeerId(error);
            logMeshEvent('Peer error', {message, unavailablePeerId});
            if (unavailablePeerId) {
                const record = connectionsRef.current.get(unavailablePeerId);
                if (record) {
                    record.open = false;
                    record.error = message;
                    record.queued = [];
                    record.conn.close();
                    connectionsRef.current.delete(unavailablePeerId);
                }
                removeKnownPeer(unavailablePeerId);
                const isInitialInvitePeer =
                    invitePeerIdRef.current === unavailablePeerId && !initializedRef.current;
                if (!isInitialInvitePeer) {
                    publishConnections();
                    return;
                }
            }
            setError(message);
        });

        return () => {
            if (snapshotTimeout) clearTimeout(snapshotTimeout);
            peer.destroy();
            if (peerRef.current === peer) peerRef.current = null;
            for (const pending of pendingArtifactRequestsRef.current.values()) clearTimeout(pending.timeout);
            pendingArtifactRequestsRef.current.clear();
            connectionsRef.current.clear();
            publishConnections();
        };
    }, [
        addKnownPeer,
        bootstrapPeersKey,
        connect,
        initialDocument,
        invitePeerId,
        localPeerIdStore,
        publishConnections,
        removeKnownPeer,
        setError,
        stateStore,
        trackConnection,
    ]);

    return useMemo(
        () => ({
            transport,
            stateStore,
            connectionsStore,
            snapshotStore,
            localPeerIdStore,
            knownPeersStore,
            connect,
            destroy,
            setSnapshotDocument,
            consumeSnapshotDocument,
        }),
        [
            connect,
            consumeSnapshotDocument,
            connectionsStore,
            destroy,
            knownPeersStore,
            localPeerIdStore,
            setSnapshotDocument,
            snapshotStore,
            stateStore,
            transport,
        ],
    );
}

function acceptMeshArtifactResponseChunk<TState>(
    record: ConnectionRecord<TState>,
    message: Extract<MeshPeerMessage<TState>, {kind: 'artifact-response-chunk'}>,
): {requestId: string; artifacts: SerializedArtifact[]} | 'invalid' | null {
    const existing = record.artifactTransfers.get(message.transferId);
    const transfer =
        existing ??
        ({
            requestId: message.requestId,
            total: message.total,
            totalBytes: message.totalBytes,
            chunks: Array.from({length: message.total}),
        } satisfies MeshArtifactResponseTransfer);

    if (
        transfer.requestId !== message.requestId ||
        transfer.total !== message.total ||
        transfer.totalBytes !== message.totalBytes
    ) {
        return 'invalid';
    }
    if (transfer.chunks[message.index] !== undefined) return 'invalid';

    transfer.chunks[message.index] = message.payload;
    record.artifactTransfers.set(message.transferId, transfer);

    if (transfer.chunks.some((chunk) => chunk === undefined)) return null;
    record.artifactTransfers.delete(message.transferId);

    const payload = transfer.chunks.join('');
    if (new TextEncoder().encode(payload).byteLength !== transfer.totalBytes) return 'invalid';
    const artifacts = parseMeshArtifactResponsePayload(payload);
    if (!artifacts) return 'invalid';

    return {requestId: message.requestId, artifacts};
}

export function shouldReportJoinSnapshotTimeout({
    initialized,
    connections,
    pendingArtifactRequestCount,
}: {
    initialized: boolean;
    connections: Iterable<{gotSnapshot: boolean}>;
    pendingArtifactRequestCount: number;
}) {
    if (initialized) return false;
    if (pendingArtifactRequestCount > 0) return false;
    for (const connection of connections) {
        if (connection.gotSnapshot) return false;
    }
    return true;
}

export function nextKnownMeshPeers(
    current: readonly MeshPeerInfo[],
    peer: MeshPeerInfo | null | undefined,
    localPeerId?: string | null,
): {peers: MeshPeerInfo[]; changed: boolean} {
    if (!peer?.peerId || !peer.actor || peer.peerId === localPeerId) {
        return {peers: [...current], changed: false};
    }
    const byPeerId = new Map(current.map((knownPeer) => [knownPeer.peerId, knownPeer]));
    const existing = byPeerId.get(peer.peerId);
    if (existing?.actor === peer.actor) return {peers: [...current], changed: false};
    byPeerId.set(peer.peerId, peer);
    return {peers: [...byPeerId.values()], changed: true};
}

export function bootstrapMeshPeerIds(
    peers: readonly Pick<MeshPeerInfo, 'peerId'>[],
    localPeerId?: string | null,
): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const peer of peers) {
        const peerId = peer.peerId.trim();
        if (!peerId || peerId === localPeerId || seen.has(peerId)) continue;
        seen.add(peerId);
        result.push(peerId);
    }
    return result;
}

export function markUnseenMeshBatch(seen: Set<string>, batchId: string): boolean {
    if (seen.has(batchId)) return false;
    seen.add(batchId);
    return true;
}

function meshPeerInfosKey(peers: readonly MeshPeerInfo[]): string {
    return peers.map((peer) => `${peer.peerId}\0${peer.actor}`).sort().join('\0\0');
}

function meshPeerInfosEqual(a: readonly MeshPeerInfo[], b: readonly MeshPeerInfo[]): boolean {
    if (a.length !== b.length) return false;
    return a.every((peer, index) => peer.peerId === b[index]?.peerId && peer.actor === b[index]?.actor);
}

function connectionInfosEqual(
    a: readonly PeerMeshConnectionInfo[],
    b: readonly PeerMeshConnectionInfo[],
): boolean {
    if (a.length !== b.length) return false;
    return a.every((connection, index) => {
        const other = b[index];
        return (
            other?.peerId === connection.peerId &&
            other.actor === connection.actor &&
            other.open === connection.open &&
            other.queuedOutgoing === connection.queuedOutgoing &&
            other.gotSnapshot === connection.gotSnapshot &&
            other.error === connection.error
        );
    });
}

export type SnapshotArtifactReconciliation =
    | {kind: 'ready'; artifacts: SerializedArtifact[]}
    | {kind: 'missing'; missingIds: string[]; requestedManifest: MeshArtifactManifestEntry[]}
    | {kind: 'conflict'; artifactId: string};

export function reconcileSnapshotArtifactManifest(
    manifest: readonly MeshArtifactManifestEntry[],
    availableArtifacts: readonly SerializedArtifact[],
): SnapshotArtifactReconciliation {
    const available = new Map(availableArtifacts.map((artifact) => [artifact.id, artifact]));
    const artifacts: SerializedArtifact[] = [];
    const requestedManifest: MeshArtifactManifestEntry[] = [];

    for (const entry of manifest) {
        const artifact = available.get(entry.id);
        if (!artifact) {
            requestedManifest.push(entry);
            continue;
        }
        if (
            artifact.kind !== entry.kind ||
            artifact.version !== entry.version ||
            artifact.fingerprintHash !== entry.fingerprintHash
        ) {
            return {kind: 'conflict', artifactId: entry.id};
        }
        artifacts.push(artifact);
    }

    if (requestedManifest.length) {
        return {
            kind: 'missing',
            missingIds: requestedManifest.map((entry) => entry.id),
            requestedManifest,
        };
    }

    return {kind: 'ready', artifacts};
}

export function retainedUpdateCoverageCovers(
    coverage: RetainedUpdateCoverage | undefined,
    have: VersionVector,
    target: VersionVector,
) {
    return Boolean(
        coverage &&
            vectorDominates(coverage.through, target) &&
            (!coverage.from || vectorDominates(have, coverage.from)),
    );
}

export function shouldReplaceDuplicateMeshConnection({
    localPeerId,
    remotePeerId,
    existingInitiatedLocally,
    nextInitiatedLocally,
}: {
    localPeerId: string | null | undefined;
    remotePeerId: string;
    existingInitiatedLocally: boolean;
    nextInitiatedLocally: boolean;
}) {
    if (!localPeerId || existingInitiatedLocally === nextInitiatedLocally) return false;
    const preferLocalInitiated = localPeerId < remotePeerId;
    return nextInitiatedLocally === preferLocalInitiated && existingInitiatedLocally !== preferLocalInitiated;
}

function mergeArtifacts(
    current: readonly SerializedArtifact[],
    incoming: readonly SerializedArtifact[],
): SerializedArtifact[] {
    const byId = new Map(current.map((artifact) => [artifact.id, artifact]));
    for (const artifact of incoming) byId.set(artifact.id, artifact);
    return [...byId.values()];
}

function createMessageId(actor: string) {
    const random =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now().toString(36)}:${Math.random().toString(36).slice(2)}`;
    return `${actor}:${random}`;
}

export function updatesAfterVector(updates: readonly CrdtUpdate[], have: VersionVector): CrdtUpdate[] {
    return updates.filter((update) =>
        timestampsForUpdate(update).some((timestamp) => {
            const actor = actorForTimestamp(timestamp);
            if (!actor) return true;
            const known = have[actor];
            return !known || compareTimestamps(timestamp, known) > 0;
        }),
    );
}

function timestampsForUpdate(update: CrdtUpdate): string[] {
    if (update.op === 'setOrder') return Object.values(update.orders).map((order) => order.ts);
    return [update.ts];
}

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
}

function shouldLogMeshMessage(kind: MeshPeerMessage<unknown>['kind']) {
    return kind !== 'updates' && kind !== 'ephemeral';
}

function summarizeMeshMessageForLog<TState>(message: MeshPeerMessage<TState>): Record<string, unknown> {
    const base = summarizeMeshPeerMessage(message);
    if (message.kind === 'sync-state') {
        return {
            ...base,
            vectorActorCount: Object.keys(message.vector).length,
            artifactManifestCount: message.artifacts.length,
            hasRetainedUpdateCoverage: Boolean(message.retainedUpdates),
        };
    }
    if (message.kind === 'snapshot') {
        return {
            ...base,
            pendingUpdateCount: message.document.pending.length,
            artifactManifestCount: message.artifacts.length,
            vectorActorCount: message.vector ? Object.keys(message.vector).length : undefined,
        };
    }
    if (message.kind === 'snapshot-request') {
        return {
            ...base,
            haveActorCount: Object.keys(message.have).length,
        };
    }
    if (message.kind === 'members') {
        return {
            ...base,
            peers: message.peers.map((peer) => ({peerId: peer.peerId, actor: peer.actor})),
        };
    }
    if (message.kind === 'artifact-request') {
        return {
            ...base,
            artifactIds: message.artifactIds,
        };
    }
    if (message.kind === 'artifact-response') {
        return {
            ...base,
            artifacts: summarizeArtifactsForLog(message.artifacts),
        };
    }
    if (message.kind === 'artifact-response-chunk') {
        return {
            ...base,
            transferId: message.transferId,
            chunkIndex: message.index,
            chunkTotal: message.total,
            totalBytes: message.totalBytes,
            payloadBytes: new TextEncoder().encode(message.payload).byteLength,
        };
    }
    if (message.kind === 'update-request') {
        return {
            ...base,
            haveActorCount: Object.keys(message.have).length,
        };
    }
    if (message.kind === 'update-response') {
        return {
            ...base,
            vectorActorCount: Object.keys(message.vector).length,
            updateCount: message.updates.length,
            complete: message.complete,
        };
    }
    return base;
}

function summarizeConnectionRecordsForLog<TState>(
    connections: Iterable<ConnectionRecord<TState>>,
): PeerMeshConnectionInfo[] {
    return [...connections].map((record) => ({
        peerId: record.conn.peer,
        actor: record.actor,
        open: record.open && record.conn.open,
        queuedOutgoing: record.queued.length,
        gotSnapshot: record.gotSnapshot,
        error: record.error,
    }));
}

function summarizeArtifactsForLog(artifacts: readonly SerializedArtifact[]) {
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

function summarizePeerOptionsForLog(options: ReturnType<typeof peerOptions>) {
    const configuredIceServers = Array.isArray(options.config?.iceServers) ? options.config.iceServers : null;
    return {
        signalingHost: options.host ?? 'peerjs-cloud-default',
        signalingPort: options.port ?? 'default',
        signalingPath: options.path ?? 'default',
        signalingSecure: options.secure ?? 'default',
        usesPeerJsDefaultIceConfig: !options.config,
        configuredIceServerCount: configuredIceServers?.length ?? 0,
        configuredIceServerSchemes: configuredIceServers ? iceServerSchemesForLog(configuredIceServers) : [],
    };
}

function summarizeWebRtcConnectionForLog(conn: DataConnection) {
    const peerConnection = conn.peerConnection;
    const dataChannel = conn.dataChannel;
    return {
        peerConnection: peerConnection
            ? {
                  iceConnectionState: peerConnection.iceConnectionState,
                  iceGatheringState: peerConnection.iceGatheringState,
                  connectionState: peerConnection.connectionState,
                  signalingState: peerConnection.signalingState,
              }
            : null,
        dataChannel: dataChannel
            ? {
                  readyState: dataChannel.readyState,
                  bufferedAmount: dataChannel.bufferedAmount,
                  label: dataChannel.label,
                  ordered: dataChannel.ordered,
              }
            : null,
    };
}

function summarizePeerJsConnectionForLog(conn: DataConnection) {
    return {
        connectionId: conn.connectionId,
        label: conn.label,
        serialization: conn.serialization,
        reliable: conn.reliable,
        open: conn.open,
    };
}

function attachWebRtcDiagnostics(
    conn: DataConnection,
    logMeshEvent: (event: string, details?: Record<string, unknown>) => void,
) {
    const peerConnection = conn.peerConnection;
    if (peerConnection && !loggedPeerConnections.has(peerConnection)) {
        loggedPeerConnections.add(peerConnection);
        peerConnection.addEventListener('signalingstatechange', () => {
            logMeshEvent('WebRTC signaling state changed', {
                peerId: conn.peer,
                peerJsConnection: summarizePeerJsConnectionForLog(conn),
                webRtc: summarizeWebRtcConnectionForLog(conn),
            });
        });
        peerConnection.addEventListener('icegatheringstatechange', () => {
            logMeshEvent('WebRTC ICE gathering state changed', {
                peerId: conn.peer,
                peerJsConnection: summarizePeerJsConnectionForLog(conn),
                webRtc: summarizeWebRtcConnectionForLog(conn),
            });
        });
        peerConnection.addEventListener('connectionstatechange', () => {
            logMeshEvent('WebRTC connection state changed', {
                peerId: conn.peer,
                peerJsConnection: summarizePeerJsConnectionForLog(conn),
                webRtc: summarizeWebRtcConnectionForLog(conn),
            });
        });
        peerConnection.addEventListener('icecandidate', (event) => {
            logMeshEvent('WebRTC ICE candidate gathered', {
                peerId: conn.peer,
                peerJsConnection: summarizePeerJsConnectionForLog(conn),
                candidate: summarizeIceCandidateEventForLog(event.candidate),
                webRtc: summarizeWebRtcConnectionForLog(conn),
            });
        });
        peerConnection.addEventListener('datachannel', (event) => {
            logMeshEvent('WebRTC data channel received', {
                peerId: conn.peer,
                peerJsConnection: summarizePeerJsConnectionForLog(conn),
                dataChannel: summarizeDataChannelForLog(event.channel),
                webRtc: summarizeWebRtcConnectionForLog(conn),
            });
            attachDataChannelDiagnostics(conn, event.channel, logMeshEvent);
        });
    }
    if (conn.dataChannel) attachDataChannelDiagnostics(conn, conn.dataChannel, logMeshEvent);
}

function attachDataChannelDiagnostics(
    conn: DataConnection,
    dataChannel: RTCDataChannel,
    logMeshEvent: (event: string, details?: Record<string, unknown>) => void,
) {
    if (loggedDataChannels.has(dataChannel)) return;
    loggedDataChannels.add(dataChannel);
    dataChannel.addEventListener('open', () => {
        logMeshEvent('WebRTC data channel opened', {
            peerId: conn.peer,
            peerJsConnection: summarizePeerJsConnectionForLog(conn),
            dataChannel: summarizeDataChannelForLog(dataChannel),
            webRtc: summarizeWebRtcConnectionForLog(conn),
        });
    });
    dataChannel.addEventListener('close', () => {
        logMeshEvent('WebRTC data channel closed', {
            peerId: conn.peer,
            peerJsConnection: summarizePeerJsConnectionForLog(conn),
            dataChannel: summarizeDataChannelForLog(dataChannel),
            webRtc: summarizeWebRtcConnectionForLog(conn),
        });
    });
    dataChannel.addEventListener('error', () => {
        logMeshEvent('WebRTC data channel error', {
            peerId: conn.peer,
            peerJsConnection: summarizePeerJsConnectionForLog(conn),
            dataChannel: summarizeDataChannelForLog(dataChannel),
            webRtc: summarizeWebRtcConnectionForLog(conn),
        });
    });
}

function summarizeDataChannelForLog(dataChannel: RTCDataChannel) {
    return {
        label: dataChannel.label,
        readyState: dataChannel.readyState,
        ordered: dataChannel.ordered,
        bufferedAmount: dataChannel.bufferedAmount,
        maxPacketLifeTime: dataChannel.maxPacketLifeTime,
        maxRetransmits: dataChannel.maxRetransmits,
        protocol: dataChannel.protocol,
    };
}

function summarizeIceCandidateEventForLog(candidate: RTCIceCandidate | null) {
    if (!candidate) return {kind: 'end-of-candidates'};
    const candidateRecord = candidate as unknown as Record<string, unknown>;
    return {
        kind: 'candidate',
        candidateType: stringValue(candidate.type) ?? iceCandidateTypeFromCandidateLine(candidate.candidate),
        protocol: stringValue(candidate.protocol) ?? iceCandidateProtocolFromCandidateLine(candidate.candidate),
        addressKind: classifyIceCandidateAddress({
            address: candidate.address ?? undefined,
            candidate: candidate.candidate,
        }),
        portPresent: typeof candidate.port === 'number',
        relayProtocol: stringValue(candidateRecord.relayProtocol),
        urlSchemes: urlSchemesForLog(candidateRecord.url),
    };
}

function logIceCandidatePairForConnection(
    conn: DataConnection,
    iceState: RTCIceConnectionState,
    logMeshEvent: (event: string, details?: Record<string, unknown>) => void,
) {
    const peerConnection = conn.peerConnection;
    if (!peerConnection) return;
    void peerConnection
        .getStats()
        .then((stats) => {
            logMeshEvent('Connection ICE candidate pair', {
                peerId: conn.peer,
                iceState,
                webRtc: summarizeWebRtcConnectionForLog(conn),
                iceStats: summarizeIceStatsForLog(stats),
            });
        })
        .catch((error) => {
            logMeshEvent('Connection ICE candidate pair unavailable', {
                peerId: conn.peer,
                iceState,
                error: errorMessage(error),
            });
        });
}

function summarizeIceStatsForLog(stats: RTCStatsReport) {
    const records = new Map<string, Record<string, unknown>>();
    const candidatePairStates = new Map<string, number>();
    let candidatePairCount = 0;

    stats.forEach((raw) => {
        const stat = raw as Record<string, unknown>;
        const id = stringValue(stat.id);
        if (id) records.set(id, stat);
        if (stat.type !== 'candidate-pair') return;
        candidatePairCount += 1;
        const state = stringValue(stat.state) ?? 'unknown';
        candidatePairStates.set(state, (candidatePairStates.get(state) ?? 0) + 1);
    });

    const selectedPair = selectedIceCandidatePair(records);
    return {
        candidatePairCount,
        candidatePairStates: Object.fromEntries(candidatePairStates),
        selectedPair: selectedPair ? summarizeIceCandidatePairForLog(selectedPair, records) : null,
    };
}

function selectedIceCandidatePair(records: Map<string, Record<string, unknown>>) {
    for (const stat of records.values()) {
        if (stat.type !== 'transport') continue;
        const selectedCandidatePairId = stringValue(stat.selectedCandidatePairId);
        if (!selectedCandidatePairId) continue;
        const pair = records.get(selectedCandidatePairId);
        if (pair?.type === 'candidate-pair') return pair;
    }
    for (const stat of records.values()) {
        if (stat.type === 'candidate-pair' && stat.selected === true) return stat;
    }
    for (const stat of records.values()) {
        if (stat.type === 'candidate-pair' && stat.nominated === true && stat.state === 'succeeded') return stat;
    }
    for (const stat of records.values()) {
        if (stat.type === 'candidate-pair' && stat.state === 'succeeded') return stat;
    }
    return null;
}

function summarizeIceCandidatePairForLog(
    pair: Record<string, unknown>,
    records: Map<string, Record<string, unknown>>,
) {
    const localCandidateId = stringValue(pair.localCandidateId);
    const remoteCandidateId = stringValue(pair.remoteCandidateId);
    return {
        state: stringValue(pair.state),
        nominated: booleanValue(pair.nominated),
        selected: booleanValue(pair.selected),
        currentRoundTripTime: numberValue(pair.currentRoundTripTime),
        bytesSent: numberValue(pair.bytesSent),
        bytesReceived: numberValue(pair.bytesReceived),
        localCandidate: summarizeIceCandidateForLog(localCandidateId ? records.get(localCandidateId) : undefined),
        remoteCandidate: summarizeIceCandidateForLog(remoteCandidateId ? records.get(remoteCandidateId) : undefined),
    };
}

function summarizeIceCandidateForLog(candidate: Record<string, unknown> | undefined) {
    if (!candidate) return null;
    return {
        candidateType: stringValue(candidate.candidateType),
        protocol: stringValue(candidate.protocol),
        networkType: stringValue(candidate.networkType),
        relayProtocol: stringValue(candidate.relayProtocol),
        addressKind: classifyIceCandidateAddress(candidate),
        urlSchemes: urlSchemesForLog(candidate.url),
    };
}

function classifyIceCandidateAddress(candidate: Record<string, unknown>) {
    const address =
        stringValue(candidate.address) ??
        stringValue(candidate.ip) ??
        iceCandidateAddressFromCandidateLine(stringValue(candidate.candidate));
    if (!address) return 'unknown';
    const lower = address.toLowerCase();
    if (lower.endsWith('.local')) return 'mdns-hostname';
    if (lower === 'localhost') return 'localhost';
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(lower)) return classifyIpv4Address(lower);
    if (lower.includes(':')) return classifyIpv6Address(lower);
    return 'hostname';
}

function classifyIpv4Address(address: string) {
    const parts = address.split('.').map((part) => Number(part));
    if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return 'unknown-ipv4';
    const [a, b] = parts;
    if (a === 127) return 'loopback-ip';
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private-ip';
    if (a === 169 && b === 254) return 'link-local-ip';
    return 'public-ip';
}

function classifyIpv6Address(address: string) {
    const lower = address.toLowerCase();
    if (lower === '::1' || lower === '0:0:0:0:0:0:0:1') return 'loopback-ip';
    if (lower.startsWith('fe80:')) return 'link-local-ip';
    if (/^f[cd][0-9a-f]{2}:/.test(lower)) return 'unique-local-ip';
    return 'ipv6';
}

function iceCandidateAddressFromCandidateLine(candidate: string | undefined) {
    if (!candidate) return null;
    const parts = candidate.trim().split(/\s+/);
    return parts.length >= 6 ? parts[4] : null;
}

function iceCandidateTypeFromCandidateLine(candidate: string | undefined) {
    if (!candidate) return undefined;
    const parts = candidate.trim().split(/\s+/);
    const typeIndex = parts.indexOf('typ');
    return typeIndex >= 0 ? parts[typeIndex + 1] : undefined;
}

function iceCandidateProtocolFromCandidateLine(candidate: string | undefined) {
    if (!candidate) return undefined;
    const parts = candidate.trim().split(/\s+/);
    return parts.length >= 3 ? parts[2]?.toLowerCase() : undefined;
}

function iceServerSchemesForLog(iceServers: RTCIceServer[]) {
    return [...new Set(iceServers.flatMap((server) => urlSchemesForLog(server.urls)).filter(Boolean))].sort();
}

function urlSchemesForLog(value: unknown) {
    const urls = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
    return [...new Set(urls.map((url) => /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1]?.toLowerCase()).filter(Boolean))];
}

function stringValue(value: unknown) {
    return typeof value === 'string' ? value : undefined;
}

function numberValue(value: unknown) {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function booleanValue(value: unknown) {
    return typeof value === 'boolean' ? value : undefined;
}

function jsonSummaryForLog(value: unknown) {
    try {
        return JSON.stringify(value);
    } catch {
        return '[unserializable]';
    }
}

function peerUnavailableErrorPeerId(error: unknown): string | null {
    const message = errorMessage(error);
    const match = /^Could not connect to peer ([^\s.]+)\.?$/.exec(message);
    if (!match) return null;
    if (isRecord(error) && 'type' in error && error.type !== 'peer-unavailable') return null;
    return match[1];
}

function isValidMeshVersionVector(vector: VersionVector) {
    for (const [actor, timestamp] of Object.entries(vector)) {
        if (actor.length === 0 || typeof timestamp !== 'string') return false;
        const unpacked = hlc.tryUnpack(timestamp);
        if (!unpacked || unpacked.node !== actor) return false;
    }
    return true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
