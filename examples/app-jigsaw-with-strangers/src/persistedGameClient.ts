import {
    validateSerializableCrdtDocument,
    validateSerializedArtifacts,
    type ArtifactManifestEntry,
    type SerializedArtifact,
} from '@umkehr/crdt-app';
import {
    JIGSAW_SCHEMA_FINGERPRINT_HASH,
    jigsawSyncDefinition,
    type JigsawState,
} from '@umkehr/react-jigsaw-app/sync-definition';
import type {CrdtDocument} from '@umkehr/crdt';

export type PersistedOwner = {id: string; username: string};
export type PersistedOwnerSession = {user: PersistedOwner | null; expiresAt?: string};
export type PersistedGameSummary = {
    gameId: string;
    title: string;
    imageSource: 'stock' | 'catalog';
    catalogImageId?: string;
    state: 'creating' | 'ready';
    createdAt: string;
    updatedAt: string;
};
export type PersistedInviteSummary = {
    inviteId: string;
    createdAt: string;
    revokedAt: string | null;
};

export class PersistedGameClient {
    readonly baseUrl: string;

    constructor(baseUrl = configuredPersistedGameUrl()) {
        this.baseUrl = normalizeBaseUrl(baseUrl);
    }

    async session(): Promise<PersistedOwnerSession> {
        return this.request('/api/auth/session');
    }

    async login(username: string, password: string): Promise<Required<PersistedOwnerSession>> {
        return this.request('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({username, password}),
        });
    }

    async logout() {
        await this.request('/api/auth/logout', {method: 'POST'});
    }

    async listGames(): Promise<{games: PersistedGameSummary[]; limit: number; remaining: number}> {
        return this.request('/api/persisted-games');
    }

    async reserveGame(input: {
        title: string;
        imageSource: 'stock' | 'catalog';
        catalogImageId?: string;
        clientRequestId: string;
    }): Promise<{
        game: PersistedGameSummary;
        creationToken?: string;
        creationTokenExpiresAt?: string;
        resumed?: boolean;
    }> {
        return this.request('/api/persisted-games', {method: 'POST', body: JSON.stringify(input)});
    }

    async finalizeGame(
        gameId: string,
        input: {
            creationToken: string;
            document: CrdtDocument<JigsawState>;
            artifacts: SerializedArtifact[];
        },
    ) {
        return this.request(`/api/persisted-games/${encodeURIComponent(gameId)}/finalize`, {
            method: 'POST',
            body: JSON.stringify(input),
        });
    }

    async createInvite(
        gameId: string,
    ): Promise<{invite: {inviteId: string; token: string; createdAt: string; revokedAt: null}}> {
        return this.request(`/api/persisted-games/${encodeURIComponent(gameId)}/invites`, {
            method: 'POST',
        });
    }

    async listInvites(gameId: string): Promise<{invites: PersistedInviteSummary[]}> {
        return this.request(`/api/persisted-games/${encodeURIComponent(gameId)}/invites`);
    }

    async revokeInvite(gameId: string, inviteId: string) {
        await this.request(
            `/api/persisted-games/${encodeURIComponent(gameId)}/invites/${encodeURIComponent(inviteId)}`,
            {method: 'DELETE'},
        );
    }

    async deleteGame(gameId: string) {
        await this.request(`/api/persisted-games/${encodeURIComponent(gameId)}`, {
            method: 'DELETE',
        });
    }

    async loadGame(gameId: string, inviteToken?: string | null) {
        const headers = inviteToken ? {authorization: `Bearer ${inviteToken}`} : undefined;
        const body = await this.request<{
            game: PersistedGameSummary;
            schemaFingerprintHash: string;
            document: unknown;
            artifacts: unknown;
        }>(`/api/persisted-games/${encodeURIComponent(gameId)}/bootstrap`, {headers});
        if (body.schemaFingerprintHash !== JIGSAW_SCHEMA_FINGERPRINT_HASH)
            throw new Error('This game uses an incompatible jigsaw schema.');
        const document = validateSerializableCrdtDocument(body.document, jigsawSyncDefinition);
        if (!document) throw new Error('The server returned an invalid jigsaw document.');
        const manifest = validateManifest(body.artifacts);
        if (!manifest) throw new Error('The server returned an invalid artifact manifest.');
        const artifacts = await Promise.all(
            manifest.map((entry) => this.loadArtifact(gameId, entry, inviteToken)),
        );
        return {game: body.game, document, artifacts};
    }

    websocketUrl(gameId: string) {
        const url = new URL(
            `/api/persisted-games/${encodeURIComponent(gameId)}/sync`,
            this.baseUrl,
        );
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
        return url.toString();
    }

    inviteUrl(input: string | URL, gameId: string, token: string) {
        const url = input instanceof URL ? new URL(input) : new URL(input, window.location.href);
        url.search = '';
        url.hash = '';
        url.searchParams.set('game', gameId);
        url.searchParams.set('invite', token);
        return url.toString();
    }

    private async loadArtifact(
        gameId: string,
        expected: ArtifactManifestEntry,
        inviteToken?: string | null,
    ) {
        const response = await fetch(
            new URL(
                `/api/persisted-games/${encodeURIComponent(gameId)}/artifacts/${encodeURIComponent(expected.id)}`,
                this.baseUrl,
            ),
            {
                credentials: 'include',
                headers: inviteToken ? {authorization: `Bearer ${inviteToken}`} : undefined,
            },
        );
        if (!response.ok) throw await apiError(response);
        const parsed = validateSerializedArtifacts([await response.json()]);
        const artifact = parsed?.[0];
        if (
            !artifact ||
            artifact.id !== expected.id ||
            artifact.fingerprintHash !== expected.fingerprintHash
        ) {
            throw new Error(`The server returned an invalid ${expected.id} artifact.`);
        }
        return artifact;
    }

    private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
        const headers = new Headers(init.headers);
        if (init.body !== undefined) headers.set('content-type', 'application/json');
        const response = await fetch(new URL(path, this.baseUrl), {
            ...init,
            headers,
            credentials: 'include',
        });
        if (!response.ok) throw await apiError(response);
        return response.json() as Promise<T>;
    }
}

export function configuredPersistedGameUrl() {
    const configured = import.meta.env.VITE_JIGSAW_PERSISTED_URL as string | undefined;
    return (
        configured?.trim() ||
        (typeof window === 'undefined' ? 'http://127.0.0.1:8787' : window.location.origin)
    );
}

function normalizeBaseUrl(input: string) {
    const url = new URL(input);
    url.pathname = url.pathname.replace(/\/api\/?$/, '/');
    url.search = '';
    url.hash = '';
    return url.toString();
}

function validateManifest(input: unknown): ArtifactManifestEntry[] | null {
    if (!Array.isArray(input)) return null;
    const entries: ArtifactManifestEntry[] = [];
    for (const item of input) {
        if (
            !isRecord(item) ||
            typeof item.id !== 'string' ||
            typeof item.kind !== 'string' ||
            !Number.isInteger(item.version) ||
            typeof item.fingerprintHash !== 'string'
        )
            return null;
        entries.push({
            id: item.id,
            kind: item.kind,
            version: item.version as number,
            fingerprintHash: item.fingerprintHash,
        });
    }
    return entries;
}

async function apiError(response: Response) {
    let message = `Persisted game request failed (${response.status}).`;
    try {
        const body = (await response.json()) as {error?: unknown};
        if (typeof body.error === 'string') message = body.error;
    } catch {
        // Keep the status-based message for non-JSON failures.
    }
    return new Error(message);
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}
