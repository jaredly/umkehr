import {accessRank, type AccessService} from './access';
import {
    SERVER_PROTOCOL_VERSION,
    encodeServerMessage,
    parseClientMessage,
    parseSessionActor,
    type ClientServerMessage,
} from './protocol';
import type {ServerStore} from './store';
import type {
    ServerBranch,
    ServerBranchEvent,
    ServerMigrationLock,
    ServerPresenceSession,
    ServerPresenceUser,
} from './types';
import type {ServerCrypto} from './serverCrypto';

export type SyncClientData = {
    connectionId: string;
    authenticatedUserId?: string;
    sessionCreatedAt?: number;
    authSessionId?: string;
    sessionExpiresAt?: number;
    displayName?: string;
    docId: string;
    actor: string;
    branchId?: string;
    color?: string;
    selectionElementId?: string;
    schemaVersion?: number;
    schemaFingerprint?: string;
    schemaFingerprintHash?: string;
    presenceReady?: boolean;
};

export type SyncSocket<Data = SyncClientData> = {
    data: Data;
    send(message: string): void;
    close(code?: number, reason?: string): void;
};

export type SyncWebSocketHandlers = {
    open(socket: SyncSocket): void;
    message(socket: SyncSocket, raw: string | BufferSource): void;
    close(socket: SyncSocket): void;
};

