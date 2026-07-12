# Research: Jigsaw Strangers Smoke Tests

## Goal

Add detailed smoke coverage for the "Puzzles With Strangers" app, especially public games where real browser contexts create, join, refresh, and continue playing through the lobby plus PeerJS mesh.

The most important user-facing behavior to pin down is tab refresh: a player who refreshes while in a game should be able to rejoin the same game with the saved puzzle state and reconnect to the remaining peers.

## Current Code Shape

Relevant app files:

- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicLobby.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/meshPersistence.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.ts`
- `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts`

Relevant server/test files:

- `examples/jigsaw-strangers-lobby/src/index.ts`
- `examples/jigsaw-strangers-lobby/src/store.bun.ts`
- `examples/jigsaw-strangers-lobby/src/protocol.ts`
- `examples/react-crdt/tests/peerjs/jigsaw-strangers-invite.spec.ts`
- `examples/react-crdt/tests/helpers/peer.ts`
- `examples/react-crdt/tests/helpers/lobby.ts`
- `examples/react-crdt/playwright.config.ts`

The app has a dedicated `jigsaw-strangers.html` entry point. The Playwright config starts Vite with:

- `VITE_UMKEHR_PEERJS_HOST=127.0.0.1`
- `VITE_UMKEHR_PEERJS_PORT=9000`
- `VITE_UMKEHR_PEERJS_PATH=/peerjs`
- `VITE_JIGSAW_LOBBY_URL=http://127.0.0.1:18888/api`

The tests themselves start the PeerJS server and, for public-game tests, a Bun/SQLite lobby server with a per-test SQLite database under `testInfo.outputPath(...)`.

## Current Behavior

Public game creation:

1. `JigsawStrangersCreate` creates and saves a local `JigsawGameSession` with `visibility: 'public'`.
2. `JigsawStrangersPlaying` opens PeerJS.
3. Once `localPeerId` exists, it calls `publicLobbyClient().createGame(...)`.
4. The lobby stores only metadata: game id, board type, surface, tabs, piece count, join counts, and recent peers. It rejects image-bearing payloads.
5. The board UI is withheld until public lobby setup succeeds, unless the user chooses `Continue unlisted` after a lobby error.

Public game joining:

1. `JigsawStrangersPublicLobby` lists `/api/games`.
2. `Join` routes to `{kind: 'joining-public', gameId}`.
3. `JigsawStrangersPublicJoining` calls `POST /api/games/:gameId/join`, loads any saved local session/mesh metadata, and connects through `usePeerJsMeshSync` to the returned bootstrap peers.
4. The joining browser saves the received snapshot and artifacts to IndexedDB once `onSnapshotReady` fires.
5. After play starts, public peers heartbeat through `POST /api/games/:gameId/peers` every 25 seconds and on visibility changes.

Private invite joining:

1. Invite URLs contain `game` and `peer`.
2. `JigsawStrangersJoining` rejects a self-invite when the invite peer matches the browser's last local peer id for that game.
3. Otherwise it opens PeerJS, connects to the invite peer, receives snapshot/artifacts, saves the game locally, and enters play.

Resume after a root-page load:

1. `JigsawStrangersApp` only derives URL route state from invite query params.
2. If there are saved local games and no invite params, it routes to `Saved Games`.
3. The user can click `Resume`, which loads the saved session and starts `JigsawStrangersPlaying`.
4. Resume uses saved mesh metadata as bootstrap hints and gets a fresh PeerJS id.

This means a hard reload of `/jigsaw-strangers.html` from an active game currently does not automatically return to the board. It should show `Saved Games` and require `Resume`. A smoke test can document that current behavior, but it does not match the strongest reading of "refreshing their tab should rejoin the game they were on."

## Existing Coverage

There is already useful coverage at several levels.

Unit and component tests:

- `JigsawStrangersApp.test.tsx`
  - home, create, saved games, public lobby list/errors, saved public game resume, self-invite rejection
  - public creation form hides upload controls
  - public setup does not mount the board before lobby setup
  - local board edits save back to IndexedDB
- `JigsawStrangersPlaying.test.tsx`
  - invite copy readiness and fallback
  - non-blocking mesh errors
  - chat/presence UI
  - public lobby create failure and `Continue unlisted`
- `privateGamePersistence.test.ts`
  - save/load/list/delete private and public sessions
  - artifact persistence and schema validation
- `meshPersistence.test.ts`
  - stable local actor
  - fresh local peer id persistence
  - saved known peers used as resume bootstrap hints
- `publicLobbyClient.test.ts`, `privateGame.test.ts`, `meshSession.test.ts`, social tests, and invite URL tests cover supporting pure logic.

Lobby tests:

- `store.bun.test.ts`
  - create rate limit, active cap, listing rules, join count, active peer count, full-game archiving, peer row purge
- `protocol.bun.test.ts`
  - health, create/list/join/heartbeat/archive, image-free responses, malformed bodies, CORS
- `protocol.live.bun.test.ts`
  - live HTTP server can create and list a game with the requested local game id

Playwright tests:

