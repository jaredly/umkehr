import {describe, expect, it} from 'bun:test';
import {serverConfigFromEnv} from './exampleConfig';

describe('serverConfigFromEnv', () => {
    it('provides local capture defaults', () => {
        const config = serverConfigFromEnv({});
        expect(config.port).toBe(8790);
        expect(config.signupMode).toBe('open');
        expect(config.email.transport).toBe('capture');
        expect(config.freshSessionSeconds).toBe(600);
    });

    it('requires SMTP host when SMTP is enabled', () => {
        expect(() =>
            serverConfigFromEnv({
                AUTH_EMAIL_TRANSPORT: 'smtp',
            }),
        ).toThrow('AUTH_SMTP_HOST is required.');
    });

    it('rejects origins with paths', () => {
        expect(() =>
            serverConfigFromEnv({
                AUTH_SERVER_BASE_URL: 'https://example.com/auth',
            }),
        ).toThrow('AUTH_SERVER_BASE_URL must be an HTTP origin without a path.');
    });
});