export function createSyncRuntime(
    store: ServerStore,
    access: AccessService,
    freshSeconds: number,
    sessionIsActive: (data: SyncClientData) => boolean = () => true,
    crypto: ServerCrypto,
) {
    const clients = new Set<SyncSocket>();

    function clientData(input: {
        docId: string;
        userId?: string;
        displayName?: string;
        sessionCreatedAt?: Date;
        authSessionId?: string;
        sessionExpiresAt?: Date;
    }): SyncClientData {
        const connectionId = crypto.randomUUID();
        return {
            connectionId,
            authenticatedUserId: input.userId,
            sessionCreatedAt: input.sessionCreatedAt?.getTime(),
            authSessionId: input.authSessionId,
            sessionExpiresAt: input.sessionExpiresAt?.getTime(),
            displayName: input.displayName,
            docId: input.docId,
            actor: input.userId ? `${input.userId}:${connectionId}` : `public:${connectionId}`,
        };
    }

    const websocket: SyncWebSocketHandlers = {
        open(ws) {
            clients.add(ws);
        },
        message(ws, raw) {
            if (!activeSession(ws)) return ws.close(1008, 'Session expired or was revoked.');
            const parsed = parseClientMessage(safeJsonParse(raw));
            if (!parsed) return sendError(ws, 'invalid-message', 'Invalid message.');
            try {
                validateMessageIdentity(ws, parsed);
                const expiredLock = store.expireMigrationLock(ws.data.docId);
                if (expiredLock) broadcastMigrationCancelled(ws.data.docId, 'Server migration lock expired.');
                handleMessage(ws, parsed);
            } catch (error) {
                sendError(
                    ws,
                    'request-failed',
                    error instanceof Error ? error.message : String(error),
                );
            }
        },
        close(ws) {
            clients.delete(ws);
            if (ws.data.presenceReady && ws.data.authenticatedUserId) {
                broadcastPresenceLeave(ws.data.docId, ws.data.actor, ws.data.authenticatedUserId);
            }
        },
    };

    function handleMessage(ws: SyncSocket, parsed: ClientServerMessage) {
        const docId = ws.data.docId;
        switch (parsed.kind) {
            case 'hello':
                requireAccess(ws, 'read');
                ws.data.schemaVersion = parsed.schemaVersion;
                ws.data.schemaFingerprint = parsed.schemaFingerprint;
                ws.data.schemaFingerprintHash = parsed.schemaFingerprintHash;
                handleHello(ws, parsed);
                return;
            case 'branchSubscribe':
                requireAccess(ws, 'read');
                ws.data.branchId = parsed.branchId;
                sendEventsAfter(ws, parsed.branchId, parsed.lastSeenEventIndex);
                return;
            case 'presenceHello':
                requireAccess(ws, 'write');
                ws.data.branchId = parsed.branchId;
                ws.data.color = parsed.color;
                ws.data.presenceReady = true;
                send(ws, {
                    kind: 'presenceSnapshot',
                    version: SERVER_PROTOCOL_VERSION,
                    docId,
                    users: presenceUsersForDoc(docId, ws.data.actor),
                });
                broadcastPresenceUpdate(docId, ws.data.actor, requiredUserId(ws));
                return;
            case 'presenceSelection':
                requireAccess(ws, 'write');
                ws.data.branchId = parsed.branchId;
                ws.data.selectionElementId = parsed.elementId ?? undefined;
                broadcastPresenceSelection(ws, parsed.branchId, parsed.elementId);
                broadcastPresenceUpdate(docId, ws.data.actor, requiredUserId(ws));
                return;
            case 'presenceEvent':
                requireAccess(ws, 'write');
                if (!ws.data.presenceReady || ws.data.branchId !== parsed.branchId) {
                    throw new Error('Presence is not ready for this branch.');
                }
                broadcastPresenceEvent(ws, parsed);
                return;
            case 'createBranch': {
                requireWritableDocument(ws);
                const branch = store.createBranch({
                    docId,
                    branchId: parsed.branchId,
                    sourceBranchId: parsed.sourceBranchId,
                    forkEventIndex: parsed.forkEventIndex,
                    name: parsed.name,
                });
                send(ws, {
                    kind: 'ack',
                    version: SERVER_PROTOCOL_VERSION,
                    docId,
                    branchId: branch.branchId,
                    branchIdCreated: branch.branchId,
                });
                broadcastBranchUpdate(docId, branch);
                return;
            }
            case 'renameBranch': {
                requireWritableDocument(ws);
                const branch = store.renameBranch({docId, branchId: parsed.branchId, name: parsed.name});
                broadcastBranchUpdate(docId, branch);
                return;
            }
            case 'mergeBranch': {
                requireWritableDocument(ws);
                const event = store.appendMergeEvent({
                    docId,
                    branchId: parsed.targetBranchId,
                    mergeId: parsed.mergeId,
                    actor: ws.data.actor,
                    sourceBranchId: parsed.sourceBranchId,
                    sourceThroughEventIndex: parsed.sourceThroughEventIndex,
                });
                send(ws, {
                    kind: 'ack',
                    version: SERVER_PROTOCOL_VERSION,
                    docId,
                    branchId: parsed.targetBranchId,
                    mergeId: parsed.mergeId,
                    eventIndex: event.eventIndex,
                });
                broadcastEvent(event, ws.data.actor);
                broadcastBranchUpdate(docId, branchFor(docId, parsed.targetBranchId));
                return;
            }
            case 'clientUpdate': {
                requireWritableDocument(ws);
                const document = store.getDocument(docId);
                if (!document) throw new Error('Document must be created before updates are appended.');
                store.ensureDocument(
                    docId,
                    parsed.appId,
                    parsed.schemaVersion,
                    parsed.schemaFingerprint,
                    parsed.schemaFingerprintHash,
                );
                const event = store.appendUpdateEvent({
                    docId,
                    branchId: parsed.branchId,
                    origin: ws.data.actor,
                    hlcTimestamp: parsed.hlcTimestamp,
                    update: parsed.update,
                });
                send(ws, {
                    kind: 'ack',
                    version: SERVER_PROTOCOL_VERSION,
                    docId,
                    branchId: parsed.branchId,
                    hlcTimestamp: parsed.hlcTimestamp,
                    eventIndex: event.eventIndex,
                });
                broadcastEvent(event, ws.data.actor);
                broadcastBranchUpdate(docId, branchFor(docId, parsed.branchId));
                return;
            }
            case 'serverMigrationRequest': {
                requireWritableDocument(ws);
                const result = store.beginMigration({
                    docId,
                    ownerActor: ws.data.actor,
                    ownerUserId: requiredUserId(ws),
                    ownerSessionId: ws.data.connectionId,
                    targetSchemaVersion: parsed.targetSchemaVersion,
                    targetSchemaFingerprint: parsed.targetSchemaFingerprint,
                    targetSchemaFingerprintHash: parsed.targetSchemaFingerprintHash,
                });
                if (result.kind === 'locked') return sendWaitForMigration(ws, result.lock);
                send(ws, {kind: 'serverMigrationDump', version: SERVER_PROTOCOL_VERSION, ...result.dump});
                broadcastWaitForMigration(docId, result.lock, ws.data.actor);
                return;
            }
            case 'serverMigrationUpload': {
                requireWritableDocument(ws);
                const completed = store.completeMigration({ownerActor: ws.data.actor, upload: parsed});
                send(ws, {
                    kind: 'serverMigrationComplete',
                    version: SERVER_PROTOCOL_VERSION,
                    docId,
                    schemaVersion: completed.schemaVersion,
                    schemaFingerprintHash: completed.schemaFingerprintHash,
                });
                broadcastMigrationComplete(
                    docId,
                    completed.schemaVersion,
                    completed.schemaFingerprintHash,
                    ws.data.actor,
                );
                return;
            }
            case 'serverDocumentImport': {
                const existing = store.getDocument(docId);
                const userId = requiredUserId(ws);
                if (existing) {
                    requireAccess(ws, 'admin');
                    requireFresh(ws);
                } else {
                    requireAuthenticated(ws);
                }
                store.importDocument({...parsed, importedBy: userId}, {
                    creatorUserId: existing ? undefined : userId,
                });
                send(ws, {
                    kind: 'hello',
                    version: SERVER_PROTOCOL_VERSION,
                    docId,
                    branches: store.listBranches(docId),
                    artifacts: store.getDocument(docId)?.artifacts,
                });
                broadcastBranchSnapshot(docId, ws.data.actor);
                return;
            }
        }
    }

    function handleHello(ws: SyncSocket, parsed: Extract<ClientServerMessage, {kind: 'hello'}>) {
        const document = store.getDocument(ws.data.docId);
        if (!document) {
            send(ws, {kind: 'unknownDocument', version: SERVER_PROTOCOL_VERSION, docId: ws.data.docId});
            return;
        }
        if (document.appId && document.appId !== parsed.appId) throw new Error('Document belongs to another app.');
        if (document.schemaFingerprintHash !== parsed.schemaFingerprintHash) {
            const lock = store.activeMigrationLock(ws.data.docId);
            if (lock) return sendWaitForMigration(ws, lock);
            if (parsed.schemaVersion > document.schemaVersion) {
                send(ws, {
                    kind: 'serverMigrationRequired',
                    version: SERVER_PROTOCOL_VERSION,
                    docId: ws.data.docId,
                    sourceSchemaVersion: document.schemaVersion,
                    sourceSchemaFingerprintHash: document.schemaFingerprintHash,
                    targetSchemaVersion: parsed.schemaVersion,
                    targetSchemaFingerprintHash: parsed.schemaFingerprintHash,
                });
                return;
            }
            send(ws, {
                kind: parsed.schemaVersion < document.schemaVersion ? 'clientMigrationRequired' : 'schemaMismatch',
                version: SERVER_PROTOCOL_VERSION,
                docId: ws.data.docId,
                schemaVersion: document.schemaVersion,
                schemaFingerprintHash: document.schemaFingerprintHash,
            });
            return;
        }
        store.touchDocumentAccess(ws.data.docId);
        send(ws, {
            kind: 'hello',
            version: SERVER_PROTOCOL_VERSION,
            docId: ws.data.docId,
            branches: store.listBranches(ws.data.docId),
            artifacts: document.artifacts,
        });
    }

    function validateMessageIdentity(ws: SyncSocket, parsed: ClientServerMessage) {
        if (parsed.docId !== ws.data.docId) throw new Error('Socket is bound to another document.');
        if (!ws.data.authenticatedUserId) return;
        const claimed = parseSessionActor(parsed.actor);
        if (!claimed || claimed.userId !== ws.data.authenticatedUserId) {
            throw new Error('Message identity does not match the authenticated session.');
        }
        if (parsed.userId !== ws.data.authenticatedUserId) {
            throw new Error('Message user does not match the authenticated session.');
        }
    }

    function requireAccess(ws: SyncSocket, level: 'read' | 'write' | 'admin') {
        requireAuthenticated(ws);
        return access.requireAccess(ws.data.authenticatedUserId ?? null, ws.data.docId, level);
    }

    function requireAuthenticated(ws: SyncSocket) {
        if (!ws.data.authenticatedUserId) throw new Error('Authentication is required.');
    }

    function requiredUserId(ws: SyncSocket) {
        requireAuthenticated(ws);
        return ws.data.authenticatedUserId as string;
    }

    function requireFresh(ws: SyncSocket) {
        if (!ws.data.sessionCreatedAt || Date.now() - ws.data.sessionCreatedAt > freshSeconds * 1000) {
            throw new Error('Recent authentication is required.');
        }
    }

    function requireWritableDocument(ws: SyncSocket) {
        requireAccess(ws, 'write');
        const lock = store.activeMigrationLock(ws.data.docId);
        if (lock && lock.ownerActor !== ws.data.actor) {
            sendWaitForMigration(ws, lock);
            throw new Error('Document is being migrated.');
        }
    }

    function branchFor(docId: string, branchId: string) {
        const branch = store.listBranches(docId).find(item => item.branchId === branchId);
        if (!branch) throw new Error('Branch does not exist.');
        return branch;
    }

    function sendEventsAfter(ws: SyncSocket, branchId: string, eventIndex: number) {
        send(ws, {
            kind: 'branchEvents',
            version: SERVER_PROTOCOL_VERSION,
            docId: ws.data.docId,
            branchId,
            events: store.listEventsAfter(ws.data.docId, branchId, eventIndex),
        });
    }

    function broadcastEvent(event: ServerBranchEvent, excludingActor?: string) {
        forEachReadable(event.docId, client => {
            if (client.data.actor === excludingActor || client.data.branchId !== event.branchId) return;
            send(client, {kind: 'branchEvents', version: SERVER_PROTOCOL_VERSION, docId: event.docId, branchId: event.branchId, events: [event]});
        });
    }

    function broadcastBranchUpdate(docId: string, branch: ServerBranch) {
        forEachReadable(docId, client => send(client, {kind: 'branchUpdate', version: SERVER_PROTOCOL_VERSION, docId, branch}));
    }

    function broadcastBranchSnapshot(docId: string, excludingActor?: string) {
        forEachReadable(docId, client => {
            if (client.data.actor === excludingActor) return;
            send(client, {kind: 'branchSnapshot', version: SERVER_PROTOCOL_VERSION, docId, branches: store.listBranches(docId), artifacts: store.getDocument(docId)?.artifacts});
        });
    }

    function presenceUsersForDoc(docId: string, excludingActor?: string): ServerPresenceUser[] {
        const byUser = new Map<string, ServerPresenceUser>();
        for (const client of clients) {
            if (client.data.docId !== docId || client.data.actor === excludingActor || !canWrite(client)) continue;
            if (!client.data.presenceReady || !client.data.authenticatedUserId || !client.data.displayName || !client.data.color || !client.data.branchId) continue;
            const session: ServerPresenceSession = {
                actor: client.data.actor,
                userId: client.data.authenticatedUserId,
                sessionId: client.data.connectionId,
                nickname: client.data.displayName,
                color: client.data.color,
                online: true,
                lastSeenAt: new Date().toISOString(),
                branchId: client.data.branchId,
                selectionElementId: client.data.selectionElementId,
            };
            const existing = byUser.get(client.data.authenticatedUserId);
            if (existing) existing.sessions.push(session);
            else byUser.set(client.data.authenticatedUserId, {userId: client.data.authenticatedUserId, nickname: client.data.displayName, color: client.data.color, sessions: [session]});
        }
        return [...byUser.values()].sort((a, b) => a.nickname.localeCompare(b.nickname));
    }

    function broadcastPresenceUpdate(docId: string, excludingActor: string, userId: string) {
        const user = presenceUsersForDoc(docId).find(item => item.userId === userId);
        if (!user) return;
        forEachWriter(docId, client => {
            if (client.data.actor !== excludingActor) send(client, {kind: 'presenceUpdate', version: SERVER_PROTOCOL_VERSION, docId, user});
        });
    }

    function broadcastPresenceLeave(docId: string, actor: string, userId: string) {
        forEachWriter(docId, client => send(client, {kind: 'presenceLeave', version: SERVER_PROTOCOL_VERSION, docId, actor, userId, sessionId: actor.split(':').at(-1) ?? actor, at: new Date().toISOString()}));
    }

    function broadcastPresenceSelection(ws: SyncSocket, branchId: string, elementId: string | null) {
        const userId = requiredUserId(ws);
        forEachWriter(ws.data.docId, client => {
            if (client.data.actor === ws.data.actor || client.data.branchId !== branchId) return;
            send(client, {kind: 'presenceSelection', version: SERVER_PROTOCOL_VERSION, docId: ws.data.docId, actor: ws.data.actor, userId, sessionId: ws.data.connectionId, branchId, elementId, at: new Date().toISOString()});
        });
    }

    function broadcastPresenceEvent(ws: SyncSocket, parsed: Extract<ClientServerMessage, {kind: 'presenceEvent'}>) {
        forEachWriter(ws.data.docId, client => {
            if (client.data.actor === ws.data.actor || client.data.branchId !== parsed.branchId) return;
            send(client, {kind: 'presenceEvent', version: SERVER_PROTOCOL_VERSION, docId: ws.data.docId, branchId: parsed.branchId, event: {...parsed.event, actor: ws.data.actor}});
        });
    }

    function broadcastWaitForMigration(docId: string, lock: ServerMigrationLock, excludingActor?: string) {
        forEachReadable(docId, client => {
            if (client.data.actor !== excludingActor) sendWaitForMigration(client, lock);
        });
    }

    function sendWaitForMigration(ws: SyncSocket, lock: ServerMigrationLock) {
        send(ws, {kind: 'waitForMigration', version: SERVER_PROTOCOL_VERSION, docId: lock.docId, ownerActor: lock.ownerActor, targetSchemaVersion: lock.targetSchemaVersion, targetSchemaFingerprintHash: lock.targetSchemaFingerprintHash});
    }

    function broadcastMigrationCancelled(docId: string, reason: string) {
        forEachReadable(docId, client => send(client, {kind: 'migrationCancelled', version: SERVER_PROTOCOL_VERSION, docId, reason}));
    }

    function broadcastMigrationComplete(docId: string, schemaVersion: number, schemaFingerprintHash: string, excludingActor?: string) {
        forEachReadable(docId, client => {
            if (client.data.actor !== excludingActor) send(client, {kind: 'serverMigrationComplete', version: SERVER_PROTOCOL_VERSION, docId, schemaVersion, schemaFingerprintHash});
        });
    }

    function forEachReadable(docId: string, callback: (client: SyncSocket) => void) {
        for (const client of clients) {
            if (client.data.docId !== docId) continue;
            if (!activeSession(client)) {
                client.close(1008, 'Session expired or was revoked.');
                continue;
            }
            if (accessRank(access.effectiveAccess(client.data.authenticatedUserId ?? null, docId)) < accessRank('read')) continue;
            callback(client);
        }
    }

    function forEachWriter(docId: string, callback: (client: SyncSocket) => void) {
        for (const client of clients) {
            if (client.data.docId === docId && canWrite(client)) callback(client);
        }
    }

    function canWrite(client: SyncSocket) {
        return activeSession(client) && accessRank(access.effectiveAccess(client.data.authenticatedUserId ?? null, client.data.docId)) >= accessRank('write');
    }

    function revalidateDocument(docId: string) {
        for (const client of clients) {
            if (client.data.docId !== docId) continue;
            if (!activeSession(client)) {
                client.close(1008, 'Session expired or was revoked.');
                continue;
            }
            const level = access.effectiveAccess(client.data.authenticatedUserId ?? null, docId);
            if (accessRank(level) < accessRank('read')) {
                client.close(1008, 'Document access was revoked.');
                continue;
            }
            if (accessRank(level) < accessRank('write') && client.data.presenceReady) {
                client.data.presenceReady = false;
                if (client.data.authenticatedUserId) {
                    broadcastPresenceLeave(docId, client.data.actor, client.data.authenticatedUserId);
                }
            }
        }
    }

    function revalidateSessions() {
        for (const client of clients) {
            if (!activeSession(client)) client.close(1008, 'Session expired or was revoked.');
        }
    }

    function activeSession(client: SyncSocket) {
        if (!client.data.authenticatedUserId) return true;
        if (client.data.sessionExpiresAt && client.data.sessionExpiresAt <= Date.now()) return false;
        return sessionIsActive(client.data);
    }

    return {websocket, clientData, clients, revalidateDocument, revalidateSessions};
}

function send(ws: SyncSocket, message: Parameters<typeof encodeServerMessage>[0]) {
    ws.send(encodeServerMessage(message));
}

function sendError(ws: SyncSocket, code: string, message: string) {
    send(ws, {kind: 'error', version: SERVER_PROTOCOL_VERSION, message: `${code}: ${message}`});
}

function safeJsonParse(raw: string | BufferSource) {
    try {
        return JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw));
    } catch {
        return null;
    }
}
