import {describe, expect, it} from 'vitest';
import {hasValidClientIdentity, hasValidMessageEnvelope, SERVER_PROTOCOL_VERSION} from './protocol.js';

describe('shared protocol envelope', () => {
    it('uses protocol v4 and opaque nonempty actors', () => {
        expect(SERVER_PROTOCOL_VERSION).toBe(4);
        expect(hasValidClientIdentity({actor: crypto.randomUUID(), userId: 'user-1', docId: 'doc-1'})).toBe(true);
        expect(hasValidClientIdentity({actor: '', userId: 'user-1', docId: 'doc-1'})).toBe(false);
    });

    it('recognizes only v4 message envelopes', () => {
        expect(hasValidMessageEnvelope({kind: 'hello', version: 4})).toBe(true);
        expect(hasValidMessageEnvelope({kind: 'hello', version: 3})).toBe(false);
    });
});
