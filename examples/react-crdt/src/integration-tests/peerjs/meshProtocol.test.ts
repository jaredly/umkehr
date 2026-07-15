import {describe, expect, it} from 'vitest';
import {createPrivateJigsawGameSession, defaultPrivateJigsawGameSettings} from '@umkehr/app-jigsaw-with-strangers';
import {jigsawApp} from '@umkehr/react-jigsaw-app';
import {
    artifactManifestForSerializedArtifacts,
    describeInvalidMeshPeerMessage,
    matchingArtifactsForManifest,
    meshArtifactResponseMessages,
    missingArtifactIds,
    parseMeshArtifactResponsePayload,
    parseMeshPeerMessage,
    summarizeMeshPeerMessage,
    validateArtifactsForManifest,
} from '@umkehr/react-crdt-architecture-peerjs-mesh';
import {PEER_ARTIFACT_INLINE_BYTES, PEER_PROTOCOL_VERSION} from '@umkehr/react-crdt-architecture-peerjs';

const protocol = {
    docId: 'game-1',
    tagKey: jigsawApp.tagKey,
    schema: jigsawApp.schema,
    leafPlugins: jigsawApp.leafPlugins,
    validateState: jigsawApp.validateState,
};

function fixture() {
    const session = createPrivateJigsawGameSession(defaultPrivateJigsawGameSettings, {
        gameId: 'game-1',
        now: '2026-07-05T12:00:00.000Z',
    });
    return {
        document: session.history.doc,
        artifacts: session.artifacts,
        manifest: artifactManifestForSerializedArtifacts(session.artifacts),
    };
}

