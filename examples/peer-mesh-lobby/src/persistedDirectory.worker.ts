import {DurableObject} from 'cloudflare:workers';
import {
    LOGIN_WINDOW_MS,
    MAX_LOGIN_ATTEMPTS,
    OWNER_SESSION_COOKIE,
    OWNER_SESSION_SECONDS,
    normalizeUsername,
    parsePresetAccountsConfig,
    randomToken,
    readCookie,
    sessionCookie,
    sha256Hex,
    verifyPassword,
    type PresetAccountsConfig,
} from './persistedAuth.js';
import type {PersistedWorkerEnv} from './persistedWorkerEnv.js';
import {
    MAX_PERSISTED_GAMES_PER_OWNER,
    PERSISTED_CREATION_TOKEN_SECONDS,
    PERSISTED_MAINTENANCE_INTERVAL_MS,
} from './persistedLimits.js';
const DUMMY_PASSWORD_VERIFIER =
    'sha256$missing-user$0000000000000000000000000000000000000000000000000000000000000000';

type GameState = 'creating' | 'ready' | 'deleting';
type GameRow = {
    gameId: string;
    ownerUserId: string;
    title: string;
    imageSource: 'stock' | 'catalog';
    catalogImageId: string | null;
    state: GameState;
    createdAt: number;
    updatedAt: number;
};

export class PersistedGameDirectoryDurableObject extends DurableObject<PersistedWorkerEnv> {
    private accounts: PresetAccountsConfig | null = null;

    constructor(ctx: DurableObjectState, env: PersistedWorkerEnv) {
        super(ctx, env);
        ctx.blockConcurrencyWhile(async () => this.initialize());
    }

    async fetch(request: Request): Promise<Response> {
        const url = new URL(request.url);
        if (url.pathname === '/api/auth/login' && request.method === 'POST')
            return this.login(request);
        if (url.pathname === '/api/auth/logout' && request.method === 'POST')
            return this.logout(request);
        if (url.pathname === '/api/auth/session' && request.method === 'GET')
            return this.session(request);
        if (url.pathname === '/api/persisted-games' && request.method === 'GET')
            return this.listGames(request);
        if (url.pathname === '/api/persisted-games' && request.method === 'POST')
            return this.createGame(request);
        if (url.pathname.startsWith('/internal/')) return this.handleInternal(request, url);
        const gameId = gameIdFromPath(url.pathname);
        if (gameId && request.method === 'GET') return this.getGame(request, gameId);
        if (gameId && request.method === 'DELETE') return this.beginDelete(request, gameId);
        return json({error: 'Not found.'}, 404);
    }

    async alarm() {
        const now = Date.now();
        const pending = this.ctx.storage.sql
            .exec<{gameId: string}>(
                `select game_id as gameId from persisted_games
             where state = 'deleting' or (state = 'creating' and creation_token_expires_at <= ?)`,
                now,
            )
            .toArray();
        for (const {gameId} of pending) {
            try {
                const response = await this.env.PERSISTED_JIGSAW_GAMES.getByName(gameId).fetch(
                    new Request(
                        `https://game.invalid/internal/games/${encodeURIComponent(gameId)}/delete`,
                        {
                            method: 'POST',
                            headers: {'x-persisted-skip-directory': '1'},
                        },
                    ),
                );
                if (response.ok)
                    this.ctx.storage.sql.exec(
                        'delete from persisted_games where game_id = ?',
                        gameId,
                    );
            } catch (error) {
                logEvent('persisted_cleanup_retry_failed', {gameId, error: errorMessage(error)});
            }
        }
        this.prune(now);
        if (this.hasPendingMaintenance()) await this.scheduleMaintenance(now);
    }

    private initialize() {
        this.ctx.storage.sql.exec(`
            create table if not exists owner_sessions (
                token_hash text primary key,
                user_id text not null,
                created_at integer not null,
                expires_at integer not null,
                last_used_at integer not null
            );
            create index if not exists owner_sessions_expires on owner_sessions(expires_at);
            create table if not exists login_attempts (
                attempt_key text primary key,
                window_started_at integer not null,
                attempts integer not null
            );
            create table if not exists persisted_games (
                game_id text primary key,
                owner_user_id text not null,
                title text not null,
                image_source text not null check (image_source in ('stock', 'catalog')),
                catalog_image_id text,
                state text not null check (state in ('creating', 'ready', 'deleting')),
                client_request_id text not null,
                creation_token_hash text,
                creation_token_expires_at integer,
                created_at integer not null,
                updated_at integer not null,
                unique(owner_user_id, client_request_id)
            );
            create index if not exists persisted_games_owner_updated
                on persisted_games(owner_user_id, updated_at desc);
        `);
    }

