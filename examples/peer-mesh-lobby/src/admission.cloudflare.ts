export function randomAdmissionToken() {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    return base64UrlEncode(bytes);
}

export async function admissionTokenHash(token: string) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    return hex(new Uint8Array(digest));
}

function base64UrlEncode(bytes: Uint8Array) {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function hex(bytes: Uint8Array) {
    let output = '';
    for (const byte of bytes) output += byte.toString(16).padStart(2, '0');
    return output;
}
