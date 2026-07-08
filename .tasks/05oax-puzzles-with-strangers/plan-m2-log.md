# Plan M2 Progress Log

## Phase 1: Generic Saved Jigsaw Sessions

- Files changed:
  - `examples/react-crdt/src/apps/jigsaw-strangers/types.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/privateGame.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersHome.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersJoining.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersSavedGames.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/meshSession.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- Implemented generic `JigsawGameSession` with `visibility`, optional public lobby timestamps, public/private creation helpers, and generic save/list/load/delete APIs.
- Preserved private persistence compatibility: legacy `private-game` records load as private, and `listSavedPrivateJigsawGames()` keeps the old summary shape.
- Saved Games now lists both private and public local saves and resumes public saves through the same board path without requiring an online bootstrap peer.
- Home and create routes now expose public/private creation entry points; public create still uses local-only play until lobby lifecycle is wired.
- Tests run:
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- Result: passed, 32 tests.
- Issues/workarounds:
  - Initial compatibility break: private summary wrappers exposed new `visibility` field and old tests expected `Resumed locally`; fixed by stripping generic fields in the private wrapper and preserving legacy labels.
  - Test environment still logs known jsdom canvas/WebRTC limitations during board rendering, but the focused suite passes.
- Follow-up risks:
  - Public create currently permits uploads until Phase 2 catalog work removes upload for public games.
  - `public-lobby` route is temporarily wired to home until Phase 5 adds the real lobby screen.

## Phase 2: Catalog Images And Attribution

- Files changed:
  - `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
  - `examples/react-crdt/src/apps/jigsaw/jigsawImageProcessing.ts`
  - `examples/react-crdt/src/apps/jigsaw/model.ts`
  - `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/catalogImages.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/catalogImageProcessing.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/catalogImages.test.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/jigsawStrangers.css`
- Added a client-side NASA ISS wallpaper catalog with three image-only desktop wallpaper entries: Aurora Glow, Stormy Skies, and A Glowing River.
- Added catalog image fetch/processing that reuses the existing canvas resize/encode path and attaches `catalogAttribution` to `JigsawImageArtifact`.
- Extended image artifact validation/normalization to preserve attribution.
- Private create now supports upload, stock colors, preset image, and random preset image. Public create exposes preset/random only and has no file upload control.
- In-game screen renders catalog attribution from the loaded image artifact; lobby/public list screens still do not expose image metadata.
- Tests run:
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers examples/react-crdt/src/apps/jigsaw`
- Result: passed, 189 tests.
- Issues/workarounds:
  - NASA source page was checked directly because catalog metadata depends on the current page contents and direct image links.
  - UI tests needed selector updates because the new `Image source` label intentionally contains the word "Image".
- Follow-up risks:
  - Catalog processing depends on browser `fetch`, image decode, and canvas APIs; jsdom tests validate metadata/normalization but do not perform a real NASA image fetch/decode.
  - Direct NASA image URLs may change if NASA reorganizes the wallpaper page.

## Phase 3: Lobby Server Package

- Files changed:
  - `examples/jigsaw-strangers-lobby/package.json`
  - `examples/jigsaw-strangers-lobby/tsconfig.json`
  - `examples/jigsaw-strangers-lobby/src/bun-shim.d.ts`
  - `examples/jigsaw-strangers-lobby/src/store.ts`
  - `examples/jigsaw-strangers-lobby/src/store.bun.ts`
  - `examples/jigsaw-strangers-lobby/src/protocol.ts`
  - `examples/jigsaw-strangers-lobby/src/protocol.bun.ts`
  - `examples/jigsaw-strangers-lobby/src/index.ts`
  - `examples/jigsaw-strangers-lobby/src/cli.ts`
  - `examples/jigsaw-strangers-lobby/src/store.bun.test.ts`
  - `examples/jigsaw-strangers-lobby/src/protocol.bun.test.ts`
  - `examples/jigsaw-strangers-lobby/src/protocol.live.bun.test.ts`
- Added a dedicated Bun/SQLite lobby package with WAL, schema setup, public game create/list/join/peer/archive behavior, request validation, image-field rejection, body-size cap, and local-dev CORS.
- Store enforces 20-minute expiry, 10 join slots including creator, 60-second peer freshness, 1-create-per-minute IP limit, and 500 active games.
- Tests run:
  - `bun test`
  - `bun run typecheck`
- Result: both passed. `bun test` reports `Error connecting to agent: Operation not permitted` before test output in this sandbox, but tests still run and pass.
- Issues/workarounds:
  - Initial `bunfig.toml` with `preload = []` was invalid for this Bun version; removed the file.
  - Initial create path inserted `creatorPeerId` through a helper expecting `peerId`; fixed mapping and added passing coverage.
  - Typecheck could not find external Bun type definitions; added a minimal local `bun-shim.d.ts` for runtime APIs used by production source and excluded test files from production typecheck.
- Follow-up risks:
  - The package currently relies on environment variables and process management notes still need deployment documentation in Phase 8.

## Phase 4: Lobby Client And Dev Proxy

- Files changed:
  - `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyTypes.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.test.ts`
  - `examples/react-crdt/vite.jigsaw-strangers.config.ts`
- Added browser lobby client with same-origin `/api` default, optional `VITE_JIGSAW_LOBBY_URL` override, URL construction, structured error handling, and image-field rejection in requests/responses.
- Added Vite dev proxy from `/api` to `http://127.0.0.1:8788`.
- Tests run:
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.test.ts`
- Result: passed, 4 tests.
- Issues/workarounds:
  - Initial response image scanner skipped arrays; fixed recursive array traversal.
  - URL test initially returned list-shaped JSON for all endpoints; fixed test mock to return endpoint-specific response shapes.
- Follow-up risks:
  - Client is not yet wired to UI lifecycle until Phases 5 and 6.

## Phase 5: Public Routes And Screens

- Files changed:
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicLobby.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- Added Public Lobby screen with loading, empty, error, refresh, create-public action, and dense game rows showing only board type, surface, tabs, piece count, join count, max players, and time remaining.
- Wired home entry points for create private, create public, public lobby, and saved games.
- Added `joining-public` navigation target; full public join lifecycle is intentionally deferred to Phase 6.
- Tests run:
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- Result: passed, 20 tests.
- Issues/workarounds:
  - Added `setPublicLobbyClientForTests()` to keep lobby screen tests deterministic without live HTTP.
- Follow-up risks:
  - `joining-public` currently shows a placeholder error until Phase 6 implements lobby admission and mesh bootstrap.

## Phase 6: Public Create, Join, Resume, And Heartbeats

- Files changed:
  - `examples/react-crdt/src/apps/jigsaw-strangers/types.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/privateGame.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicJoining.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicLobby.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- Public sessions now persist image-free lobby metadata (`boardType`, `surface`, `tabs`, `pieceCount`) so registration can happen after PeerJS opens.
