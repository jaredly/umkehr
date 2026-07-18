import type {ServerConfig} from '../config';

export function testServerConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
    return {
        baseUrl: 'http://localhost:8790',
        trustedOrigins: ['http://localhost:5173'],
        secret: 'test-secret-with-at-least-thirty-two-characters',
        signupMode: 'open',
        rpId: 'localhost',
        rpName: 'Umkehr test',
        rpOrigin: 'http://localhost:5173',
        magicLinkTtlSeconds: 600,
        userInviteTtlSeconds: 604_800,
        documentInviteTtlSeconds: 604_800,
        freshSessionSeconds: 600,
        ...overrides,
    };
}
