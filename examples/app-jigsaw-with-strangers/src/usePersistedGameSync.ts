import {useCallback, useEffect, useMemo, useRef} from 'react';
import {
    applyCrdtUpdate,
    documentVersionVector,
    hlc,
    latestCrdtUpdateTimestamp,
    mergeCrdtDocuments,
    type CrdtDocument,
    type CrdtUpdate,
} from '@umkehr/crdt';
import {
    createExternalStore,
    validateSerializableCrdtDocument,
    type ExternalStore,
} from '@umkehr/crdt-app';
import type {EphemeralMessage} from '@umkehr/core';
import type {SyncedTransport} from '@umkehr/react-crdt';
import type {
    MeshPeerInfo,
    PeerMeshConnectionInfo,
} from '@umkehr/react-crdt-architecture-peerjs-mesh';
import {
    PERSISTED_CRDT_PROTOCOL_VERSION,
    parsePersistedCrdtMessage,
    persistedUpdateId,
    serializePersistedCrdtMessage,
    type PersistedCrdtErrorCode,
    type PersistedCrdtMessage,
    type PersistedUpdateEnvelope,
} from '@umkehr/persisted-crdt-game';
import {
    JIGSAW_SCHEMA_FINGERPRINT_HASH,
    jigsawSyncDefinition,
    type JigsawState,
} from '@umkehr/react-jigsaw-app/sync-definition';
import {
    acknowledgePersistedUpdates,
    listPersistedOutbox,
    loadPersistedSnapshot,
    queuePersistedUpdates,
    savePersistedSnapshot,
} from './persistedLocalState';
import {PersistedGameClient} from './persistedGameClient';

export type PersistedSyncState =
    | {kind: 'initializing'}
    | {kind: 'ready'}
    | {kind: 'offline'}
    | {kind: 'reconnecting'}
    | {kind: 'error'; code?: PersistedCrdtErrorCode; message: string};

export type PersistedGameSync = {
    transport: SyncedTransport;
    stateStore: ExternalStore<PersistedSyncState>;
    connectionsStore: ExternalStore<PeerMeshConnectionInfo[]>;
    snapshotStore: ExternalStore<CrdtDocument<JigsawState> | null>;
    localPeerIdStore: ExternalStore<string | null>;
    knownPeersStore: ExternalStore<MeshPeerInfo[]>;
    setSnapshotDocument(document: CrdtDocument<JigsawState>): void;
    consumeSnapshotDocument(): void;
    destroy(): void;
};