- Public create flow registers with the lobby only after a local PeerJS id exists, stores returned public timestamps, and remains playable/invite-only if registration fails.
- Public resume opens the normal board path immediately and heartbeats if the saved lobby expiry is still active.
- Public join now calls lobby `join`, bootstraps the PeerJS mesh from returned peers, saves accepted snapshots/artifacts as public local sessions, and upserts the local peer when available.
- Heartbeat/upsert runs roughly every 25 seconds while the public lobby record is active and on return to visible; it does not run for private games or expired public records.
- Tests run:
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers`
- Result: passed, 68 tests.
- Issues/workarounds:
  - Added `publicLobby` metadata to the saved session model; it intentionally excludes image identity, URLs, and attribution.
  - Real public create/join behavior still needs multi-browser verification because jsdom cannot exercise WebRTC/PeerJS or browser image decode.
- Follow-up risks:
  - Public create with preset image depends on live image fetch/CORS and browser canvas APIs; needs manual verification.
  - Lobby registration/heartbeat failures are intentionally non-fatal and surface as invite-only/local play.

## Phase 7: Attribution And UI Polish

- Files changed:
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/jigsawStrangers.css`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersSavedGames.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicLobby.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- Catalog attribution renders in-game from loaded artifacts and remains out of the public lobby.
- Saved Games labels public saves as local saved public games, distinct from active public lobby entries.
- Public lobby rows remain metadata-only and do not render image title, preview, URL, catalog id, or attribution.
- Tests run:
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- Result: passed, 21 tests.
- Issues/workarounds:
  - Mobile/header fit still requires manual browser verification because jsdom does not validate layout overlap.
- Follow-up risks:
  - Attribution is intentionally unobtrusive and fixed-position; verify on small mobile viewports during manual checks.

## Phase 8: Verification And Deployment Prep

- Files changed:
  - `.tasks/05oax-puzzles-with-strangers/plan-m2-log.md`
- Tests/checks run:
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers examples/react-crdt/src/lib/peerjs/meshProtocol.test.ts examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.test.ts`
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw`
  - `cd examples/jigsaw-strangers-lobby && bun test`
  - `cd examples/jigsaw-strangers-lobby && bun run typecheck`
  - `cd examples/react-crdt && npm run build:jigsaw-strangers`
  - `git diff --check`
  - `curl -I http://127.0.0.1:5177/jigsaw-strangers.html`
  - `curl -s http://127.0.0.1:18888/health`
- Result:
  - Focused frontend/PeerJS suite passed: 13 files, 82 tests.
  - Jigsaw suite passed: 12 files, 197 tests.
  - Lobby Bun suite passed: 14 tests.
  - Lobby typecheck passed.
  - `build:jigsaw-strangers` passed; Vite emitted a chunk-size warning for the main JS bundle.
  - `git diff --check` passed.
  - Local Vite page returned HTTP 200; lobby health returned `{"ok":true}`.