    private async login(request: Request) {
        const body = await readJson(request);
        if (
            !isRecord(body) ||
            typeof body.username !== 'string' ||
            typeof body.password !== 'string'
        ) {
            return json({error: 'Invalid username or password.'}, 401);
        }
        if (body.username.length > 256 || body.password.length > 1024) {
            return json({error: 'Invalid username or password.'}, 401);
        }
        const usernameKey = normalizeUsername(body.username);
        const attemptKey = `${usernameKey}\0${clientIp(request, this.env)}`;
        const now = Date.now();
        if (this.loginIsLimited(attemptKey, now)) {
            return json({error: 'Too many login attempts. Try again later.'}, 429);
        }
        const account = this.currentAccounts().users.find(
            (user) => user.usernameKey === usernameKey,
        );
        const valid = await verifyPassword(
            body.password,
            account?.passwordVerifier ?? DUMMY_PASSWORD_VERIFIER,
        );
        if (!account || !valid) {
            this.recordLoginFailure(attemptKey, now);
            return json({error: 'Invalid username or password.'}, 401);
        }
        this.ctx.storage.sql.exec('delete from login_attempts where attempt_key = ?', attemptKey);
        const token = randomToken();
        const tokenHash = await sha256Hex(token);
        const expiresAt = now + OWNER_SESSION_SECONDS * 1000;
        this.ctx.storage.sql.exec(
            `insert into owner_sessions(token_hash, user_id, created_at, expires_at, last_used_at)
             values (?, ?, ?, ?, ?)`,
            tokenHash,
            account.id,
            now,
            expiresAt,
            now,
        );
        this.prune(now);
        return json(
            {
                user: {id: account.id, username: account.username},
                expiresAt: new Date(expiresAt).toISOString(),
            },
            200,
            {'set-cookie': sessionCookie(token, {dev: this.env.PERSISTED_GAME_DEV === '1'})},
        );
    }

    private async logout(request: Request) {
        const token = readCookie(request, OWNER_SESSION_COOKIE);
        if (token)
            this.ctx.storage.sql.exec(
                'delete from owner_sessions where token_hash = ?',
                await sha256Hex(token),
            );
        return json({ok: true}, 200, {
            'set-cookie': sessionCookie('', {dev: this.env.PERSISTED_GAME_DEV === '1', maxAge: 0}),
        });
    }

    private async session(request: Request) {
        const session = await this.authenticate(request);
        if (!session) return json({user: null}, 200);
        return json({
            user: this.publicUser(session.userId),
            expiresAt: new Date(session.expiresAt).toISOString(),
        });
    }

    private async listGames(request: Request) {
        const session = await this.requireSession(request);
        if (session instanceof Response) return session;
        const rows = this.ctx.storage.sql
            .exec<GameRow>(
                `select game_id as gameId, owner_user_id as ownerUserId, title,
                    image_source as imageSource, catalog_image_id as catalogImageId,
                    state, created_at as createdAt, updated_at as updatedAt
             from persisted_games where owner_user_id = ? and state != 'deleting'
             order by updated_at desc`,
                session.userId,
            )
            .toArray();
        return json({
            games: rows.map(publicGame),
            limit: MAX_PERSISTED_GAMES_PER_OWNER,
            remaining: Math.max(0, MAX_PERSISTED_GAMES_PER_OWNER - rows.length),
        });
    }

