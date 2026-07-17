import {createAuth} from './auth';
import {AccessService} from './access';
import {handleAccountApi} from './api';
import {handleAuthRequest} from './authHandler';
import {handleDocumentApi} from './documentApi';
import {DocumentRepository} from './documents';
import {corsHeaders, isTrustedOrigin, withCors} from './http';
import {serverConfigFromEnv} from './config';
import {assertDatabaseMigrated, openDatabase} from './database';
import {CapturedEmailSender, createEmailSender} from './email';
import {ServerStore} from './store';
import {createSyncRuntime, type SyncClientData} from './sync';
import {sessionForRequest} from './api';
import {authenticatedNotesApp} from '../app/authenticatedNotes';
import {ServerAppRegistry} from './appRegistry';
import {BranchSnapshotService} from './snapshots';
import {handlePublicDocumentApi} from './publicDocumentApi';

const config = serverConfigFromEnv();
const database = openDatabase(config.databasePath);
assertDatabaseMigrated(database);
const email = createEmailSender(config);
const access = new AccessService(database);
const documents = new DocumentRepository(database);
const auth = createAuth(config, database, email, access);
const store = new ServerStore(database);
const appRegistry = new ServerAppRegistry([authenticatedNotesApp]);
const snapshots = new BranchSnapshotService(database, store, appRegistry);
store.setSnapshotUpdater(snapshots);
snapshots.reconcileAll();
const sync = createSyncRuntime(store, access, config.freshSessionSeconds, data => {
    if (!data.authSessionId) return false;
    return Boolean(
        database
            .query<{id: string}, [string, string]>(
                `select s.id from session s
                 join "user" u on u.id = s.userId
                 where s.id = ? and s.userId = ? and unixepoch(s.expiresAt) > unixepoch('now')
                   and u.archivedAt is null`,
            )
            .get(data.authSessionId, data.authenticatedUserId ?? ''),
    );
});
const sessionRevalidation = setInterval(() => sync.revalidateSessions(), 60_000);
sessionRevalidation.unref();

let server: Bun.Server<SyncClientData>;
server = Bun.serve<SyncClientData>({
    hostname: config.host,
    port: config.port,
    async fetch(request): Promise<Response | undefined> {
        const url = new URL(request.url);
        if (request.method === 'OPTIONS') {
            if (!isTrustedOrigin(request, config)) return new Response(null, {status: 403});
            return new Response(null, {status: 204, headers: corsHeaders(request, config)});
        }
        if (url.pathname.startsWith('/api/auth/')) {
            return handleAuthRequest(withClientIp(request, server), auth, config, database, access);
        }
        const publicDocumentResponse = handlePublicDocumentApi(request, access, snapshots, store);
        if (publicDocumentResponse) return publicDocumentResponse;
        if (url.pathname === '/api/dev/emails' && request.method === 'GET') {
            if (!(email instanceof CapturedEmailSender) || !isLocalHost(config.host)) {
                return new Response('Not found', {status: 404});
            }
            return Response.json({messages: email.messages});
        }
        if (url.pathname.startsWith('/api/')) {
            if (!['GET', 'HEAD'].includes(request.method) && !isTrustedOrigin(request, config)) {
                return Response.json(
                    {error: {code: 'untrusted-origin', message: 'Request origin is not trusted.'}},
                    {status: 403},
                );
            }
            const response = await handleAccountApi(request, auth, config, database, access);
            if (response) {
                sync.revalidateSessions();
                return withCors(response, request, config);
            }
            const documentResponse = await handleDocumentApi(
                request,
                auth,
                config,
                database,
                access,
                documents,
                store,
                email,
                sync.revalidateDocument,
                appRegistry,
            );
            if (documentResponse) return withCors(documentResponse, request, config);
        }
        if (url.pathname === '/sync') {
            if (!isTrustedOrigin(request, config)) return new Response('Untrusted origin', {status: 403});
            const docId = url.searchParams.get('docId')?.trim();
            if (!docId) return new Response('docId is required', {status: 400});
            const session = await sessionForRequest(request, auth);
            const user = session && !session.user.archivedAt ? session.user : null;
            if (!user) return new Response('Authentication is required', {status: 401});
            if (!access.effectiveAccess(user?.id ?? null, docId)) {
                return new Response('Document access is required', {status: user ? 403 : 401});
            }
            const upgraded: boolean = server.upgrade(request, {
                data: sync.clientData({
                    docId,
                    userId: user?.id,
                    displayName: user?.name,
                    sessionCreatedAt: session?.session.createdAt,
                    authSessionId: session?.session.id,
                    sessionExpiresAt: session?.session.expiresAt,
                }),
            });
            return upgraded ? undefined : new Response('WebSocket upgrade failed', {status: 400});
        }
        if (url.pathname === '/health') {
            return Response.json({ok: true});
        }
        return new Response('Not found', {status: 404});
    },
    websocket: sync.websocket,
});

console.log(`Authenticated React CRDT server listening on ${config.baseUrl} (${server.url}).`);

function isLocalHost(host: string) {
    return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

function withClientIp(request: Request, activeServer: Bun.Server<SyncClientData>) {
    const address = activeServer.requestIP(request)?.address;
    if (!address) return request;
    const headers = new Headers(request.headers);
    headers.set('x-umkehr-client-ip', address);
    return new Request(request, {headers});
}
