import {stableStringify} from '@umkehr/crdt-app';
import type {AccessService} from './access';
import type {BranchSnapshotService} from './snapshots';
import type {ServerStore} from './store';
import type {ServerCrypto} from './serverCrypto';

const PUBLIC_CACHE_CONTROL = 'public, max-age=0, must-revalidate';
const CLOUDFLARE_CACHE_CONTROL = 'public, max-age=600, must-revalidate';
const NO_STORE = {'cache-control': 'no-store'};

export function handlePublicDocumentApi(
    request: Request,
    access: AccessService,
    snapshots: BranchSnapshotService,
    store: ServerStore,
    crypto: ServerCrypto,
): Response | null {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/public/documents/')) return null;
    if (request.method !== 'GET' && request.method !== 'HEAD') return notFound();
    try {
        const snapshotMatch = url.pathname.match(
            /^\/api\/public\/documents\/([^/]+)\/branches\/([^/]+)\/snapshot$/,
        );
        if (snapshotMatch) {
            const docId = pathId(snapshotMatch[1]);
            const branchId = pathId(snapshotMatch[2]);
            if (!docId || !branchId || access.effectiveAccess(null, docId) !== 'read') return notFound();
            const row = snapshots.get(docId, branchId);
            if (!row) return notFound();
            return cachedJson(request, row.payloadJson, row.revision);
        }

        const artifactMatch = url.pathname.match(
            /^\/api\/public\/documents\/([^/]+)\/artifacts\/([^/]+)\/([^/]+)$/,
        );
        if (artifactMatch) {
            const docId = pathId(artifactMatch[1]);
            const artifactId = pathId(artifactMatch[2]);
            const fingerprintHash = pathId(artifactMatch[3]);
            if (!docId || !artifactId || !fingerprintHash || access.effectiveAccess(null, docId) !== 'read') {
                return notFound();
            }
            const artifact = store
                .getDocument(docId)
                ?.artifacts.find(item => item.id === artifactId && item.fingerprintHash === fingerprintHash);
            if (!artifact) return notFound();
            const body = stableStringify(artifact);
            const revision = crypto.sha256Hex(body);
            return cachedJson(request, body, revision);
        }
        return notFound();
    } catch (error) {
        console.error('Public document request failed.', error);
        return Response.json(
            {error: {code: 'public-read-failed', message: 'The public document could not be read.'}},
            {status: 500, headers: NO_STORE},
        );
    }
}

function cachedJson(request: Request, body: string, revision: string) {
    const etag = `"${revision}"`;
    const headers = new Headers({
        'cache-control': PUBLIC_CACHE_CONTROL,
        'cloudflare-cdn-cache-control': CLOUDFLARE_CACHE_CONTROL,
        'content-type': 'application/json',
        etag,
    });
    if (etagMatches(request.headers.get('if-none-match'), etag)) {
        return new Response(null, {status: 304, headers});
    }
    if (request.method === 'HEAD') return new Response(null, {status: 200, headers});
    return new Response(body, {status: 200, headers});
}

function etagMatches(header: string | null, etag: string) {
    if (!header) return false;
    return header.split(',').some(value => value.trim() === etag || value.trim() === '*');
}

function pathId(encoded: string | undefined) {
    if (!encoded || encoded.length > 500) return null;
    try {
        const decoded = decodeURIComponent(encoded).trim();
        return decoded && decoded.length <= 200 ? decoded : null;
    } catch {
        return null;
    }
}

function notFound() {
    return Response.json(
        {error: {code: 'not-found', message: 'Public document branch not found.'}},
        {status: 404, headers: NO_STORE},
    );
}