    private async createGame(request: Request) {
        const session = await this.requireSession(request);
        if (session instanceof Response) return session;
        const body = await readJson(request);
        const parsed = parseCreateGame(body);
        if (!parsed.success) return json({error: parsed.error}, 400);
        const existing = this.ctx.storage.sql
            .exec<GameRow>(
                `select game_id as gameId, owner_user_id as ownerUserId, title,
                    image_source as imageSource, catalog_image_id as catalogImageId,
                    state, created_at as createdAt, updated_at as updatedAt
             from persisted_games where owner_user_id = ? and client_request_id = ?`,
                session.userId,
                parsed.clientRequestId,
            )
            .toArray()[0];
        if (existing) {
            if (existing.state !== 'creating')
                return json({game: publicGame(existing), resumed: true});
            const creationToken = randomToken();
            const creationTokenHash = await sha256Hex(creationToken);
            const expiresAt = Date.now() + PERSISTED_CREATION_TOKEN_SECONDS * 1000;
            this.ctx.storage.sql.exec(
                `update persisted_games set creation_token_hash = ?, creation_token_expires_at = ?, updated_at = ?
                 where game_id = ? and state = 'creating'`,
                creationTokenHash,
                expiresAt,
                Date.now(),
                existing.gameId,
            );
            return json({
                game: publicGame({...existing, updatedAt: Date.now()}),
                resumed: true,
                creationToken,
                creationTokenExpiresAt: new Date(expiresAt).toISOString(),
            });
        }

        const now = Date.now();
        const gameId = crypto.randomUUID();
        const creationToken = randomToken();
        const creationTokenHash = await sha256Hex(creationToken);
        let overQuota = false;
        this.ctx.storage.transactionSync(() => {
            const count = this.ctx.storage.sql
                .exec<{count: number}>(
                    `select count(*) as count from persisted_games
                 where owner_user_id = ? and state in ('creating', 'ready')`,
                    session.userId,
                )
                .one().count;
            if (count >= MAX_PERSISTED_GAMES_PER_OWNER) {
                overQuota = true;
                return;
            }
            this.ctx.storage.sql.exec(
                `insert into persisted_games(
                    game_id, owner_user_id, title, image_source, catalog_image_id, state,
                    client_request_id, creation_token_hash, creation_token_expires_at, created_at, updated_at
                 ) values (?, ?, ?, ?, ?, 'creating', ?, ?, ?, ?, ?)`,
                gameId,
                session.userId,
                parsed.title,
                parsed.imageSource,
                parsed.catalogImageId,
                parsed.clientRequestId,
                creationTokenHash,
                now + PERSISTED_CREATION_TOKEN_SECONDS * 1000,
                now,
                now,
            );
        });
        if (overQuota)
            return json(
                {
                    error: `Each owner may have at most ${MAX_PERSISTED_GAMES_PER_OWNER} persisted games.`,
                },
                409,
            );
        await this.scheduleMaintenance(now);
        logEvent('persisted_game_reserved', {
            gameId,
            ownerUserId: session.userId,
            imageSource: parsed.imageSource,
        });
        return json(
            {
                game: publicGame({
                    gameId,
                    ownerUserId: session.userId,
                    title: parsed.title,
                    imageSource: parsed.imageSource,
                    catalogImageId: parsed.catalogImageId,
                    state: 'creating',
                    createdAt: now,
                    updatedAt: now,
                }),
                creationToken,
                creationTokenExpiresAt: new Date(
                    now + PERSISTED_CREATION_TOKEN_SECONDS * 1000,
                ).toISOString(),
            },
            201,
        );
    }

    private async getGame(request: Request, gameId: string) {
        const session = await this.requireSession(request);
        if (session instanceof Response) return session;
        const row = this.gameForOwner(gameId, session.userId);
        return row ? json({game: publicGame(row)}) : json({error: 'Game not found.'}, 404);
    }

    private async beginDelete(request: Request, gameId: string) {
        const session = await this.requireSession(request);
        if (session instanceof Response) return session;
        const row = this.ctx.storage.sql
            .exec<GameRow>(
                `select game_id as gameId, owner_user_id as ownerUserId, title,
                    image_source as imageSource, catalog_image_id as catalogImageId,
                    state, created_at as createdAt, updated_at as updatedAt
             from persisted_games where game_id = ? and owner_user_id = ?`,
                gameId,
                session.userId,
            )
            .toArray()[0];
        if (!row) return json({error: 'Game not found.'}, 404);
        if (row.state !== 'deleting') {
            this.ctx.storage.sql.exec(
                `update persisted_games set state = 'deleting', updated_at = ?
                 where game_id = ? and owner_user_id = ?`,
                Date.now(),
                gameId,
                session.userId,
            );
        }
        await this.scheduleMaintenance(Date.now());
        logEvent('persisted_game_delete_started', {gameId, ownerUserId: session.userId});
        return json({ok: true, gameId, state: 'deleting'}, 202);
    }

