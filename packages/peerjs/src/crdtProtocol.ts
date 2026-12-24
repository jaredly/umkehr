import type {IJsonSchemaCollection, IValidation} from 'typia';
import type {CrdtDocument, LeafCrdtPluginAny} from '@umkehr/crdt';
import {
    hydrateCrdtDocumentForApp,
    validateSerializableCrdtDocument,
    validateSerializedArtifacts,
    type SerializedArtifact,
} from '@umkehr/crdt-app';

export const PEER_PROTOCOL_VERSION = 1;

export const MAX_PEER_EPHEMERAL_BYTES = 16_384;

export const MAX_PEER_ARTIFACT_BYTES = 32_000_000;

export const PEER_ARTIFACT_INLINE_BYTES = 128_000;

export const PEER_ARTIFACT_CHUNK_BYTES = 64_000;

export type PeerProtocolConfig<TState> = {
    docId: string;
    tagKey: string;
    schema: IJsonSchemaCollection<'3.1', [TState]>;
    leafPlugins?: readonly LeafCrdtPluginAny[];
    validateState(input: unknown): IValidation<TState>;
};

export function validatePeerArtifacts(input: unknown): SerializedArtifact[] | undefined | null {
    if (input === undefined) return undefined;
    if (encodedSize(input) > MAX_PEER_ARTIFACT_BYTES) return null;
    return validateSerializedArtifacts(input);
}

export function serializedPeerArtifactsPayload(artifacts: SerializedArtifact[]) {
    const payload = JSON.stringify(artifacts);
    if (encodedStringSize(payload) > MAX_PEER_ARTIFACT_BYTES) {
        throw new Error('PeerJS artifacts are too large to send.');
    }
    return payload;
}

export function parsePeerArtifactsPayload(payload: string): SerializedArtifact[] | null {
    if (encodedStringSize(payload) > MAX_PEER_ARTIFACT_BYTES) return null;
    try {
        return validateSerializedArtifacts(JSON.parse(payload));
    } catch {
        return null;
    }
}

/** Returns the snapshot with this app's leaf plugins attached, ready to use. */
export function validatePeerSnapshot<TState>(
    input: unknown,
    config: PeerProtocolConfig<TState>,
): CrdtDocument<TState> | null {
    const document = validateSerializableCrdtDocument(input, config);
    return document && hydrateCrdtDocumentForApp(document, config);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function encodedSize(input: unknown) {
    return encodedStringSize(JSON.stringify(input));
}

export function encodedStringSize(input: string) {
    return new TextEncoder().encode(input).byteLength;
}

export function splitStringByEncodedSize(input: string, maxBytes: number) {
    const chunks: string[] = [];
    let start = 0;
    while (start < input.length) {
        let end = Math.min(input.length, start + maxBytes);
        while (end > start && encodedStringSize(input.slice(start, end)) > maxBytes) end--;
        if (end <= start) throw new Error('Could not split PeerJS artifact chunk.');
        chunks.push(input.slice(start, end));
        start = end;
    }
    return chunks;
}

export function createArtifactTransferId(actor: string) {
    const random =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now().toString(36)}:${Math.random().toString(36).slice(2)}`;
    return `${actor}:${random}`;
}
