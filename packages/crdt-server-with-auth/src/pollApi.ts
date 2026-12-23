import {createCrdtUpdateValidator, hlc} from '@umkehr/crdt';
import {
    parseReplicaPollRequest,
    type ReplicaPollResponse,
    type ReplicaPollSuccess,
} from '@umkehr/crdt-server-sync';
import type {Auth} from './auth';
import {requireSession} from './api';
import type {AccessService} from './access';
import type {ServerAppRegistry} from './appRegistry';
import {CrdtSessionError, type CrdtSessionService} from './crdtSessions';
import type {ServerStore} from './store';

const MAX_PENDING_EVENTS = 1_000;

export async function handleReplicaPollApi(
    request: Request,
    auth: Auth,
    access: AccessService,
    store: ServerStore,
    apps: ServerAppRegistry,
    crdtSessions: CrdtSessionService,
) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/documents/poll' || request.method !== 'POST') return null;

    const session = await requireSession(request, auth);
    const parsed = parseReplicaPollRequest(await request.json().catch(() => null));
    if (!parsed || parsed.pendingEvents.length > MAX_PENDING_EVENTS) {
        return Response.json({error: {code: 'invalid-request', message: 'Invalid replica poll request.'}}, {status: 400});
    }

    const effectiveAccess = access.effectiveAccess(session.user.id, parsed.docId);
    if (effectiveAccess === 'none') return pollResult(parsed.docId, 'revoked', 'Document access was revoked.');

    try {
        crdtSessions.claim(parsed.actor, session.user.id);
    } catch (error) {
        if (error instanceof CrdtSessionError) return pollResult(parsed.docId, 'forbidden', error.message);
        throw error;
    }

    const document = store.getDocument(parsed.docId);
    if (!document) return pollResult(parsed.docId, 'revoked', 'Document is unavailable.');
    if (document.appId !== parsed.appId || document.schemaFingerprintHash !== parsed.schemaFingerprintHash) {
        return Response.json({
            version: 1,
            kind: 'schema-mismatch',
            docId: parsed.docId,
            message: 'The local and server document schemas do not match.',
            schemaVersion: document.schemaVersion,
            schemaFingerprintHash: document.schemaFingerprintHash,
        } satisfies ReplicaPollResponse);
    }

    const app = apps.require(parsed.appId, parsed.schemaVersion, parsed.schemaFingerprintHash);
    const validateUpdate = createCrdtUpdateValidator(app.schema, {
        tagKey: app.tagKey,
        leafPlugins: app.leafPlugins,
    });
    if (parsed.pendingEvents.length && effectiveAccess === 'read') {
        return pollResult(parsed.docId, 'forbidden', 'Write access is required to upload pending changes.');
    }

    const acknowledgements: ReplicaPollSuccess['acknowledgements'] = [];
    for (const event of parsed.pendingEvents) {
        if (event.docId !== parsed.docId || event.branchId.length === 0) {
            return invalidEventResponse();
        }
        if (event.kind === 'update') {
            if (event.origin !== parsed.actor || !timestampBelongsTo(event.hlcTimestamp, parsed.actor) ||
                !validateUpdate.is(event.update)) return invalidEventResponse();
            const appended = store.appendUpdateEvent({
                docId: parsed.docId,
                branchId: event.branchId,
                origin: parsed.actor,
                hlcTimestamp: event.hlcTimestamp,
                update: event.update,
            });
            acknowledgements.push({
                branchId: event.branchId,
                hlcTimestamp: event.hlcTimestamp,
                eventIndex: appended.eventIndex,
            });
        } else {
            if (event.actor !== parsed.actor) return invalidEventResponse();
            const appended = store.appendMergeEvent({
                docId: parsed.docId,
                branchId: event.branchId,
                mergeId: event.mergeId,
                actor: parsed.actor,
                sourceBranchId: event.sourceBranchId,
                sourceThroughEventIndex: event.sourceThroughEventIndex,
            });
            acknowledgements.push({
                branchId: event.branchId,
                mergeId: event.mergeId,
                eventIndex: appended.eventIndex,
            });
        }
    }

    const branches = store.listBranches(parsed.docId);
    const cursorByBranch = new Map(parsed.cursors.map(cursor => [cursor.branchId, cursor.lastSeenEventIndex]));
    const events = Object.fromEntries(branches.map(branch => [
        branch.branchId,
        store.listEventsAfter(parsed.docId, branch.branchId, cursorByBranch.get(branch.branchId) ?? 0),
    ]));
    store.touchDocumentAccess(parsed.docId);
    return Response.json({
        version: 1,
        kind: 'success',
        docId: parsed.docId,
        branches,
        events,
        acknowledgements,
    } satisfies ReplicaPollSuccess);
}

function pollResult(docId: string, kind: 'forbidden' | 'revoked', message: string) {
    return Response.json({version: 1, kind, docId, message} satisfies ReplicaPollResponse);
}

function invalidEventResponse() {
    return Response.json({error: {code: 'invalid-event', message: 'Invalid pending replica event.'}}, {status: 400});
}

function timestampBelongsTo(timestamp: string, actor: string) {
    try {
        return hlc.unpack(timestamp).node === actor;
    } catch {
        return false;
    }
}
