# Plan: Jigsaw Strangers Smoke Tests

## Objective

Make refresh/rejoin behavior production-ready for `jigsaw-strangers`, then add smoke coverage that exercises public game creation, joining, refresh, lobby archiving, and continued PeerJS play with real browser contexts.

Key product decisions from research:

- Use a `?game=<gameId>` URL param for local resume/rejoin.
- Invite links keep using `?game=<gameId>&peer=<peerId>`.
- A refreshed public player should resume with the saved game id and heartbeat as a peer, not call public `/join`.
- If known saved peer ids are unavailable, public resume should ask the lobby for current peers. If the lobby no longer knows the game, fall back to private-game behavior.
- `joinCount` should be derived from active heartbeats, not consumed admission attempts.
- Repeated refreshes may create new PeerJS ids, but the lobby should not archive a game until peers have survived at least one heartbeat cycle.
- Smoke tests do not need to preserve ephemeral state such as chat, cursor position, or names across refresh.
- Add one simple built-static smoke, but keep most smoke tests on the dev server.

## Phase 1: Game URL Resume

Goal: make a hard reload of an active game reopen that game instead of dropping to the saved-games list.

Tasks:

1. Extend route types in `examples/react-crdt/src/apps/jigsaw-strangers/types.ts`.
   - Add a route such as `{kind: 'resuming'; gameId: string}`.
   - Keep existing `{kind: 'joining'; gameId; peerId}` for invite links.

2. Update `initialRouteFromUrl` in `routes.ts`.
   - `?game=...&peer=...` remains `joining`.
   - `?game=...` becomes `resuming`.
   - `?peer=...` without `game` remains a recoverable error.
   - Empty `game` should not route to resume.

3. Add a `JigsawStrangersResuming` component or equivalent route branch.
   - Load `loadJigsawGameSession(gameId)`.
   - On success, route to `playing` with source `resumed-public` or `resumed-private`/`resumed`.
   - On missing/corrupt saved data, show a recoverable error with actions for `Home` and `Saved Games`.

4. Keep the current "saved games exist on root URL" behavior.
   - Root `/jigsaw-strangers.html` with saved games can still route to `Saved Games`.
   - Only `?game=<gameId>` should auto-resume a specific game.

5. Push or replace the active game URL when entering play.
   - In `JigsawStrangersPlaying`, set the current URL to `jigsaw-strangers.html?game=<gameId>` once a session is active.
   - Use `history.replaceState` for automatic state alignment rather than growing browser history during saves.
   - The `Home` button should intentionally route home and clear the URL back to the entry path.
   - Saved-games `Resume` should also land on the game URL.

6. Preserve invite URL behavior.
   - `createInviteUrl(window.location.href, {gameId, peerId})` already clears existing params and writes `game` plus `peer`.
   - Add or update tests so a game-only URL is not treated as a broken invite.

Tests:

- Update `inviteUrl.test.ts`.
  - `?game=game-1` routes to `resuming`.
  - `?peer=peer-1` routes to error.
  - `?game=game-1&peer=peer-1` still routes to `joining`.
- Update `JigsawStrangersApp.test.tsx`.
  - Loading `initialUrl` with `?game=<savedGameId>` resumes that saved game.
  - Loading `?game=<missingGameId>` shows a recoverable error.
  - Entering a game updates the browser URL to `?game=<gameId>` when the real browser history APIs are available.

## Phase 2: Public Resume Peer Discovery

Goal: make public resume robust after refresh, including when saved peer ids are stale.

Tasks:

1. Add a lobby resume operation that returns current peers without incrementing admissions.
   - Preferred API: `POST /api/games/:gameId/resume`.
   - Request body: `{peerId, actor}`.
   - Response: `{game, peer, bootstrapPeers}`.
   - It should upsert/heartbeat the requesting peer and return recent peer ids excluding the requester.
   - It should not mutate a separate consumed join counter.

2. Update lobby protocol/store/client types.
   - Add `resumeGame(...)` to `PublicLobbyClient`.
   - Add validation to reject image fields.
   - Keep `/join` for first public-lobby admission.
   - Keep `/peers` usable for normal heartbeat.

