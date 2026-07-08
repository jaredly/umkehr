# Plan M1.6: Complete And Harden Private Invite Join Flow

## Goal

Finish Step 6 from `plan-m1.md`: make opening an invite link a reliable, product-quality join path.

After this step, invite joining should handle saved local data, snapshot/artifact loading, clear progress states, failure recovery, joined-game persistence, and transition into the live board without replacing the active PeerJS mesh.

This builds on M1.5. The mesh protocol and hook exist; M1.6 should tighten the join lifecycle around them.

## Scope

In scope:

- Audit and harden `JigsawStrangersJoining`.
- Make the join state machine explicit and testable.
- Improve handling of saved local sessions for the same `gameId`.
- Ensure snapshot artifact manifests are compared against locally stored artifacts before requesting contents.
- Ensure missing artifacts are requested only from the snapshot supplier.
- Ensure validated artifacts are loaded into `jigsawArtifactStore` before board render.
- Persist joined sessions and mesh metadata.
- Keep the same PeerJS mesh instance alive from joining into playing.
- Improve user-facing loading and error states.
- Add tests around successful join, missing artifacts, saved-session reuse, invalid/offline peers, and persistence.

Out of scope:

- Public lobby.
- Social features from M1a: chat, cursors, names, presence.
- Server-assisted invite fallback.
- Full multi-snapshot CRDT reconciliation. Keep the M1.5 first-snapshot behavior, but do not make the join flow depend on replacing initialized local state.
- TURN or custom PeerJS signaling deployment.

## Current Starting Point

M1.5 added:

- `examples/react-crdt/src/lib/peerjs/meshProtocol.ts`
- `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/meshPersistence.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/meshSession.ts`
- live invite links for created/resumed games
- first-pass invite join in `JigsawStrangersJoining`

Known M1.5 implementation notes:

- `JigsawStrangersJoining` owns the mesh hook through join and board render. Keep that.
- Snapshot messages carry artifact manifests only.
- Targeted artifact requests are implemented in the mesh hook.
- Joined sessions are currently built by `privateJigsawSessionFromRemoteSnapshot`.
- Multi-snapshot reconciliation is deferred and documented in `followup.md`.
- Multi-browser manual PeerJS verification was not run during M1.5.

Important current files:

- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/meshSession.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/meshPersistence.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.ts`
- `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts`
- `examples/react-crdt/src/lib/peerjs/meshProtocol.ts`

## Desired Join State Machine

Make the joining flow explicit, even if implemented with React state plus mesh state rather than a formal reducer.

Suggested app-level stages:

```ts
type PrivateJoinStage =
    | {kind: 'loading-local'; gameId: string; peerId: string}
    | {kind: 'opening-peer'; gameId: string; peerId: string}
    | {kind: 'connecting'; gameId: string; peerId: string; localPeerId?: string}
    | {kind: 'waiting-for-snapshot'; gameId: string; peerId: string; localPeerId: string}
    | {kind: 'requesting-artifacts'; gameId: string; peerId: string; missingCount: number}
    | {kind: 'saving'; gameId: string}
    | {kind: 'playing'}
    | {kind: 'error'; gameId: string; peerId: string; message: string};
