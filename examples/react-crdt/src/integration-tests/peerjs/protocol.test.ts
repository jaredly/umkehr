import {describe, expect, it} from 'vitest';
import type {IJsonSchemaCollection, IValidation} from 'typia';
import type {ArtifactStore, SerializedArtifact} from '@umkehr/crdt-app';
import {jigsawApp} from '@umkehr/react-jigsaw-app';
import {defaultVoronoiJigsawBoardOptions} from '@umkehr/react-jigsaw-app';
import {createInitialCrdtHistory} from '@umkehr/crdt-app';
import {artifactsForPeerJsHistorySave} from '@umkehr/react-crdt-architecture-peerjs';
import {
    PEER_ARTIFACT_INLINE_BYTES,
    MAX_PEER_ARTIFACT_BYTES,
    MAX_PEER_EPHEMERAL_BYTES,
    parsePeerMessage,
    peerArtifactChunks,
    serializedPeerArtifactsPayload,
    type PeerProtocolConfig,
} from '@umkehr/react-crdt-architecture-peerjs';

type State = {title: string};

const schema = {
    schemas: [
        {
            type: 'object',
            properties: {
                title: {type: 'string'},
            },
        },
    ],
    components: {schemas: {}},
} as unknown as IJsonSchemaCollection<'3.1', [State]>;

const config: PeerProtocolConfig<State> = {
    docId: 'doc',
    tagKey: 'type',
    schema,
    validateState(input): IValidation<State> {
        return {success: true, data: input as State};
    },
};

describe('parsePeerMessage', () => {
    it('parses valid ephemeral messages', () => {
        expect(
            parsePeerMessage(
                {
                    kind: 'ephemeral',
                    version: 1,
                    actor: 'actor-1',
                    docId: 'doc',
                    messages: [
                        {
                            kind: 'whiteboard:element-preview',
                            id: 'preview-1',
                            actor: 'actor-1',
                            path: [
                                {type: 'key', key: 'elements'},
                                {type: 'key', key: 'note-1'},
                            ],
                            data: {type: 'element-preview', elementId: 'note-1', x: 10, y: 20},
                        },
                    ],
                },
                config,
            ),
        ).toMatchObject({
            kind: 'ephemeral',
            actor: 'actor-1',
            messages: [{id: 'preview-1'}],
        });
    });

    it('rejects malformed ephemeral envelopes', () => {
        expect(
            parsePeerMessage(
                {
                    kind: 'ephemeral',
                    version: 1,
                    actor: 'actor-1',
                    docId: 'doc',
                    messages: [
                        {
                            kind: 'whiteboard:element-preview',
                            id: 'preview-1',
                            actor: 'actor-2',
                            data: {type: 'element-preview', elementId: 'note-1', x: 10, y: 20},
                        },
                    ],
                },
                config,
            ),
        ).toBeNull();

        expect(
            parsePeerMessage(
                {
                    kind: 'ephemeral',
                    version: 1,
                    actor: 'actor-1',
                    docId: 'doc',
                    messages: [
                        {
                            kind: 'whiteboard:element-preview',
                            id: 'preview-1',
                            actor: 'actor-1',
                            path: [{type: 'unknown', key: 'elements'}],
                            data: {type: 'element-preview', elementId: 'note-1', x: 10, y: 20},
                        },
                    ],
                },
                config,
            ),
        ).toBeNull();
    });

    it('rejects oversized ephemeral batches', () => {
        expect(
            parsePeerMessage(
                {
                    kind: 'ephemeral',
                    version: 1,
                    actor: 'actor-1',
                    docId: 'doc',
                    messages: [
                        {
                            kind: 'whiteboard:element-preview',
                            id: 'preview-1',
                            actor: 'actor-1',
                            data: {value: 'x'.repeat(MAX_PEER_EPHEMERAL_BYTES)},
                        },
                    ],
                },
                config,
            ),
        ).toBeNull();
    });

    it('accepts a large jigsaw snapshot with board artifacts', () => {
        const initParams = {
            ...defaultVoronoiJigsawBoardOptions({width: 720, height: 384}),
            shapesAcross: 15,
            jitterRatio: 0.18,
        };
        const artifacts = jigsawApp.documentInit?.initialArtifacts?.(initParams) ?? [];
        expect(encodedSize(artifacts)).toBeLessThan(MAX_PEER_ARTIFACT_BYTES);

        expect(
            parsePeerMessage(
                {
                    kind: 'snapshot',
                    version: 1,
                    actor: 'host-1',
                    docId: 'jigsaw-doc',
                    document: createInitialCrdtHistory(jigsawApp, initParams).doc,
                    artifacts,
                },
                {
                    docId: 'jigsaw-doc',
                    tagKey: jigsawApp.tagKey,
                    schema: jigsawApp.schema,
                    leafPlugins: jigsawApp.leafPlugins,
                    validateState: jigsawApp.validateState,
                },
            ),
        ).toMatchObject({
            kind: 'snapshot',
            actor: 'host-1',
            artifacts: [{kind: 'jigsaw-board'}],
        });
    });

    it('parses valid artifact chunk messages', () => {
        const artifacts: SerializedArtifact[] = [
            {
                id: 'image',
                kind: 'jigsaw-image',
                version: 1,
                fingerprintHash: 'hash',
                data: {dataUrl: `data:image/webp;base64,${'a'.repeat(PEER_ARTIFACT_INLINE_BYTES)}`},
            },
        ];
        const chunks = peerArtifactChunks<State>({actor: 'host-1', docId: 'doc', artifacts});
        expect(chunks.length).toBeGreaterThan(1);
        expect(chunks.every((chunk) => chunk.kind === 'artifact-chunk')).toBe(true);

        expect(parsePeerMessage(chunks[0], config)).toMatchObject({
            kind: 'artifact-chunk',
            actor: 'host-1',
            index: 0,
            total: chunks.length,
        });
    });

    it('rejects artifact payloads above the PeerJS artifact budget', () => {
        const artifacts: SerializedArtifact[] = [
            {
                id: 'image',
                kind: 'jigsaw-image',
                version: 1,
                fingerprintHash: 'hash',
                data: {dataUrl: `data:image/webp;base64,${'a'.repeat(MAX_PEER_ARTIFACT_BYTES)}`},
            },
        ];
        expect(() => serializedPeerArtifactsPayload(artifacts)).toThrow(/too large/i);
    });
});

describe('artifactsForPeerJsHistorySave', () => {
    it('serializes the current artifact without creating a new initial artifact', () => {
        const current: SerializedArtifact = {
            id: 'puzzle',
            kind: 'wordsearch-puzzle',
            version: 1,
            fingerprintHash: 'current',
            data: {board: 'current'},
        };
        const regenerated: SerializedArtifact = {
            id: 'puzzle',
            kind: 'wordsearch-puzzle',
            version: 1,
            fingerprintHash: 'regenerated',
            data: {board: 'regenerated'},
        };
        let createInitialCalls = 0;
        const store: ArtifactStore = {
            get() {
                return null;
            },
            manifest() {
                return [current];
            },
            serialize(id) {
                return id === current.id ? current : null;
            },
            load() {},
            createInitial() {
                createInitialCalls += 1;
                return [regenerated];
            },
        };

        expect(artifactsForPeerJsHistorySave(store)).toEqual([current]);
        expect(createInitialCalls).toBe(0);
    });
});

function encodedSize(input: unknown) {
    return new TextEncoder().encode(JSON.stringify(input)).byteLength;
}
