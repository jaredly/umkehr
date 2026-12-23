import Peer, {type DataConnection} from 'peerjs';
import {peerOptions} from './peerOptions.js';

export type PeerSelfTestStatus =
    | {kind: 'passed'}
    | {kind: 'skipped'; message: string}
    | {kind: 'failed'; message: string; details?: PeerSelfTestDetails};

export type PeerSelfTestDetails = {
    step: string;
    elapsedMs: number;
    initiator?: PeerSelfTestPeerState;
    receiver?: PeerSelfTestPeerState;
};

export type PeerSelfTestPeerState = {
    peerId: string | null;
    peerOpen: boolean;
    connectionOpen: boolean;
    iceConnectionState?: RTCIceConnectionState;
    iceGatheringState?: RTCIceGatheringState;
    connectionState?: RTCPeerConnectionState;
    signalingState?: RTCSignalingState;
    dataChannelState?: RTCDataChannelState;
    localCandidateTypes: string[];
    remoteCandidateTypes: string[];
    localCandidateAddressKinds: string[];
    remoteCandidateAddressKinds: string[];
};

const defaultPeerSelfTestTimeoutMs = 7_000;
const iceStallGraceMs = 250;
const peerSelfTestPayloadKind = 'umkehr.peerjs.self-test';

let cachedPeerSelfTest: Promise<PeerSelfTestStatus> | null = null;

export function runCachedPeerSelfTest(timeoutMs = defaultPeerSelfTestTimeoutMs) {
    cachedPeerSelfTest ??= runPeerSelfTest({timeoutMs});
    return cachedPeerSelfTest;
}

export function setPeerSelfTestForTests(status: PeerSelfTestStatus | null) {
    cachedPeerSelfTest = status ? Promise.resolve(status) : null;
}

export async function runPeerSelfTest({
    timeoutMs = defaultPeerSelfTestTimeoutMs,
}: {
    timeoutMs?: number;
} = {}): Promise<PeerSelfTestStatus> {
    if (typeof window === 'undefined' || typeof RTCPeerConnection === 'undefined') {
        return {kind: 'skipped', message: 'WebRTC is unavailable in this browser.'};
    }

    const startedAt = Date.now();
    const initiator = new Peer(peerOptions());
    const receiver = new Peer(peerOptions());
    let initiatorConn: DataConnection | null = null;
    let receiverConn: DataConnection | null = null;
    let step = 'opening-peers';
    const cleanup: Array<() => void> = [];

    const details = async (): Promise<PeerSelfTestDetails> => ({
        step,
        elapsedMs: Date.now() - startedAt,
        initiator: await summarizePeerState(initiator, initiatorConn),
        receiver: await summarizePeerState(receiver, receiverConn),
    });

    try {
        const receiverPeerId = await withTimeout(
            Promise.all([openPeer(initiator), openPeer(receiver)]).then(([, id]) => id),
            timeoutMs,
            'Timed out opening PeerJS test peers.',
        );
        step = 'connecting';
        initiatorConn = initiator.connect(receiverPeerId, {
            serialization: 'binary',
            reliable: false,
            metadata: {kind: peerSelfTestPayloadKind},
        });
        const incomingPromise = onceConnection(receiver).then((conn) => {
            receiverConn = conn;
            return conn;
        });
        const [incoming] = await withTimeout(
            Promise.all([incomingPromise, onceOpenOrIceStalled(initiatorConn, () => receiverConn)]),
            timeoutMs,
            'Timed out opening PeerJS test data channel.',
        );
        cleanup.push(() => incoming.close());

        const requestId = selfTestRequestId();
        step = 'round-trip';
        const responsePromise = onceData(initiatorConn, (input) => {
            return (
                isSelfTestMessage(input) && input.kind === 'pong' && input.requestId === requestId
            );
        });
        cleanup.push(
            onData(incoming, (input) => {
                if (!isSelfTestMessage(input) || input.kind !== 'ping') return;
                incoming.send({
                    kind: 'pong',
                    type: peerSelfTestPayloadKind,
                    requestId: input.requestId,
                });
            }),
        );
        initiatorConn.send({
            kind: 'ping',
            type: peerSelfTestPayloadKind,
            requestId,
        });
        await withTimeout(
            responsePromise,
            timeoutMs,
            'Timed out exchanging a PeerJS test message.',
        );
        return {kind: 'passed'};
    } catch (error) {
        return {
            kind: 'failed',
            message: peerSelfTestErrorMessage(error),
            details: await details(),
        };
    } finally {
        for (const dispose of cleanup) dispose();
        initiatorConn?.close();
        if (!initiator.destroyed) initiator.destroy();
        if (!receiver.destroyed) receiver.destroy();
    }
}

function openPeer(peer: Peer): Promise<string> {
    return new Promise((resolve, reject) => {
        peer.once('open', resolve);
        peer.once('error', reject);
    });
}

