import {DurableObject} from 'cloudflare:workers';
import {
    applyCrdtUpdate,
    createCrdtUpdateValidator,
    documentVersionVector,
    type CrdtDocument,
    type CrdtUpdate,
    type VersionVector,
} from '@umkehr/crdt';
import {
    artifactFingerprintHash,
    validateSerializableCrdtDocument,
    validateSerializedArtifacts,
    type ArtifactManifestEntry,
    type SerializedArtifact,
} from '@umkehr/crdt-app';
import {
    MAX_PERSISTED_MESSAGE_BYTES,
    PERSISTED_CRDT_PROTOCOL_VERSION,
    parsePersistedCrdtMessage,
    persistedUpdateId,
    serializePersistedCrdtMessage,
    type PersistedCrdtMessage,
    type PersistedHelloMessage,
    type PersistedUpdateBatchMessage,
} from '@umkehr/persisted-crdt-game';
import {
    JIGSAW_ARTIFACT_IMAGE_REF,
    JIGSAW_BOARD_ARTIFACT_ID,
    JIGSAW_BOARD_KIND,
    JIGSAW_BOARD_VERSION,
    JIGSAW_IMAGE_ARTIFACT_ID,
    JIGSAW_IMAGE_KIND,
    JIGSAW_IMAGE_VERSION,
    JIGSAW_SCHEMA_FINGERPRINT_HASH,
    isPersistableJigsawCatalogImageId,
    jigsawSyncDefinition,
    validateJigsawBoardArtifact,
    validateJigsawImageArtifact,
    type JigsawState,
} from '@umkehr/react-jigsaw-app/sync-definition';
import {randomToken, sha256Hex} from './persistedAuth.js';
import type {PersistedWorkerEnv} from './persistedWorkerEnv.js';
import {
    MAX_PERSISTED_ARTIFACT_BYTES,
    MAX_PERSISTED_GAME_ARTIFACT_BYTES,
    PERSISTED_SNAPSHOT_CHECKPOINT_EVENTS,
} from './persistedLimits.js';

const SNAPSHOT_CHUNK_BYTES = 512 * 1024;

type GameMetadata = {
    gameId: string;
    ownerUserId: string;
    title: string;
    imageSource: 'stock' | 'catalog';
    catalogImageId: string | null;
    state: 'initializing' | 'ready' | 'deleted';
    snapshotGeneration: number;
    snapshotThroughJson: string;
    createdAt: number;
    updatedAt: number;
};

type InviteRow = {
    inviteId: string;
    tokenHash: string;
    createdAt: number;
    revokedAt: number | null;
};

type ArtifactRow = ArtifactManifestEntry & {
    r2Key: string;
    byteSize: number;
    contentType: string;
};

type SocketAccess = {
    kind: 'owner' | 'invite';
    inviteId?: string;
    actorId?: string;
};

export class PersistedJigsawGameDurableObject extends DurableObject<PersistedWorkerEnv> {
    private document: CrdtDocument<JigsawState> | null = null;
    private readonly updateValidator = createCrdtUpdateValidator<JigsawState>(
        jigsawSyncDefinition.schema,
    );

    constructor(ctx: DurableObjectState, env: PersistedWorkerEnv) {
        super(ctx, env);
        ctx.blockConcurrencyWhile(async () => this.initialize());
    }

    async fetch(request: Request): Promise<Response> {
        const url = new URL(request.url);
        const route = parseGameRoute(url.pathname);
        if (!route) return json({error: 'Not found.'}, 404);
        const metadata = this.metadata();
        if (route.action === 'finalize' && request.method === 'POST')
            return this.finalize(request, route.gameId);
        if (route.action === 'delete-internal' && request.method === 'POST') {
            return this.deleteGame(
                route.gameId,
                request.headers.get('x-persisted-skip-directory') !== '1',
            );
        }
        if (!metadata || metadata.gameId !== route.gameId || metadata.state === 'deleted') {
            return json({error: 'Game not found.'}, 404);
        }
        if (metadata.state !== 'ready') return json({error: 'Game is not ready.'}, 409);
        if (route.action === 'invites' && request.method === 'POST')
            return this.createInvite(request, metadata);
        if (route.action === 'invites' && request.method === 'GET')
            return this.listInvites(request, metadata);
        if (route.action === 'invite' && request.method === 'DELETE' && route.itemId) {
            return this.revokeInvite(request, metadata, route.itemId);
        }
        if (route.action === 'artifact' && request.method === 'GET' && route.itemId) {
            return this.getArtifact(request, url, metadata, route.itemId);
        }
        if (route.action === 'bootstrap' && request.method === 'GET') {
            return this.bootstrap(request, url, metadata);
        }
        if (route.action === 'sync' && request.method === 'GET')
            return this.upgradeSync(request, url, metadata);
        return json({error: 'Not found.'}, 404);
    }

