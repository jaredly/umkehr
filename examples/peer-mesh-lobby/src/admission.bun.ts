import {createHash, randomBytes} from 'node:crypto';

export function randomAdmissionToken() {
    return randomBytes(24).toString('base64url');
}

export function admissionTokenHash(token: string) {
    return createHash('sha256').update(token).digest('hex');
}
