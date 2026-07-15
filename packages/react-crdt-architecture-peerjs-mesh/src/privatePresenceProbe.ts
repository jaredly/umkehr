export const PRIVATE_PRESENCE_PROBE_LABEL = 'jigsaw-strangers-private-presence-probe';
export const PRIVATE_PRESENCE_PROBE_KIND = 'jigsaw-strangers-private-presence-probe';
export const PRIVATE_PRESENCE_RESPONSE_KIND = 'jigsaw-strangers-private-presence';
export const PRIVATE_PRESENCE_PROBE_VERSION = 1;

export const PRIVATE_PRESENCE_STALE_MS = 60_000;
export const PRIVATE_PRESENCE_PROBE_TIMEOUT_MS = 4_000;
export const PRIVATE_PRESENCE_PROBE_CONCURRENCY = 4;

export type PrivatePresenceProbePeer = {
    peerId: string;
    actor?: string;
};

export type PrivatePresenceProbeMetadata = {
    kind: typeof PRIVATE_PRESENCE_PROBE_KIND;
    version: typeof PRIVATE_PRESENCE_PROBE_VERSION;
    docId: string;
    requesterActor?: string;
};

export type PrivatePresenceProbeResponse = {
    kind: typeof PRIVATE_PRESENCE_RESPONSE_KIND;
    version: typeof PRIVATE_PRESENCE_PROBE_VERSION;
    docId: string;
    peerId: string;
    actor: string;
    openPeers: PrivatePresenceProbePeer[];
};

export type PrivatePresenceProbeCandidateInput = {
    lastLocalPeerId?: string;
    knownPeers: Array<{
        peerId: string;
        actor?: string;
        lastSeenAt: string;
        lastConnectedAt?: string;
    }>;
};

export function createPrivatePresenceProbeMetadata(input: {
    docId: string;
    requesterActor?: string;
}): PrivatePresenceProbeMetadata {
    return {
        kind: PRIVATE_PRESENCE_PROBE_KIND,
        version: PRIVATE_PRESENCE_PROBE_VERSION,
        docId: input.docId,
        ...(input.requesterActor ? {requesterActor: input.requesterActor} : {}),
    };
}

export function createPrivatePresenceProbeResponse(input: {
    docId: string;
    peerId: string;
    actor: string;
    openPeers: PrivatePresenceProbePeer[];
}): PrivatePresenceProbeResponse {
    return {
        kind: PRIVATE_PRESENCE_RESPONSE_KIND,
        version: PRIVATE_PRESENCE_PROBE_VERSION,
        docId: input.docId,
        peerId: input.peerId,
        actor: input.actor,
        openPeers: normalizeProbePeers(input.openPeers, input.peerId),
    };
}

export function validatePrivatePresenceProbeMetadata(
    input: unknown,
    expectedDocId?: string,
): PrivatePresenceProbeMetadata | null {
    if (!isRecord(input)) return null;
    if (input.kind !== PRIVATE_PRESENCE_PROBE_KIND) return null;
    if (input.version !== PRIVATE_PRESENCE_PROBE_VERSION) return null;
    if (typeof input.docId !== 'string' || input.docId.length === 0) return null;
    if (expectedDocId !== undefined && input.docId !== expectedDocId) return null;
    if ('requesterActor' in input && typeof input.requesterActor !== 'string') return null;
    return {
        kind: PRIVATE_PRESENCE_PROBE_KIND,
        version: PRIVATE_PRESENCE_PROBE_VERSION,
        docId: input.docId,
        ...(typeof input.requesterActor === 'string' && input.requesterActor.length > 0
            ? {requesterActor: input.requesterActor}
            : {}),
    };
}