- `tests/peerjs/jigsaw-strangers-invite.spec.ts`
  - private invite join and piece drag
  - replacement invite after stale guest
  - public create, public lobby join, image privacy, and host save resume through `Saved Games`
  - private full-mesh forwarding after original host leaves
- `tests/smoke/jigsaw-solo.spec.ts`
  - solo/local-first jigsaw board rendering, panning, zooming, reshuffle, torus, and Mobius behavior

## Main Coverage Gaps

The current live public-game smoke is a good start, but it mostly proves first join and one host-side resume click. It does not yet cover refresh as an in-place browser operation for both host and guest.

Important gaps:

- Guest refresh after joining a public game.
- Host refresh while a guest remains connected.
- Refresh after a move has been made and saved locally.
- Reconnection through saved mesh metadata when the refreshed browser gets a fresh PeerJS id.
- Reconnection through the public lobby when a saved public game still has active peers.
- Continued play after one participant refreshes and gets a new peer id.
- Repeated refresh and lobby slot behavior. The lobby currently counts distinct PeerJS ids toward the 10-peer cap, so repeated refreshes can create new peer rows and may eventually archive a game.
- Public lobby expiry/full behavior with already connected peers. The server is supposed to forget/archive games without disconnecting the PeerJS mesh.
- Public joiner refresh when the original creator has closed but another peer is still connected.
- Failure surfaces after refresh, especially stale bootstrap peers and self-invite-like conditions.

## Recommended Smoke Tests

Add a dedicated Playwright spec, likely:

- `examples/react-crdt/tests/peerjs/jigsaw-strangers-public-smoke.spec.ts`

Keep the existing invite spec intact or extract shared helpers first if the file would get too large.

### 1. Public Host And Guest Survive Guest Refresh

Purpose: prove a public joiner can refresh their tab and rejoin the same game.

Flow:

1. Start PeerJS and a fresh lobby DB.
2. Create a public 9-piece preset-image game in `hostContext`.
3. Open `guestContext`, go to public lobby, join the game.
4. Wait for `Joined public game`, `2 peers`, and 9 pieces.
5. Move a piece on the guest page and assert the host sees it move.
6. Call `guestPage.reload()`.
7. Assert the expected refresh behavior:
   - If current product behavior is accepted: `Saved Games` appears, click `Resume`, then assert `Resumed public save`.
   - If automatic rejoin is required: assert the board returns without a manual resume click.
8. Assert both pages return to `2 peers` and can still sync a new piece move.
9. Assert no visible `role="alert"` connection errors.

### 2. Public Host Refreshes While Guest Stays Connected

Purpose: prove the creator is not a single point of failure once another player has joined.

Flow:

1. Host creates public game.
2. Guest joins from lobby.
3. Host moves a piece; guest sees it.
4. Host refreshes.
5. Resume/rejoin according to the final product decision.
6. Assert guest and host reconnect to `2 peers`.
7. Move from guest; refreshed host sees it.
8. Assert the refreshed host continues heartbeating and can copy an invite with the new peer id.

### 3. Public Game Continues After Lobby Archive Or Expiry

Purpose: test the production rule that the lobby can stop listing a game while connected players keep playing.

Pragmatic options:

- Archive through `POST /api/games/:gameId/archive` after two peers are connected.
- Or fill the game by direct API peer upserts until the lobby archives it.
- Expiry is harder without server time control through HTTP, so archive/fill is better for smoke.

Flow:

1. Create public game and join a guest.
2. Archive or fill the game through the lobby API.
3. Assert `/api/games` no longer lists it.
4. Assert existing host and guest still sync a piece move.
5. Optionally assert a third browser cannot join through public lobby.

### 4. Public Rejoin After Original Creator Leaves

Purpose: cover the realistic case where a later player, not the original creator, becomes the active bootstrap path.

Flow:

1. Host creates public game.
2. Guest A joins.
3. Guest B joins from lobby or invite, so the mesh has at least two non-host peers.
4. Close host context.
5. Assert Guest A and Guest B settle at `2 peers` and can sync moves.
6. Refresh Guest A.
7. Assert Guest A rejoins through saved metadata and/or public lobby bootstrap from Guest B.

### 5. Repeated Refresh Does Not Consume The Public Game

Purpose: expose or prevent the "fresh PeerJS id per reload fills the lobby" risk.

Flow:

1. Host creates public game.
2. Reload/resume the same host page several times in the same browser context.
3. Query `/api/games`.
4. Assert the game is still listed and not archived.
5. Assert `activePeerCount` is reasonable.

This may fail against current behavior depending on how many refreshes are used, because the lobby archives after 10 distinct peer ids. Even a smaller test can assert that a single refresh does not increment visible `joinCount`; the deeper question is whether distinct `peerId` inflation is acceptable.

## Helper Recommendations

The current `jigsaw-strangers-invite.spec.ts` has several reusable helpers that should move to a shared file before adding more scenarios:

- `routeCatalogImages(...)`
- `copyInviteUrl(...)`
- `movePointerOverBoard(...)`
- `firstHitTestablePiece(...)`
- `pieceBoundingBox(...)`
- `activeTransformAnimations(...)`