- Issues/workarounds:
  - `build:jigsaw-strangers` initially failed because public lobby peers can omit `actor` while mesh bootstrap peers require one; fixed by filtering bootstrap peers without actor before passing to the mesh.
  - Bun commands print `Error connecting to agent: Operation not permitted` in this sandbox before normal output, but still execute successfully.
- Skipped manual checks:
  - Multi-browser public create/join with live PeerJS.
  - Public preset image fetch/decode against NASA URLs.
  - Public resume after all other browsers close.
  - 20-minute expiry and 10-join disappearance in a live browser session.
  - Mobile viewport create/join/play/header overlap checks.
- Deployment notes:
  - Static frontend build output is `examples/react-crdt/dist-jigsaw-strangers`.
  - Bun lobby runs from `examples/jigsaw-strangers-lobby` and serves `/api` plus `/health`.
  - Production should run the Bun process behind nginx/systemd, route `/api/` to the Bun port, and set a persistent `JIGSAW_LOBBY_DB`.
  - Relevant environment variables: `PORT` or `JIGSAW_LOBBY_PORT`, `JIGSAW_LOBBY_DB`, `JIGSAW_LOBBY_ALLOWED_ORIGIN`, and `NODE_ENV=production`.

## Follow-up: Public Lobby Active User Count

- Files changed:
  - `examples/jigsaw-strangers-lobby/src/store.ts`
  - `examples/jigsaw-strangers-lobby/src/store.bun.ts`
  - `examples/jigsaw-strangers-lobby/src/store.bun.test.ts`
  - `examples/jigsaw-strangers-lobby/src/protocol.bun.test.ts`
  - `examples/jigsaw-strangers-lobby/README.md`
  - `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyTypes.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.test.ts`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicLobby.tsx`
  - `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- Added `activePeerCount` to lobby game responses and frontend validation. `joinCount` remains consumed join slots for capacity; `activePeerCount` is computed from recent peer heartbeats.
- Public Lobby now displays `Active` separately from `Slots`.
- Added regression coverage for the observed bug: after a second peer consumes a slot and then stops heartbeating, the game can still have `joinCount: 2` while `activePeerCount: 1`.
- Tests run:
  - `cd examples/jigsaw-strangers-lobby && bun run test`
  - `cd examples/jigsaw-strangers-lobby && bun run typecheck`
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.test.ts examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
  - `JIGSAW_LOBBY_TEST_URL=http://127.0.0.1:18888 bun run test:live`
- Result: passed.
- Issues/workarounds:
  - Initially used `rows.map(rowToLobbyEntry)` after adding an optional second mapper argument; `Array.map` passed the row index as `activePeerCount`, producing zero for the first listed game. Fixed by wrapping the mapper.
  - `bun test` without file arguments also runs `protocol.live.bun.test.ts`, which fails unless a live lobby is already running at `JIGSAW_LOBBY_TEST_URL` or `127.0.0.1:8788`.

## Superseded Follow-up: Full Games Use Active Peer Count

- Files changed:
  - `examples/jigsaw-strangers-lobby/src/store.bun.ts`
  - `examples/jigsaw-strangers-lobby/src/store.bun.test.ts`
  - `examples/jigsaw-strangers-lobby/README.md`
- Intermediate change that made full-game checks use recent heartbeat count (`activePeerCount >= maxPlayers`) instead of historical `joinCount >= maxPlayers`.
- This behavior was superseded by the later distinct-PeerJS-id archive policy below. The durable rule is now: once the lobby records `maxPlayers` distinct peer ids, it archives the game and deletes lobby peer rows.
- Tests run:
  - `cd examples/jigsaw-strangers-lobby && bun run test`
  - `cd examples/jigsaw-strangers-lobby && bun run typecheck`
  - `JIGSAW_LOBBY_TEST_URL=http://127.0.0.1:18888 bun run test:live`
- Result: passed.
- Issues/workarounds:
  - `joinCount` still increments on every admitted join, so it can exceed `maxPlayers`; this is now intentional accounting rather than capacity enforcement.

## Follow-up: Archive Full Games And Drop Lobby Peer Rows

- Files changed:
  - `examples/jigsaw-strangers-lobby/src/store.bun.ts`
  - `examples/jigsaw-strangers-lobby/src/store.bun.test.ts`
  - `examples/jigsaw-strangers-lobby/README.md`
- Changed full-game closure to use the number of distinct PeerJS ids recorded in `game_peers`. Once a game reaches `maxPlayers` distinct peer ids, the lobby archives it and deletes its lobby peer rows.
- Existing browser-to-browser PeerJS mesh connections are intentionally not disconnected by the lobby; the server only stops advertising, admitting, and heartbeating the full game.
- Tests run:
  - `cd examples/jigsaw-strangers-lobby && bun run test`
  - `cd examples/jigsaw-strangers-lobby && bun run typecheck`
- Result: passed.
- Issues/workarounds:
  - Throwing `full` inside the SQLite transaction rolled back the archive and cleanup. Fixed by returning a full sentinel from the transaction, committing cleanup, then throwing the store error after the transaction completes.
