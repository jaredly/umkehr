import type {SqliteDatabase} from './sqlite';
import type {Auth} from './auth';
import {AccessError, AccessService} from './access';
import type {ServerConfig} from './config';

export async function handleAccountApi(
    request: Request,
    auth: Auth,
    config: ServerConfig,
    database: SqliteDatabase,
    access: AccessService,
) {
    const url = new URL(request.url);
    try {
        if (url.pathname === '/api/me' && request.method === 'GET') {
            const session = await requireSession(request, auth);
            return Response.json({user: session.user, session: session.session});
        }
        if (url.pathname === '/api/profile' && request.method === 'PATCH') {
            const session = await requireSession(request, auth);
            const body = await jsonBody(request);
            const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
            if (!displayName || displayName.length > 80) {
                return jsonApiError(
                    'invalid-request',
                    'Display name must contain 1 to 80 characters.',
                    400,
                );
            }
            const at = new Date().toISOString();
            database
                .query(
                    `update "user"
                     set name = ?, profileComplete = 1, updatedAt = ?
                     where id = ? and archivedAt is null`,
                )
                .run(displayName, at, session.user.id);
            return Response.json({
                user: {
                    ...session.user,
                    name: displayName,
                    profileComplete: true,
                },
            });
        }
        if (url.pathname === '/api/account/archive' && request.method === 'POST') {
            const session = await requireFreshSession(request, auth, config);
            access.archiveUser(session.user.id);
            return Response.json(
                {ok: true},
                {
                    headers: {
                        'set-cookie':
                            'better-auth.session_token=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax',
                    },
                },
            );
        }
        return null;
    } catch (error) {
        if (error instanceof ApiError) return jsonApiError(error.code, error.message, error.status);
        if (error instanceof AccessError) return jsonApiError(error.code, error.message, 409);
        throw error;
    }
}

export async function sessionForRequest(request: Request, auth: Auth) {
    return auth.api.getSession({headers: request.headers});
}

export async function requireSession(request: Request, auth: Auth) {
    const session = await sessionForRequest(request, auth);
    if (!session) throw new ApiError('unauthenticated', 'Authentication is required.', 401);
    if ('archivedAt' in session.user && session.user.archivedAt) {
        throw new ApiError('archived-user', 'This account is archived.', 403);
    }
    return session;
}

export async function requireFreshSession(request: Request, auth: Auth, config: ServerConfig) {
    const session = await requireSession(request, auth);
    const createdAt = new Date(session.session.createdAt).getTime();
    if (!Number.isFinite(createdAt) || Date.now() - createdAt > config.freshSessionSeconds * 1000) {
        throw new ApiError('fresh-auth-required', 'Recent authentication is required.', 403);
    }
    return session;
}

export class ApiError extends Error {
    constructor(
        readonly code: string,
        message: string,
        readonly status: number,
    ) {
        super(message);
    }
}

export function jsonApiError(code: string, message: string, status: number) {
    return Response.json({error: {code, message}}, {status});
}

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
    const body = await request.json().catch(() => null);
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        throw new ApiError('invalid-request', 'A JSON object is required.', 400);
    }
    return body as Record<string, unknown>;
}