describe('meshProtocol', () => {
    it('parses valid hello and rejects wrong doc/version/actor', () => {
        expect(
            parseMeshPeerMessage(
                {kind: 'hello', version: PEER_PROTOCOL_VERSION, actor: 'actor-a', docId: 'game-1'},
                protocol,
            ),
        ).toMatchObject({kind: 'hello', actor: 'actor-a'});
        expect(
            parseMeshPeerMessage(
                {kind: 'hello', version: 2, actor: 'actor-a', docId: 'game-1'},
                protocol,
            ),
        ).toBeNull();
        expect(
            parseMeshPeerMessage(
                {kind: 'hello', version: PEER_PROTOCOL_VERSION, actor: '', docId: 'game-1'},
                protocol,
            ),
        ).toBeNull();
        expect(
            parseMeshPeerMessage(
                {kind: 'hello', version: PEER_PROTOCOL_VERSION, actor: 'actor-a', docId: 'other'},
                protocol,
            ),
        ).toBeNull();
        expect(
            describeInvalidMeshPeerMessage(
                {kind: 'hello', version: PEER_PROTOCOL_VERSION, actor: 'actor-a', docId: 'other'},
                protocol,
            ),
        ).toBe('docId mismatch: expected game-1, received other');
    });

    it('describes invalid mesh messages without logging large payloads', () => {
        expect(
            describeInvalidMeshPeerMessage(
                {
                    kind: 'members',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    peers: [{peerId: 'peer-without-actor'}],
                },
                protocol,
            ),
        ).toBe('members peer list failed validation');
        expect(
            summarizeMeshPeerMessage({
                kind: 'artifact-response',
                version: PEER_PROTOCOL_VERSION,
                actor: 'actor-a',
                docId: 'game-1',
                requestId: 'request-1',
                artifacts: [{data: {dataUrl: 'data:image/webp;base64,AAAA'}}],
            }),
        ).toEqual({
            kind: 'artifact-response',
            version: PEER_PROTOCOL_VERSION,
            docId: 'game-1',
            actor: 'actor-a',
            requestId: 'request-1',
            batchId: undefined,
            peerCount: undefined,
            artifactCount: 1,
            updateCount: undefined,
            ephemeralCount: undefined,
        });
    });

    it('parses snapshot manifests and rejects serialized artifact payloads', () => {
        const {document, artifacts, manifest} = fixture();
        expect(
            parseMeshPeerMessage(
                {
                    kind: 'snapshot',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    document,
                    artifacts: manifest,
                },
                protocol,
            ),
        ).toMatchObject({kind: 'snapshot', artifacts: manifest});
        expect(
            parseMeshPeerMessage(
                {
                    kind: 'snapshot',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    document,
                    artifacts,
                },
                protocol,
            ),
        ).toBeNull();
        expect(
            parseMeshPeerMessage(
                {
                    kind: 'snapshot',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    document: {...document, state: {bad: true}},
                    artifacts: manifest,
                },
                protocol,
            ),
        ).toBeNull();
    });

    it('parses sync-state, snapshot requests, and update delta messages', () => {
        const vector = {'actor-a': '000000000000010:00000:actor-a'};
        const {manifest} = fixture();
        expect(
            parseMeshPeerMessage(
                {
                    kind: 'sync-state',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    vector,
                    retainedUpdates: {through: vector},
                    artifacts: manifest,
                },
                protocol,
            ),
        ).toMatchObject({kind: 'sync-state', vector});
        expect(
            parseMeshPeerMessage(
                {
                    kind: 'snapshot-request',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    requestId: 'request-1',
                    have: vector,
                },
                protocol,
            ),
        ).toMatchObject({kind: 'snapshot-request'});
        expect(
            parseMeshPeerMessage(
                {
                    kind: 'update-request',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    requestId: 'request-2',
                    have: vector,
                },
                protocol,
            ),
        ).toMatchObject({kind: 'update-request'});
        expect(
            parseMeshPeerMessage(
                {
                    kind: 'update-response',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    requestId: 'request-2',
                    updates: [],
                    vector,
                    complete: false,
                },
                protocol,
            ),
        ).toMatchObject({kind: 'update-response', complete: false});
    });

    it('rejects malformed version vectors', () => {
        const {manifest} = fixture();
        expect(
            parseMeshPeerMessage(
                {
                    kind: 'sync-state',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    vector: {other: '000000000000010:00000:actor-a'},
                    artifacts: manifest,
                },
                protocol,
            ),
        ).toBeNull();
    });

    it('parses members and rejects malformed peer entries', () => {
        expect(
            parseMeshPeerMessage(
                {
                    kind: 'members',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    peers: [{peerId: 'peer-b', actor: 'actor-b'}],
                },
                protocol,
            ),
        ).toMatchObject({kind: 'members'});
        expect(
            parseMeshPeerMessage(
                {
                    kind: 'members',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    peers: [{peerId: 'peer-b'}],
                },
                protocol,
            ),
        ).toBeNull();
    });

    it('validates artifact request, response, missing ids, and manifest matching', () => {
        const {artifacts, manifest} = fixture();
        expect(missingArtifactIds(manifest, [])).toEqual(manifest.map((entry) => entry.id));
        expect(missingArtifactIds(manifest, artifacts)).toEqual([]);
        expect(validateArtifactsForManifest(manifest, artifacts)).toEqual(artifacts);
        expect(validateArtifactsForManifest(manifest, [{...artifacts[0], fingerprintHash: 'wrong'}])).toBeNull();
        expect(
            parseMeshPeerMessage(
                {
                    kind: 'artifact-request',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    requestId: 'request-1',
                    artifactIds: manifest.map((entry) => entry.id),
                },
                protocol,
            ),
        ).toMatchObject({kind: 'artifact-request'});
        expect(
            parseMeshPeerMessage(
                {
                    kind: 'artifact-response',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    requestId: 'request-1',
                    artifacts,
                },
                protocol,
            ),
        ).toMatchObject({kind: 'artifact-response'});
    });

    it('selects matching artifacts from a saved set with extra stale artifacts', () => {
        const {artifacts, manifest} = fixture();
        const staleExtra = {
            ...artifacts[0],
            id: 'stale-board-copy',
            fingerprintHash: 'stale-fingerprint',
        };

        expect(missingArtifactIds(manifest, [staleExtra, ...artifacts])).toEqual([]);
        expect(matchingArtifactsForManifest(manifest, [staleExtra, ...artifacts])).toEqual(artifacts);
        expect(validateArtifactsForManifest(manifest, [staleExtra, ...artifacts])).toBeNull();
    });

    it('chunks large artifact responses for mesh artifact requests', () => {
        const artifacts = [
            {
                id: 'image',
                kind: 'jigsaw-image',
                version: 1,
                fingerprintHash: 'hash-image',
                data: {dataUrl: `data:image/webp;base64,${'a'.repeat(PEER_ARTIFACT_INLINE_BYTES)}`},
            },
        ];

        const messages = meshArtifactResponseMessages({
            actor: 'actor-a',
            docId: 'game-1',
            requestId: 'request-large',
            artifacts,
        });

        expect(messages.length).toBeGreaterThan(1);
        expect(messages.every((message) => message.kind === 'artifact-response-chunk')).toBe(true);
        const parsed = messages.map((message) => parseMeshPeerMessage(message, protocol));
        expect(parsed.every((message) => message?.kind === 'artifact-response-chunk')).toBe(true);
        expect(parsed.map((message) => message?.requestId)).toEqual(
            Array.from({length: messages.length}, () => 'request-large'),
        );

        const payload = parsed
            .map((message) => {
                expect(message?.kind).toBe('artifact-response-chunk');
                return message?.kind === 'artifact-response-chunk' ? message.payload : '';
            })
            .join('');
        expect(parseMeshArtifactResponsePayload(payload)).toEqual(artifacts);
    });

    it('rejects empty updates and parses valid ephemeral batches', () => {
        expect(
            parseMeshPeerMessage(
                {
                    kind: 'updates',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    batchId: 'batch-1',
                    updates: [],
                },
                protocol,
            ),
        ).toBeNull();
        expect(
            parseMeshPeerMessage(
                {
                    kind: 'ephemeral',
                    version: PEER_PROTOCOL_VERSION,
                    actor: 'actor-a',
                    docId: 'game-1',
                    messages: [{kind: 'cursor', id: 'cursor-1', actor: 'actor-a', data: {x: 1}}],
                },
                protocol,
            ),
        ).toMatchObject({kind: 'ephemeral'});
    });
});
