import {serverConfigFromEnv} from './exampleConfig';
import {assertDatabaseMigrated, openDatabase} from './database';
import {createEmailSender} from './email.node';
import {authenticatedNotesApp} from '../app/authenticatedNotes';
import {
    CapturedEmailSender,
    createAuthenticatedCrdtRuntime,
    type SyncClientData,
} from '@umkehr/crdt-server-with-auth';
import {nodeServerCrypto} from './serverCrypto.node';

const config = serverConfigFromEnv();
const database = openDatabase(config.databasePath);
assertDatabaseMigrated(database);
const email = createEmailSender(config);
const runtime = createAuthenticatedCrdtRuntime({
    config,
    sqlite: database,
    authDatabase: database,
    apps: [authenticatedNotesApp],
    email,
    crypto: nodeServerCrypto,
    invitationUrl(input) {
        const url = new URL('/', config.baseUrl);
        url.searchParams.set('invite', input.token);
        url.searchParams.set('email', input.email);
        return url.toString();
    },
    developmentEmails: email instanceof CapturedEmailSender && isLocalHost(config.host) ? email : undefined,
});
const sessionRevalidation = setInterval(() => runtime.revalidateSessions(), 60_000);
sessionRevalidation.unref();

let server: Bun.Server<SyncClientData>;
server = Bun.serve<SyncClientData>({
    hostname: config.host,
    port: config.port,
    async fetch(request): Promise<Response | undefined> {
        const url = new URL(request.url);
        if (url.pathname === '/sync') {
            const result = await runtime.prepareSyncUpgrade(request);
            if (!result.accepted) return result.response;
            const upgraded: boolean = server.upgrade(request, {
                data: result.data,
            });
            return upgraded ? undefined : new Response('WebSocket upgrade failed', {status: 400});
        }
        return runtime.handleRequest(request, {clientIp: server.requestIP(request)?.address});
    },
    websocket: runtime.websocket,
});

console.log(`Authenticated React CRDT server listening on ${config.baseUrl} (${server.url}).`);

function isLocalHost(host: string) {
    return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}
