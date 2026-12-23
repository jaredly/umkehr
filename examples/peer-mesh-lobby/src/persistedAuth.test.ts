import {describe, expect, it} from 'vitest';
import {
    createPasswordVerifier,
    normalizeUsername,
    parsePresetAccountsConfig,
    sessionCookie,
    verifyPassword,
} from './persistedAuth.js';

describe('persisted game preset auth', () => {
    it('normalizes usernames and verifies generated credentials', async () => {
        const passwordVerifier = await createPasswordVerifier('generated-secret', 'fixed-salt');
        const config = parsePresetAccountsConfig({
            version: 1,
            users: [{id: 'owner-1', username: ' Owner ', passwordVerifier}],
        });
        expect(config.users[0]?.usernameKey).toBe('owner');
        expect(normalizeUsername('OWNER')).toBe('owner');
        expect(await verifyPassword('generated-secret', passwordVerifier)).toBe(true);
        expect(await verifyPassword('wrong', passwordVerifier)).toBe(false);
    });

    it('rejects duplicate normalized usernames', async () => {
        const passwordVerifier = await createPasswordVerifier('secret', 'fixed-salt');
        expect(() =>
            parsePresetAccountsConfig({
                version: 1,
                users: [
                    {id: 'one', username: 'Owner', passwordVerifier},
                    {id: 'two', username: ' owner ', passwordVerifier},
                ],
            }),
        ).toThrow('Duplicate preset username');
    });

    it('sets a host-wide http-only cookie', () => {
        expect(sessionCookie('token', {dev: false})).toContain('HttpOnly');
        expect(sessionCookie('token', {dev: false})).toContain('Secure');
        expect(sessionCookie('', {dev: true, maxAge: 0})).toContain('Max-Age=0');
    });
});
