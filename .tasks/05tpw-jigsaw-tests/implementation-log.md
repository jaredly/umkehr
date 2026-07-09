# Implementation Log: Jigsaw Strangers Smoke Tests

## Phase 1: Game URL Resume

- Started by checking the worktree. Only task docs and an unrelated untracked plan file were present, so no existing app edits needed to be preserved.
- Added a `resuming` route for `?game=<gameId>` while preserving `?game=<gameId>&peer=<peerId>` invite joins.
- Added `JigsawStrangersResuming`, which loads saved local game data and routes into play or shows a recoverable missing-save error.
- `JigsawStrangersPlaying` now replaces the browser URL with `?game=<gameId>` and clears it when the in-game `Home` button is used.
- Updated route/app tests for game-only resume and active-game URL replacement.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.test.ts` passed.
- Issue: the focused app test run exposed a stale expectation in an existing test. The test sets jitter to `0.18`, which now titles the board as `12 piece Voronoi puzzle`; updated the assertion from `12 piece Rectangular puzzle`.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx` passed after the assertion fix.

## Phase 2: Public Resume Peer Discovery

- Added `POST /api/games/:gameId/resume` to the lobby protocol and store. It heartbeats the requester, returns the requester peer row plus other recent bootstrap peers, and does not consume a public join.
- Added `resumeGame(...)` to the browser public lobby client and response types.
- Updated `usePeerJsMeshSync` so bootstrap peers discovered after mount are dialed, not just remembered.
- Saved public sessions now call lobby resume after PeerJS opens. Resume success merges lobby bootstrap peers into mesh metadata; lobby failure logs and falls back to saved/private peer behavior without blocking the board.
- Added focused client, protocol, and component tests for public resume.

## Phase 3: Lobby Count And Fullness Semantics

- Changed lobby `joinCount` responses to derive from recent active heartbeats instead of consumed admission attempts.
- Changed full-game archiving to require `maxPlayers` recent confirmed peers, where a peer is confirmed after a heartbeat updates `last_seen_at` beyond `first_seen_at`.
- Kept explicit archive behavior unchanged: archived games are hidden and lobby peer rows are removed.
- Updated lobby store/protocol tests for derived counts, stale peer expiry behavior, repeated joins, unconfirmed refresh slots, and confirmed full archival.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.test.ts` passed.
- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx` passed.
- Verification: `bun test src/store.bun.test.ts src/protocol.bun.test.ts` passed in `examples/jigsaw-strangers-lobby`.
- Issue: Bun printed `Error connecting to agent: Operation not permitted` before running tests in this sandbox. The tests still executed and passed; no workaround was needed.
