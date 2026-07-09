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

## Phase 4: Playwright Helper Extraction

- Added shared `jigsawStrangers` Playwright helpers for catalog image routing, invite copying, small public game creation, public lobby joining, reload/resume readiness, piece hit-testing, piece dragging, peer movement assertions, and alert checks.
- Refactored the existing invite smoke spec to use the shared helpers.
- Issue: the old tests selected a removed `Pieces` dropdown. The current UI uses the `Shapes across` range control, so the helper now drives that slider and checks the resulting piece count.
- Issue: direct DOM assignment on the range input did not trigger React's controlled-input path in Playwright. Switched the helper to keyboard-driven range input (`Home` plus `ArrowRight`) to exercise the real UI path.
- Issue: header notices such as `Invite copied` now render both an accessible status summary and list text. Updated helper assertions to target `role=status`.
- Issue: an existing E2E lobby expectation still said `9 piece Rectangular`; the generated small board is now listed as `9 piece Voronoi`.

## Phase 5: Public Refresh Smoke Tests

- Added `tests/peerjs/jigsaw-strangers-public-smoke.spec.ts` with coverage for public guest reload, public host reload, archive continuity, original creator leaving, and repeated refresh not immediately filling/archiving the lobby.
- The smoke tests use separate browser contexts per participant, per-test lobby databases, routed catalog images, real PeerJS/lobby helpers, and actual piece movement assertions between peers.
- Bug found: joined-public pages never wrote `?game=<gameId>` because the public join flow renders `JigsawStrangersGame` directly instead of going through `JigsawStrangersPlaying`.
- Fix: exported and reused the game URL replacement helper from the joined-public path after the remote snapshot creates the saved public session.
- Verification: `npm run test:e2e -- tests/peerjs/jigsaw-strangers-invite.spec.ts` passed.
- Verification: `npm run test:e2e -- tests/peerjs/jigsaw-strangers-public-smoke.spec.ts` passed.
- Workaround: do not run the invite and public smoke files in parallel locally; both suites start helper servers on the same default ports.

## Phase 6: Built-Static Smoke

- Added a static Playwright config/spec and npm script for the built `jigsaw-strangers` entry.
- The static smoke builds `dist-jigsaw-strangers`, serves it with Vite preview, opens `/jigsaw-strangers.html`, starts real PeerJS/lobby helpers, and creates a small public game.
- Issue: the sandbox blocked Vite preview from binding `127.0.0.1:5193`; reran the static smoke with escalation.
- Issue: the initial static config waited on the preview origin root, but the built app entry is `/jigsaw-strangers.html`. Updated the webServer health URL to the actual entry path.
- Verification: `npm run test:e2e:jigsaw-strangers-static` passed with escalation.

## Phase 7: Verification

- Verification: `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.test.ts examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.test.ts examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx` passed.
- Verification: `bun test src/store.bun.test.ts src/protocol.bun.test.ts` passed in `examples/jigsaw-strangers-lobby`.
- Verification: `npm run test:e2e -- tests/peerjs/jigsaw-strangers-invite.spec.ts` passed.
- Verification: `npm run test:e2e -- tests/peerjs/jigsaw-strangers-public-smoke.spec.ts` passed.
- Verification: `npm run test:e2e:jigsaw-strangers-static` passed with escalation.