    private async handleInternal(request: Request, url: URL) {
        if (url.pathname === '/internal/session' && request.method === 'GET') {
            const session = await this.authenticate(request);
            return session ? json(session) : json({error: 'Unauthorized.'}, 401);
        }
        const match = /^\/internal\/games\/([^/]+)\/(creation|ready|deleted)$/.exec(url.pathname);
        if (!match) return json({error: 'Not found.'}, 404);
        const gameId = decodeURIComponent(match[1]!);
        const action = match[2];
        if (action === 'creation' && request.method === 'POST') {
            const body = await readJson(request);
            if (!isRecord(body) || typeof body.creationToken !== 'string')
                return json({error: 'Unauthorized.'}, 401);
            const row = this.ctx.storage.sql
                .exec<GameRow & {creationTokenHash: string; creationTokenExpiresAt: number}>(
                    `select game_id as gameId, owner_user_id as ownerUserId, title,
                        image_source as imageSource, catalog_image_id as catalogImageId,
                        state, created_at as createdAt, updated_at as updatedAt,
                        creation_token_hash as creationTokenHash,
                        creation_token_expires_at as creationTokenExpiresAt
                 from persisted_games where game_id = ?`,
                    gameId,
                )
                .toArray()[0];
            if (
                !row ||
                row.state !== 'creating' ||
                row.creationTokenExpiresAt < Date.now() ||
                !constantTimeEqual(row.creationTokenHash, await sha256Hex(body.creationToken))
            ) {
                return json({error: 'Unauthorized.'}, 401);
            }
            return json({game: publicGame(row), ownerUserId: row.ownerUserId});
        }
        if (action === 'ready' && request.method === 'POST') {
            this.ctx.storage.sql.exec(
                `update persisted_games set state = 'ready', creation_token_hash = null,
                        creation_token_expires_at = null, updated_at = ?
                 where game_id = ? and state = 'creating'`,
                Date.now(),
                gameId,
            );
            return json({ok: true});
        }
        if (action === 'deleted' && request.method === 'POST') {
            this.ctx.storage.sql.exec(
                `delete from persisted_games where game_id = ? and state = 'deleting'`,
                gameId,
            );
            return json({ok: true});
        }
        return json({error: 'Not found.'}, 404);
    }

    private gameForOwner(gameId: string, ownerUserId: string) {
        return (
            this.ctx.storage.sql
                .exec<GameRow>(
                    `select game_id as gameId, owner_user_id as ownerUserId, title,
                    image_source as imageSource, catalog_image_id as catalogImageId,
                    state, created_at as createdAt, updated_at as updatedAt
             from persisted_games where game_id = ? and owner_user_id = ? and state != 'deleting'`,
                    gameId,
                    ownerUserId,
                )
                .toArray()[0] ?? null
        );
    }

    private async requireSession(request: Request) {
        return (await this.authenticate(request)) ?? json({error: 'Login required.'}, 401);
    }

    private async authenticate(request: Request) {
        const token = readCookie(request, OWNER_SESSION_COOKIE);
        if (!token) return null;
        const tokenHash = await sha256Hex(token);
        const now = Date.now();
        const row = this.ctx.storage.sql
            .exec<{userId: string; expiresAt: number}>(
                `select user_id as userId, expires_at as expiresAt
             from owner_sessions where token_hash = ? and expires_at > ?`,
                tokenHash,
                now,
            )
            .toArray()[0];
        if (!row) return null;
        this.ctx.storage.sql.exec(
            'update owner_sessions set last_used_at = ? where token_hash = ?',
            now,
            tokenHash,
        );
        return row;
    }

    private publicUser(userId: string) {
        const account = this.currentAccounts().users.find((user) => user.id === userId);
        return account
            ? {id: account.id, username: account.username}
            : {id: userId, username: 'Removed owner'};
    }

    private currentAccounts() {
        this.accounts ??= parsePresetAccountsConfig(this.env.PERSISTED_GAME_ACCOUNTS);
        return this.accounts;
    }

    private loginIsLimited(key: string, now: number) {
        const row = this.ctx.storage.sql
            .exec<{windowStartedAt: number; attempts: number}>(
                `select window_started_at as windowStartedAt, attempts from login_attempts where attempt_key = ?`,
                key,
            )
            .toArray()[0];
        return Boolean(
            row &&
            now - row.windowStartedAt < LOGIN_WINDOW_MS &&
            row.attempts >= MAX_LOGIN_ATTEMPTS,
        );
    }

