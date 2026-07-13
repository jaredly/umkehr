# Implementation Log: Server-Agnostic Peer Mesh Lobby

## 2026-07-09

### Baseline

- Started from a tree where the lobby hardening work is already present in the server baseline:
  - admission tokens exist in the Bun store/protocol tests;
  - protocol-level rate limiting and trusted-proxy handling exist;
  - the public `/api/games/:gameId/archive` route returns `404`;
  - stale/retention cleanup exists in the store.
- The server is still jigsaw-shaped:
  - request/response types expose `boardType`, `surface`, `tabs`, `pieceCount`, and `joinCount`;
  - SQLite schema stores jigsaw fields as columns;
  - React public lobby types/client/UI still require jigsaw fields.
- Issue to preserve while genericizing: the store still has an `archiveGame` method used by store tests as an internal helper even though the public archive API is removed.

### Phase 1-4: Rename, Config, Generic Server Contract

- Renamed the lobby package directory from `examples/jigsaw-strangers-lobby` to `examples/peer-mesh-lobby`.
- Added `src/config.ts` with:
  - default `jigsaw` kind config;
  - kind `title`;
  - `joinUrlPattern` with `{id}`;
  - lifecycle limits for max players, join window, peer heartbeat TTL, stale archive, and retention.
- Replaced the jigsaw-specific server contract with generic `kind` plus display-only `metadata`.
  - Metadata is restricted to at most 10 string-valued fields.
  - `joinCount`, `boardType`, `surface`, `tabs`, and `pieceCount` are removed from the server response contract.
- Reworked SQLite storage so `public_games` stores `kind` and `metadata_json` instead of jigsaw-specific columns.
- Store operations now use the current kind config for expiration, freshness, full-game checks, stale archive, and retention.
- Added `GET /api/kinds` and `GET /api/games?kind=...`.
- Kept the internal `archiveGame` class helper for store tests, but the public archive route remains absent.
- Verification: `bun test src/config.bun.test.ts src/store.bun.test.ts src/protocol.bun.test.ts` passes in `examples/peer-mesh-lobby`.
- Issue: Bun printed `Error connecting to agent: Operation not permitted` before the passing test run. It did not affect test execution.

### Phase 5-6: Generic React Lobby Client And Jigsaw Migration

- Added reusable generic lobby types/client under `examples/react-crdt/src/lib/peerjs/`.
- Kept the old jigsaw `publicLobbyClient.ts` and `publicLobbyTypes.ts` files as app-level wrappers/aliases around the generic client.
- Updated the jigsaw public lobby UI to call `listGames({kind: 'jigsaw'})` and render from string display metadata.
- Updated public game creation to send `{kind: 'jigsaw', metadata}` explicitly.
- Updated public join/save flow to persist generic jigsaw display metadata rather than server-owned jigsaw fields.
- Updated saved-session validation for the new `publicLobby: {kind: 'jigsaw', metadata}` shape.
- Updated Playwright helper/config references to the renamed lobby directory and `VITE_PEER_MESH_LOBBY_URL`.
- Verification: `npm exec vitest -- run src/apps/jigsaw-strangers/publicLobbyClient.test.ts src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx` passes in `examples/react-crdt`.

### Phase 7-9: Tests, Docs, Verification

- Replaced the lobby README with generic peer mesh lobby documentation covering config, API routes, display metadata, env vars, and disposable old SQLite files.
- Updated Playwright helpers to prefer generic peer mesh lobby names while keeping old jigsaw helper/env aliases for compatibility.
- Fixed an E2E expectation that still looked for `9 piece Voronoi`; the current default public game renders from generic metadata as `9 piece Rectangular`, so the test now locates the public game heading by piece count inside the active public games list.
- Verification:
  - `bun run test` passes in `examples/peer-mesh-lobby`.
  - `bun run typecheck` passes in `examples/peer-mesh-lobby`.
  - `npx tsc -p tsconfig.json --noEmit` passes in `examples/react-crdt`.
  - `npm exec vitest -- run src/apps/jigsaw-strangers/publicLobbyClient.test.ts src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx` passes in `examples/react-crdt`.
  - `npm exec playwright -- test -c playwright.config.ts tests/peerjs/jigsaw-strangers-public-smoke.spec.ts tests/peerjs/jigsaw-strangers-invite.spec.ts -g public` passes in `examples/react-crdt`.
- Issues and workarounds:
  - Bun consistently printed `Error connecting to agent: Operation not permitted` before test/typecheck commands. The commands still exited successfully.
  - The first Playwright command used the package script with extra path arguments, which expanded into the broader PeerJS suite. That broad run exposed unrelated PeerJS timeouts and the stale public-lobby label assertion. The final verification used a direct Playwright command filtered to public-lobby cases.
  - The first direct Playwright run failed in the sandbox with `listen EPERM` on `127.0.0.1:5173`; rerunning with approval allowed the local Vite dev server to bind and the focused suite passed.