Suggested new helper:

- `examples/react-crdt/tests/helpers/jigsawStrangers.ts`

Additional helpers worth adding:

- `createPublicJigsawGame(page, options)`
- `joinFirstPublicJigsawGame(page)`
- `resumeSavedJigsawGame(page)`
- `expectJigsawReady(page, {sourceText?, peers?, pieceCount?})`
- `dragFirstHitTestablePiece(page, delta)`
- `expectPieceMovedOnPeer(page, piece, before, minDistance)`

Use separate `BrowserContext`s to model separate people. Use the same context for `page.reload()` so IndexedDB survives refresh. Use a fresh context for "new person joins."

For public preset images, keep stubbing external image requests with a tiny PNG. The smoke tests should not rely on internet access or NASA availability.

## Implementation Notes

Recommended first implementation pass:

1. Extract shared jigsaw-strangers Playwright helpers.
2. Add a focused public refresh spec with the host-refresh and guest-refresh cases.
3. Add one lobby-archive continuation case if the first two are stable.
4. Defer the repeated-refresh slot-cap test until the product decision around PeerJS id reuse vs actor-based membership is settled.

The tests should keep puzzle size at 9 pieces and prefer catalog or random catalog images with route stubbing. Larger piece counts and surface-specific behavior are already covered elsewhere and would make these smoke tests slower and flakier.

The existing Playwright config is serial (`fullyParallel: false`, `workers: 1`), which is helpful because PeerJS and lobby helpers use fixed default ports. Each public test should still use a fresh lobby DB path from `createTempLobbyDbPath(testInfo)`.

Potential commands:

```bash
npm run test:e2e:peerjs -- tests/peerjs/jigsaw-strangers-public-smoke.spec.ts
npm run test:e2e:peerjs -- tests/peerjs/jigsaw-strangers-invite.spec.ts
```

If lobby code changes are needed:

```bash
bun test src/store.bun.test.ts src/protocol.bun.test.ts
bun run typecheck
```

From `examples/jigsaw-strangers-lobby`.

## Open Questions

1. Should refresh automatically return to the active board, or is the current `Saved Games` then `Resume` flow acceptable?
   - Recommendation: automatic return is better for production. The app likely needs either a current-game pointer in IndexedDB/sessionStorage or a non-sensitive `game` URL param that can load the saved session without exposing a stale peer id.
   - let's do a url param

2. If multiple saved games exist, how should a root-page refresh know which one to resume?
   - Recommendation: store a `lastActiveGameId` when entering `JigsawStrangersPlaying`, update it on saves, and clear it only when the user intentionally leaves or deletes the game.
   - pushState with the gameId as a url param

3. Should a refreshed public player consume a new public slot?
   - Current lobby fullness is based on distinct PeerJS ids. A reload creates a new PeerJS id, so repeated refreshes by one browser can move the game toward the 10-peer archive threshold. If "10 people" means 10 durable actors/browsers, the lobby should probably count `actor` or a separate stable participant id, not raw peer ids.
   - the old slot will expire, and the new id will take a new slot. no need to get fancy. if someone does refresh rapidly 10 times, then it could fill up all slots. the server should probably wait for 1 round of heartbeats before judging the game as successfully 'filled'

4. On public resume, should the client call `/join` again, or only `/peers` heartbeat with the saved game id?
   - Current saved-session resume goes through `JigsawStrangersPlaying`, so it heartbeats `/peers` and does not increment `joinCount`. Joining through the public lobby calls `/join`. The intended distinction should be explicit in tests.
   - peers heartbeat with saved game id
   - joinCount should be a derived number, based on the number of active heartbeats

5. What should happen if a public game has expired or been archived while a player has a saved local session?
   - Recommendation: existing players should still resume locally and use saved mesh peers/invites; the lobby should not block local resume.
   - the user should always first attempt to rejoin by reconnecting to known peerids. if all known peerids are offline, fallback to asking the server for a new peer set. if the server says the game doesn't exist, fallback to private-game behavior

6. Should public refresh use lobby bootstrap peers, saved mesh metadata, or both?
   - Saved metadata works after the lobby has forgotten the game, but may be stale. Lobby bootstrap can find currently active public peers during the join window. A robust resume path may try saved peers first and use the lobby opportunistically while available.

7. Should smoke tests assert social state across refresh, such as player names, chat, or cursors?
   - Recommendation: keep the first smoke pass focused on board state and peer connectivity. Add one lightweight presence assertion only if a known regression needs coverage.
   - no need for ephemeral state across refresh

8. Should production readiness include a built-static smoke, not just Vite dev server smoke?
   - Existing e2e uses Vite dev. A separate build/start smoke for `build:jigsaw-strangers` could catch base path, CORS, and asset issues, but it is probably a second phase.
   - let's have a simple built-static smoke, but most smoke tests should use the dev serevr

9. How many public-game edge cases belong in smoke vs unit/integration tests?
   - Recommendation: Playwright should cover only the flows that require real browser storage, PeerJS, and lobby HTTP. Store limits, validation, and image privacy are already better covered by Bun/Vitest tests.
