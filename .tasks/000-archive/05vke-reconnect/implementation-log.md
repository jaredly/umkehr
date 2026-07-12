# Implementation Log

## Phase 1: Test Helpers And Observability

- Added jigsaw-strangers Playwright helpers for reopening private saved games, opening invites in an existing profile, and selecting hit-testable pieces while excluding already-used pieces.
- Added IndexedDB snapshot helpers that read saved `history.doc.state.positions` from the `umkehr:jigsaw-strangers` database so reconnect tests can assert persistence, not only DOM convergence.
- No production code changes yet.

## Phase 2: Manual-Invite Offline Reconnect Regression

- Added `private jigsaw saved profiles merge offline edits after reconnecting by fresh invite` to `examples/react-crdt/tests/peerjs/jigsaw-strangers-invite.spec.ts`.
- The test keeps the same browser contexts, closes both pages, reopens each saved game, makes offline moves on different pieces, then navigates the guest's existing page to the host's fresh invite.
- Persistence is asserted by comparing saved CRDT positions from both profiles after convergence.
- No issues encountered during test authoring yet; execution is still pending.

## Phase 3: Saved Peer Bootstrap Regression

- Added `private jigsaw saved profile reconnects through a still-valid saved peer id`.
- The test keeps the host page online, closes only the guest tab, then reopens the guest's saved game without a fresh invite.
- It expects the guest to bootstrap from saved mesh metadata, reconnect to the still-valid host peer id, and sync a new guest move back to the host.
- No production changes yet.

## First Focused Test Run

- Ran `npm exec -- playwright test -c playwright.config.ts tests/peerjs/jigsaw-strangers-invite.spec.ts`.
- Existing tests in the file passed before the new tests failed.
- Both new tests failed with `ReferenceError: expectPieceMovedOnPeer is not defined`.
- Fix: added the missing helper import. This was a test-authoring bug, not a product behavior issue.

## Phase 4: Saved Invite Connection Fix

- Reran the focused spec after fixing the missing import.
- The saved-peer bootstrap test passed.
- The manual fresh-invite test failed because the guest reached `Joined by invite` but stayed at `Invite ready` with one player.
- Root cause: `usePeerJsMeshSync` only dialed `invitePeerId` during uninitialized joins. When a browser profile already had a saved session, `initializedRef.current` was true, so opening a fresh invite never connected to the invite peer.
- Fix: when PeerJS opens, keep initialized sessions in `ready` state but still call `connect(invitePeerId)` if an invite peer was provided.
- A later run connected successfully, but cross-page DOM assertions were still brittle because each reopened board can have local viewport/layout differences. Removed those pixel comparisons and kept the persisted CRDT-position checks as the reconnect merge assertion.
- The persisted checks then exposed a real merge bug: after an offline local move, a later React render reset `snapshotRef` back to the original `initialDocument` prop. On reconnect, the peer snapshot merged against stale state and discarded the local offline move.
- Fix: track the last `initialDocument`/artifact prop identities separately, and only reseed `snapshotRef`/`artifactsRef` when those props actually change.
- Verification: the focused manual fresh-invite reconnect test passed, then the full `jigsaw-strangers-invite.spec.ts` passed all 6 tests.

## Phase 5: Targeted Regression Checks

- Ran targeted Vitest coverage for `usePeerJsMeshSync`, `JigsawStrangersPlaying`, and mesh metadata persistence.
- Result: 3 test files passed, 22 tests passed.
- Note: the shell printed `Error connecting to agent: Operation not permitted` before Vitest started; Vitest itself completed successfully.
- Ran `npm exec -- tsc -p tsconfig.json --noEmit`.
- Result: exited 0 with no TypeScript diagnostics; the same shell agent warning appeared before command output.
