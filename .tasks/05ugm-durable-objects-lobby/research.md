# Research: Cloudflare Durable Objects Peer Mesh Lobby

## Goal

Create a Cloudflare Worker / Durable Objects version of `examples/peer-mesh-lobby` while preserving the current public lobby behavior unless a small API or internal interface change materially improves the Cloudflare implementation.

The existing lobby is intentionally narrow: it stores public discovery metadata, admissions, and recent PeerJS bootstrap peers. It does not store game documents, CRDT updates, PeerJS mesh messages, images, previews, or artifacts. That model fits Durable Objects well.

## Current Code Shape

Relevant local files:

- `examples/peer-mesh-lobby/src/protocol.ts`
- `examples/peer-mesh-lobby/src/store.ts`
- `examples/peer-mesh-lobby/src/store.bun.ts`
- `examples/peer-mesh-lobby/src/index.ts`
- `examples/peer-mesh-lobby/src/config.ts`
- `examples/peer-mesh-lobby/src/protocol.bun.test.ts`
- `examples/peer-mesh-lobby/src/store.bun.test.ts`
- `examples/peer-mesh-lobby/README.md`
- `examples/react-crdt/src/lib/peerjs/lobbyClient.ts`
- `examples/react-crdt/src/lib/peerjs/lobbyTypes.ts`

The best portability point already exists:

```ts
export async function handleLobbyRequest(
    request: Request,
    store: PublicLobbyStore,
    options: LobbyProtocolOptions = {},
): Promise<Response>
```

`protocol.ts` only depends on standard `Request`, `Response`, `URL`, JSON, and the `PublicLobbyStore` interface. It already accepts `clientIp`, `allowedOrigins`, `devCors`, `now`, and an optional `LobbyRateLimiter`. That means a Worker implementation can reuse the HTTP protocol almost directly.

The Bun-specific parts are concentrated in:

- `src/index.ts`: `Bun.serve`, `process.env`, config file loading with `Bun.file`.
- `src/store.bun.ts`: `bun:sqlite`, `node:crypto`, SQLite transaction API, and the concrete schema.
- Tests named `*.bun.test.ts`.

The React client already points at a configurable `/api` base URL through `VITE_PEER_MESH_LOBBY_URL` and validates the generic lobby response shape. If the Worker preserves the existing HTTP contract, client changes should be limited to deployment configuration.

## Cloudflare Platform Notes

Verified against official Cloudflare docs on 2026-07-09.

- Durable Objects are a stateful Worker primitive with globally unique names and attached, strongly consistent storage. Cloudflare specifically describes them as suitable for collaborative applications, chat, multiplayer games, and coordination.
- SQLite-backed Durable Object storage is generally available. Cloudflare recommends new Durable Object namespaces use the SQLite storage backend.
- `ctx.storage.sql.exec()` is synchronous, supports `?` bindings, and can execute multiple semicolon-separated statements. Returned cursors should be fully consumed synchronously before any `await`.
- `ctx.storage.transactionSync()` wraps synchronous storage work in a transaction and rolls back if the callback throws. The callback cannot be async.
- `blockConcurrencyWhile()` is the right constructor-time tool for schema initialization or migrations that must complete before requests are handled.
- Durable Object namespaces can use `getByName("...")` for stable named objects; objects are created lazily when accessed.
- Each individual Durable Object is inherently single-threaded and has a documented soft limit around 1,000 requests per second. Horizontal scale comes from using many objects.
- Worker environment variables are read from the `env` parameter and can be text strings or JSON values in Wrangler config. Do not rely on `process.env` unless deliberately opting into Node compatibility.
- Workers Web Crypto provides `crypto.getRandomValues`, `crypto.randomUUID`, and `crypto.subtle.digest`; prefer that over `node:crypto` in Worker code.
- Cloudflare's recommended Durable Object test path is `@cloudflare/vitest-pool-workers`, which runs tests inside the Workers runtime with bindings and Durable Object APIs.

Sources:

- https://developers.cloudflare.com/durable-objects/
- https://developers.cloudflare.com/durable-objects/api/base/
- https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
- https://developers.cloudflare.com/durable-objects/api/namespace/
- https://developers.cloudflare.com/durable-objects/api/state/
- https://developers.cloudflare.com/durable-objects/platform/limits/
- https://developers.cloudflare.com/workers/configuration/environment-variables/
- https://developers.cloudflare.com/workers/runtime-apis/web-crypto/
- https://developers.cloudflare.com/durable-objects/examples/testing-with-durable-objects/

## Recommended Architecture

Start with one SQLite-backed Durable Object named something like `global`:

```ts
const stub = env.PEER_MESH_LOBBY.getByName("global");
return stub.fetch(request);
```

Inside the object:

```ts
export class PeerMeshLobbyDurableObject extends DurableObject<Env> {
    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        ctx.blockConcurrencyWhile(async () => {
            this.ctx.storage.sql.exec(schemaSql);
        });
    }

    async fetch(request: Request): Promise<Response> {
        const store = new DurableObjectPublicLobbyStore(this.ctx.storage, () => parseEnvConfig(this.env));
        return handleLobbyRequest(request, store, protocolOptionsFromRequest(request, this.env));
    }
}
```