    private recordLoginFailure(key: string, now: number) {
        const row = this.ctx.storage.sql
            .exec<{windowStartedAt: number; attempts: number}>(
                `select window_started_at as windowStartedAt, attempts from login_attempts where attempt_key = ?`,
                key,
            )
            .toArray()[0];
        if (!row || now - row.windowStartedAt >= LOGIN_WINDOW_MS) {
            this.ctx.storage.sql.exec(
                `insert into login_attempts(attempt_key, window_started_at, attempts) values (?, ?, 1)
                 on conflict(attempt_key) do update set window_started_at = excluded.window_started_at, attempts = 1`,
                key,
                now,
            );
            return;
        }
        this.ctx.storage.sql.exec(
            'update login_attempts set attempts = attempts + 1 where attempt_key = ?',
            key,
        );
    }

    private prune(now: number) {
        this.ctx.storage.sql.exec('delete from owner_sessions where expires_at <= ?', now);
        this.ctx.storage.sql.exec(
            'delete from login_attempts where window_started_at <= ?',
            now - LOGIN_WINDOW_MS,
        );
    }

    private hasPendingMaintenance() {
        return (
            this.ctx.storage.sql
                .exec<{count: number}>(
                    `select count(*) as count from persisted_games where state in ('creating', 'deleting')`,
                )
                .one().count > 0
        );
    }

    private async scheduleMaintenance(now: number) {
        const scheduled = await this.ctx.storage.getAlarm();
        const next = now + PERSISTED_MAINTENANCE_INTERVAL_MS;
        if (scheduled === null || scheduled > next) await this.ctx.storage.setAlarm(next);
    }
}

function parseCreateGame(
    input: unknown,
):
    | {
          success: true;
          title: string;
          imageSource: 'stock' | 'catalog';
          catalogImageId: string | null;
          clientRequestId: string;
      }
    | {success: false; error: string} {
    if (!isRecord(input)) return {success: false, error: 'Invalid game details.'};
    if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 160) {
        return {success: false, error: 'Choose a title up to 160 characters.'};
    }
    if (input.imageSource !== 'stock' && input.imageSource !== 'catalog') {
        return {success: false, error: 'Persisted games support stock and catalog images only.'};
    }
    const catalogImageId =
        input.imageSource === 'catalog' && typeof input.catalogImageId === 'string'
            ? input.catalogImageId.trim()
            : null;
    if (input.imageSource === 'catalog' && !catalogImageId) {
        return {success: false, error: 'Choose a catalog image.'};
    }
    if (
        typeof input.clientRequestId !== 'string' ||
        !input.clientRequestId ||
        input.clientRequestId.length > 160
    ) {
        return {success: false, error: 'Invalid creation request ID.'};
    }
    return {
        success: true,
        title: input.title.trim(),
        imageSource: input.imageSource,
        catalogImageId,
        clientRequestId: input.clientRequestId,
    };
}

function gameIdFromPath(pathname: string) {
    const match = /^\/api\/persisted-games\/([^/]+)$/.exec(pathname);
    return match ? decodeURIComponent(match[1]!) : null;
}

function publicGame(row: GameRow) {
    return {
        gameId: row.gameId,
        title: row.title,
        imageSource: row.imageSource,
        ...(row.catalogImageId ? {catalogImageId: row.catalogImageId} : {}),
        state: row.state,
        createdAt: new Date(row.createdAt).toISOString(),
        updatedAt: new Date(row.updatedAt).toISOString(),
    };
}

function clientIp(request: Request, env: PersistedWorkerEnv) {
    return (
        request.headers.get('cf-connecting-ip')?.trim() ||
        env.PERSISTED_GAME_DEV_CLIENT_IP ||
        'unknown'
    );
}

async function readJson(request: Request): Promise<unknown> {
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
        return null;
    try {
        return await request.json();
    } catch {
        return null;
    }
}

function json(input: unknown, status = 200, headers: HeadersInit = {}) {
    return new Response(JSON.stringify(input), {
        status,
        headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            ...headers,
        },
    });
}

function constantTimeEqual(left: string, right: string) {
    const length = Math.max(left.length, right.length);
    let difference = left.length ^ right.length;
    for (let index = 0; index < length; index++)
        difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
    return difference === 0;
}

function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}

function logEvent(event: string, fields: Record<string, unknown>) {
    console.log(JSON.stringify({event, ...fields}));
}

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
}