3. Wire public saved-game resume to try peers in this order:
   - Start with saved mesh metadata peers.
   - Once local PeerJS id is known, call lobby resume if the saved session is public and not clearly expired locally.
   - Merge returned `bootstrapPeers` into mesh metadata and pass/connect them.
   - If the lobby returns not found, expired, archived, full, or no peers, keep the saved/private behavior and do not block local play.

4. Make `usePeerJsMeshSync` able to consume newly discovered bootstrap peers after mount.
   - It already keys bootstrap peers and adds known peers in an effect.
   - Confirm that updating the bootstrap peer list after lobby resume also initiates connection attempts, or add a small effect to connect newly added bootstrap peers.

5. Preserve saved-session semantics.
   - Public resume should heartbeat with the saved game id.
   - Public resume should not call `/join`.
   - Saved game state and artifacts remain local-first and should not depend on the lobby being available.

Tests:

- `publicLobbyClient.test.ts`
  - resume call validates response and does not accept image fields.
- `protocol.bun.test.ts`
  - `/resume` upserts the requester and returns bootstrap peers.
  - `/resume` does not increment or otherwise consume a join.
  - `/resume` maps expired/not-found/archived/no-peer errors predictably.
- Component or focused unit tests around public saved resume:
  - lobby resume peers are merged into metadata.
  - lobby failure does not prevent a saved public session from opening.

## Phase 3: Lobby Count And Fullness Semantics

Goal: align server metadata with the chosen behavior for refreshes and active players.

Tasks:

1. Stop treating `joinCount` as a consumed admission counter.
   - Derive response `joinCount` from recent active heartbeats.
   - If keeping the DB column for compatibility, stop exposing it as the authoritative count.
   - Consider renaming internal helpers to avoid confusion, even if the public field stays `joinCount`.

2. Make lobby fullness depend on recent active peers, not historical distinct peer ids.
   - Old peer ids should naturally fall out after the heartbeat TTL.
   - A refreshed player with a new peer id can temporarily increase active count, but stale ids should expire.

3. Add "one heartbeat cycle" confirmation before archiving as full.
   - A peer row can be considered confirmed for archive purposes only after it has had a heartbeat after first insert.
   - Practical rule: archive full only when at least `maxPlayers` recent peers have `last_seen_at > first_seen_at`, or use an equivalent confirmation flag/timestamp.
   - Continue listing games with recent unconfirmed peers so brand-new games are visible.

4. Keep archive behavior for explicit archive.
   - Manual `POST /archive` should still hide the game and clear lobby peer rows.
   - Existing PeerJS meshes should continue independently.

Tests:

- Update `store.bun.test.ts`.
  - list response `joinCount` follows recent active peers.
  - repeated joins/admissions without active heartbeats do not make the game full.
  - a game archives as full only after enough confirmed recent peers heartbeat.
  - stale peer ids no longer count after the heartbeat TTL.
- Update `protocol.bun.test.ts`.
  - public JSON fields remain stable.
  - image-free response guarantees still hold.

## Phase 4: Playwright Helper Extraction

Goal: make the new smoke specs concise and reduce duplication from `jigsaw-strangers-invite.spec.ts`.

Tasks:

1. Add `examples/react-crdt/tests/helpers/jigsawStrangers.ts`.

2. Move or recreate shared helpers:
   - `routeCatalogImages(context)`
   - `copyInviteUrl(page)`
   - `firstHitTestablePiece(page)`
   - `pieceBoundingBox(page, piece)`
   - `dragFirstHitTestablePiece(page, delta)`
   - `expectPieceMovedOnPeer(page, piece, before, minDistance)`
   - `expectNoJigsawAlerts(page)`

3. Add high-level flow helpers:
   - `createPublicJigsawGame(page, options)`
   - `joinFirstPublicJigsawGame(page)`
   - `resumeCurrentJigsawGameAfterReload(page)`
   - `expectJigsawStrangersReady(page, {sourceText, peers, pieceCount})`
   - `archivePublicJigsawGame(pageOrRequest, gameId)`

4. Keep helpers browser-context aware.
   - Catalog image stubbing applies to each context.
   - Refresh tests must reuse the same context so IndexedDB survives.
   - New participants get separate contexts.

Tests:

- Refactor the existing `jigsaw-strangers-invite.spec.ts` only enough to prove helpers work.
- Avoid behavior changes in this phase unless needed for the new helpers.