export function usePersistedGameSync(input: {
    gameId: string;
    actor: string;
    initialDocument: CrdtDocument<JigsawState>;
    client: PersistedGameClient;
    inviteToken?: string | null;
}): PersistedGameSync {
    const socketRef = useRef<WebSocket | null>(null);
    const destroyedRef = useRef(false);
    const reconnectAttemptRef = useRef(0);
    const terminalErrorRef = useRef<(PersistedSyncState & {kind: 'error'}) | null>(null);
    const reconnectTimerRef = useRef<number | null>(null);
    const actorRef = useRef(input.actor);
    const documentRef = useRef(input.initialDocument);
    const clockRef = useRef(hlc.init(input.actor, Date.now()));
    const updateListenersRef = useRef(new Set<(update: CrdtUpdate) => void>());
    const ephemeralListenersRef = useRef(new Set<(message: EphemeralMessage<unknown>) => void>());
    const snapshotAssemblyRef = useRef<{
        generation: number;
        chunks: Array<string | undefined>;
    } | null>(null);

    const stateStore = useMemo(
        () => createExternalStore<PersistedSyncState>({kind: 'initializing'}),
        [],
    );
    const connectionsStore = useMemo(() => createExternalStore<PeerMeshConnectionInfo[]>([]), []);
    const snapshotStore = useMemo(
        () => createExternalStore<CrdtDocument<JigsawState> | null>(null),
        [],
    );
    const localPeerIdStore = useMemo(
        () => createExternalStore<string | null>(`server:${input.gameId}`),
        [input.gameId],
    );
    const knownPeersStore = useMemo(() => createExternalStore<MeshPeerInfo[]>([]), []);

    actorRef.current = input.actor;

    const send = useCallback((message: PersistedCrdtMessage) => {
        const socket = socketRef.current;
        if (socket?.readyState === WebSocket.OPEN)
            socket.send(serializePersistedCrdtMessage(message));
    }, []);

    const sendOutbox = useCallback(async () => {
        const updates = await listPersistedOutbox(input.client.baseUrl, input.gameId);
        connectionsStore.setSnapshot([connectionInfo(socketRef.current, updates.length)]);
        if (!updates.length) return;
        send({version: PERSISTED_CRDT_PROTOCOL_VERSION, type: 'updates', updates});
    }, [connectionsStore, input.client.baseUrl, input.gameId, send]);

    const acceptSnapshot = useCallback(
        async (serialized: string) => {
            const serverDocument = validateSerializableCrdtDocument(
                JSON.parse(serialized),
                jigsawSyncDefinition,
            );
            if (!serverDocument) throw new Error('The server sent an invalid jigsaw snapshot.');
            const localDocument = await loadPersistedSnapshot(input.client.baseUrl, input.gameId);
            let merged = localDocument
                ? mergeCrdtDocuments(serverDocument, localDocument)
                : serverDocument;
            const outbox = await listPersistedOutbox(input.client.baseUrl, input.gameId);
            for (const envelope of outbox) merged = applyCrdtUpdate(merged, envelope.update);
            documentRef.current = merged;
            await savePersistedSnapshot(input.client.baseUrl, input.gameId, merged);
            snapshotStore.setSnapshot(merged);
            stateStore.setSnapshot({kind: 'ready'});
            reconnectAttemptRef.current = 0;
            connectionsStore.setSnapshot([connectionInfo(socketRef.current, outbox.length, true)]);
            await sendOutbox();
        },
        [
            connectionsStore,
            input.client.baseUrl,
            input.gameId,
            sendOutbox,
            snapshotStore,
            stateStore,
        ],
    );

    const handleMessage = useCallback(
        async (raw: string | ArrayBuffer) => {
            const parsed = parsePersistedCrdtMessage(raw);
            if (!parsed.success) throw new Error(parsed.reason);
            const message = parsed.message;
            switch (message.type) {
                case 'snapshot':
                    await acceptSnapshot(JSON.stringify(message.document));
                    return;
                case 'snapshot-start':
                    snapshotAssemblyRef.current = {
                        generation: message.generation,
                        chunks: new Array(message.chunks),
                    };
                    return;
                case 'snapshot-chunk': {
                    const assembly = snapshotAssemblyRef.current;
                    if (
                        !assembly ||
                        assembly.generation !== message.generation ||
                        message.index >= assembly.chunks.length
                    ) {
                        throw new Error('Received an unexpected snapshot chunk.');
                    }
                    assembly.chunks[message.index] = message.data;
                    return;
                }
                case 'snapshot-end': {
                    const assembly = snapshotAssemblyRef.current;
                    if (
                        !assembly ||
                        assembly.generation !== message.generation ||
                        assembly.chunks.some((chunk) => chunk === undefined)
                    ) {
                        throw new Error('Received an incomplete jigsaw snapshot.');
                    }
                    snapshotAssemblyRef.current = null;
                    await acceptSnapshot(assembly.chunks.join(''));
                    return;
                }
                case 'updates':
                    for (const envelope of message.updates) {
                        documentRef.current = applyCrdtUpdate(documentRef.current, envelope.update);
                        const timestamp = latestCrdtUpdateTimestamp(envelope.update);
                        if (timestamp)
                            clockRef.current = hlc.recv(
                                clockRef.current,
                                hlc.unpack(timestamp),
                                Date.now(),
                            );
                        for (const receive of updateListenersRef.current) receive(envelope.update);
                    }
                    await savePersistedSnapshot(
                        input.client.baseUrl,
                        input.gameId,
                        documentRef.current,
                    );
                    return;
                case 'ack':
                    await acknowledgePersistedUpdates(
                        input.client.baseUrl,
                        input.gameId,
                        message.updateIds,
                    );
                    connectionsStore.setSnapshot([
                        connectionInfo(
                            socketRef.current,
                            (await listPersistedOutbox(input.client.baseUrl, input.gameId)).length,
                            true,
                        ),
                    ]);
                    return;
                case 'ephemeral':
                    if (isEphemeralMessage(message.data)) {
                        for (const receive of ephemeralListenersRef.current) receive(message.data);
                    }
                    return;
                case 'error':
                    if (isTerminalError(message.code)) {
                        terminalErrorRef.current = {
                            kind: 'error',
                            code: message.code,
                            message: message.message,
                        };
                    }
                    stateStore.setSnapshot({
                        kind: 'error',
                        code: message.code,
                        message: message.message,
                    });
                    return;
                case 'artifacts':
                case 'hello':
                case 'resync':
                    return;
            }
        },
        [acceptSnapshot, connectionsStore, input.client.baseUrl, input.gameId, stateStore],
    );

    const connectRef = useRef<() => void>(() => {});
    connectRef.current = () => {
        if (destroyedRef.current || socketRef.current) return;
        stateStore.setSnapshot(
            reconnectAttemptRef.current ? {kind: 'reconnecting'} : {kind: 'initializing'},
        );
        const protocol = input.inviteToken ? `jigsaw-invite.${input.inviteToken}` : undefined;
        const socket = protocol
            ? new WebSocket(input.client.websocketUrl(input.gameId), protocol)
            : new WebSocket(input.client.websocketUrl(input.gameId));
        socket.binaryType = 'arraybuffer';
        socketRef.current = socket;
        connectionsStore.setSnapshot([connectionInfo(socket, 0)]);
        socket.onopen = () => {
            send({
                version: PERSISTED_CRDT_PROTOCOL_VERSION,
                type: 'hello',
                gameId: input.gameId,
                actorId: actorRef.current,
                schemaFingerprintHash: JIGSAW_SCHEMA_FINGERPRINT_HASH,
                have: documentVersionVector(documentRef.current),
            });
            connectionsStore.setSnapshot([connectionInfo(socket, 0)]);
        };
        socket.onmessage = (event) => {
            void handleMessage(event.data as string | ArrayBuffer).catch((error) => {
                stateStore.setSnapshot({kind: 'error', message: errorMessage(error)});
                socket.close(1003, 'Invalid server message');
            });
        };
        socket.onerror = () => {
            connectionsStore.setSnapshot([
                {...connectionInfo(socket, 0), error: 'WebSocket connection failed.'},
            ]);
        };
        socket.onclose = () => {
            if (socketRef.current === socket) socketRef.current = null;
            connectionsStore.setSnapshot([]);
            if (destroyedRef.current) return;
            if (terminalErrorRef.current) {
                stateStore.setSnapshot(terminalErrorRef.current);
                return;
            }
            stateStore.setSnapshot(navigator.onLine ? {kind: 'reconnecting'} : {kind: 'offline'});
            const delay =
                Math.min(30_000, 500 * 2 ** reconnectAttemptRef.current++) +
                Math.floor(Math.random() * 250);
            reconnectTimerRef.current = window.setTimeout(() => {
                reconnectTimerRef.current = null;
                connectRef.current();
            }, delay);
        };
    };

    useEffect(() => {
        destroyedRef.current = false;
        terminalErrorRef.current = null;
        connectRef.current();
        const reconnectOnline = () => connectRef.current();
        window.addEventListener('online', reconnectOnline);
        return () => {
            destroyedRef.current = true;
            window.removeEventListener('online', reconnectOnline);
            if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
            socketRef.current?.close(1000, 'Component unmounted');
            socketRef.current = null;
        };
    }, [input.client, input.gameId, input.inviteToken]);

    const transport = useMemo<SyncedTransport>(
        () => ({
            actor: input.actor,
            tick() {
                clockRef.current = hlc.inc(clockRef.current, Date.now());
                return clockRef.current;
            },
            publish(updates) {
                if (!updates.length) return;
                const envelopes: PersistedUpdateEnvelope[] = updates.map((update) => ({
                    id: persistedUpdateId(update),
                    update,
                }));
                void queuePersistedUpdates(
                    input.client.baseUrl,
                    input.gameId,
                    documentRef.current,
                    updates,
                )
                    .then(() => {
                        send({
                            version: PERSISTED_CRDT_PROTOCOL_VERSION,
                            type: 'updates',
                            updates: envelopes,
                        });
                        return listPersistedOutbox(input.client.baseUrl, input.gameId);
                    })
                    .then((outbox) =>
                        connectionsStore.setSnapshot([
                            connectionInfo(socketRef.current, outbox.length, true),
                        ]),
                    )
                    .catch((error) =>
                        stateStore.setSnapshot({kind: 'error', message: errorMessage(error)}),
                    );
            },
            subscribe(receive) {
                updateListenersRef.current.add(receive);
                return () => updateListenersRef.current.delete(receive);
            },
            publishEphemeral<Data>(messages: EphemeralMessage<Data>[]) {
                for (const message of messages)
                    send({
                        version: PERSISTED_CRDT_PROTOCOL_VERSION,
                        type: 'ephemeral',
                        actorId: input.actor,
                        data: message,
                    });
            },
            subscribeEphemeral<Data>(receive: (message: EphemeralMessage<Data>) => void) {
                const listener = receive as (message: EphemeralMessage<unknown>) => void;
                ephemeralListenersRef.current.add(listener);
                return () => ephemeralListenersRef.current.delete(listener);
            },
        }),
        [connectionsStore, input.actor, input.client.baseUrl, input.gameId, send, stateStore],
    );

    return useMemo(
        () => ({
            transport,
            stateStore,
            connectionsStore,
            snapshotStore,
            localPeerIdStore,
            knownPeersStore,
            setSnapshotDocument(document: CrdtDocument<JigsawState>) {
                documentRef.current = document;
            },
            consumeSnapshotDocument() {
                snapshotStore.setSnapshot(null);
            },
            destroy() {
                destroyedRef.current = true;
                socketRef.current?.close(1000, 'Destroyed');
            },
        }),
        [connectionsStore, knownPeersStore, localPeerIdStore, snapshotStore, stateStore, transport],
    );
}

function connectionInfo(
    socket: WebSocket | null,
    queuedOutgoing: number,
    gotSnapshot = false,
): PeerMeshConnectionInfo {
    return {
        peerId: 'persisted-server',
        actor: 'persisted-server',
        open: socket?.readyState === WebSocket.OPEN,
        queuedOutgoing,
        gotSnapshot,
    };
}

function isEphemeralMessage(input: unknown): input is EphemeralMessage<unknown> {
    return (
        typeof input === 'object' &&
        input !== null &&
        !Array.isArray(input) &&
        typeof (input as {id?: unknown}).id === 'string' &&
        typeof (input as {actor?: unknown}).actor === 'string'
    );
}

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
}

function isTerminalError(code: PersistedCrdtErrorCode) {
    return (
        code === 'game-deleted' ||
        code === 'invite-revoked' ||
        code === 'unauthorized' ||
        code === 'incompatible-schema'
    );
}