This is the smallest port because the current SQLite schema is global. `GET /api/games`, IP create limits, active game caps, admission tokens, and cleanup all already assume one coherent database.

The one-object design is acceptable for an example lobby:

- `PUBLIC_ACTIVE_GAME_LIMIT` is only 500.
- Heartbeats are lightweight row upserts.
- The public API is discovery/admission only, not real-time game state transport.
- The code remains close to the Bun implementation, making behavior parity easier to test.

The main downside is centralization: all lobby traffic goes to one object in the location where that object lives. If this becomes a real production service with high public traffic, revisit sharding.

## Alternative Architectures

### Per-Game Durable Objects Plus Index Object

Use one index Durable Object for listings and create rate limits, then one Durable Object per `gameId` for admissions and peer heartbeats.

Pros:

- Better horizontal scale.
- Natural per-game isolation.
- Per-game hot spots do not block unrelated games.

Cons:

- Listing active games becomes cross-object or denormalized.
- Active peer counts in the index can go stale unless every game object reports changes.
- Cleanup and archive semantics become distributed.
- More code for little practical benefit at the current example scale.

This should be a later refactor, not the first port.

### D1 Plus Per-Game Durable Objects

Use D1 for global listing and Durable Objects for per-game admission/peer state.

Pros:

- Better global query surface.
- Avoids one global Durable Object bottleneck.

Cons:

- Adds another Cloudflare product and binding.
- More deployment setup.
- More consistency questions between D1 and per-game objects.

This is overbuilt for the current task.

## Implementation Sketch

Add Cloudflare-specific files without disturbing the Bun entrypoint:

- `examples/peer-mesh-lobby/src/index.worker.ts`
  - Worker fetch handler.
  - Durable Object class export.
  - Env parsing for allowed origins/config.
  - Client IP extraction from `CF-Connecting-IP` with conservative fallbacks.
- `examples/peer-mesh-lobby/src/store.cloudflare.ts`
  - Implements `PublicLobbyStore` using Durable Object storage and `SqlStorage`.
  - Reuses the current schema and query logic as much as possible.
  - Uses `ctx.storage.transactionSync()` around create/join/resume/upsert operations.
- `examples/peer-mesh-lobby/src/crypto.cloudflare.ts` or shared helpers
  - `randomAdmissionToken()` via `crypto.getRandomValues`.
  - `admissionTokenHash()` via `await crypto.subtle.digest("SHA-256", ...)`.
- `examples/peer-mesh-lobby/wrangler.jsonc`
  - `main: "src/index.worker.ts"`.
  - `compatibility_date`.
  - Durable Object binding.
  - SQLite Durable Object migration.
  - Wrangler vars for config and allowed origins.

The Wrangler binding shape should be close to:

```jsonc
{
  "name": "peer-mesh-lobby",
  "main": "src/index.worker.ts",
  "compatibility_date": "2026-07-09",
  "durable_objects": {
    "bindings": [
      {"name": "PEER_MESH_LOBBY", "class_name": "PeerMeshLobbyDurableObject"}
    ]
  },
  "migrations": [
    {"tag": "v1", "new_sqlite_classes": ["PeerMeshLobbyDurableObject"]}
  ],
  "vars": {
    "PEER_MESH_LOBBY_ALLOWED_ORIGINS": "https://jigsaw.example.com"
  }
}
```

## Required Code Changes

### Store Port

`store.bun.ts` cannot run in Workers because it imports `bun:sqlite` and `node:crypto`. The Cloudflare store should implement the same `PublicLobbyStore` interface but target `SqlStorage`.

Most SQL can stay the same. The differences are mechanical:

- `db.query(sql).get(...args)` becomes `sql.exec<Row>(sqlText, ...args).toArray()[0] ?? null` or `.one()` only when exactly one row is guaranteed.
- `db.query(sql).all(...args)` becomes `sql.exec<Row>(sqlText, ...args).toArray()`.
- `db.query(sql).run(...args)` becomes `sql.exec(sqlText, ...args)`.
- `db.transaction(() => {...})()` becomes `ctx.storage.transactionSync(() => {...})`.
- Always consume cursors before any `await`.

The current schema can be shared, but `schemaSql` is private in `store.bun.ts`. Extract it to a small `schema.ts` to avoid drift.

### Crypto Helpers

Current Bun code does this:

```ts
randomBytes(24).toString('base64url')
createHash('sha256').update(token).digest('hex')
```

In Workers, use Web Crypto instead. Because `crypto.subtle.digest` is async, compute token hashes before entering `transactionSync()`. Do not call async crypto from inside a transaction callback.

This may require making helper boundaries explicit:

```ts
const admissionToken = randomAdmissionToken();
const admissionHash = await admissionTokenHash(admissionToken);
return this.storage.transactionSync(() => {
    // synchronous SQL only
});
```

### Config Loading

`loadLobbyConfigFromJson(await Bun.file(configPath).text())` is not portable.

Recommended Worker config behavior:

- Keep `defaultLobbyConfig`.
- Add a helper that accepts either a JSON string or an already-parsed object from `env`.
- Support `PEER_MESH_LOBBY_CONFIG` as a Wrangler JSON var or string var.
- Support `PEER_MESH_LOBBY_ALLOWED_ORIGINS` as a comma-separated string for parity with Bun.

This avoids Node compatibility and keeps deployment declarative.

### Client IP

The protocol already accepts `clientIp`, so the Worker should pass it explicitly rather than relying on `trustProxy`.

Preferred order:

1. `CF-Connecting-IP`
2. first `X-Forwarded-For` value, only if we deliberately allow that fallback
3. a fixed local value for dev

This keeps Bun's proxy-trust behavior and Worker's edge behavior separate.

### Rate Limiting

There are two rate limit layers today:

- Store-level create limit: durable in SQLite (`creator_ip`, `created_at`).
- Protocol-level `MemoryLobbyRateLimiter`: best-effort in memory.

For the first Worker version, keeping an in-memory limiter field on the single Durable Object is probably fine for an example. It will reset when the object is evicted. If stronger abuse control matters, implement a SQLite-backed `LobbyRateLimiter` table in the Durable Object or use Cloudflare's platform rate limiting in front of the Worker.

### Cleanup

The current store runs `cleanupSync(now)` opportunistically during list/create/join/resume/upsert. That should port directly.

Durable Object alarms are optional. They would help purge old rows when the lobby receives no traffic, but they are not required to preserve visible behavior because expired/archived games are already hidden when requests arrive.

## API Surface

The public API does not need to change for the first Cloudflare version:

- `GET /health`
- `GET /api/kinds`
- `GET /api/games?kind=jigsaw`
- `POST /api/games`
- `POST /api/games/:gameId/join`
- `POST /api/games/:gameId/resume`
- `POST /api/games/:gameId/peers`

The internal API surface that may need small changes:

- Export or share `schemaSql`.
- Add runtime-specific crypto helpers rather than hard-coding `node:crypto` inside the store.
- Add config helpers that can parse `env` values, not just JSON files.
- Optionally add a tiny SQL adapter if we want to keep Bun and Cloudflare stores closer. Avoid over-abstracting at first; the SQL APIs are similar but not identical enough to make a generic adapter obviously worth it.

## Testing Plan

Keep the current Bun tests for the Bun store and protocol.

Add Worker-specific coverage:

- A Cloudflare runtime test that exercises the Durable Object through the Worker fetch handler.
- A store parity test that covers create/list/join/resume/upsert, admission token binding, full-game archival, stale cleanup, unknown kind behavior, and metadata rejection.
- A live protocol test can reuse `protocol.live.bun.test.ts` by pointing `PEER_MESH_LOBBY_TEST_URL` at `wrangler dev`.

Recommended test tooling:

- `@cloudflare/vitest-pool-workers` for direct Durable Object tests.
- `wrangler dev` for live smoke tests if we want the same end-to-end shape as the Bun lobby.

## Risks

- A single global Durable Object is simple but not horizontally scalable. It is probably correct for this example, but it is the main architectural tradeoff.
- Async hashing must happen outside `transactionSync()`. Accidentally awaiting inside transaction logic will not work.
- Cloudflare SQL cursors must not be held across `await` boundaries.
- Config loaded from Worker env will not update until deploy/config update; this differs from a Bun process reading a config file at startup but is acceptable.
- Protocol-level in-memory rate limiting is not durable across object eviction.
- Old local SQLite data does not migrate to Durable Object storage automatically.

## Open Questions

1. Is a single global Durable Object acceptable for the intended deployment, or should the first version invest in an index object plus per-game objects?
    - single object is fine
2. Should the Worker live inside `examples/peer-mesh-lobby` as another runtime target, or should it be a separate package such as `examples/peer-mesh-lobby-cloudflare`?
    - another runtime target sounds great
3. Should the public HTTP API remain exactly identical, or do we want a Cloudflare-specific route layout for static assets plus API routing?
    - same api would be great
4. Should protocol-level rate limiting be best-effort in-memory, Durable Object SQLite-backed, or delegated to Cloudflare rate limiting rules?
    - cloudflare rate limiting is fine probably
5. Should cleanup remain opportunistic, or should the Durable Object also schedule alarms to purge retained rows while idle?
    - opportunistic is fine
6. What should the production config source be: Wrangler JSON vars, plain string vars, checked-in config per environment, or a secret-backed value?
    - env json seems fine
7. Do we care about migrating any existing Bun SQLite lobby data into Cloudflare, or is the Durable Object namespace allowed to start empty?
    - no migration
8. Which package manager should own Cloudflare dev dependencies in this example: Bun, npm, or the repo's existing package workflow?
    - pnpm
9. Should `CF-Connecting-IP` always be trusted in the Worker version, and should `X-Forwarded-For` be ignored unless a dedicated dev flag enables it?
    - yeah that sounds fine
10. Do we want Worker tests to become required CI checks, or should they start as an optional script because they require new Cloudflare-specific dependencies?
    - yeah let's do worker tests