function onceConnection(peer: Peer): Promise<DataConnection> {
    return new Promise((resolve, reject) => {
        peer.once('connection', resolve);
        peer.once('error', reject);
    });
}

function onceOpenOrIceStalled(
    conn: DataConnection,
    receiverConn: () => DataConnection | null,
): Promise<void> {
    if (conn.open) return Promise.resolve();
    return new Promise((resolve, reject) => {
        const attachedPeerConnections = new Set<RTCPeerConnection>();
        let attachInterval: ReturnType<typeof setInterval> | null = null;
        let stallTimeout: ReturnType<typeof setTimeout> | null = null;
        let settled = false;

        const finish = (complete: () => void) => {
            if (settled) return;
            settled = true;
            conn.off('open', onOpen);
            conn.off('error', onError);
            if (attachInterval) clearInterval(attachInterval);
            if (stallTimeout) clearTimeout(stallTimeout);
            for (const peerConnection of attachedPeerConnections) {
                peerConnection.removeEventListener('iceconnectionstatechange', evaluate);
                peerConnection.removeEventListener('icegatheringstatechange', evaluate);
                peerConnection.removeEventListener('connectionstatechange', evaluate);
                peerConnection.removeEventListener('signalingstatechange', evaluate);
            }
            complete();
        };
        const onOpen = () => finish(resolve);
        const onError = (error: unknown) => finish(() => reject(error));
        const fail = (message: string) => finish(() => reject(new Error(message)));
        const clearStallTimeout = () => {
            if (!stallTimeout) return;
            clearTimeout(stallTimeout);
            stallTimeout = null;
        };
        const attachPeerConnection = (peerConnection: RTCPeerConnection | undefined) => {
            if (!peerConnection || attachedPeerConnections.has(peerConnection)) return;
            attachedPeerConnections.add(peerConnection);
            peerConnection.addEventListener('iceconnectionstatechange', evaluate);
            peerConnection.addEventListener('icegatheringstatechange', evaluate);
            peerConnection.addEventListener('connectionstatechange', evaluate);
            peerConnection.addEventListener('signalingstatechange', evaluate);
        };

        function evaluate() {
            if (settled) return;
            if (conn.open) {
                finish(resolve);
                return;
            }
            attachPeerConnection(conn.peerConnection);
            attachPeerConnection(receiverConn()?.peerConnection);
            const peerConnections = [...attachedPeerConnections];
            if (
                peerConnections.some(
                    (peerConnection) =>
                        peerConnection.iceConnectionState === 'failed' ||
                        peerConnection.connectionState === 'failed',
                )
            ) {
                fail('PeerJS test ICE connection failed.');
                return;
            }
            const bothSidesKnown = peerConnections.length >= 2;
            const gatheringComplete = peerConnections.every(
                (peerConnection) => peerConnection.iceGatheringState === 'complete',
            );
            const signalingStable = peerConnections.every(
                (peerConnection) => peerConnection.signalingState === 'stable',
            );
            const iceNeverStarted = peerConnections.every(
                (peerConnection) => peerConnection.iceConnectionState === 'new',
            );
            if (bothSidesKnown && gatheringComplete && signalingStable && iceNeverStarted) {
                stallTimeout ??= setTimeout(
                    () =>
                        fail(
                            'PeerJS test gathered ICE candidates, but ICE never started connectivity checks.',
                        ),
                    iceStallGraceMs,
                );
            } else {
                clearStallTimeout();
            }
        }

        conn.once('open', onOpen);
        conn.once('error', onError);
        attachInterval = setInterval(evaluate, 100);
        evaluate();
    });
}

function onceData(conn: DataConnection, predicate: (input: unknown) => boolean): Promise<unknown> {
    return new Promise((resolve, reject) => {
        const onData = (input: unknown) => {
            if (!predicate(input)) return;
            conn.off('data', onData);
            conn.off('error', onError);
            resolve(input);
        };
        const onError = (error: unknown) => {
            conn.off('data', onData);
            conn.off('error', onError);
            reject(error);
        };
        conn.on('data', onData);
        conn.on('error', onError);
    });
}

