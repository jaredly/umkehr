import type {SqliteDatabase} from './sqlite';
import {ACCESS_LEVELS, AccessError, AccessService, type AccessLevel} from './access';
import {ApiError, jsonApiError, requireFreshSession, requireSession} from './api';
import type {Auth} from './auth';
import type {ServerConfig} from './config';
import {DocumentRepository} from './documents';
import type {ServerStore} from './store';
import {sendDocumentInvitation, sendUserInvitation, type EmailSender} from './email';
import type {ServerAppRegistry} from './appRegistry';
import type {ServerCrypto} from './serverCrypto';
import type {InvitationUrlBuilder} from './invitationUrl';
import {CrdtSessionError, type CrdtSessionService} from './crdtSessions';
import type {ProvisionDocumentUpload, ServerBranch, ServerBranchEvent, SerializedArtifact} from './types';

const MAX_PROVISION_BYTES = 5 * 1024 * 1024;
const MAX_PROVISION_EVENTS = 100_000;

export async function handleDocumentApi(
    request: Request,
    auth: Auth,
    config: ServerConfig,
    database: SqliteDatabase,
    access: AccessService,
    documents: DocumentRepository,
    store?: ServerStore,
    email?: EmailSender,
    onAccessChanged?: (docId: string) => void,
    appRegistry?: ServerAppRegistry,
    crypto?: ServerCrypto,
    invitationUrl?: InvitationUrlBuilder,
    crdtSessions?: CrdtSessionService,
) {
    if (!crypto) throw new Error('Server crypto is not configured.');
    const url = new URL(request.url);
    try {
        if (url.pathname === '/api/documents' && request.method === 'GET') {
            const session = await requireSession(request, auth);
            return Response.json({documents: documents.listVisible(session.user.id)});
        }
        if (url.pathname === '/api/documents' && request.method === 'POST') {
            const session = await requireSession(request, auth);
            const body = await jsonBody(request);
            const docId = optionalString(body.docId) ?? `doc-${crypto.randomUUID()}`;
            const title = requiredString(body.title, 'title', 120);
            const appId = requiredString(body.appId, 'appId', 100);
            const schemaFingerprint = requiredString(body.schemaFingerprint, 'schemaFingerprint', 100_000);
            const schemaFingerprintHash = requiredString(
                body.schemaFingerprintHash,
                'schemaFingerprintHash',
                256,
            );
            const schemaVersion = positiveInteger(body.schemaVersion, 'schemaVersion');
            appRegistry?.require(appId, schemaVersion, schemaFingerprintHash);
            database.transaction(() => {
                access.createDocument({
                    creatorUserId: session.user.id,
                    docId,
                    title,
                    appId,
                    schemaVersion,
                    schemaFingerprint,
                    schemaFingerprintHash,
                    public: false,
                });
                store?.ensureDocument(docId, appId, schemaVersion, schemaFingerprint, schemaFingerprintHash);
            })();
            return Response.json({document: documents.getVisible(session.user.id, docId)}, {status: 201});
        }
        if (url.pathname === '/api/documents/import' && request.method === 'POST') {
            if (!store || !appRegistry || !crdtSessions) {
                throw new Error('Document provisioning is not configured.');
            }
            const session = await requireSession(request, auth);
            const contentLength = Number(request.headers.get('content-length') ?? 0);
            if (Number.isFinite(contentLength) && contentLength > MAX_PROVISION_BYTES) {
                throw new ApiError('payload-too-large', 'Document import is too large.', 413);
            }
            const body = await jsonBody(request);
            if (JSON.stringify(body).length > MAX_PROVISION_BYTES) {
                throw new ApiError('payload-too-large', 'Document import is too large.', 413);
            }
            const upload = provisionUpload(body, session.user.id);
            appRegistry.require(upload.appId, upload.schemaVersion, upload.schemaFingerprintHash);

            const existingProvision = database
                .query<{userId: string; docId: string}, [string]>(
                    'select userId, docId from document_provisioning where provisioningId = ?',
                )
                .get(upload.provisioningId);
            if (existingProvision) {
                if (existingProvision.userId !== session.user.id || existingProvision.docId !== upload.docId) {
                    throw new ApiError('provisioning-conflict', 'Provisioning id is already in use.', 409);
                }
                return Response.json({document: documents.getVisible(session.user.id, upload.docId)});
            }
            if (store.getDocument(upload.docId)) {
                throw new ApiError('already-exists', 'A document with that ID already exists.', 409);
            }

            const run = database.transaction(() => {
                for (const actorSessionId of upload.actorSessionIds) {
                    crdtSessions.claim(actorSessionId, session.user.id);
                }
                store.importDocument(
                    {...upload, importedBy: session.user.id},
                    {creatorUserId: session.user.id, title: upload.title},
                );
                database
                    .query(
                        `insert into document_provisioning
                            (provisioningId, userId, docId, createdAt)
                         values (?, ?, ?, ?)`,
                    )
                    .run(upload.provisioningId, session.user.id, upload.docId, upload.importedAt);
                database
                    .query(
                        `insert into audit_event
                            (id, kind, actorUserId, docId, detailsJson, createdAt)
                         values (?, 'document-provisioned', ?, ?, ?, ?)`,
                    )
                    .run(
                        crypto.randomUUID(),
                        session.user.id,
                        upload.docId,
                        JSON.stringify({provisioningId: upload.provisioningId}),
                        upload.importedAt,
                    );
            });
            run.immediate();
            return Response.json(
                {document: documents.getVisible(session.user.id, upload.docId)},
                {status: 201},
            );
        }

        const accessMatch = url.pathname.match(/^\/api\/documents\/([^/]+)\/access$/);
        if (accessMatch && request.method === 'GET') {
            const session = await requireSession(request, auth);
            const docId = decodeURIComponent(accessMatch[1] ?? '');
            access.requireAccess(session.user.id, docId, 'admin');
            return Response.json({
                grants: documents.listGrants(docId),
                invites: documents.listPendingInvites(docId),
            });
        }

        const grantMatch = url.pathname.match(/^\/api\/documents\/([^/]+)\/access\/([^/]+)$/);
        if (grantMatch && request.method === 'PUT') {
            const session = await requireFreshSession(request, auth, config);
            const docId = decodeURIComponent(grantMatch[1] ?? '');
            const targetUserId = decodeURIComponent(grantMatch[2] ?? '');
            const body = await jsonBody(request);
            const level = accessLevel(body.accessLevel);
            access.setGrant(session.user.id, targetUserId, docId, level);
            onAccessChanged?.(docId);
            return Response.json({ok: true});
        }
        if (grantMatch && request.method === 'DELETE') {
            const session = await requireFreshSession(request, auth, config);
            const docId = decodeURIComponent(grantMatch[1] ?? '');
            const targetUserId = decodeURIComponent(grantMatch[2] ?? '');
            access.removeGrant(session.user.id, targetUserId, docId);
            onAccessChanged?.(docId);
            return Response.json({ok: true});
        }

        const publicMatch = url.pathname.match(/^\/api\/documents\/([^/]+)\/public$/);
        if (publicMatch && request.method === 'PATCH') {
            const session = await requireFreshSession(request, auth, config);
            const docId = decodeURIComponent(publicMatch[1] ?? '');
            const body = await jsonBody(request);
            if (typeof body.public !== 'boolean') {
                throw new ApiError('invalid-request', 'public must be a boolean.', 400);
            }
            access.setPublic(session.user.id, docId, body.public);
            onAccessChanged?.(docId);
            return Response.json({ok: true});
        }

        const documentInvitesMatch = url.pathname.match(/^\/api\/documents\/([^/]+)\/invites$/);
        if (documentInvitesMatch && request.method === 'POST') {
            const body = await jsonBody(request);
            const level = accessLevel(body.accessLevel);
            const session = level === 'admin'
                ? await requireFreshSession(request, auth, config)
                : await requireSession(request, auth);
            const docId = decodeURIComponent(documentInvitesMatch[1] ?? '');
            const invitedEmail = requiredString(body.email, 'email', 320);
            const invite = access.createDocumentInvite(
                session.user.id,
                invitedEmail,
                docId,
                level,
                config.documentInviteTtlSeconds,
            );
            if (!email) throw new Error('Email delivery is not configured.');
            if (!invitationUrl) throw new Error('Invitation URL builder is not configured.');
            const inviteUrl = invitationUrl({
                kind: 'document-invite',
                token: invite.token,
                email: invite.email,
                docId,
            });
            await sendDocumentInvitation(email, invite.email, inviteUrl);
            return Response.json({invite: {id: invite.id, email: invite.email, accessLevel: level}}, {status: 201});
        }

        const cancelDocumentInviteMatch = url.pathname.match(
            /^\/api\/documents\/([^/]+)\/invites\/([^/]+)$/,
        );
        if (cancelDocumentInviteMatch && request.method === 'DELETE') {
            const session = await requireSession(request, auth);
            const docId = decodeURIComponent(cancelDocumentInviteMatch[1] ?? '');
            const inviteId = decodeURIComponent(cancelDocumentInviteMatch[2] ?? '');
            access.requireAccess(session.user.id, docId, 'admin');
            access.cancelDocumentInvite(session.user.id, inviteId);
            return Response.json({ok: true});
        }

        if (url.pathname === '/api/invites/document/accept' && request.method === 'POST') {
            const session = await requireSession(request, auth);
            const body = await jsonBody(request);
            const accepted = access.acceptDocumentInvite(requiredString(body.token, 'token', 500), session.user.id);
            onAccessChanged?.(accepted.docId);
            return Response.json({accepted});
        }

        if (url.pathname === '/api/invites/user' && request.method === 'GET') {
            const session = await requireSession(request, auth);
            return Response.json({invites: documents.listCreatedUserInvites(session.user.id)});
        }
        if (url.pathname === '/api/invites/user' && request.method === 'POST') {
            const session = await requireFreshSession(request, auth, config);
            const body = await jsonBody(request);
            const invitedEmail = requiredString(body.email, 'email', 320);
            const invite = access.createUserInvite(
                session.user.id,
                invitedEmail,
                config.userInviteTtlSeconds,
            );
            if (!email) throw new Error('Email delivery is not configured.');
            if (!invitationUrl) throw new Error('Invitation URL builder is not configured.');
            const inviteUrl = invitationUrl({
                kind: 'user-invite',
                token: invite.token,
                email: invite.email,
            });
            await sendUserInvitation(email, invite.email, inviteUrl);
            return Response.json({invite: {id: invite.id, email: invite.email}}, {status: 201});
        }

        const cancelUserInviteMatch = url.pathname.match(/^\/api\/invites\/user\/([^/]+)$/);
        if (cancelUserInviteMatch && request.method === 'DELETE') {
            const session = await requireSession(request, auth);
            access.cancelUserInvite(session.user.id, decodeURIComponent(cancelUserInviteMatch[1] ?? ''));
            return Response.json({ok: true});
        }
        return null;
    } catch (error) {
        if (error instanceof ApiError) return jsonApiError(error.code, error.message, error.status);
        if (error instanceof AccessError) {
            const status = error.code === 'forbidden' ? 403 : error.code === 'not-found' ? 404 : 409;
            return jsonApiError(error.code, error.message, status);
        }
        if (error instanceof CrdtSessionError) {
            const status = error.code === 'session-owned-by-another-user' ? 409 : 400;
            return jsonApiError(error.code, error.message, status);
        }
        if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
            return jsonApiError('already-exists', 'A document with that ID already exists.', 409);
        }
        throw error;
    }
}

