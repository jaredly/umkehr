import type {SqliteDatabase} from './sqlite';
import type {Auth} from './auth';
import {AccessError, AccessService, normalizeEmail} from './access';
import type {ServerConfig} from './config';
import {ApiError, requireFreshSession} from './api';

export async function handleAuthRequest(
    request: Request,
    auth: Auth,
    config: ServerConfig,
    database: SqliteDatabase,
    access: AccessService,
) {
    const url = new URL(request.url);
    if (url.pathname === '/api/auth/passkey/delete-passkey' && request.method === 'POST') {
        try {
            await requireFreshSession(request, auth, config);
        } catch (error) {
            if (error instanceof ApiError) {
                return Response.json(
                    {error: {code: error.code, message: error.message}},
                    {status: error.status},
                );
            }
            throw error;
        }
    }
    if (url.pathname === '/api/auth/sign-in/magic-link' && request.method === 'POST') {
        const allowed = await magicLinkRequestAllowed(request.clone(), config, database, access);
        if (!allowed) return Response.json({status: true});
    }
    return auth.handler(request);
}

async function magicLinkRequestAllowed(
    request: Request,
    config: ServerConfig,
    database: SqliteDatabase,
    access: AccessService,
) {
    if (config.signupMode === 'open') return true;
    const body = await request.json().catch(() => null);
    if (!isRecord(body) || typeof body.email !== 'string') return true;
    let email: string;
    try {
        email = normalizeEmail(body.email);
    } catch {
        return true;
    }
    const existing = database
        .query<{id: string}, [string]>('select id from "user" where email = ?')
        .get(email);
    if (existing) return true;
    const metadata = isRecord(body.metadata) ? body.metadata : null;
    const inviteToken = metadata?.inviteToken;
    if (typeof inviteToken !== 'string' || !inviteToken) return false;
    try {
        access.invitationAllowsSignup(email, inviteToken);
        return true;
    } catch (error) {
        if (error instanceof AccessError) return false;
        throw error;
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
