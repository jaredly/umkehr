# Research: Private Jigsaw Reconnect After Offline Edits

## Goal

Determine whether we already test this scenario:

- a private jigsaw board has two people working on it
- both go offline
- both continue making local progress
- both come back online
- one gives the other a fresh invite link
- both sides' offline progress syncs to the other

## Short Answer

No. I found several adjacent tests, and the mesh sync code has mechanisms that should support this, but there is no end-to-end test that proves two saved private jigsaw sessions with divergent offline edits converge after reconnecting via a new invite link.

## Existing Coverage

Closest private jigsaw PeerJS tests live in `examples/react-crdt/tests/peerjs/jigsaw-strangers-invite.spec.ts`.

- `joined jigsaw strangers invite moves pieces without local remote-move animation` creates a private game, joins by invite, and moves a piece on the joined page (`lines 21-81`). It does not close/reopen either profile, create divergent offline edits, or assert the host receives the guest move.
- `replacement jigsaw strangers invite ignores stale guest peers and keeps cursor presence live` closes one guest context and joins a replacement guest (`lines 89-136`). This covers stale peer cleanup, not same-profile saved-session reconnect.
- `private jigsaw strangers mesh forwards invites after the original host leaves` connects A, B, and C, closes A, verifies B can still sync with C, and invites D (`lines 201-271`). This is a live mesh continuity test; it does not simulate both remaining peers going offline, editing independently, and reconnecting later.
- `public jigsaw strangers create, join, and resume use the live lobby and PeerJS mesh` resumes a saved public host after the guest closes (`lines 145-192`). This is public-lobby coverage and does not test private invite reconnect or two-sided offline progress.

There is public jigsaw reconnect-adjacent coverage in `examples/react-crdt/tests/peerjs/jigsaw-strangers-public-smoke.spec.ts`:

- public guest refresh and public host refresh tests reload one side while the other remains connected (`lines 24-100`).
- public guest rejoins after the original creator leaves (`lines 136-180`).

Those are useful, but they are public/lobby and live-peer tests, not the requested private two-offline-profiles flow.

Other related tests:

- `examples/react-crdt/tests/peerjs/peerjs-sync.spec.ts` covers queued todo edits while a PeerJS client is disconnected, then reconnecting to the same host (`lines 7-68`). This is the older host/client PeerJS mode, not jigsaw-strangers mesh, not private boards, and not invite-link reconnect.
- `examples/react-crdt/tests/local-first/local-first-sync.spec.ts` covers local-first PeerServer sync and retained-log compaction (`lines 13-59`). It does not cover offline divergence or jigsaw-strangers.
- `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.test.ts` covers helper-level retained update selection, snapshot artifact reconciliation, and retained coverage bounds (`lines 97-165`). It does not instantiate the hook or drive two app sessions through reconnection.
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx` proves local board edits are saved (`lines 457-475`), invite URLs take precedence over saved-games navigation (`lines 508-522`), and self-invites fail (`lines 524-539`). These are unit-level mocked-flow checks, not live PeerJS convergence checks.
- `examples/react-crdt/src/apps/jigsaw-strangers/meshPersistence.test.ts` proves saved mesh metadata preserves actor identity, records fresh peer ids, and excludes the previous local peer id from resume bootstrap hints (`lines 8-64`).

## Code Path That Should Support It

The private invite join path loads both local mesh metadata and any saved jigsaw session for the invited `gameId` before opening PeerJS:

- `JigsawStrangersJoining` calls `loadPrivateJigsawMeshMetadata(gameId)` and `loadJigsawGameSession(gameId)` (`lines 54-75`).
- It refuses an invite that points at the current browser session's previous local peer id (`lines 59-69`).
- If a saved session exists, it passes that saved CRDT document as `initialDocument` and still uses the invite peer as `invitePeerId` (`lines 118-133`).
- Save callbacks update the mesh snapshot and IndexedDB session (`JigsawStrangersJoining.tsx lines 207-219`; `JigsawStrangersPlaying.tsx lines 344-352`).

The mesh protocol has the convergence pieces:

- On connection open, peers send hello, sync-state, members, and queued messages (`usePeerJsMeshSync.ts lines 706-720`).
- `sync-state` advertises the current version vector and any retained update coverage (`lines 290-310`).
- If the remote vector is ahead and retained updates can cover the gap, the peer requests updates; otherwise it requests a full snapshot (`lines 505-529`).
- A full snapshot received by an already-initialized peer is merged with the local document using `mergeCrdtDocuments(...)` (`lines 380-404`).
- Artifact-missing snapshot merges request missing artifacts and then merge after artifact response (`lines 349-375`, `455-472`).
- Remote snapshot replacements are applied to the editor and saved through the provider save callback (`JigsawStrangersPlaying.tsx lines 530-536`; `src/react-crdt/react-crdt.tsx lines 670-682`).

Important implication: after a full browser/page restart, `retainedUpdatesRef` starts empty, so the reconnect path likely falls back to full snapshot exchange instead of update deltas. That should still merge divergent offline documents, but the current test suite does not prove it.

## Recommended Regression Test

Add a focused Playwright test under `examples/react-crdt/tests/peerjs/jigsaw-strangers-invite.spec.ts`.

Suggested shape:

1. Start the local PeerServer and create two browser contexts, A and B.
2. A creates a private game with a small piece count.
3. B joins via A's invite link; verify both show two peers and the same piece count.
4. Make one initial move and verify it reaches the other side, so both profiles have the same saved base document.
5. Simulate both users leaving the live mesh while preserving their browser profiles. Keep the contexts, but close pages or stop PeerServer and reopen saved games in the same contexts.
6. While disconnected from each other, each profile resumes the saved game and makes a distinct local board edit. Use different pieces if possible to avoid making this first test about same-piece conflict resolution.
7. Bring PeerServer back, open A's saved game, copy A's fresh invite link, and navigate B to that invite link in the same B context.
8. Assert both pages show two peers and both offline moves are visible on both pages.
9. Reload each page or inspect IndexedDB through page evaluation to verify the merged document was persisted on both sides.

Useful existing helpers:

- `copyInviteUrl`, `firstHitTestablePiece`, `pieceBoundingBox`, `dragPieceBy`, `dragFirstHitTestablePiece`, and `expectPieceMovedOnPeer` in `examples/react-crdt/tests/helpers/jigsawStrangers.ts`.
- `startPeerServer` in `examples/react-crdt/tests/helpers/peer.ts`.

## Open Questions

- What exactly should "go offline" mean for product behavior: browser tabs closed, PeerServer unavailable, browser network offline, or just no active peer connections? The implementation path differs, and the most valuable test may need to cover more than one.
    - let's do: both peerss close their tabs. then both reopen the tabs (no connection resumed without manual intervention), and each make a change. Then one creates an invite link, and the other opens it (replacing their open tab). both should then see both changes.
- Should the first regression test avoid same-piece conflicts by moving different pieces, or should it explicitly test concurrent edits to the same piece too?
    - move different pieces
- Should reconnect require opening the invite URL in the existing saved profile, or should it also work if the invited user starts from a fresh browser profile with no saved session? The task wording says "both of their offline progress", so the primary case requires each side's existing profile storage.
    - see first question. existing saved profile.
- Should we assert persisted convergence after reconnect, not just DOM convergence? The runtime appears to save remote snapshot replacements, so I recommend asserting persistence.
    - yeah persistence
- If both peers come back online without a fresh invite, should saved `knownPeers` be enough to reconnect automatically when their old peer ids are still valid, or is the fresh invite link the intended primary recovery path?
    - I wouldn't expect the old peer ids to still be valid ... but if they are, then that's cool! we should have a test both where the peerids are still valid, and one where manual invite link is required.