    async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer) {
        const parsed = parsePersistedCrdtMessage(raw);
        if (!parsed.success) {
            this.send(socket, {
                version: PERSISTED_CRDT_PROTOCOL_VERSION,
                type: 'error',
                code: parsed.code,
                message: parsed.reason,
            });
            if (parsed.code === 'message-too-large') socket.close(1009, 'Message too large');
            return;
        }
        const access = socket.deserializeAttachment() as SocketAccess | null;
        if (!access) return socket.close(1008, 'Missing access context');
        switch (parsed.message.type) {
            case 'hello':
                await this.handleHello(socket, access, parsed.message);
                return;
            case 'updates':
                await this.handleUpdates(socket, access, parsed.message);
                return;
            case 'resync':
                await this.sendSnapshot(socket);
                return;
            case 'ephemeral':
                if (!access.actorId || parsed.message.actorId !== access.actorId) {
                    return this.sendError(
                        socket,
                        'invalid-message',
                        'Ephemeral actor does not match this connection.',
                    );
                }
                this.broadcast(parsed.message, socket);
                return;
            default:
                this.sendError(socket, 'invalid-message', 'This message type is server-only.');
        }
    }

    webSocketClose(socket: WebSocket) {
        try {
            socket.close(1000, 'Closed');
        } catch {
            // The peer may already have completed the close handshake.
        }
    }

    private initialize() {
        this.ctx.storage.sql.exec(`
            create table if not exists game_metadata (
                singleton integer primary key check (singleton = 1),
                game_id text not null unique,
                owner_user_id text not null,
                title text not null,
                image_source text not null check (image_source in ('stock', 'catalog')),
                catalog_image_id text,
                state text not null check (state in ('initializing', 'ready', 'deleted')),
                snapshot_generation integer not null default 0,
                snapshot_through_json text not null default '{}',
                created_at integer not null,
                updated_at integer not null
            );
            create table if not exists snapshot_chunks (
                generation integer not null,
                chunk_index integer not null,
                json_chunk text not null,
                primary key(generation, chunk_index)
            );
            create table if not exists game_events (
                event_index integer primary key autoincrement,
                update_id text not null unique,
                update_json text not null,
                received_at integer not null
            );
            create table if not exists game_invites (
                invite_id text primary key,
                token_hash text not null unique,
                created_at integer not null,
                revoked_at integer
            );
            create table if not exists game_artifacts (
                artifact_id text primary key,
                kind text not null,
                version integer not null,
                fingerprint_hash text not null,
                r2_key text not null unique,
                byte_size integer not null,
                content_type text not null
            );
        `);
    }

    private async finalize(request: Request, gameId: string) {
        const body = await readJson(request);
        if (!isRecord(body) || typeof body.creationToken !== 'string') {
            return json({error: 'Creation token is required.'}, 401);
        }
        const creation = await this.verifyCreation(gameId, body.creationToken);
        if (!creation) return json({error: 'Creation token is invalid or expired.'}, 401);
        const game = creation.game;
        if (
            game.imageSource === 'catalog' &&
            !isPersistableJigsawCatalogImageId(game.catalogImageId)
        ) {
            return json({error: 'Unknown catalog image.'}, 400);
        }
        const document = validateSerializableCrdtDocument(body.document, jigsawSyncDefinition);
        if (!document) return json({error: 'Invalid jigsaw CRDT document.'}, 400);
        const artifacts = validatePersistedArtifacts(body.artifacts, game.imageSource);
        if (!artifacts.success) return json({error: artifacts.error}, 400);
        const now = Date.now();
        const existing = this.metadata();
        if (existing && existing.gameId !== gameId) return json({error: 'Game ID conflict.'}, 409);
        if (!existing) {
            this.ctx.storage.sql.exec(
                `insert into game_metadata(
                    singleton, game_id, owner_user_id, title, image_source, catalog_image_id,
                    state, snapshot_generation, snapshot_through_json, created_at, updated_at
                 ) values (1, ?, ?, ?, ?, ?, 'initializing', 0, '{}', ?, ?)`,
                gameId,
                creation.ownerUserId,
                game.title,
                game.imageSource,
                game.catalogImageId ?? null,
                now,
                now,
            );
        }
        const rows: ArtifactRow[] = [];
        for (const artifact of artifacts.artifacts) {
            const serialized = JSON.stringify(artifact);
            const byteSize = encodedSize(serialized);
            const r2Key = `${gameId}/${artifact.id}/${artifact.fingerprintHash}.json`;
            await this.env.PERSISTED_GAME_ARTIFACTS.put(r2Key, serialized, {
                httpMetadata: {contentType: 'application/json; charset=utf-8'},
                customMetadata: {fingerprintHash: artifact.fingerprintHash},
            });
            const row = {
                ...manifestEntry(artifact),
                r2Key,
                byteSize,
                contentType: 'application/json; charset=utf-8',
            };
            const previous = this.ctx.storage.sql
                .exec<{r2Key: string}>(
                    'select r2_key as r2Key from game_artifacts where artifact_id = ?',
                    row.id,
                )
                .toArray()[0];
            this.ctx.storage.sql.exec(
                `insert into game_artifacts(
                        artifact_id, kind, version, fingerprint_hash, r2_key, byte_size, content_type
                     ) values (?, ?, ?, ?, ?, ?, ?)
                     on conflict(artifact_id) do update set
                        kind = excluded.kind, version = excluded.version,
                        fingerprint_hash = excluded.fingerprint_hash, r2_key = excluded.r2_key,
                        byte_size = excluded.byte_size, content_type = excluded.content_type`,
                row.id,
                row.kind,
                row.version,
                row.fingerprintHash,
                row.r2Key,
                row.byteSize,
                row.contentType,
            );
            if (previous && previous.r2Key !== r2Key)
                await this.env.PERSISTED_GAME_ARTIFACTS.delete(previous.r2Key);
            rows.push(row);
        }
        this.writeSnapshot(document);
        this.ctx.storage.sql.exec(
            `update game_metadata set state = 'ready', updated_at = ? where singleton = 1`,
            now,
        );
        this.document = document;
        const ready = await this.directoryFetch(
            `/internal/games/${encodeURIComponent(gameId)}/ready`,
            {method: 'POST'},
        );
        if (!ready.ok)
            return json(
                {
                    error: 'Game is stored but its owner listing could not be finalized. Retry creation.',
                },
                503,
            );
        logEvent('persisted_game_ready', {gameId, artifactCount: rows.length});
        return json({
            gameId,
            state: 'ready',
            artifacts: rows.map(({r2Key: _r2Key, byteSize, contentType, ...entry}) => ({
                ...entry,
                byteSize,
                contentType,
            })),
        });
    }

    private async createInvite(request: Request, metadata: GameMetadata) {
        if (!(await this.isOwner(request, metadata)))
            return json({error: 'Owner login required.'}, 401);
        const token = randomToken();
        const tokenHash = await sha256Hex(token);
        const inviteId = crypto.randomUUID();
        const createdAt = Date.now();
        this.ctx.storage.sql.exec(
            `insert into game_invites(invite_id, token_hash, created_at, revoked_at) values (?, ?, ?, null)`,
            inviteId,
            tokenHash,
            createdAt,
        );
        logEvent('persisted_invite_created', {gameId: metadata.gameId, inviteId});
        return json(
            {
                invite: {
                    inviteId,
                    token,
                    createdAt: new Date(createdAt).toISOString(),
                    revokedAt: null,
                },
            },
            201,
        );
    }

    private async listInvites(request: Request, metadata: GameMetadata) {
        if (!(await this.isOwner(request, metadata)))
            return json({error: 'Owner login required.'}, 401);
        const rows = this.ctx.storage.sql
            .exec<InviteRow>(
                `select invite_id as inviteId, token_hash as tokenHash, created_at as createdAt, revoked_at as revokedAt
             from game_invites order by created_at desc`,
            )
            .toArray();
        return json({invites: rows.map(publicInvite)});
    }

    private async revokeInvite(request: Request, metadata: GameMetadata, inviteId: string) {
        if (!(await this.isOwner(request, metadata)))
            return json({error: 'Owner login required.'}, 401);
        const revokedAt = Date.now();
        const result = this.ctx.storage.sql.exec(
            `update game_invites set revoked_at = coalesce(revoked_at, ?) where invite_id = ?`,
            revokedAt,
            inviteId,
        );
        if (result.rowsWritten === 0) return json({error: 'Invite not found.'}, 404);
        for (const socket of this.ctx.getWebSockets()) {
            const access = socket.deserializeAttachment() as SocketAccess | null;
            if (access?.kind === 'invite' && access.inviteId === inviteId) {
                this.sendError(socket, 'invite-revoked', 'This invite has been revoked.');
                socket.close(1008, 'Invite revoked');
            }
        }
        logEvent('persisted_invite_revoked', {gameId: metadata.gameId, inviteId});
        return json({ok: true, inviteId, revokedAt: new Date(revokedAt).toISOString()});
    }

    private async getArtifact(
        request: Request,
        url: URL,
        metadata: GameMetadata,
        artifactId: string,
    ) {
        if (!(await this.authorize(request, url, metadata)))
            return json({error: 'Invite or owner login required.'}, 401);
        const row = this.ctx.storage.sql
            .exec<ArtifactRow>(
                `select artifact_id as id, kind, version, fingerprint_hash as fingerprintHash,
                    r2_key as r2Key, byte_size as byteSize, content_type as contentType
             from game_artifacts where artifact_id = ?`,
                artifactId,
            )
            .toArray()[0];
        if (!row) return json({error: 'Artifact not found.'}, 404);
        const object = await this.env.PERSISTED_GAME_ARTIFACTS.get(row.r2Key);
        if (!object) return json({error: 'Artifact data is unavailable.'}, 503);
        const etag = `"${row.fingerprintHash}"`;
        if (request.headers.get('if-none-match') === etag)
            return new Response(null, {status: 304, headers: {etag}});
        return new Response(object.body, {
            headers: {
                'content-type': row.contentType,
                'content-length': String(row.byteSize),
                'cache-control': 'private, max-age=31536000, immutable',
                etag,
            },
        });
    }

    private async bootstrap(request: Request, url: URL, metadata: GameMetadata) {
        if (!(await this.authorize(request, url, metadata)))
            return json({error: 'Invite or owner login required.'}, 401);
        const document = await this.loadDocument();
        if (!document) return json({error: 'Game not found.'}, 404);
        return json({
            game: {
                gameId: metadata.gameId,
                title: metadata.title,
                imageSource: metadata.imageSource,
                ...(metadata.catalogImageId ? {catalogImageId: metadata.catalogImageId} : {}),
                createdAt: new Date(metadata.createdAt).toISOString(),
                updatedAt: new Date(metadata.updatedAt).toISOString(),
            },
            schemaFingerprintHash: JIGSAW_SCHEMA_FINGERPRINT_HASH,
            document,
            through: documentVersionVector(document),
            artifacts: this.artifactManifest(),
        });
    }

    private async upgradeSync(request: Request, url: URL, metadata: GameMetadata) {
        if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
            return json({error: 'WebSocket upgrade required.'}, 426);
        }
        const access = await this.authorize(request, url, metadata);
        if (!access) return json({error: 'Invite or owner login required.'}, 401);
        const pair = new WebSocketPair();
        const [client, server] = Object.values(pair);
        server.serializeAttachment(access);
        this.ctx.acceptWebSocket(server);
        const selectedProtocol = selectedInviteProtocol(request);
        return new Response(null, {
            status: 101,
            webSocket: client,
            ...(selectedProtocol ? {headers: {'sec-websocket-protocol': selectedProtocol}} : {}),
        } as ResponseInit & {webSocket: WebSocket});
    }

    private async handleHello(
        socket: WebSocket,
        access: SocketAccess,
        message: PersistedHelloMessage,
    ) {
        const metadata = this.metadata();
        if (!metadata || metadata.gameId !== message.gameId)
            return this.sendError(socket, 'game-deleted', 'Game not found.');
        if (message.schemaFingerprintHash !== JIGSAW_SCHEMA_FINGERPRINT_HASH) {
            return this.sendError(
                socket,
                'incompatible-schema',
                'This client uses an incompatible jigsaw schema.',
            );
        }
        socket.serializeAttachment({...access, actorId: message.actorId});
        await this.sendSnapshot(socket);
        this.send(socket, {
            version: PERSISTED_CRDT_PROTOCOL_VERSION,
            type: 'artifacts',
            artifacts: this.artifactManifest(),
        });
    }

    private async handleUpdates(
        socket: WebSocket,
        access: SocketAccess,
        message: PersistedUpdateBatchMessage,
    ) {
        if (!access.actorId)
            return this.sendError(socket, 'invalid-message', 'Send hello before updates.');
        const document = await this.loadDocument();
        if (!document) return this.sendError(socket, 'game-deleted', 'Game not found.');
        let current = document;
        const accepted: string[] = [];
        const broadcastUpdates: PersistedUpdateBatchMessage['updates'] = [];
        for (const envelope of message.updates) {
            if (envelope.id !== persistedUpdateId(envelope.update)) {
                return this.sendError(
                    socket,
                    'invalid-update',
                    'Update ID does not match its CRDT payload.',
                );
            }
            if (!this.updateValidator.is(envelope.update)) {
                return this.sendError(
                    socket,
                    'invalid-update',
                    'CRDT update failed schema validation.',
                );
            }
            const duplicate = this.ctx.storage.sql
                .exec<{found: number}>(
                    'select 1 as found from game_events where update_id = ?',
                    envelope.id,
                )
                .toArray()[0];
            if (duplicate) {
                accepted.push(envelope.id);
                continue;
            }
            const next = applyCrdtUpdate(current, envelope.update);
            if (!jigsawSyncDefinition.validateState(next.state).success) {
                return this.sendError(
                    socket,
                    'invalid-update',
                    'CRDT update produced invalid jigsaw state.',
                );
            }
            this.ctx.storage.sql.exec(
                `insert into game_events(update_id, update_json, received_at) values (?, ?, ?)`,
                envelope.id,
                JSON.stringify(envelope.update),
                Date.now(),
            );
            current = next;
            accepted.push(envelope.id);
            broadcastUpdates.push(envelope);
        }
        this.document = current;
        const through = documentVersionVector(current);
        this.send(socket, {
            version: PERSISTED_CRDT_PROTOCOL_VERSION,
            type: 'ack',
            updateIds: accepted,
            through,
        });
        if (broadcastUpdates.length) {
            this.broadcast(
                {
                    version: PERSISTED_CRDT_PROTOCOL_VERSION,
                    type: 'updates',
                    updates: broadcastUpdates,
                    through,
                },
                socket,
            );
        }
        const eventCount = this.ctx.storage.sql
            .exec<{count: number}>('select count(*) as count from game_events')
            .one().count;
        if (eventCount >= PERSISTED_SNAPSHOT_CHECKPOINT_EVENTS) this.writeSnapshot(current);
    }

    private async sendSnapshot(socket: WebSocket) {
        const metadata = this.metadata();
        const document = await this.loadDocument();
        if (!metadata || !document)
            return this.sendError(socket, 'game-deleted', 'Game not found.');
        const serialized = JSON.stringify(document);
        const chunks = splitByEncodedSize(serialized, SNAPSHOT_CHUNK_BYTES);
        const through = documentVersionVector(document);
        this.send(socket, {
            version: PERSISTED_CRDT_PROTOCOL_VERSION,
            type: 'snapshot-start',
            generation: metadata.snapshotGeneration,
            chunks: chunks.length,
            through,
        });
        chunks.forEach((data, index) =>
            this.send(socket, {
                version: PERSISTED_CRDT_PROTOCOL_VERSION,
                type: 'snapshot-chunk',
                generation: metadata.snapshotGeneration,
                index,
                data,
            }),
        );
        this.send(socket, {
            version: PERSISTED_CRDT_PROTOCOL_VERSION,
            type: 'snapshot-end',
            generation: metadata.snapshotGeneration,
        });
    }

    private async loadDocument() {
        if (this.document) return this.document;
        const metadata = this.metadata();
        if (!metadata || metadata.state !== 'ready' || metadata.snapshotGeneration < 1) return null;
        const chunks = this.ctx.storage.sql
            .exec<{jsonChunk: string}>(
                `select json_chunk as jsonChunk from snapshot_chunks where generation = ? order by chunk_index`,
                metadata.snapshotGeneration,
            )
            .toArray();
        const snapshot = validateSerializableCrdtDocument(
            JSON.parse(chunks.map((row) => row.jsonChunk).join('')),
            jigsawSyncDefinition,
        );
        if (!snapshot) throw new Error('Stored jigsaw snapshot failed validation.');
        let document = snapshot;
        const events = this.ctx.storage.sql
            .exec<{updateJson: string}>(
                'select update_json as updateJson from game_events order by event_index',
            )
            .toArray();
        for (const event of events) {
            const update = JSON.parse(event.updateJson) as CrdtUpdate;
            if (!this.updateValidator.is(update))
                throw new Error('Stored jigsaw event failed validation.');
            document = applyCrdtUpdate(document, update);
        }
        this.document = document;
        return document;
    }

    private writeSnapshot(document: CrdtDocument<JigsawState>) {
        const metadata = this.metadata();
        if (!metadata) throw new Error('Cannot snapshot an uninitialized game.');
        const generation = metadata.snapshotGeneration + 1;
        const chunks = splitByEncodedSize(JSON.stringify(document), SNAPSHOT_CHUNK_BYTES);
        const through = documentVersionVector(document);
        this.ctx.storage.transactionSync(() => {
            chunks.forEach((chunk, index) =>
                this.ctx.storage.sql.exec(
                    'insert into snapshot_chunks(generation, chunk_index, json_chunk) values (?, ?, ?)',
                    generation,
                    index,
                    chunk,
                ),
            );
            this.ctx.storage.sql.exec(
                `update game_metadata set snapshot_generation = ?, snapshot_through_json = ?, updated_at = ?
                 where singleton = 1`,
                generation,
                JSON.stringify(through),
                Date.now(),
            );
            this.ctx.storage.sql.exec('delete from game_events');
            this.ctx.storage.sql.exec(
                'delete from snapshot_chunks where generation < ?',
                generation,
            );
        });
    }

    private async deleteGame(gameId: string, markDirectory = true) {
        const metadata = this.metadata();
        if (!metadata || metadata.gameId !== gameId) {
            if (markDirectory) await this.markDirectoryDeleted(gameId);
            return json({ok: true});
        }
        const keys = this.ctx.storage.sql
            .exec<{r2Key: string}>('select r2_key as r2Key from game_artifacts')
            .toArray()
            .map((row) => row.r2Key);
        if (keys.length) await this.env.PERSISTED_GAME_ARTIFACTS.delete(keys);
        this.ctx.storage.transactionSync(() => {
            this.ctx.storage.sql.exec('delete from game_artifacts');
            this.ctx.storage.sql.exec('delete from game_invites');
            this.ctx.storage.sql.exec('delete from game_events');
            this.ctx.storage.sql.exec('delete from snapshot_chunks');
            this.ctx.storage.sql.exec(
                `update game_metadata set state = 'deleted', snapshot_generation = 0,
                        snapshot_through_json = '{}', updated_at = ? where singleton = 1`,
                Date.now(),
            );
        });
        this.document = null;
        for (const socket of this.ctx.getWebSockets()) {
            this.sendError(socket, 'game-deleted', 'This game was deleted.');
            socket.close(1008, 'Game deleted');
        }
        if (markDirectory) await this.markDirectoryDeleted(gameId);
        logEvent('persisted_game_deleted', {gameId});
        return json({ok: true});
    }

    private metadata() {
        return (
            this.ctx.storage.sql
                .exec<GameMetadata>(
                    `select game_id as gameId, owner_user_id as ownerUserId, title,
                    image_source as imageSource, catalog_image_id as catalogImageId,
                    state, snapshot_generation as snapshotGeneration,
                    snapshot_through_json as snapshotThroughJson,
                    created_at as createdAt, updated_at as updatedAt
             from game_metadata where singleton = 1`,
                )
                .toArray()[0] ?? null
        );
    }

    private artifactManifest() {
        return this.ctx.storage.sql
            .exec<ArtifactManifestEntry>(
                `select artifact_id as id, kind, version, fingerprint_hash as fingerprintHash
             from game_artifacts order by artifact_id`,
            )
            .toArray();
    }

    private async authorize(
        request: Request,
        url: URL,
        metadata: GameMetadata,
    ): Promise<SocketAccess | null> {
        if (await this.isOwner(request, metadata)) return {kind: 'owner'};
        const token = inviteToken(request, url);
        if (!token) return null;
        const row = this.ctx.storage.sql
            .exec<{inviteId: string}>(
                `select invite_id as inviteId from game_invites where token_hash = ? and revoked_at is null`,
                await sha256Hex(token),
            )
            .toArray()[0];
        return row ? {kind: 'invite', inviteId: row.inviteId} : null;
    }

    private async isOwner(request: Request, metadata: GameMetadata) {
        const response = await this.directoryFetch('/internal/session', {headers: request.headers});
        if (!response.ok) return false;
        const body = (await response.json()) as {userId?: unknown};
        return body.userId === metadata.ownerUserId;
    }

    private async verifyCreation(gameId: string, creationToken: string) {
        const response = await this.directoryFetch(
            `/internal/games/${encodeURIComponent(gameId)}/creation`,
            {
                method: 'POST',
                headers: {'content-type': 'application/json'},
                body: JSON.stringify({creationToken}),
            },
        );
        if (!response.ok) return null;
        return response.json() as Promise<{
            ownerUserId: string;
            game: {
                gameId: string;
                title: string;
                imageSource: 'stock' | 'catalog';
                catalogImageId?: string;
            };
        }>;
    }

    private directoryFetch(path: string, init?: RequestInit) {
        return this.env.PERSISTED_GAME_DIRECTORY.getByName('global').fetch(
            new Request(`https://directory.invalid${path}`, init),
        );
    }

    private async markDirectoryDeleted(gameId: string) {
        await this.directoryFetch(`/internal/games/${encodeURIComponent(gameId)}/deleted`, {
            method: 'POST',
        });
    }

    private send(socket: WebSocket, message: PersistedCrdtMessage) {
        socket.send(serializePersistedCrdtMessage(message));
    }

    private sendError(
        socket: WebSocket,
        code: Extract<PersistedCrdtMessage, {type: 'error'}>['code'],
        message: string,
    ) {
        this.send(socket, {version: PERSISTED_CRDT_PROTOCOL_VERSION, type: 'error', code, message});
    }

    private broadcast(message: PersistedCrdtMessage, except?: WebSocket) {
        const serialized = serializePersistedCrdtMessage(message);
        for (const socket of this.ctx.getWebSockets())
            if (socket !== except) socket.send(serialized);
    }
}

