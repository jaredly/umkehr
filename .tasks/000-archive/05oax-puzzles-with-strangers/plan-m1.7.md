# Plan M1.7: Harden Private Create/Host Flow

## Goal

Finish Step 7 from `plan-m1.md`: make creating or resuming a private game a reliable host path.

After this step, a creator should be able to configure a puzzle, create a local session, persist it, enter the full-page board, open a PeerJS mesh, copy a live invite once ready, keep artifacts stable across saves, and continue hosting after refresh/resume with a fresh peer id.

## Scope

In scope:

- Audit and harden `JigsawStrangersCreate`.
- Audit and harden created/resumed play in `JigsawStrangersPlaying`.
- Ensure create persists the game before entering playing.
- Ensure created/resumed play opens PeerJS and exposes invite readiness clearly.
- Ensure the initial snapshot document is kept current as local edits are saved.
- Ensure local CRDT history saves after edits.
- Ensure artifact contents are stable and not regenerated during save/resume.
- Ensure mesh metadata is created, loaded, and persisted correctly for created/resumed games.
- Ensure resume attempts known-peer bootstrap but remains playable solo if none connect.
- Add focused tests around create, resume, invite readiness, save failures, and artifact stability.

Out of scope:

- Invite join flow; M1.6 covered that.
- Public lobby/server.
- Social features from M1a.
- Full multi-snapshot reconciliation.
- Redesigning the create form beyond necessary state/error clarity.

## Current Starting Point

M1.6 implemented the hardened join path.

Current create/play pieces:

- `JigsawStrangersCreate` builds a `PrivateJigsawGameSession` with `createPrivateJigsawGameSession`.
- It saves that session with `savePrivateJigsawGameSession`.
- It routes to `{kind: 'playing', session, source: 'created'}`.
- `JigsawStrangersPlaying` loads/creates mesh metadata.
- `JigsawStrangersMeshPlaying` opens `usePeerJsMeshSync` with:
  - stable `localActor`
  - `initialDocument: initialSession.history.doc`
  - `initialArtifacts: initialSession.artifacts`
  - bootstrap peers from mesh metadata
- `JigsawStrangersGame` enables `Copy invite` when `localPeerId` exists.
- `saveHistory` updates the session, persists it, and calls `mesh.setSnapshotDocument(history.doc)`.

Known relevant issue:

- `JigsawStrangersApp.test.tsx` currently fails in at least one run with `Invalid hook call` / React dispatcher `useState` null before exercising the M1.6 changes. Do not hide that. Either fix the test environment problem during M1.7 or document it clearly if it is unrelated and still present.

## Step 1: Audit Create Flow

Review `JigsawStrangersCreate.tsx`.

Confirm:

- Settings validate through the same path as generic jigsaw document init.
- Plane-only board types force `surface: 'plane'`.
- Upload image processing completes before submit.
- Oversized/invalid image files block submit with a clear error.
- Double-submit is prevented while saving.
- `savePrivateJigsawGameSession(session)` completes before entering playing.
- On save failure, the user stays on create and sees an error.
- Created session artifacts are already loaded into `jigsawArtifactStore`.

Fix any drift.

## Step 2: Host Mesh Lifecycle

Review `JigsawStrangersPlaying` for `source: 'created' | 'resumed'`.

Required behavior:

- Created games create fresh mesh metadata immediately.
- Resumed games load existing mesh metadata, or create fresh metadata if none exists.
- `localActor` remains stable for a saved game across refresh/resume.
- PeerJS opens when the playing screen mounts.
- Before PeerJS opens, copy invite is disabled and status indicates connecting.
- After PeerJS opens, copy invite uses the current local peer id.
- The old `lastLocalPeerId` is not reused as the invite peer id.
- Resumed games pass known peers as bootstrap hints, excluding the last local peer id.
- If bootstrap peers are unavailable, the game remains playable solo with a fresh invite link.
- Mesh errors appear as non-blocking header status unless they prevent local play.

Do not add disconnect UI.

## Step 3: Snapshot Freshness

Created/resumed peers serve snapshots to new joiners. Those snapshots must reflect the latest saved board state.

Confirm:

- `jigsawCrdtRuntime.Provider` save callback runs after local and remote-applied CRDT updates.
- `saveHistory` updates `sessionRef.current`.
- `saveHistory` calls `mesh.setSnapshotDocument(history.doc)` before or while persisting.
- If persistence fails, the mesh snapshot still has the latest in-memory document so new joiners are not served stale state.
- If artifacts are added through remote artifact responses, `sessionRef.current.artifacts` is updated and later saved with history.

Add a small helper if needed to avoid duplicated session update logic between created/resumed and joined play.

## Step 4: Persistence And Artifact Stability

The host path must not regenerate artifacts after creation.

Confirm:

