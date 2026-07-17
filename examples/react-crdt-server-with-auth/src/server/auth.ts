import type {Database} from 'bun:sqlite';
import {betterAuth} from 'better-auth';
import {magicLink} from 'better-auth/plugins';
import {passkey} from '@better-auth/passkey';
import type {ServerConfig} from './config';
import {AccessService} from './access';
import {
    sendEmailChangeConfirmation,
    sendEmailVerification,
    sendMagicLink,
    type EmailSender,
} from './email';

export function createAuth(
    config: ServerConfig,
    database: Database,
    email: EmailSender,
    access = new AccessService(database),
) {
    return betterAuth({
        appName: config.rpName,
        baseURL: config.baseUrl,
        basePath: '/api/auth',
        secret: config.secret,
        trustedOrigins: config.trustedOrigins,
        database,
        user: {
            additionalFields: {
                archivedAt: {
                    type: 'date',
                    required: false,
                    input: false,
                },
                profileComplete: {
                    type: 'boolean',
                    required: true,
                    defaultValue: false,
                    input: false,
                },
            },
            changeEmail: {
                enabled: true,
                updateEmailWithoutVerification: false,
                sendChangeEmailConfirmation: ({user, url}) =>
                    sendEmailChangeConfirmation(email, user.email, url),
            },
        },
        emailVerification: {
            sendVerificationEmail: ({user, url}) => sendEmailVerification(email, user.email, url),
        },
        session: {
            freshAge: config.freshSessionSeconds,
        },
        rateLimit: {
            enabled: true,
        },
        advanced: {
            ipAddress: {
                ipAddressHeaders: ['x-umkehr-client-ip'],
            },
        },
        databaseHooks: {
            session: {
                create: {
                    after: async session => {
                        const user = database
                            .query<{email: string}, [string]>(
                                'select email from "user" where id = ?',
                            )
                            .get(session.userId);
                        if (user) access.reactivateByVerifiedEmail(user.email);
                    },
                },
            },
        },
        plugins: [
            magicLink({
                expiresIn: config.magicLinkTtlSeconds,
                storeToken: 'hashed',
                sendMagicLink: ({email: to, url}) => sendMagicLink(email, to, url),
            }),
            passkey({
                rpID: config.rpId,
                rpName: config.rpName,
                origin: config.rpOrigin,
                registration: {
                    requireSession: true,
                },
            }),
        ],
    });
}

export type Auth = ReturnType<typeof createAuth>;