function validatePersistedArtifacts(
    input: unknown,
    imageSource: 'stock' | 'catalog',
): {success: true; artifacts: SerializedArtifact[]} | {success: false; error: string} {
    const artifacts = validateSerializedArtifacts(input);
    if (!artifacts) return {success: false, error: 'Invalid artifact collection.'};
    const board = artifacts.find((artifact) => artifact.id === JIGSAW_BOARD_ARTIFACT_ID);
    const image = artifacts.find((artifact) => artifact.id === JIGSAW_IMAGE_ARTIFACT_ID);
    if (!board || artifacts.some((artifact) => artifact !== board && artifact !== image)) {
        return {
            success: false,
            error: 'Persisted jigsaws require a board and an optional catalog image.',
        };
    }
    if (board.kind !== JIGSAW_BOARD_KIND || board.version !== JIGSAW_BOARD_VERSION) {
        return {success: false, error: 'Unsupported board artifact.'};
    }
    const normalizedBoard = validateJigsawBoardArtifact(board.data);
    if (!normalizedBoard || !fingerprintMatches(board, normalizedBoard)) {
        return {success: false, error: 'Invalid board artifact.'};
    }
    if (imageSource === 'stock') {
        if (image || normalizedBoard.image !== 'stock:hue')
            return {success: false, error: 'Stock games cannot contain a custom image.'};
    } else {
        if (!image || image.kind !== JIGSAW_IMAGE_KIND || image.version !== JIGSAW_IMAGE_VERSION) {
            return {success: false, error: 'Catalog games require an image artifact.'};
        }
        const normalizedImage = validateJigsawImageArtifact(image.data);
        if (
            !normalizedImage?.catalogAttribution ||
            !fingerprintMatches(image, normalizedImage) ||
            normalizedBoard.image !== JIGSAW_ARTIFACT_IMAGE_REF
        ) {
            return {success: false, error: 'Persisted image artifacts must come from the catalog.'};
        }
    }
    let total = 0;
    for (const artifact of artifacts) {
        const size = encodedSize(JSON.stringify(artifact));
        if (size > MAX_PERSISTED_ARTIFACT_BYTES)
            return {success: false, error: `Artifact ${artifact.id} is too large.`};
        total += size;
    }
    if (total > MAX_PERSISTED_GAME_ARTIFACT_BYTES)
        return {success: false, error: 'Game artifacts are too large.'};
    return {success: true, artifacts};
}

