import {createHash, randomBytes, randomUUID} from 'node:crypto';
import type {ServerCrypto} from '@umkehr/crdt-server-with-auth';

export const nodeServerCrypto: ServerCrypto = {
    randomUUID,
    randomToken(bytes = 32) {
        return randomBytes(bytes).toString('base64url');
    },
    sha256Hex(input) {
        return createHash('sha256').update(input).digest('hex');
    },
};
