import type {BetterAuthOptions} from 'better-auth';
import type {CrdtAppDefinition} from '@umkehr/crdt-app';
import {AccessService} from './access';
import {handleAccountApi, sessionForRequest} from './api';
import {ServerAppRegistry} from './appRegistry';
import {createAuth} from './auth';
import {handleAuthRequest} from './authHandler';
import type {ServerConfig} from './config';
import {handleDocumentApi} from './documentApi';
import {DocumentRepository} from './documents';
import {CapturedEmailSender, type EmailSender} from './email';
import {corsHeaders, isTrustedOrigin, withCors} from './http';
import {handlePublicDocumentApi} from './publicDocumentApi';
import {handleReplicaPollApi} from './pollApi';
import type {ServerCrypto} from './serverCrypto';
import {BranchSnapshotService} from './snapshots';
import type {SqliteDatabase} from './sqlite';
import {ServerStore} from './store';
import {createSyncRuntime, type SyncClientData} from './sync';
import type {InvitationUrlBuilder} from './invitationUrl';
import {CrdtSessionError, CrdtSessionService} from './crdtSessions';

export type AuthenticatedCrdtRuntimeOptions = {
    config: ServerConfig;
    sqlite: SqliteDatabase;
    authDatabase: NonNullable<BetterAuthOptions['database']>;
    apps: CrdtAppDefinition<any>[];
    email: EmailSender;
    crypto: ServerCrypto;
    invitationUrl: InvitationUrlBuilder;
    developmentEmails?: CapturedEmailSender;
};

export type RequestContext = {
    clientIp?: string;
};

export type SyncUpgradeResult =
    | {accepted: true; data: SyncClientData}
    | {accepted: false; response: Response};

export function createAuthenticatedCrdtRuntime(options: AuthenticatedCrdtRuntimeOptions) {
    const {config, sqlite, email, crypto} = options;
    const access = new AccessService(sqlite, {crypto});
    const documents = new DocumentRepository(sqlite);
    const auth = createAuth(config, options.authDatabase, sqlite, email, access);
    const store = new ServerStore(sqlite, {crypto});
    const appRegistry = new ServerAppRegistry(options.apps);
    const crdtSessions = new CrdtSessionService(sqlite);
    const snapshots = new BranchSnapshotService(sqlite, store, appRegistry, crypto);
    store.setSnapshotUpdater(snapshots);
    snapshots.reconcileAll();
    const sync = createSyncRuntime(
        store,
        access,
        config.freshSessionSeconds,
        data => {
            if (!data.authSessionId) return false;
            return Boolean(
                sqlite
                    .query<{id: string}, [string, string]>(
                        `select s.id from session s
                         join "user" u on u.id = s.userId
                         where s.id = ? and s.userId = ? and unixepoch(s.expiresAt) > unixepoch('now')
                           and u.archivedAt is null`,
                    )
                    .get(data.authSessionId, data.authenticatedUserId ?? ''),
            );
        },
        crypto,
    );

    async function handleRequest(request: Request, context: RequestContext = {}) {
        const url = new URL(request.url);
        if (request.method === 'OPTIONS') {
            if (!isTrustedOrigin(request, config)) return new Response(null, {status: 403});
            return new Response(null, {status: 204, headers: corsHeaders(request, config)});
        }
        if (url.pathname.startsWith('/api/auth/')) {
            return handleAuthRequest(withClientIp(request, context.clientIp), auth, config, sqlite, access);
        }
        const publicDocumentResponse = handlePublicDocumentApi(
            request,
            access,
            snapshots,
            store,
            crypto,
        );
        if (publicDocumentResponse) return publicDocumentResponse;
        if (url.pathname === '/api/dev/emails' && request.method === 'GET') {
            if (!options.developmentEmails) return new Response('Not found', {status: 404});
            return Response.json({messages: options.developmentEmails.messages});
        }
        if (url.pathname.startsWith('/api/')) {
            if (!['GET', 'HEAD'].includes(request.method) && !isTrustedOrigin(request, config)) {
                return Response.json(
                    {error: {code: 'untrusted-origin', message: 'Request origin is not trusted.'}},
                    {status: 403},
                );
            }
            const response = await handleAccountApi(request, auth, config, sqlite, access);
            if (response) {
                sync.revalidateSessions();
                return withCors(response, request, config);
            }
            const pollResponse = await handleReplicaPollApi(
                request,
                auth,
                access,
                store,
                appRegistry,
                crdtSessions,
            );
            if (pollResponse) return withCors(pollResponse, request, config);
            const documentResponse = await handleDocumentApi(
                request,
                auth,
                config,
                sqlite,
                access,
                documents,
                store,
                email,
                sync.revalidateDocument,
                appRegistry,
                crypto,
                options.invitationUrl,
                crdtSessions,
            );
            if (documentResponse) return withCors(documentResponse, request, config);
        }
        if (url.pathname === '/health') return Response.json({ok: true});
        return new Response('Not found', {status: 404});
    }

    async function prepareSyncUpgrade(request: Request): Promise<SyncUpgradeResult> {
        if (!isTrustedOrigin(request, config)) {
            return {accepted: false, response: new Response('Untrusted origin', {status: 403})};
        }
        const url = new URL(request.url);
        const docId = url.searchParams.get('docId')?.trim();
        const actor = url.searchParams.get('actor')?.trim();
        if (!docId) {
            return {accepted: false, response: new Response('docId is required', {status: 400})};
        }
        if (!actor) {
            return {accepted: false, response: new Response('actor is required', {status: 400})};
        }
        const session = await sessionForRequest(request, auth);
        if (!session || session.user.archivedAt) {
            return {accepted: false, response: new Response('Authentication is required', {status: 401})};
        }
        const user = session.user;
        if (access.effectiveAccess(user.id, docId) === 'none') {
            return {accepted: false, response: new Response('Document access is required', {status: 403})};
        }
        try {
            crdtSessions.claim(actor, user.id);
        } catch (error) {
            if (error instanceof CrdtSessionError) {
                return {accepted: false, response: new Response(error.message, {status: 403})};
            }
            throw error;
        }
        return {
            accepted: true,
            data: sync.clientData({
                docId,
                actor,
                userId: user.id,
                displayName: user.name,
                sessionCreatedAt: session.session.createdAt,
                authSessionId: session.session.id,
                sessionExpiresAt: session.session.expiresAt,
            }),
        };
    }

    return {
        auth,
        handleRequest,
        prepareSyncUpgrade,
        websocket: sync.websocket,
        revalidateDocument: sync.revalidateDocument,
        revalidateSessions: sync.revalidateSessions,
    };
}

function withClientIp(request: Request, clientIp: string | undefined) {
    if (!clientIp) return request;
    const headers = new Headers(request.headers);
    headers.set('x-umkehr-client-ip', clientIp);
    return new Request(request, {headers});
}

export type AuthenticatedCrdtRuntime = ReturnType<typeof createAuthenticatedCrdtRuntime>;
export type AuthenticatedCrdtAuth = AuthenticatedCrdtRuntime['auth'];
