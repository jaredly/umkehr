# Puzzles With Strangers Gap Report

## Scope

Reviewed the research, milestone plans, follow-up plans, and implementation logs in `.tasks/05oax-puzzles-with-strangers/`, then compared them with the current code under `src/jigsaw` and `examples/react-crdt`.

I also spot-checked `examples/jigsaw-strangers-lobby` because the M2 logs claim a Bun/SQLite lobby implementation there. The primary code comparison remains the requested `src/jigsaw` and `examples/react-crdt` surfaces.

## Executive Summary

The implementation is substantial. The dedicated `jigsaw-strangers` entry, private game creation/resume, IndexedDB persistence, extracted `JigsawBoard`, PeerJS mesh sync, social layer, CRDT snapshot merge follow-up, public lobby client UI, and Bun/SQLite lobby package are all present.

I did not find evidence of an entire missing milestone, but I did find significant gaps:

- Public create failure does not actually continue as playable invite-only despite the M2 plan/log saying it should.
- Initialized snapshot reconciliation merges CRDT documents without first reconciling or rejecting incompatible artifact manifests.
- The Strangers create UI omits the `hex` board type even though `src/jigsaw` and the generic jigsaw app support it.
- Public create/join and several full-mesh acceptance flows remain unproven in live browser/PeerJS tests.
- Presence is implemented as an ephemeral activity timer, not as mesh-membership-driven presence.
- Retained-update delta sync is present but appears incomplete and will often fall back to full snapshots.

## Findings

### 1. Public Create Failure Does Not Remain Playable/Invite-Only

Severity: high

The M2 log says public create "remains playable/invite-only if registration fails" (`plan-m2-log.md:136-138`). The actual flow does not do that.

Evidence:

- Public create starts with `publicCreateReady = false` for `source === 'created-public'` unless the session already has `publicCreatedAt`: `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx:161-164`.
- On lobby create failure, the catch block sets `publicCreateError` and `publicLobbyStatus`, but never sets `publicCreateReady` true: `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx:221-229`.
- While `publicCreateReady` is false, the component renders `PublicGameSetupStatus` instead of the board: `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx:267-277`.

Impact:

If the lobby server is down, rate-limits unexpectedly, CORS fails, or catalog/lobby integration has a transient problem after local session creation, the player is blocked on the setup error UI. The game is saved locally, but the user is not kept in the board with a fresh invite as intended.

Recommendation:

On public lobby create failure, either set `publicCreateReady` true and show an in-game warning, or add an explicit "Continue unlisted" action that enters the board. Add a component test for create failure that asserts the board and copy-invite path remain usable.

Decision: Add an explicit "Continue unlisted" button

### 2. Initialized Snapshot Merge Ignores Artifact Reconciliation

Severity: high

The follow-up plan requires artifact conflicts to surface as errors and says initialized peers should request missing artifacts before exposing merged state. The initialized snapshot branch currently merges documents before checking the remote snapshot manifest against local artifacts.

Evidence:

- Initialized `handleSnapshot` merges immediately with `mergeCrdtDocuments(local, message.document)` and publishes the result: `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts:330-348`.
- The missing-artifact request path only exists in the uninitialized branch: `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts:352-390`.
- Artifact response validation is present, but only for pending requests: `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts:395-420`.

Impact:

For jigsaw, board/image artifacts are part of the game identity. If two initialized peers with the same `gameId` advertise different `board` or `image` fingerprints, the current code can still merge CRDT state and publish it. That violates the snapshot reconciliation acceptance criteria and can leave peers with incompatible board/image assumptions.

Recommendation:

Before merging an initialized snapshot:

1. Compare the incoming manifest to local artifacts by id/kind/version/fingerprint.
2. If local artifacts are missing but compatible, request them from the snapshot supplier and defer merge until they arrive.
3. If an artifact id exists locally with a different fingerprint, set a mesh error and do not merge.
4. Add tests for initialized-peer missing-artifact and conflicting-fingerprint snapshots.

### 3. `hex` Boards Are Supported But Not Exposed In Strangers Create

Severity: high

The reusable jigsaw library and generic jigsaw app support `hex`, and M2 resolved that public games should expose the same board creation UI as private games. The Strangers create screen omits `hex` for both private and public creation.

Evidence:

- `src/jigsaw` defines `JigsawGenerationType = 'rectangular' | 'voronoi' | 'hat' | 'hex'`: `src/jigsaw/types.ts:11-12`.
- The generic jigsaw document UI exposes `<option value="hex">Hexagons</option>`: `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx:135-138`.
- `JigsawStrangersCreate` only lists rectangular, Voronoi, and hat: `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx:20-24`.

Impact:

This is a user-visible feature gap in both private and public Strangers creation. It also creates inconsistency with the public lobby/client types, which already accept `hex`.

Recommendation:

Add `hex` to `JigsawStrangersCreate` board types, enforce plane-only behavior through the existing `isPlaneOnlyJigsawGenerationType` path, and add private/public create tests for hex.

### 4. Public Live Integration Is Still Mostly Unverified

Severity: medium-high

The public lobby/server/client pieces exist, and focused tests are present. The logs explicitly record that live public flows were skipped.

Evidence:

- M2 Phase 8 skipped multi-browser public create/join with live PeerJS, public preset image fetch/decode against NASA URLs, public resume after all other browsers close, TTL/full disappearance in a live browser, and mobile overlap checks: `plan-m2-log.md:194-199`.
- The current Playwright `jigsaw-strangers` tests cover private invite flows with a local PeerServer: `examples/react-crdt/tests/peerjs/jigsaw-strangers-invite.spec.ts:4-35`.
- I did not find equivalent Playwright coverage for public create/list/join/resume through the lobby.

Impact:

The riskiest M2 integration points are browser-only: NASA image fetch/decode/CORS, canvas processing, lobby registration timing after PeerJS open, mesh bootstrap from lobby peers, and public resume/heartbeat behavior. Unit tests do not prove these work together.

Recommendation:

Add at least one local Playwright flow that starts the lobby and PeerServer, uses a deterministic test catalog image or intercepted catalog fetch, creates a public game, joins it from a second browser context, verifies no image metadata in the lobby, verifies pieces render after snapshot, and verifies public resume starts from local storage.

### 5. Private Mesh Acceptance Coverage Is Still Partial

Severity: medium

Private invite now has real local PeerServer e2e coverage, which closes part of the older M1.8 manual-verification gap. The tests cover host-to-guest joining and a replacement guest after a stale guest leaves.

Evidence:

- Private e2e creates a game, copies invite, joins from a second context, and moves a piece: `examples/react-crdt/tests/peerjs/jigsaw-strangers-invite.spec.ts:16-69`.
- Replacement guest/stale peer cursor behavior is covered: `examples/react-crdt/tests/peerjs/jigsaw-strangers-invite.spec.ts:77-120`.
- The original M1 acceptance included a third user joining through a non-creator peer, original creator leaving while others continue, and D joining through B after A closes. I did not find an e2e test for that full chain.

Impact:

The core two-browser path is proven locally, but the full-mesh peer-forwarding and continued-play-after-bootstrap-leaves requirements are not fully demonstrated.

Recommendation:

Add a three-browser Playwright test: A creates, B joins A, C joins B's invite, verify A/B/C open peer counts, close A, move a piece in B and observe C, then D joins from B.

### 6. Presence Is Not Driven By Mesh Connection State

Severity: medium

M1a called for presence derived from mesh peer membership plus activity. The current social layer only consumes ephemeral social records and ages actors over time; mesh connection state is not passed into the social reducer.

Evidence:

- `useJigsawStrangersSocialLayer` accepts only `{editor, localActor, enabled}` and reads `editor.useEphemeral(...)`: `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersSocial.tsx:40-56`.
- The playing screen has mesh `connections`, but passes only editor/localActor/enabled into the social hook: `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx:390-413`.
- Social state marks actors offline only after `socialOfflineAfterMs = 5 * 60_000`: `examples/react-crdt/src/apps/jigsaw-strangers/socialState.ts:24-25`, `examples/react-crdt/src/apps/jigsaw-strangers/socialState.ts:94-110`.

Impact:

Disconnected peers can remain visible as active/idle for minutes, and presence count can diverge from actual mesh connectivity. That is especially noticeable in a game header whose purpose is "who is here now."

Recommendation:

Feed `mesh.connectionsStore` and known peers into the social layer. Mark actors offline/reconnecting promptly on connection close, and keep activity aging as a fallback. Consider clearing a peer's ephemeral actor records when a connection closes.

### 7. Retained-Update Delta Sync Is Incomplete

Severity: medium-low

The follow-up plan included retained-update delta sync as an optimization. Code for sync-state, update-request, and update-response exists, but the coverage check is weak and likely falls back to snapshots often.

Evidence:

- `retainedUpdateCoverage()` advertises only `{through: snapshotVectorRef.current}` and no lower bound: `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts:287-300`.
- `canCoverWithRetainedUpdates` checks the remote coverage but also requires the local `retainedUpdatesRef.current.length > 0`: `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts:450-452`.
- If that check fails, `handleSyncState` requests a full snapshot: `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts:454-465`.

Impact:

This is mostly an efficiency/acceptance gap because the full snapshot fallback should preserve correctness. It does mean the "small gaps can sync by update delta" acceptance criterion is not robustly met.

Recommendation:

Clarify retained coverage semantics with a `from` boundary, remove the dependency on local retained updates when evaluating remote coverage, and add hook-level tests where a receiver with an older vector requests updates instead of a snapshot.

## What Looks Complete

- Dedicated `jigsaw-strangers` entry and Vite build are present.
- Private create/resume/save uses real jigsaw sessions and artifacts.
- `JigsawBoard` was extracted and the Strangers UI uses it directly, while `JigsawPanel` remains the demo wrapper with undo/redo/download.
- Manifest-only mesh snapshots and targeted artifact request/response exist.
- CRDT document merge, version vectors, provider-level `replaceRemoteDocument`, and jigsaw saved-session join behavior are implemented.
- Social protocol/state/chat/cursor/presence UI are implemented and covered by unit/component tests.
- Public lobby client and Bun/SQLite server exist, with image-field rejection and server-side admission rules.

## Recommended Next Work

1. Fix public create failure to continue into unlisted invite-only play.
2. Make initialized snapshot reconciliation artifact-aware before publishing merged documents.
3. Expose `hex` in Strangers create.
4. Add public create/join/resume Playwright coverage with local lobby and PeerServer.
5. Add the full A/B/C/D private mesh e2e.
6. Tie social presence to mesh connection state.
7. Tighten retained-update coverage semantics or explicitly mark delta sync as best-effort only.