```

This does not have to be exported exactly as written, but the UI and tests should be able to observe these meaningful states.

Rules:

- `loading-local`: load saved session and mesh metadata for `gameId`.
- `opening-peer`: create/open local PeerJS peer.
- `connecting`: connect to invite peer id.
- `waiting-for-snapshot`: connection exists or was attempted and no valid snapshot is available yet.
- `requesting-artifacts`: snapshot manifest arrived and at least one required artifact is missing.
- `saving`: snapshot plus artifacts are available and the joined session is being persisted.
- `playing`: render `JigsawStrangersGame` with the same mesh hook instance.
- `error`: show recovery actions.

Keep mesh-specific internals inside `usePeerJsMeshSync`; the product component should translate mesh state into product language.

## Step 1: Audit Existing Join Lifecycle

Review `JigsawStrangersJoining.tsx` against `plan-m1.md` Step 6.

Confirm:

- It creates a local actor through saved or fresh mesh metadata.
- It opens a local PeerJS peer.
- It connects to the invite peer id.
- It waits for a snapshot before rendering the board.
- It does not create a second PeerJS peer when entering playing.
- It persists the joined game after a valid snapshot and required artifacts.
- It exposes copy invite with the joining peer's own peer id once playing.

Fix any drift found during the audit before adding new behavior.

## Step 2: Local Saved Data Handling

When opening an invite for `gameId`, load in parallel:

- `loadPrivateJigsawGameSession(gameId)`
- `loadPrivateJigsawMeshMetadata(gameId)`

Behavior:

- If there is no saved session, join from the invite snapshot as usual.
- If there is a saved session with matching artifact contents:
  - use saved artifacts to satisfy the incoming manifest where fingerprint hashes match
  - request only missing or mismatched artifacts from the snapshot supplier
  - preserve saved display metadata such as title, createdAt, settings, and image name where sensible
- If there is a saved session but artifacts do not match the incoming manifest:
  - do not render from stale artifacts
  - request the mismatched artifacts
  - after validation, overwrite the saved game record for that `gameId`
- If the saved game record is invalid or missing required artifacts:
  - ignore it for rendering
  - still allow the invite join to continue from the remote snapshot

Do not regenerate board/image artifacts during join.

## Step 3: Snapshot And Artifact Flow

The target join sequence:

1. Receive `snapshot` with CRDT document and artifact manifest.
2. Validate the snapshot document through `jigsawMeshProtocol(gameId)`.
3. Compare manifest entries against available local artifacts for that `gameId`.
4. If all artifacts are locally available and match:
   - load them into `jigsawArtifactStore`
   - build joined session
   - persist session
   - render board
5. If any artifacts are missing or mismatched:
   - request only those artifact ids
   - send the request only to the peer that supplied the manifest
   - validate returned artifacts against requested manifest entries
   - combine them with locally matching artifacts
   - validate the combined artifact set against the full manifest
   - load into `jigsawArtifactStore`
   - build joined session
   - persist session
   - render board

Failure cases:

- invalid snapshot: reject and show error
- manifest supplier disconnects before required artifacts arrive: show error
- artifact response has wrong id/kind/version/fingerprint: show error
- artifact response times out: show error
- IndexedDB save fails: render board only if artifacts are valid, but show non-blocking save error

## Step 4: Joined Session Construction

Strengthen `meshSession.ts`.

Current helper:

- `privateJigsawSessionFromRemoteSnapshot(...)`

Desired behavior:

- Preserve saved `createdAt`, title, settings, and imageName when a saved session exists for the same `gameId`.
- Use remote snapshot document as the initial joined document when no safer reconciliation exists.
- Build a serializable `CrdtLocalHistory<JigsawState>` through `hydrateCrdtLocalHistoryForApp`.
- Store full validated artifact contents.
- Derive fallback title/settings from board/image artifacts.
- Set `updatedAt` to join time.

Add tests for:

- no saved session
- saved metadata preserved
- fallback metadata from artifacts
- custom image artifact title/name
- malformed or incomplete artifact data falls back safely

Note:

- True reconciliation between saved local CRDT history and remote snapshot remains a follow-up. Do not silently prefer stale saved CRDT state over the remote invite snapshot in this step.

## Step 5: Joining UI And Recovery

Make `JoiningStatus` more useful without adding a large new UI surface.

Required visible states:

- Loading saved puzzle data
- Connecting to peer
- Waiting for snapshot
- Requesting artifacts
- Loading puzzle
- Could not join

Error recovery:

- `Home`
- `Saved games`
- Optional `Retry` if the same invite can be retried without leaving the route

Error messages should distinguish:

- invite peer unavailable/offline
- no valid snapshot before timeout
- snapshot validation failure
- artifact validation failure
- supplier disconnected before artifacts arrived
- save failed after successful join

Keep the screen mobile friendly and avoid demo controls.

## Step 6: Mesh Metadata Persistence During Join

Persist mesh metadata during the join:

- stable `localActor`
- new local peer id once PeerJS opens
- invite peer as `lastBootstrapPeerId`
- known peers learned through `members`
- connected peers with `lastSeenAt` / `lastConnectedAt`

Rules:

- Do not save the current local peer id as a future bootstrap target.
- Keep known peers bounded.
- Save metadata even if session persistence fails; it can help future rebootstrap.
- On successful join, the joined peer's invite link must use its own current peer id, not the original invite peer id.

## Step 7: Tests

### Unit Tests

Add or extend `meshSession` tests:

- builds a joined session from remote snapshot and artifacts
- preserves saved metadata when joining a known `gameId`
- uses fallback metadata when saved metadata is absent
- keeps artifact contents exactly as validated; does not regenerate

Add or extend `meshProtocol` / hook-helper tests if needed:

- missing artifact ids are calculated from saved local artifacts
- targeted artifact requests are tied to the snapshot supplier
- invalid artifact responses do not trigger `onSnapshotReady`
- supplier disconnect during pending artifact request sets error

### Component Tests

Add or extend `JigsawStrangersApp.test.tsx` or create `JigsawStrangersJoining.test.tsx`.

Prefer injecting a fake mesh implementation if direct PeerJS is awkward under jsdom.

Cover:

- invite URL renders joining state, not saved-games redirect
- local saved data loads before join attempt
- successful snapshot with locally available artifacts renders board
- successful snapshot with missing artifacts waits for artifact response before board render
- joined game is saved to IndexedDB
- saved metadata is preserved after joined persistence
- invalid/offline invite shows error recovery actions
- artifact validation failure does not render board
- playing after join has enabled copy invite once local peer id exists
- playing after join does not show undo/redo/download/disconnect UI

### Manual Tests

Run at least these before calling 1.6 done:

- Browser A creates private game.
- Browser B joins from A's invite.
- B reaches board and can copy its own invite.
- B refreshes after joining and can resume the saved joined game.
- Browser C joins from B's invite.
- A closes; B and C continue.
- Browser D attempts an expired/offline invite and gets recovery UI.
- Custom image game: B joins A and image artifact renders correctly.
- Mobile viewport: invite join states fit and board is usable after join.

## Verification Commands

Focused tests:

```bash
npm exec vitest -- run \
  examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx \
  examples/react-crdt/src/lib/peerjs/meshProtocol.test.ts