function fingerprintMatches(artifact: SerializedArtifact, normalized: unknown) {
    return (
        artifact.fingerprintHash === artifactFingerprintHash(artifact.data) ||
        artifact.fingerprintHash === artifactFingerprintHash(normalized)
    );
}

function manifestEntry(artifact: SerializedArtifact): ArtifactManifestEntry {
    return {
        id: artifact.id,
        kind: artifact.kind,
        version: artifact.version,
        fingerprintHash: artifact.fingerprintHash,
    };
}

function publicInvite(row: InviteRow) {
    return {
        inviteId: row.inviteId,
        createdAt: new Date(row.createdAt).toISOString(),
        revokedAt: row.revokedAt === null ? null : new Date(row.revokedAt).toISOString(),
    };
}

function parseGameRoute(
    pathname: string,
): {gameId: string; action: string; itemId?: string} | null {
    const match =
        /^\/api\/persisted-games\/([^/]+)\/(finalize|invites|sync|bootstrap|artifacts)(?:\/([^/]+))?$/.exec(
            pathname,
        );
    if (match) {
        const base = match[2]!;
        return {
            gameId: decodeURIComponent(match[1]!),
            action:
                base === 'artifacts'
                    ? 'artifact'
                    : base === 'invites' && match[3]
                      ? 'invite'
                      : base,
            ...(match[3] ? {itemId: decodeURIComponent(match[3])} : {}),
        };
    }
    const internal = /^\/internal\/games\/([^/]+)\/delete$/.exec(pathname);
    return internal ? {gameId: decodeURIComponent(internal[1]!), action: 'delete-internal'} : null;
}

