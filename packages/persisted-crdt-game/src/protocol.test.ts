import {describe, expect, it} from 'vitest';
import {
    MAX_PERSISTED_MESSAGE_BYTES,
    PERSISTED_CRDT_PROTOCOL_VERSION,
    parsePersistedCrdtMessage,
    serializePersistedCrdtMessage,
    validateVersionVector,
    type PersistedHelloMessage,
} from './protocol.js';

const hello: PersistedHelloMessage = {
    version: PERSISTED_CRDT_PROTOCOL_VERSION,
    type: 'hello',
    gameId: 'game-1',
    actorId: 'actor-1',
    schemaFingerprintHash: 'schema-1',
    have: {'actor-1': 'timestamp-1'},
};

describe('persisted CRDT protocol', () => {
    it('round trips a valid hello', () => {
        const parsed = parsePersistedCrdtMessage(serializePersistedCrdtMessage(hello));
        expect(parsed).toEqual({success: true, message: hello});
    });

    it('rejects unknown versions and message types', () => {
        expect(parsePersistedCrdtMessage(JSON.stringify({...hello, version: 2})).success).toBe(
            false,
        );
        expect(
            parsePersistedCrdtMessage(JSON.stringify({...hello, type: 'surprise'})).success,
        ).toBe(false);
    });

    it('rejects messages over the encoded byte limit', () => {
        const parsed = parsePersistedCrdtMessage(' '.repeat(MAX_PERSISTED_MESSAGE_BYTES + 1));
        expect(parsed).toMatchObject({success: false, code: 'message-too-large'});
    });

    it('validates version vectors', () => {
        expect(validateVersionVector({actor: 'timestamp'})).toBe(true);
        expect(validateVersionVector({actor: 123})).toBe(false);
        expect(validateVersionVector([])).toBe(false);
    });

    it('accepts bounded snapshot chunks', () => {
        const parsed = parsePersistedCrdtMessage(
            JSON.stringify({
                version: PERSISTED_CRDT_PROTOCOL_VERSION,
                type: 'snapshot-chunk',
                generation: 2,
                index: 0,
                data: '{"state":',
            }),
        );
        expect(parsed.success).toBe(true);
    });
});
