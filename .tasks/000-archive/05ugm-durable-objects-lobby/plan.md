# Plan: Cloudflare Durable Objects Peer Mesh Lobby

## Decisions

- Keep the Worker as another runtime target inside `examples/peer-mesh-lobby`.
- Preserve the existing public HTTP API exactly:
  - `GET /health`
  - `GET /api/kinds`
  - `GET /api/games?kind=...`
  - `POST /api/games`
  - `POST /api/games/:gameId/join`
  - `POST /api/games/:gameId/resume`
  - `POST /api/games/:gameId/peers`
- Use one SQLite-backed Durable Object named something stable like `global`.
- Keep cleanup opportunistic. Do not add Durable Object alarms in this pass.
- Use Cloudflare rate limiting for protocol-level abuse controls in the Worker deployment. Do not build a SQLite-backed Worker rate limiter now.
- Keep the existing store-level create backstop in SQL, since that is part of lobby semantics and already uses `creator_ip`.
- Load production Worker config from Wrangler env JSON.
- Start Cloudflare storage empty. Do not migrate Bun SQLite data.
- Use `pnpm` for Cloudflare dev/test dependencies.
- Trust `CF-Connecting-IP` for Worker client IP. Ignore `X-Forwarded-For` unless a dedicated local/dev fallback is added.
- Add Worker tests and make them an expected verification path for this feature.

## Phase 1: Shared Runtime Boundaries

Goal: extract the code that both Bun and Cloudflare need without changing behavior.

Tasks:

1. Extract the SQLite schema from `src/store.bun.ts` into a shared module, for example `src/schema.ts`.
   - Export `schemaSql`.
   - Keep the schema identical to the current Bun schema.
   - Update `SqlitePublicLobbyStore` to import it.
2. Extract admission token helpers behind a small runtime-neutral interface.
   - Keep Bun implementation backed by `node:crypto`.
   - Add a Worker implementation backed by Web Crypto later.
   - Avoid async work inside SQL transactions.
3. Add a config helper that can parse config from unknown input, not just file text.
   - Existing `parseLobbyConfig` remains the core validator.
   - Add a helper for env values shaped as a JSON object or JSON string.
4. Keep `protocol.ts` as the shared HTTP layer.
   - Do not fork route validation.
   - Keep CORS, JSON body validation, origin checks, metadata checks, and error shape in one place.

Verification:

- Run the current Bun tests after extraction:
  - `cd examples/peer-mesh-lobby && bun test`
  - `cd examples/peer-mesh-lobby && bun run typecheck`

## Phase 2: Cloudflare Package And Config

Goal: make `examples/peer-mesh-lobby` able to build and test a Worker target without breaking Bun scripts.

Tasks:

1. Add Cloudflare dev dependencies with `pnpm`.
   - `wrangler`
   - `@cloudflare/workers-types`
   - `@cloudflare/vitest-pool-workers`
   - `vitest` if the package needs its own local test runner instead of relying on the root version
2. Decide the minimal workspace/package setup needed for pnpm.
   - If pnpm does not currently treat `examples/peer-mesh-lobby` as a workspace package, update workspace config or document local package commands clearly.
   - Keep existing Bun scripts intact.
3. Add `wrangler.jsonc` in `examples/peer-mesh-lobby`.
   - `main`: `src/index.worker.ts`
   - Durable Object binding: `PEER_MESH_LOBBY`
   - SQLite migration: `new_sqlite_classes`
   - Vars for default local config and allowed origins.
4. Add Worker TypeScript support.
   - Add Worker types to the relevant tsconfig or create a worker-specific tsconfig.
   - Avoid leaking Cloudflare globals into Bun-only typechecks if that creates conflicts.
5. Add scripts to `examples/peer-mesh-lobby/package.json`.
   - `dev:worker` for `wrangler dev`
   - `test:worker` for Worker runtime tests
   - `typecheck:worker` if a separate tsconfig is used

Verification:

- `cd examples/peer-mesh-lobby && pnpm exec wrangler --version`
- `cd examples/peer-mesh-lobby && pnpm run typecheck:worker`