```

Add any new test file paths to this command, for example:

```bash
npm exec vitest -- run \
  examples/react-crdt/src/apps/jigsaw-strangers/meshSession.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersJoining.test.tsx
```

Dedicated build:

```bash
cd examples/react-crdt
npm run build:jigsaw-strangers
```

Manual server:

```bash
cd examples/react-crdt
npm run dev -- --host 127.0.0.1 --port 5176
```

Open:

```text
http://127.0.0.1:5176/jigsaw-strangers.html
```

## Acceptance Criteria

- Opening a valid invite link starts the join flow immediately.
- Saved-games startup does not override a valid invite URL.
- The join flow waits for a valid snapshot before rendering the board.
- Artifact manifests are compared against local artifacts for the same `gameId`.
- Missing artifact contents are requested only from the snapshot supplier.
- Invalid or mismatched artifact responses are rejected.
- Valid artifacts are loaded into `jigsawArtifactStore` before board render.
- Joined sessions are persisted in IndexedDB under `gameId`.
- Saved display metadata is preserved when joining a game already stored locally.
- The active PeerJS mesh instance is preserved from joining into playing.
- After joining, copy invite uses the joining peer's own live peer id.
- Join errors show recovery actions.
- Focused tests and `build:jigsaw-strangers` pass.

## Risks And Notes

- Real PeerJS/WebRTC behavior is hard to cover in jsdom. Keep pure hook/helper tests strong and run manual multi-browser checks.
- The current first-snapshot rule can still lose local unsynced progress when a saved local session receives a remote snapshot. Keep that called out in `followup.md`.
- Custom image artifacts can be large, so avoid broad retries or broadcast artifact requests.
- If the mesh hook does not expose enough progress detail for the join UI, add small explicit state fields rather than inferring from text labels.
- Keep join and play under one mesh owner. Reopening PeerJS after snapshot receipt would invalidate the new peer's invite link and can strand other peers.