## Phase 5: Public Refresh Smoke Tests

Goal: cover the production-critical public game flows with real Vite, PeerJS, lobby HTTP, browser storage, and multiple browser contexts.

Add a new spec:

- `examples/react-crdt/tests/peerjs/jigsaw-strangers-public-smoke.spec.ts`

Scenarios:

1. Public guest refreshes and rejoins.
   - Host creates a 9-piece public game with routed catalog image.
   - Guest joins through public lobby.
   - Guest moves a piece; host sees it.
   - Guest reloads.
   - Guest auto-resumes through `?game=<gameId>`.
   - Host and guest return to `2 peers`.
   - A new move syncs after refresh.

2. Public host refreshes while guest stays connected.
   - Host creates public game.
   - Guest joins.
   - Host moves a piece; guest sees it.
   - Host reloads and auto-resumes.
   - Host and guest reconnect.
   - Guest move syncs back to refreshed host.
   - Refreshed host can copy an invite containing the new peer id.

3. Public game continues after lobby archive.
   - Host creates public game and guest joins.
   - Archive the game through the lobby API.
   - Assert `/api/games` no longer lists it.
   - Existing host and guest still sync a move.
   - Optional: a new public-lobby join path cannot find/join it.

4. Public rejoin after original creator leaves.
   - Host creates public game.
   - Guest A and Guest B join.
   - Close host context.
   - Guest A and Guest B continue syncing.
   - Reload Guest A.
   - Guest A reconnects via saved peer metadata and/or lobby resume.

5. Repeated refresh does not immediately consume the game.
   - Host creates public game.
   - Reload/resume the same host page several times in one context.
   - Query lobby.
   - Assert the game is not archived and active/join counts are reasonable.
   - Keep this scenario bounded so it tests the fixed semantics without becoming slow.

Execution notes:

- Keep puzzle size at 9 pieces.
- Use separate `BrowserContext`s per person.
- Stub catalog image downloads in every context.
- Use `createTempLobbyDbPath(testInfo)` for each test.
- Start/stop PeerJS and lobby in `try/finally`.
- Assert no visible alerts unless the test is specifically testing an error path.

## Phase 6: Built-Static Smoke

Goal: catch static-build wiring issues without duplicating the full dev-server matrix.

Tasks:

1. Add a small Playwright project/spec or npm script for built `jigsaw-strangers`.
   - Build with `npm run build:jigsaw-strangers`.
   - Serve `dist-jigsaw-strangers` with a static server or Vite preview.
   - Point `VITE_JIGSAW_LOBBY_URL` at the live test lobby during build if needed.

2. Keep the static smoke minimal.
   - Load `/jigsaw-strangers.html`.
   - Verify home renders.
   - Start PeerJS/lobby.
   - Create one small public game and confirm the board appears or the public setup status succeeds.

3. Do not migrate the full refresh suite to static serving yet.
   - The dev server remains the main e2e target.

## Phase 7: Verification

Run focused checks as phases land:

```bash
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.test.ts
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.test.ts
```

From `examples/jigsaw-strangers-lobby`:

```bash
bun test src/store.bun.test.ts src/protocol.bun.test.ts
bun run typecheck
```

From `examples/react-crdt`:

```bash
npm run test:e2e:peerjs -- tests/peerjs/jigsaw-strangers-invite.spec.ts
npm run test:e2e:peerjs -- tests/peerjs/jigsaw-strangers-public-smoke.spec.ts
```

Before considering the task complete, also run the existing broader relevant target if runtime is acceptable:

```bash
npm run test:e2e:peerjs
```

## Risks And Watchpoints

- URL semantics overlap with existing invite parsing. The plan relies on `game+peer` meaning invite and `game` alone meaning local resume.
- Public resume needs a peer-discovery path that does not consume joins. Avoid reusing `/join` for saved public sessions.
- Lobby full/archive semantics can regress existing tests because current behavior is based on historical distinct peer ids.
- Refresh smoke tests can become flaky if they assert peer counts before stale PeerJS connections settle. Prefer polling for the intended final state.
- Catalog image routing must be installed on every browser context before public game creation or join.
- Static-build smoke may need a different lobby base URL strategy than Vite dev because `/api` proxying is not available from static files.