## Phase 3: Worker Entrypoint

Goal: route Worker requests through the existing protocol and a global Durable Object.

Tasks:

1. Add `src/index.worker.ts`.
2. Export `PeerMeshLobbyDurableObject`.
   - Extend `DurableObject<Env>`.
   - Run schema initialization in the constructor with `ctx.blockConcurrencyWhile`.
   - Instantiate the Cloudflare store with `this.ctx.storage`.
   - Call shared `handleLobbyRequest`.
3. Add the top-level Worker fetch handler.
   - Get the Durable Object with `env.PEER_MESH_LOBBY.getByName("global")`.
   - Forward the original request to `stub.fetch(request)`.
4. Build Worker protocol options.
   - Parse allowed origins from env.
   - Parse lobby config from env JSON, falling back to `defaultLobbyConfig`.
   - Pass `clientIp` from `CF-Connecting-IP`.
   - Use a local/dev fallback only when Cloudflare headers are absent.
   - Pass `rateLimiter: false`; use Cloudflare platform rate limiting outside application code.
5. Keep same API paths and response shape.
   - No Worker-only route layout.
   - No static asset handling in this pass.

Verification:

- Start `wrangler dev` locally.
- `curl /health`.
- `curl /api/kinds`.

## Phase 4: Cloudflare Store

Goal: implement `PublicLobbyStore` against SQLite-backed Durable Object storage with parity to the Bun store.

Tasks:

1. Add `src/store.cloudflare.ts`.
   - Accept `DurableObjectStorage` or an object exposing `transactionSync` plus `sql`.
   - Implement `PublicLobbyStore`.
2. Port query helpers from `store.bun.ts`.
   - Convert `.get()` calls to `sql.exec(...).toArray()[0] ?? null` unless exactly one row is guaranteed.
   - Convert `.all()` calls to `sql.exec(...).toArray()`.
   - Convert `.run()` calls to `sql.exec(...)`.
   - Consume every cursor synchronously before any `await`.
3. Port transactional methods.
   - `createGame`
   - `joinGame`
   - `resumeGame`
   - `upsertPeer`
   - `archiveGame` if kept as an internal store method
4. Port cleanup behavior unchanged.
   - `archiveFullGamesSync`
   - `archiveInactiveGamesSync`
   - `purgeOldGamesSync`
   - No alarms.
5. Implement Worker crypto.
   - Generate admission tokens with `crypto.getRandomValues`.
   - Hash admission tokens with `crypto.subtle.digest("SHA-256", ...)`.
   - Compute hashes before entering `transactionSync`.
6. Preserve store-level create limiting.
   - Keep `creator_ip` and recent-create checks.
   - Use `CF-Connecting-IP` as the durable creator IP source in Worker requests.
7. Preserve current error semantics.
   - Throw `LobbyStoreError` with the same codes as Bun.
   - Let `protocol.ts` map those to the same status codes and JSON errors.

Verification:

- Worker store tests cover the same behavior as `store.bun.test.ts` for the critical flows.
- Bun store tests still pass.

## Phase 5: Worker Tests

Goal: prove the Worker target works in the Cloudflare runtime and stays behavior-compatible with Bun.

Tasks:

1. Add a Worker Vitest config, for example `vitest.worker.config.ts`.
   - Use `@cloudflare/vitest-pool-workers`.
   - Point it at `wrangler.jsonc`.
2. Add Worker environment test typing.
   - Provide an `Env` type for the Durable Object binding and vars.
   - Include the Worker config/test files in the worker tsconfig.
3. Add Durable Object integration tests.
   - Exercise the top-level Worker fetch handler where possible.
   - Exercise the Durable Object through its binding for direct state isolation tests if useful.
4. Cover protocol parity:
   - health
   - kinds
   - create/list/join/resume/upsert
   - kind filtering
   - metadata validation
   - image-field rejection
   - admission token binding
   - full-game archival
   - stale cleanup
   - missing/expired/archived errors
5. Cover Worker-specific behavior:
   - config from JSON env var
   - `CF-Connecting-IP` used for create rate limiting
   - no `X-Forwarded-For` trust by default
   - no in-process protocol rate limiter in Worker mode
