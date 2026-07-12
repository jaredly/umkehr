# Plan: Private Jigsaw Reconnect After Offline Edits

## Goal

Add regression coverage for private jigsaw reconnect behavior:

- two existing browser profiles have the same private board
- both tabs close, then both profiles reopen the saved game
- each profile makes offline progress on different pieces
- one profile copies a fresh invite link
- the other profile opens that invite link in the same saved profile
- both offline edits converge on both profiles
- the merged state is persisted on both profiles

Also cover the adjacent case where saved peer ids are still valid and private saved-peer bootstrap can reconnect without a fresh invite.

## Phase 1: Test Helpers And Observability

Add small Playwright helpers in `examples/react-crdt/tests/helpers/jigsawStrangers.ts` rather than inlining complex browser logic into the test.

Recommended helpers:

- `openPrivateSavedJigsawGame(page, gameId)`:
  - navigate to `/jigsaw-strangers.html?game=${gameId}`
  - wait for `jigsaw-viewport`
  - wait for the resumed-source label, currently `Resumed locally`
- `openJigsawInviteInExistingProfile(page, inviteUrl)`:
  - navigate the existing page to the invite URL
  - wait for `Joined by invite`
  - wait for `jigsaw-viewport`
- `hitTestablePieceExcept(page, excludedPieceIds)`:
  - reuse the existing hit-test logic, but skip already-used pieces so the offline edits are on different pieces
- `expectPieceNear(page, pieceId, expectedBox, tolerance?)` or `expectPieceMovedFrom(page, pieceId, beforeBox)`:
  - use `pieceBoundingBox` and polling
  - make convergence assertions readable
- `readPersistedJigsawGameSnapshot(page, gameId)`:
  - read IndexedDB database `umkehr:jigsaw-strangers`
  - load the `games` object store record by `gameId`
  - return enough of `history.doc.state.positions` and/or version metadata to assert persistence

Keep the persistence helper browser-side with `page.evaluate(...)`. Do not import app internals into the Playwright process unless the existing test setup already has a clean pattern for that.

## Phase 2: Primary Manual-Invite Reconnect Regression

Add a focused test in `examples/react-crdt/tests/peerjs/jigsaw-strangers-invite.spec.ts`, probably near the other private invite tests.

Suggested title:

```ts
test('private jigsaw saved profiles merge offline edits after reconnecting by fresh invite', ...)
```

Flow:

1. Start `startPeerServer()`.
2. Create two browser contexts, A and B. Grant clipboard permissions to A.
3. A opens `/jigsaw-strangers.html`, creates a private game, and uses a small piece count such as 9.
4. A copies an invite; B opens it in its own context.
5. Wait for both pages to show `2 peers` and 9 pieces.
6. Make one initial live move and assert it reaches the other side. This confirms both saved profiles share the same base document.
7. Capture the active `gameId` from the URL.
8. Close both pages, but keep both browser contexts open so each profile keeps IndexedDB.
9. Reopen the saved game in A and B using the game-only URL. Do not use an invite yet.
10. Wait for both boards to mount. If old peer ids are invalid, do not require either page to show `2 peers`.
11. Move different pieces on A and B while they are not connected to each other.
12. Wait for each local move to be persisted in that profile's IndexedDB.
13. Copy a fresh invite from A's reopened page.
14. Navigate B's existing page to that fresh invite URL.
15. Wait for B to show `Joined by invite`; wait for an open peer connection. Prefer checking `2 peers` on both pages if the implementation clears stale errors correctly.
16. Assert A sees B's offline move and B sees A's offline move.
17. Assert persistence after convergence:
    - either read each profile's IndexedDB and verify both moved pieces are in the saved state
    - or close both pages, stop PeerServer, reopen each saved game in the same contexts, and verify both moved pieces remain visible without relying on live sync

Expected result:

- both DOM views converge
- both persisted saved games contain both offline edits
- no invite URL from the same browser session is used
- no same-piece conflict is introduced in this first regression

## Phase 3: Valid Old Peer Id Bootstrap Regression

Add a second, smaller private test for the case where saved peer ids are still valid and no fresh invite should be needed.

Pragmatic test shape:

1. Create private game in A.
2. B joins by invite.
3. Wait for both pages to show `2 peers`.
4. Close or reload only B's page while A remains online. A's old peer id is still valid.
5. Reopen B's saved game with the game-only URL in the same B context.
6. Assert B bootstraps from saved mesh metadata and reconnects to A without opening a fresh invite.
7. Move a piece on B and assert A receives it.
8. Optionally mirror the test by reloading A while B remains online if this catches a different branch.

This does not claim closed tabs keep PeerJS ids valid. It tests the meaningful current condition: a saved known peer is still online with the same peer id, so bootstrap should be enough.

If strict "both tabs closed and old peer ids still valid" is required later, current code probably needs a product change because `usePeerJsMeshSync` creates `new Peer(peerOptions())` without a persisted explicit peer id. That would be a separate design decision.

## Phase 4: Production Fixes If The New Tests Expose Gaps

The new tests may pass with the existing mesh snapshot fallback. If they do not, keep fixes scoped to the observed failure.

Likely fixes:

- Clear or downgrade stale peer-unavailable errors once a later connection opens successfully.
  - Current resumed pages may first try invalid saved peer ids.
  - If `stateStore` remains `{kind: 'error'}` after a fresh invite succeeds, the UI may keep showing `Connection issue` instead of `2 peers`.
  - Prefer connection-level errors for stale saved peers and a ready/global state when the mesh is initialized and at least one connection opens.
- Ensure initialized snapshot merges always call `snapshotStore.setSnapshot(...)` and the mounted game applies and saves the merged document.
  - The code already appears to do this, but the persistence assertion will verify it.
- If known-peer bootstrap does not retry valid peers on saved resume, inspect `privateJigsawBootstrapPeers(...)`, `bootstrapMeshPeerIds(...)`, and the bootstrap `useEffect` in `usePeerJsMeshSync`.
- If artifact snapshots fail after reconnect, keep using manifest-based artifact requests rather than embedding artifact payloads in `sync-state`.

Avoid broad protocol rewrites unless the regression shows the snapshot fallback cannot merge the divergent documents.

## Phase 5: Verification

Run the focused PeerJS jigsaw tests first:

```sh
cd examples/react-crdt
npm run test:e2e:peerjs -- tests/peerjs/jigsaw-strangers-invite.spec.ts
```

If production code changes touch mesh helpers or protocol parsing, also run targeted unit tests:

```sh
npm exec vitest -- src/lib/peerjs/usePeerJsMeshSync.test.ts src/lib/peerjs/meshProtocol.test.ts
```

If app-level jigsaw-strangers behavior changes, run the relevant React tests:

```sh
npm exec vitest -- src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx
```

## Acceptance Criteria

- The primary manual-invite test fails on the old missing-coverage behavior and passes after implementation.
- The primary test uses the same browser contexts for offline edits and reconnect, preserving IndexedDB profiles.
- Offline edits are on different pieces.
- The fresh invite replaces B's already-open saved-game tab.
- Both pages show both offline edits after reconnect.
- Both profiles persist the merged result.
- A second test covers saved-peer bootstrap when an old peer id is still valid.
- Existing private invite, stale guest, invite-forwarding, and public jigsaw PeerJS tests still pass.