export function validatePrivatePresenceProbeResponse(
    input: unknown,
    expectedDocId?: string,
): PrivatePresenceProbeResponse | null {
    if (!isRecord(input)) return null;
    if (input.kind !== PRIVATE_PRESENCE_RESPONSE_KIND) return null;
    if (input.version !== PRIVATE_PRESENCE_PROBE_VERSION) return null;
    if (typeof input.docId !== 'string' || input.docId.length === 0) return null;
    if (expectedDocId !== undefined && input.docId !== expectedDocId) return null;
    if (typeof input.peerId !== 'string' || input.peerId.length === 0) return null;
    if (typeof input.actor !== 'string' || input.actor.length === 0) return null;
    if (!Array.isArray(input.openPeers)) return null;
    const openPeers = validateProbePeers(input.openPeers, input.peerId);
    if (!openPeers) return null;
    return {
        kind: PRIVATE_PRESENCE_RESPONSE_KIND,
        version: PRIVATE_PRESENCE_PROBE_VERSION,
        docId: input.docId,
        peerId: input.peerId,
        actor: input.actor,
        openPeers,
    };
}

export function selectPrivatePresenceProbeCandidates(
    input: PrivatePresenceProbeCandidateInput,
    limit = 10,
): PrivatePresenceProbePeer[] {
    const lastLocalPeerId = input.lastLocalPeerId?.trim();
    const candidates = [...input.knownPeers]
        .map((peer, index) => ({
            peerId: peer.peerId.trim(),
            actor: peer.actor?.trim(),
            lastSeenAt: peer.lastSeenAt,
            lastConnectedAt: peer.lastConnectedAt,
            index,
        }))
        .filter((peer) => peer.peerId.length > 0 && peer.peerId !== lastLocalPeerId)
        .sort((a, b) => {
            const aTime = a.lastConnectedAt ?? a.lastSeenAt;
            const bTime = b.lastConnectedAt ?? b.lastSeenAt;
            return bTime.localeCompare(aTime) || a.index - b.index;
        });
    const byPeerId = new Map<string, PrivatePresenceProbePeer>();
    for (const candidate of candidates) {
        if (byPeerId.has(candidate.peerId)) continue;
        byPeerId.set(candidate.peerId, {
            peerId: candidate.peerId,
            ...(candidate.actor ? {actor: candidate.actor} : {}),
        });
        if (byPeerId.size >= limit) break;
    }
    return [...byPeerId.values()];
}

export function mergePrivatePresenceProbeResponses(
    responses: readonly PrivatePresenceProbeResponse[],
    options: {docId: string; requesterPeerId?: string | null},
): {activePeerCount: number; peerIds: string[]} {
    const peerIds = new Set<string>();
    const requesterPeerId = options.requesterPeerId ?? null;
    const addPeerId = (peerId: string) => {
        if (!peerId || peerId === requesterPeerId) return;
        peerIds.add(peerId);
    };
    for (const response of responses) {
        if (response.docId !== options.docId) continue;
        addPeerId(response.peerId);
        for (const peer of response.openPeers) addPeerId(peer.peerId);
    }
    return {
        activePeerCount: peerIds.size,
        peerIds: [...peerIds].sort(),
    };
}

function validateProbePeers(input: unknown[], excludePeerId?: string): PrivatePresenceProbePeer[] | null {
    const peers: PrivatePresenceProbePeer[] = [];
    for (const item of input) {
        if (!isRecord(item)) return null;
        if (typeof item.peerId !== 'string' || item.peerId.length === 0) return null;
        if ('actor' in item && typeof item.actor !== 'string') return null;
        if (item.peerId === excludePeerId) continue;
        peers.push({
            peerId: item.peerId,
            ...(typeof item.actor === 'string' && item.actor.length > 0 ? {actor: item.actor} : {}),
        });
    }
    return normalizeProbePeers(peers);
}

function normalizeProbePeers(
    input: readonly PrivatePresenceProbePeer[],
    excludePeerId?: string,
): PrivatePresenceProbePeer[] {
    const peers = new Map<string, PrivatePresenceProbePeer>();
    for (const peer of input) {
        const peerId = peer.peerId.trim();
        const actor = peer.actor?.trim();
        if (!peerId || peerId === excludePeerId || peers.has(peerId)) continue;
        peers.set(peerId, {
            peerId,
            ...(actor ? {actor} : {}),
        });
    }
    return [...peers.values()];
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}
