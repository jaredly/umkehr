export type SignupMode = 'open' | 'invite-only';
export type EmailTransportKind = 'capture' | 'smtp';

export type ServerConfig = {
    host: string;
    port: number;
    baseUrl: string;
    trustedOrigins: string[];
    secret: string;
    databasePath: string;
    signupMode: SignupMode;
    rpId: string;
    rpName: string;
    rpOrigin: string;
    magicLinkTtlSeconds: number;
    userInviteTtlSeconds: number;
    documentInviteTtlSeconds: number;
    freshSessionSeconds: number;
    email: {
        transport: EmailTransportKind;
        from: string;
        smtp?: {
            host: string;
            port: number;
            secure: boolean;
            username?: string;
            password?: string;
        };
    };
};

export function serverConfigFromEnv(env: Record<string, string | undefined> = Bun.env): ServerConfig {
    const baseUrl = optional(env, 'AUTH_SERVER_BASE_URL') ?? 'http://localhost:5173';
    const transport = enumValue(
        optional(env, 'AUTH_EMAIL_TRANSPORT') ?? 'capture',
        ['capture', 'smtp'] as const,
        'AUTH_EMAIL_TRANSPORT',
    );
    const secret = optional(env, 'AUTH_SECRET') ?? localDevelopmentSecret();
    if (secret.length < 32) throw new Error('AUTH_SECRET must contain at least 32 characters.');

    const config: ServerConfig = {
        host: optional(env, 'AUTH_SERVER_HOST') ?? '127.0.0.1',
        port: positiveInteger(env, 'AUTH_SERVER_PORT', 8790),
        baseUrl: origin(baseUrl, 'AUTH_SERVER_BASE_URL'),
        trustedOrigins: csv(env, 'AUTH_TRUSTED_ORIGINS', [
            'http://127.0.0.1:5173',
            'http://localhost:5173',
        ]).map(value => origin(value, 'AUTH_TRUSTED_ORIGINS')),
        secret,
        databasePath: optional(env, 'AUTH_DATABASE_PATH') ?? 'auth-server.sqlite',
        signupMode: enumValue(
            optional(env, 'AUTH_SIGNUP_MODE') ?? 'open',
            ['open', 'invite-only'] as const,
            'AUTH_SIGNUP_MODE',
        ),
        rpId: required(env, 'AUTH_RP_ID', 'localhost'),
        rpName: required(env, 'AUTH_RP_NAME', 'Umkehr React CRDT'),
        rpOrigin: origin(
            optional(env, 'AUTH_RP_ORIGIN') ?? 'http://localhost:5173',
            'AUTH_RP_ORIGIN',
        ),
        magicLinkTtlSeconds: positiveInteger(env, 'AUTH_MAGIC_LINK_TTL_SECONDS', 600),
        userInviteTtlSeconds: positiveInteger(env, 'AUTH_USER_INVITE_TTL_SECONDS', 604_800),
        documentInviteTtlSeconds: positiveInteger(
            env,
            'AUTH_DOCUMENT_INVITE_TTL_SECONDS',
            604_800,
        ),
        freshSessionSeconds: positiveInteger(env, 'AUTH_FRESH_SESSION_SECONDS', 600),
        email: {
            transport,
            from: required(env, 'AUTH_EMAIL_FROM', 'Umkehr <no-reply@example.test>'),
        },
    };

    if (transport === 'smtp') {
        config.email.smtp = {
            host: required(env, 'AUTH_SMTP_HOST'),
            port: positiveInteger(env, 'AUTH_SMTP_PORT', 587),
            secure: booleanValue(env, 'AUTH_SMTP_SECURE', false),
            username: optional(env, 'AUTH_SMTP_USERNAME'),
            password: optional(env, 'AUTH_SMTP_PASSWORD'),
        };
    }
    return config;
}

function localDevelopmentSecret() {
    return 'local-development-secret-change-me';
}

function optional(env: Record<string, string | undefined>, name: string) {
    const value = env[name]?.trim();
    return value || undefined;
}

function required(env: Record<string, string | undefined>, name: string, fallback?: string) {
    const value = optional(env, name) ?? fallback;
    if (!value) throw new Error(`${name} is required.`);
    return value;
}

function positiveInteger(
    env: Record<string, string | undefined>,
    name: string,
    fallback: number,
) {
    const raw = optional(env, name);
    if (!raw) return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value <= 0) {
        throw new Error(`${name} must be a positive integer.`);
    }
    return value;
}

function booleanValue(
    env: Record<string, string | undefined>,
    name: string,
    fallback: boolean,
) {
    const raw = optional(env, name);
    if (!raw) return fallback;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    throw new Error(`${name} must be true or false.`);
}

function csv(
    env: Record<string, string | undefined>,
    name: string,
    fallback: string[],
) {
    const raw = optional(env, name);
    if (!raw) return fallback;
    const values = raw.split(',').map(value => value.trim()).filter(Boolean);
    if (values.length === 0) throw new Error(`${name} must contain at least one value.`);
    return values;
}

function enumValue<const T extends readonly string[]>(raw: string, values: T, name: string): T[number] {
    if ((values as readonly string[]).includes(raw)) return raw as T[number];
    throw new Error(`${name} must be one of: ${values.join(', ')}.`);
}

function origin(raw: string, name: string) {
    const url = new URL(raw);
    if (url.origin !== raw || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
        throw new Error(`${name} must be an HTTP origin without a path.`);
    }
    return url.origin;
}