- Initial creation is the only place that calls `initialArtifactsForApp`.
- `savePrivateJigsawGameSession` serializes `session.artifacts`, not fresh generated artifacts.
- Resume loads artifact contents from IndexedDB and calls `loadSerializedArtifacts`.
- A custom image game remains a custom image game after:
  - create
  - first board edit save
  - refresh/resume
  - another board edit save
- Saved game summaries do not load large artifact contents.

Potential test helper:

- Create a session with a custom image artifact.
- Save it.
- Mutate history only.
- Save again.
- Assert artifact ids/fingerprint hashes/data are unchanged.

## Step 5: Invite UX

Keep it small but explicit:

- `Copy invite` disabled while local peer id is unavailable.
- Button title or nearby status should communicate invite readiness.
- Successful copy should give minimal feedback if practical.
- If clipboard write fails, show or expose a fallback URL without blocking gameplay.
- The invite URL should always use:
  - current page URL base
  - current `gameId`
  - current local PeerJS id

Avoid embedding artifact data or old peer ids in invite URLs.

## Step 6: Resume Host Behavior

Saved/resumed games should behave like hosts for future joiners.

Required behavior:

- Resume loads session by `gameId`.
- Artifacts load before board render.
- Mesh opens with saved stable `localActor`.
- Fresh local peer id is persisted as `lastLocalPeerId`.
- Known peers are attempted as bootstrap peers.
- New invite link uses the fresh peer id.
- Local edits after resume persist to the same `gameId`.

Manual expectation:

- If everyone else is gone, resume is solo but invite-ready.
- If another peer is still online and known metadata exists, resume should reconnect opportunistically.

## Step 7: Tests

### Unit Tests

Extend or add tests for:

- `createPrivateJigsawGameSession` creates stable artifacts and loads them into the store.
- Custom image artifacts survive save/load/save without regeneration.
- Mesh metadata merge for created/resumed games:
  - preserves stable actor
  - records fresh local peer id
  - excludes current local peer from bootstrap peers
  - bounds known peers

### Component Tests

Add/repair component tests around create/resume:

- Create form blocks submit while image is processing.
- Create form surfaces save failure and does not enter playing.
- Successful create saves session before route enters playing.
- Created game shows `Copy invite` disabled before PeerJS is ready.
- Created game enables invite with local peer id after PeerJS ready.
- Created game does not show undo/redo/download/disconnect UI.
- Resume loads mesh metadata and starts playing.
- Resume with known peers passes bootstrap peers excluding `lastLocalPeerId`.
- Save failure after a move shows non-blocking header error.

If `JigsawStrangersApp.test.tsx` still has the React invalid-hook issue:

- Diagnose whether multiple React instances are loaded.
- Fix the test setup if feasible.
- If not feasible inside M1.7, move create/resume coverage into smaller component/pure tests and keep the failure documented in the log.

### Manual Tests

Run before calling 1.7 done:

- Create default private game.
- Confirm board appears and invite becomes ready.
- Copy invite and verify it contains current `gameId` and current local peer id.
- Move/snap at least one piece; refresh; resume; confirm board state persists.
- Create custom-image game; refresh/resume; confirm image still renders.
- Create custom-image game; make a move; refresh/resume; confirm image still renders and progress persists.
- Resume a saved game after previous peer id is gone; confirm fresh invite link.
- With another browser still online, resume and confirm bootstrap reconnect if known peer metadata exists.
- Mobile viewport: create form, start game, invite button, and board header remain usable.

## Verification Commands

Focused tests:

```bash
npm exec vitest -- run \
  examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/meshSession.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx \
  examples/react-crdt/src/lib/peerjs/meshProtocol.test.ts
```

If new create/resume-specific tests are split out, add them to the command.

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

- Creating a private game generates a `gameId`, CRDT history, and artifacts.
- The created game is saved before entering playing.
- Created playing opens a local PeerJS peer.
- Copy invite is disabled until PeerJS has a local peer id.
- Copy invite uses the current local peer id once ready.
- Local edits update IndexedDB under the same `gameId`.
- The latest in-memory document is available for snapshots to new joiners.
- Artifacts are not regenerated during save or resume.
- Custom image artifacts survive create, edit-save, refresh, and resume.
- Resumed games open a fresh peer id and fresh invite link.
- Resumed games attempt known-peer bootstrap but remain playable solo if no peers are reachable.
- Product UI still omits undo, redo, download-state, document manager, and disconnect controls.
- Focused tests and `build:jigsaw-strangers` pass, or any remaining test-environment blocker is documented with a clear cause.

## Risks And Notes

- The create path is easy to over-test through the full app shell. Prefer focused tests plus one or two route-level smoke tests.
- Clipboard behavior is browser-dependent. Test URL construction separately from clipboard success.
- PeerJS readiness is async. Avoid brittle tests that assume immediate peer id availability.
- Artifact stability is the key correctness risk for custom images; assert fingerprints and data, not just artifact count.
- The current snapshot reconciliation follow-up remains separate from host/create hardening.