6. Decide how required the script should be.
   - At minimum, document `pnpm run test:worker`.
   - Prefer including it in the package's full verification script once stable.

Verification:

- `cd examples/peer-mesh-lobby && pnpm run test:worker`
- `cd examples/peer-mesh-lobby && bun test`

## Phase 6: Live Worker Smoke

Goal: make the same HTTP contract usable from a running Worker dev server.

Tasks:

1. Add or adapt a live protocol test for `wrangler dev`.
   - Reuse the existing `PEER_MESH_LOBBY_TEST_URL` convention where practical.
   - Keep the Bun live test intact.
2. Add a local manual smoke path.
   - Start `wrangler dev`.
   - Create a game with the existing JSON body.
   - List games.
   - Join the game.
   - Upsert a peer with the returned admission token.
3. Confirm React client compatibility.
   - Point `VITE_PEER_MESH_LOBBY_URL` at the Worker dev URL.
   - No React code changes should be needed if the API contract is preserved.

Verification:

- Worker live protocol smoke passes.
- Existing React public lobby flow can point at Worker dev without type or response-shape changes.

## Phase 7: Documentation

Goal: document the new runtime target and the intentional differences from Bun.

Tasks:

1. Update `examples/peer-mesh-lobby/README.md`.
   - Keep Bun/SQLite deployment docs.
   - Add Worker/Durable Object local development.
   - Add Worker deployment notes.
   - Explain that Cloudflare storage starts empty; no SQLite migration is provided.
2. Document Worker config.
   - Env JSON config shape.
   - Allowed origins.
   - `CF-Connecting-IP` behavior.
3. Document rate limiting.
   - Store-level create backstop remains in code.
   - Protocol-level/public abuse controls should be configured with Cloudflare rate limiting rules for Worker deployments.
4. Document cleanup.
   - Opportunistic cleanup only.
   - No Durable Object alarms in this version.
5. Document verification commands.
   - Bun tests/typecheck.
   - Worker tests/typecheck.
   - Live smoke command, if added.

## Phase 8: Final Verification

Goal: leave both runtime targets working and make failures easy to diagnose.

Required checks:

1. Bun lobby:
   - `cd examples/peer-mesh-lobby && bun test`
   - `cd examples/peer-mesh-lobby && bun run typecheck`
2. Worker lobby:
   - `cd examples/peer-mesh-lobby && pnpm run test:worker`
   - `cd examples/peer-mesh-lobby && pnpm run typecheck:worker`
3. Live smoke:
   - `cd examples/peer-mesh-lobby && pnpm run dev:worker`
   - `PEER_MESH_LOBBY_TEST_URL=<worker-dev-url> bun test src/protocol.live.bun.test.ts`
4. React compatibility, if touched:
   - Run the existing jigsaw public lobby unit/e2e tests that use `VITE_PEER_MESH_LOBBY_URL`.

## Expected File Changes

- `examples/peer-mesh-lobby/package.json`
- `examples/peer-mesh-lobby/wrangler.jsonc`
- `examples/peer-mesh-lobby/tsconfig.json`
- `examples/peer-mesh-lobby/src/index.worker.ts`
- `examples/peer-mesh-lobby/src/store.cloudflare.ts`
- `examples/peer-mesh-lobby/src/schema.ts`
- `examples/peer-mesh-lobby/src/config.ts`
- `examples/peer-mesh-lobby/src/store.bun.ts`
- `examples/peer-mesh-lobby/src/*.worker.test.ts`
- `examples/peer-mesh-lobby/vitest.worker.config.ts`
- `examples/peer-mesh-lobby/README.md`
- `pnpm-lock.yaml`
- Possibly `pnpm-workspace.yaml` if needed to make pnpm manage the example cleanly.

## Non-Goals

- No public API redesign.
- No per-game Durable Object sharding.
- No D1 dependency.
- No static asset hosting in the lobby Worker.
- No Bun SQLite to Durable Object data migration.
- No Durable Object alarms.
- No app-level SQLite-backed route rate limiter for the Worker.