function onData(conn: DataConnection, receive: (input: unknown) => void) {
    conn.on('data', receive);
    return () => conn.off('data', receive);
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<T>((_, reject) => {
        timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => {
        if (timeout) clearTimeout(timeout);
    });
}

async function summarizePeerState(
    peer: Peer,
    conn: DataConnection | null,
): Promise<PeerSelfTestPeerState> {
    const stats = conn?.peerConnection
        ? await summarizeIceCandidateStats(conn.peerConnection)
        : null;
    return {
        peerId: peer.id ?? null,
        peerOpen: peer.open,
        connectionOpen: Boolean(conn?.open),
        iceConnectionState: conn?.peerConnection?.iceConnectionState,
        iceGatheringState: conn?.peerConnection?.iceGatheringState,
        connectionState: conn?.peerConnection?.connectionState,
        signalingState: conn?.peerConnection?.signalingState,
        dataChannelState: conn?.dataChannel?.readyState,
        localCandidateTypes: stats?.localCandidateTypes ?? [],
        remoteCandidateTypes: stats?.remoteCandidateTypes ?? [],
        localCandidateAddressKinds: stats?.localCandidateAddressKinds ?? [],
        remoteCandidateAddressKinds: stats?.remoteCandidateAddressKinds ?? [],
    };
}

async function summarizeIceCandidateStats(peerConnection: RTCPeerConnection) {
    const stats = await peerConnection.getStats();
    const localCandidateTypes: string[] = [];
    const remoteCandidateTypes: string[] = [];
    const localCandidateAddressKinds: string[] = [];
    const remoteCandidateAddressKinds: string[] = [];

    stats.forEach((raw) => {
        const stat = raw as Record<string, unknown>;
        if (stat.type !== 'local-candidate' && stat.type !== 'remote-candidate') return;
        const candidateTypes =
            stat.type === 'local-candidate' ? localCandidateTypes : remoteCandidateTypes;
        const addressKinds =
            stat.type === 'local-candidate'
                ? localCandidateAddressKinds
                : remoteCandidateAddressKinds;
        candidateTypes.push(stringValue(stat.candidateType) ?? 'unknown');
        addressKinds.push(candidateAddressKind(stat));
    });
    appendSdpCandidates(peerConnection.localDescription?.sdp, {
        candidateTypes: localCandidateTypes,
        addressKinds: localCandidateAddressKinds,
    });
    appendSdpCandidates(peerConnection.remoteDescription?.sdp, {
        candidateTypes: remoteCandidateTypes,
        addressKinds: remoteCandidateAddressKinds,
    });

    return {
        localCandidateTypes: uniqueKnownValues(localCandidateTypes),
        remoteCandidateTypes: uniqueKnownValues(remoteCandidateTypes),
        localCandidateAddressKinds: uniqueKnownValues(localCandidateAddressKinds),
        remoteCandidateAddressKinds: uniqueKnownValues(remoteCandidateAddressKinds),
    };
}

function candidateAddressKind(candidate: Record<string, unknown>) {
    const address =
        stringValue(candidate.address) ??
        stringValue(candidate.ip) ??
        stringValue(candidate.candidate);
    return addressKind(address);
}

function appendSdpCandidates(
    sdp: string | undefined,
    output: {candidateTypes: string[]; addressKinds: string[]},
) {
    for (const line of sdp?.split(/\r?\n/) ?? []) {
        const candidate = parseSdpCandidate(line);
        if (!candidate) continue;
        output.candidateTypes.push(candidate.candidateType);
        output.addressKinds.push(addressKind(candidate.address));
    }
}

function parseSdpCandidate(line: string) {
    const trimmed = line.trim();
    const candidateLine = trimmed.startsWith('a=') ? trimmed.slice(2) : trimmed;
    if (!candidateLine.startsWith('candidate:')) return null;
    const parts = candidateLine.split(/\s+/);
    const typIndex = parts.indexOf('typ');
    const address = parts[4];
    const candidateType = typIndex >= 0 ? parts[typIndex + 1] : undefined;
    if (!address || !candidateType) return null;
    return {address, candidateType};
}

function uniqueKnownValues(values: string[]) {
    const unique = [...new Set(values)];
    const known = unique.filter((value) => value !== 'unknown');
    return (known.length ? known : unique).sort();
}

function addressKind(address: string | undefined) {
    if (!address) return 'unknown';
    const lower = address.toLowerCase();
    if (lower.endsWith('.local')) return 'mdns-hostname';
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(lower)) return 'ipv4';
    if (lower.includes(':')) return 'ipv6';
    return 'hostname';
}

function isSelfTestMessage(input: unknown): input is {
    type: typeof peerSelfTestPayloadKind;
    kind: 'ping' | 'pong';
    requestId: string;
} {
    return (
        typeof input === 'object' &&
        input !== null &&
        (input as {type?: unknown}).type === peerSelfTestPayloadKind &&
        ((input as {kind?: unknown}).kind === 'ping' ||
            (input as {kind?: unknown}).kind === 'pong') &&
        typeof (input as {requestId?: unknown}).requestId === 'string'
    );
}

function peerSelfTestErrorMessage(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return message || 'PeerJS browser self-test failed.';
}

function selfTestRequestId() {
    return (
        globalThis.crypto?.randomUUID?.() ??
        `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
    );
}

function stringValue(input: unknown) {
    return typeof input === 'string' ? input : undefined;
}
