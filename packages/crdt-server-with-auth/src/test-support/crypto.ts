import {createHash, randomBytes, randomUUID} from 'node:crypto';
import type {ServerCrypto} from '../serverCrypto';

export const testServerCrypto: ServerCrypto = {
    randomUUID,
    randomToken(bytes = 32) {
        return randomBytes(bytes).toString('base64url');
    },
    sha256Hex(input) {
        return createHash('sha256').update(input).digest('hex');
    },
};
