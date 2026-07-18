export const OWNER_SESSION_SECONDS = 30 * 24 * 60 * 60;
export const OWNER_SESSION_COOKIE = 'jigsaw_owner';
export const MAX_LOGIN_ATTEMPTS = 10;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

export type PresetAccount = {
    id: string;
    username: string;
    usernameKey: string;
    passwordVerifier: string;
};

export type PresetAccountsConfig = {
    version: 1;
    users: PresetAccount[];
};

export function parsePresetAccountsConfig(input: unknown): PresetAccountsConfig {
    const parsed = typeof input === 'string' ? parseJson(input) : input;
    if (!isRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.users)) {
        throw new Error('PERSISTED_GAME_ACCOUNTS must be a version 1 account configuration.');
    }
    const ids = new Set<string>();
    const usernames = new Set<string>();
    const users = parsed.users.map((inputUser) => {
        if (!isRecord(inputUser)) throw new Error('Preset account entries must be objects.');
        const id = requiredString(inputUser.id, 'Preset account id');
        const username = requiredString(inputUser.username, 'Preset account username');
        const usernameKey = normalizeUsername(username);
        const passwordVerifier = requiredString(
            inputUser.passwordVerifier,
            'Preset account passwordVerifier',
        );
        parsePasswordVerifier(passwordVerifier);
        if (ids.has(id)) throw new Error(`Duplicate preset account id: ${id}`);
        if (usernames.has(usernameKey)) throw new Error(`Duplicate preset username: ${username}`);
        ids.add(id);
        usernames.add(usernameKey);
        return {id, username, usernameKey, passwordVerifier};
    });
    return {version: 1, users};
}

export function normalizeUsername(input: string): string {
    return input.trim().toLocaleLowerCase('en-US');
}

export async function createPasswordVerifier(password: string, salt = randomToken(16)) {
    if (!password) throw new Error('Password is required.');
    return `sha256$${salt}$${await sha256Hex(`${salt}:${password}`)}`;
}

export async function verifyPassword(password: string, verifier: string): Promise<boolean> {
    const parsed = parsePasswordVerifier(verifier);
    const actual = await sha256Hex(`${parsed.salt}:${password}`);
    return constantTimeEqual(actual, parsed.digest);
}

export function randomToken(bytes = 32): string {
    const value = new Uint8Array(bytes);
    crypto.getRandomValues(value);
    let binary = '';
    for (const byte of value) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
    const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
    const digest = new Uint8Array(
        await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer),
    );
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function readCookie(request: Request, name: string): string | null {
    const cookies = request.headers.get('cookie');
    if (!cookies) return null;
    for (const part of cookies.split(';')) {
        const separator = part.indexOf('=');
        if (separator < 0) continue;
        if (part.slice(0, separator).trim() !== name) continue;
        return decodeURIComponent(part.slice(separator + 1).trim());
    }
    return null;
}

export function sessionCookie(token: string, options: {dev: boolean; maxAge?: number}) {
    const maxAge = options.maxAge ?? OWNER_SESSION_SECONDS;
    return [
        `${OWNER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
        'Path=/',
        'HttpOnly',
        'SameSite=Lax',
        ...(options.dev ? [] : ['Secure']),
        `Max-Age=${Math.max(0, Math.floor(maxAge))}`,
    ].join('; ');
}

function parsePasswordVerifier(input: string) {
    const [algorithm, salt, digest, ...extra] = input.split('$');
    if (
        algorithm !== 'sha256' ||
        !salt ||
        salt.length > 256 ||
        !/^[a-f0-9]{64}$/.test(digest ?? '') ||
        extra.length > 0
    ) {
        throw new Error('Preset passwordVerifier must use sha256$<salt>$<hex-digest>.');
    }
    return {salt, digest: digest!};
}

function constantTimeEqual(left: string, right: string) {
    const length = Math.max(left.length, right.length);
    let difference = left.length ^ right.length;
    for (let index = 0; index < length; index++) {
        difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
    }
    return difference === 0;
}

function requiredString(input: unknown, name: string) {
    if (typeof input !== 'string' || !input.trim()) throw new Error(`${name} is required.`);
    if (input.length > 512) throw new Error(`${name} is too long.`);
    return input.trim();
}

function parseJson(input: string): unknown {
    try {
        return JSON.parse(input);
    } catch {
        throw new Error('PERSISTED_GAME_ACCOUNTS is not valid JSON.');
    }
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}