function provisionUpload(body: Record<string, unknown>, userId: string): ProvisionDocumentUpload {
    const docId = requiredString(body.docId, 'docId', 200);
    const provisioningId = requiredString(body.provisioningId, 'provisioningId', 200);
    const title = requiredString(body.title, 'title', 120);
    const appId = requiredString(body.appId, 'appId', 100);
    const schemaVersion = positiveInteger(body.schemaVersion, 'schemaVersion');
    const schemaFingerprint = requiredString(body.schemaFingerprint, 'schemaFingerprint', 100_000);
    const schemaFingerprintHash = requiredString(body.schemaFingerprintHash, 'schemaFingerprintHash', 256);
    const importedAt = requiredString(body.importedAt, 'importedAt', 100);
    if (!Array.isArray(body.actorSessionIds) || body.actorSessionIds.length === 0) {
        throw new ApiError('invalid-request', 'actorSessionIds must not be empty.', 400);
    }
    const actorSessionIds = body.actorSessionIds.map(value => requiredString(value, 'actorSessionId', 100));
    if (new Set(actorSessionIds).size !== actorSessionIds.length) {
        throw new ApiError('invalid-request', 'actorSessionIds must be unique.', 400);
    }
    if (!Array.isArray(body.branches) || body.branches.length === 0) {
        throw new ApiError('invalid-request', 'branches must not be empty.', 400);
    }
    if (!Array.isArray(body.events) || body.events.length > MAX_PROVISION_EVENTS) {
        throw new ApiError('invalid-request', 'events are invalid or too numerous.', 400);
    }
    const actors = new Set(actorSessionIds);
    for (const event of body.events as ServerBranchEvent[]) {
        const actor = event?.kind === 'update' ? event.origin : event?.kind === 'merge' ? event.actor : '';
        if (!actors.has(actor)) {
            throw new ApiError('invalid-request', 'Every imported event actor must be claimed.', 400);
        }
    }
    if (body.artifacts !== undefined && !Array.isArray(body.artifacts)) {
        throw new ApiError('invalid-request', 'artifacts must be an array.', 400);
    }
    return {
        provisioningId,
        title,
        actorSessionIds,
        docId,
        appId,
        schemaVersion,
        schemaFingerprint,
        schemaFingerprintHash,
        importedAt,
        importedBy: userId,
        branches: body.branches as ServerBranch[],
        events: body.events as ServerBranchEvent[],
        artifacts: body.artifacts as SerializedArtifact[] | undefined,
    };
}

async function jsonBody(request: Request) {
    const body = await request.json().catch(() => null);
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        throw new ApiError('invalid-request', 'A JSON object is required.', 400);
    }
    return body as Record<string, unknown>;
}

function requiredString(value: unknown, name: string, maxLength: number) {
    if (typeof value !== 'string' || !value.trim() || value.length > maxLength) {
        throw new ApiError('invalid-request', `${name} is invalid.`, 400);
    }
    return value.trim();
}

function optionalString(value: unknown) {
    if (value === undefined) return undefined;
    return requiredString(value, 'docId', 200);
}

function positiveInteger(value: unknown, name: string) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
        throw new ApiError('invalid-request', `${name} must be a positive integer.`, 400);
    }
    return value;
}

function accessLevel(value: unknown): AccessLevel {
    if (typeof value === 'string' && (ACCESS_LEVELS as readonly string[]).includes(value)) {
        return value as AccessLevel;
    }
    throw new ApiError('invalid-request', 'accessLevel is invalid.', 400);
}
