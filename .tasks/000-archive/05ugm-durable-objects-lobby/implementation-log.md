# Implementation Log: Cloudflare Durable Objects Peer Mesh Lobby

## 2026-07-09

### Phase 1: Shared Runtime Boundaries

- Started by extracting shared pieces needed by both Bun and Cloudflare runtimes.
- Added `src/schema.ts` so Bun and Worker stores can share the same SQLite schema.
- Added `src/admission.bun.ts` and updated the Bun store to use runtime-specific admission token helpers.
- Added `loadLobbyConfigFromEnvValue()` for Wrangler JSON/string env config parsing.
- Verification:
  - `bun run test` passed in `examples/peer-mesh-lobby`.
  - `bun run typecheck` passed in `examples/peer-mesh-lobby`.
- Issue: raw `bun test` also runs `src/protocol.live.bun.test.ts` and failed because no server was listening on `127.0.0.1:8788`. Workaround: use the package `bun run test` script for unit tests; live smoke tests need an explicit running lobby URL.

### Phase 2: Cloudflare Package And Config

- Added Cloudflare dev/test dependencies to `examples/peer-mesh-lobby` with `pnpm add -D`.
- Added `wrangler.jsonc` with a `PEER_MESH_LOBBY` SQLite Durable Object binding and env JSON config.
- Added `tsconfig.worker.json` for Worker-only typechecking.
- Added Worker scripts:
  - `dev:worker`
  - `test:worker`
  - `typecheck:worker`
- Updated `pnpm-workspace.yaml` so `examples/peer-mesh-lobby` is an explicit pnpm workspace package.
- Set `allowBuilds.esbuild: true`; pnpm otherwise failed install with `ERR_PNPM_IGNORED_BUILDS`.
- Verification:
  - `CI=true pnpm install` passed after adding the workspace package and approving `esbuild`.
  - `WRANGLER_LOG_PATH=/tmp/peer-mesh-lobby-wrangler.log ./node_modules/.bin/wrangler --version` reported `4.107.1`.
- Issues/workarounds:
  - `pnpm exec wrangler --version` initially tried to repair the workspace dependency tree and failed in a non-TTY context, then DNS failures left example symlinks pointing at missing store paths. Workaround: add the example to `pnpm-workspace.yaml`, rerun `CI=true pnpm install`, and call the package-local binary or scripts.
  - Wrangler tried to create logs under `/Users/jared/Library/Preferences/.wrangler`, which is outside the writable sandbox. Workaround: set `WRANGLER_LOG_PATH` to a file in `/tmp` in Worker scripts and verification commands.

### Phases 3-4: Worker Entrypoint And Durable Object Store

- Added `src/admission.cloudflare.ts` using Web Crypto for token generation and SHA-256 hashing.
- Added `src/store.cloudflare.ts`, a `PublicLobbyStore` implementation backed by SQLite-backed Durable Object storage.
- Added `initializeDurableObjectLobbyStorage()` to initialize `foreign_keys` and the shared schema inside the Durable Object.
- Added `src/index.worker.ts`:
  - top-level Worker fetch forwards to `env.PEER_MESH_LOBBY.getByName("global")`
  - Durable Object uses shared `handleLobbyRequest`
  - Worker config comes from env JSON/string values
  - client IP comes from `CF-Connecting-IP`, with a local dev fallback
  - protocol-level in-memory rate limiting is disabled with `rateLimiter: false`
- Updated the Bun `tsconfig.json` to exclude Worker-only files; Worker files are checked by `tsconfig.worker.json`.
- Verification:
  - `./node_modules/.bin/tsc -p tsconfig.worker.json --noEmit` passed.
  - `bun run typecheck` passed.
  - `bun run test` passed.
- Issue: the first Bun typecheck saw Worker-only globals such as `DurableObjectStorage` and `cloudflare:workers`. Workaround: split Bun and Worker typecheck scopes.

### Phase 5: Worker Tests

- Added `vitest.worker.config.ts` using `@cloudflare/vitest-pool-workers` and `wrangler.jsonc`.
- Added Worker runtime tests in `src/index.worker.vitest.ts`.
- Covered:
  - health and kind listing through the top-level Worker and Durable Object binding
  - create/list/join/resume/heartbeat response shape
  - `CF-Connecting-IP` as the store create-limit IP source
  - ignoring spoofed `X-Forwarded-For`
  - disabled in-process protocol rate limiting in Worker mode
  - image-field rejection
  - admission token binding to a single peer id
  - stale cleanup through direct Durable Object SQL storage with controlled timestamps
- Included Worker test/config files in `tsconfig.worker.json`.
- Verification:
  - `pnpm run typecheck:worker` passed.
  - `pnpm run test:worker` passed: 7 tests.
- Issues/workarounds:
  - Miniflare/Vitest needs to bind a local loopback listener. The sandbox denied this with `listen EPERM: operation not permitted 127.0.0.1`; rerunning `pnpm run test:worker` with approved elevated permissions passed.
  - Raw `bun test` discovered the first Worker test filename and failed to resolve `cloudflare:workers`. Workaround: rename the file to `src/index.worker.vitest.ts` and make the Worker Vitest config include `src/**/*.worker.vitest.ts`.

### Phase 6: Live Worker Smoke

- Extended `src/protocol.live.bun.test.ts` so the live smoke now creates, lists, joins, and heartbeats a lobby record.
- Kept the existing `PEER_MESH_LOBBY_TEST_URL` convention.
- Added `CF-Connecting-IP` to the live create request for Worker dev while retaining `X-Forwarded-For` for Bun-with-trusted-proxy smoke use.
- Gated the live test so raw `bun test` skips it unless `PEER_MESH_LOBBY_TEST_URL`, `JIGSAW_LOBBY_TEST_URL`, or an explicit live-test flag is set.
- Updated `test:live` to set `PEER_MESH_LOBBY_RUN_LIVE_TEST=1`.
- Verification:
  - Started `wrangler dev` on `http://127.0.0.1:8789`.
  - `PEER_MESH_LOBBY_TEST_URL=http://127.0.0.1:8789 bun run test:live` passed.
- Issues/workarounds:
  - The first live smoke ran before Wrangler printed its ready line and failed to open the socket. Workaround: wait for `[wrangler:info] Ready on ...` before running the smoke.
  - The sandbox also blocked the live test's loopback socket connection. Rerunning the smoke with approved elevated permissions passed.

### Phase 7: Documentation

- Updated `examples/peer-mesh-lobby/README.md`.
- Added Worker/Durable Object local development commands.
- Documented Worker env differences:
  - `PEER_MESH_LOBBY_CONFIG` is JSON object/string in Worker vars, not a Bun config file path.
  - Worker trusts `CF-Connecting-IP`.
  - Worker ignores `X-Forwarded-For`.
- Documented Cloudflare rate limiting expectations and retained SQL create backstop.
- Documented opportunistic cleanup and the intentional lack of Durable Object alarms.
- Documented that Cloudflare storage starts empty with no Bun SQLite migration path.

### Phase 8: Final Verification

- `bun test` passed: 32 pass, 1 skipped live smoke.
- `bun run test` passed: 32 tests.
- `bun run typecheck` passed.
- `pnpm run typecheck:worker` passed.
- `pnpm run test:worker` passed: 7 tests.
- `PEER_MESH_LOBBY_TEST_URL=http://127.0.0.1:8789 bun run test:live` passed against `wrangler dev`.
- Note: several commands printed `Error connecting to agent: Operation not permitted` before their normal output in the sandboxed shell. The commands still ran and passed/failures above reflect the actual tool exit status.