function inviteToken(request: Request, url: URL) {
    const authorization = request.headers.get('authorization');
    if (authorization?.startsWith('Bearer ')) return authorization.slice(7);
    const protocol = request.headers
        .get('sec-websocket-protocol')
        ?.split(',')
        .map((value) => value.trim())
        .find((value) => value.startsWith('jigsaw-invite.'));
    if (protocol) return protocol.slice('jigsaw-invite.'.length);
    return url.searchParams.get('invite');
}

function selectedInviteProtocol(request: Request) {
    return (
        request.headers
            .get('sec-websocket-protocol')
            ?.split(',')
            .map((value) => value.trim())
            .find((value) => value.startsWith('jigsaw-invite.')) ?? null
    );
}

function splitByEncodedSize(input: string, maxBytes: number) {
    const chunks: string[] = [];
    let start = 0;
    while (start < input.length) {
        let end = Math.min(input.length, start + maxBytes);
        while (end > start && encodedSize(input.slice(start, end)) > maxBytes) end--;
        if (end === start) throw new Error('Could not split snapshot into bounded chunks.');
        chunks.push(input.slice(start, end));
        start = end;
    }
    return chunks.length ? chunks : [''];
}

function encodedSize(input: string) {
    return new TextEncoder().encode(input).byteLength;
}

async function readJson(request: Request): Promise<unknown> {
    const declared = Number(request.headers.get('content-length') ?? 0);
    if (declared > MAX_PERSISTED_GAME_ARTIFACT_BYTES + MAX_PERSISTED_MESSAGE_BYTES) return null;
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
        return null;
    try {
        return await request.json();
    } catch {
        return null;
    }
}

function json(input: unknown, status = 200) {
    return new Response(JSON.stringify(input), {
        status,
        headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'},
    });
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}

function logEvent(event: string, fields: Record<string, unknown>) {
    console.log(JSON.stringify({event, ...fields}));
}
