# Plan M1.5: Private PeerJS Mesh Sync And Live Invites

## Naming Note

This plan treats `M1.5` as the next implementation slice after `plan-m1.4.md`: replacing the local-only private game transport with real PeerJS full-mesh sync.

The product-level social layer is named `M1a` in `research.md`. Chat, cursors, and player presence should come after private create/join mesh is stable.

## Goal

Make private games actually multiplayer:

- A creator opens a private game and gets a live invite link once PeerJS is ready.
- A joiner opens that invite link, receives a CRDT snapshot manifest, requests any missing artifact contents from the manifest supplier, and enters the same puzzle.
- Any joined peer can create their own invite link.
- Existing peers forward newly discovered peers so the group becomes a full mesh.
- If the original creator leaves after others are connected, the remaining peers continue playing.
- Joined games are saved locally by `gameId` so refresh/resume still works.
- On page refresh, the local game state rehydrates and the app tries to rebuild mesh connections from recently known peers.

This step should keep the M1.4 local board UI and persistence behavior, but replace `createLocalJigsawTransport()` in product play/join paths with a mesh-capable PeerJS transport.

## Scope

In scope:

- Add mesh protocol types and validators separate from the existing host/client PeerJS protocol.
- Add a `usePeerJsMeshSync` hook that implements `SyncedTransport`.
- Wire live PeerJS state into `JigsawStrangersPlaying`.
- Replace the joining placeholder with a real invite join flow.
- Send snapshots with artifact manifests only.
- Request missing artifact contents only from the peer that supplied the manifest.
- Validate artifact responses before loading.
- Persist joined sessions after snapshot plus required artifacts are available.
- Persist lightweight mesh bootstrap metadata per `gameId` so refresh/resume can reconnect to recently known peers.
- Surface useful connection/joining errors.
- Add focused unit/component tests for protocol, mesh bookkeeping, invite join flow, and product UI state.

Out of scope:

- Public game lobby or server metadata.
- Chat, cursors, player names, avatars, and richer presence.
- TURN configuration beyond the existing `peerOptions()`.
- Reusing the exact same PeerJS peer id across refresh.
- Rehydrating live WebRTC `DataConnection` objects. Those are process-local and must be recreated.
- Snapshot merge from multiple competing suppliers beyond a conservative safe path.
- Full browser-to-browser E2E automation if it would require brittle PeerJS signaling control.

## Current Starting Point

M1.4 implemented:

- `JigsawBoard` as a UI-free board component.
- `JigsawPanel` as the demo wrapper.
- `JigsawStrangersPlaying` rendering the real board.
- Local-only transport in `examples/react-crdt/src/apps/jigsaw-strangers/localTransport.ts`.
- IndexedDB persistence of local private games and board edits.
- Disabled/pending copy-invite button using `peer-pending`.

Important current files:

- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGame.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.ts`
- `examples/react-crdt/src/lib/peerjs/protocol.ts`
- `examples/react-crdt/src/lib/peerjs/usePeerJsSync.ts`
- `examples/react-crdt/src/lib/peerjs/peerOptions.ts`
- `examples/react-crdt/src/lib/peerjs/types.ts`

The existing PeerJS hook is host/client oriented. Do not try to force it into mesh mode in place. Add mesh-specific files and reuse only general helpers/constants where they fit.

## Target Files

Likely new files:

- `examples/react-crdt/src/lib/peerjs/meshProtocol.ts`
- `examples/react-crdt/src/lib/peerjs/meshProtocol.test.ts`
- `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts`
- `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.test.ts` if the hook can be tested with a fake Peer adapter
- `examples/react-crdt/src/apps/jigsaw-strangers/meshSession.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/meshPersistence.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersJoining.test.tsx` if useful

Likely changed files:

- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/types.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGame.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/testIndexedDb.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/jigsawStrangers.css`

## Mesh Protocol

Create `meshProtocol.ts` with a protocol version that is distinct in shape from the existing host/client messages, even if it reuses `PEER_PROTOCOL_VERSION`.

Suggested types:

```ts
export type MeshPeerInfo = {
    peerId: string;
    actor: string;
};

export type MeshArtifactManifestEntry = {
    id: string;
    kind: string;
    version: number;
    fingerprintHash: string;
};

export type MeshPeerMessage<TState> =
    | {
          kind: 'hello';
          version: 1;
          actor: string;
          docId: string;
      }
    | {
          kind: 'snapshot';
          version: 1;
          actor: string;
          docId: string;
          document: CrdtDocument<TState>;
          artifacts: MeshArtifactManifestEntry[];
      }
    | {
          kind: 'members';
          version: 1;
          actor: string;
          docId: string;
          peers: MeshPeerInfo[];
      }
    | {
          kind: 'artifact-request';
          version: 1;
          actor: string;
          docId: string;
          requestId: string;
          artifactIds: string[];
      }
    | {
          kind: 'artifact-response';
          version: 1;
          actor: string;
          docId: string;
          requestId: string;
          artifacts: SerializedArtifact[];
      }
    | {
          kind: 'updates';
          version: 1;
          actor: string;
          docId: string;
          batchId: string;
          updates: CrdtUpdate[];
      }
    | {
          kind: 'ephemeral';
          version: 1;
          actor: string;
          docId: string;
          messages: EphemeralMessage<unknown>[];
      };
```

Validation rules:

- `docId` must match the target `gameId`.
- `actor` must be non-empty.
- `hello` has no host/client role.
- `snapshot` validates the CRDT document and artifact manifest only.
- `snapshot` must reject full artifact payload fields. Do not silently accept `artifacts` as serialized contents.
- `members` must ignore invalid entries, self entries, or duplicate peer ids, depending on whether parse or merge owns that filtering. Prefer parser strictness for malformed entries and merge strictness for self/dedupe.
- `artifact-request` must contain non-empty artifact ids and a non-empty request id.
- `artifact-response` must validate serialized artifact envelopes and enforce the existing artifact size budget.
- `updates` must validate update batches and reject empty batches.
- `ephemeral` can reuse existing ephemeral validation and byte budget.

Artifact helper functions to include:

- `manifestEntryForSerializedArtifact(artifact)`
- `artifactManifestForSerializedArtifacts(artifacts)`
- `missingArtifactIds(manifest, availableArtifacts)`
- `validateArtifactsForManifest(manifest, artifacts)`

The manifest validation must compare:

- `id`
- `kind`
- `version`
- `fingerprintHash`

## Mesh Hook Contract

Add `usePeerJsMeshSync<TState>()`.

Suggested public shape:

```ts
export type PeerMeshState =
    | {kind: 'initializing'}
    | {kind: 'ready'; peerId: string}
    | {kind: 'joining'; peerId: string; invitePeerId: string; stage: MeshJoinStage}
    | {kind: 'error'; message: string};

export type MeshJoinStage =
    | 'connecting'
    | 'waiting-for-snapshot'
    | 'requesting-artifacts'
    | 'ready';

export type PeerMeshConnectionInfo = {
    peerId: string;
    actor?: string;
    open: boolean;
    queuedOutgoing: number;
    gotSnapshot: boolean;
    error?: string;
};

export type PeerJsMeshSync<TState> = {
    transport: SyncedTransport;
    stateStore: ExternalStore<PeerMeshState>;
    connectionsStore: ExternalStore<PeerMeshConnectionInfo[]>;
    snapshotStore: ExternalStore<CrdtDocument<TState> | null>;
    localPeerIdStore: ExternalStore<string | null>;
    knownPeersStore: ExternalStore<MeshPeerInfo[]>;
    connect(peerId: string): void;
    destroy(): void;
    setSnapshotDocument(document: CrdtDocument<TState>): void;
};
```

Suggested hook inputs:

```ts
export function usePeerJsMeshSync<TState>({
    actor,
    docId,
    initialDocument,
    initialArtifacts,
    protocol,
    invitePeerId,
    bootstrapPeers,
    onKnownPeersChange,
    onSnapshotReady,
    onArtifacts,
    loadArtifact,
}: ...)
```

Keep the final signature practical, but it needs to support:

- Create/resume path with an initial document and artifacts.
- Join path with no initial document until snapshot arrives.
- Setting/replacing the current document after the CRDT provider saves.
- Serving artifact requests from local serialized artifacts.
- Loading validated remote artifacts.
- Reporting a snapshot plus artifacts as ready for the app to persist and render.
- Attempting reconnects to persisted bootstrap peers after refresh/resume.
- Reporting updated known-peer metadata so the app can persist it.

## Mesh Behavior

Every peer should:

- Open a PeerJS peer with `peerOptions()`.
- Accept inbound connections.
- Connect outbound to the invite peer on join.
- Connect outbound to recently known bootstrap peers on resume.
- Send `hello` when a connection opens.
- Track remote peer id and actor after `hello` or any valid message.
- If initialized, send a snapshot manifest to newly connected peers.
- Send a `members` message to newly connected peers with all known peers.
- Announce newly connected peers to existing peers.
- Connect to newly discovered peers.
- Broadcast local CRDT update batches to all open connections.
- Rebroadcast unseen remote update batches to all open connections except the sender.
- Deduplicate update batches by `batchId`.
- Broadcast ephemeral messages to all open connections.
- Rebroadcast unseen remote ephemeral messages only if a dedupe id exists. If there is no reliable ephemeral id/batch identity, do not rebroadcast remote ephemeral in this step.

Connection canonicalization:

- Keep one canonical connection per remote peer id.
- If both peers connect at once, use a deterministic rule.
- Preferred simple rule: keep the connection initiated by the lexicographically smaller peer id; close or ignore the duplicate.
- If PeerJS does not expose enough direction metadata cleanly, keep the first open connection and close later duplicates, but document that tradeoff in the code and tests.

Member forwarding:

- When A joins B, B sends A a snapshot and a member list.
- B announces A to existing peers.
- A connects to every announced peer it is not already connected to.
- Existing peers connect to A only if the duplicate-connection rule says they should initiate.

Resume/rebootstrap behavior:

- Do not try to preserve live `DataConnection` objects across refresh. They are gone when the page reloads.
- Do not rely on getting the same PeerJS id after refresh.
- On resume, load the saved game and open a fresh local PeerJS peer id.
- Load saved mesh metadata for that `gameId`.
- Attempt outbound connections to recently known peer ids, newest first.
- Once any peer connects, announce the fresh local peer id through `hello` and `members`.
- The rest of the mesh should learn the refreshed peer through normal member forwarding.
- If no saved peer is reachable, the player continues solo with the restored local game state and a fresh invite link.
- Avoid connecting to the previous local peer id from this same browser session if it was persisted.

Snapshot handling:

- Create/resume peers start initialized and can send snapshots immediately after PeerJS opens.
- Join peers start uninitialized.
- The first valid snapshot initializes the joiner.
- Later snapshots must not blindly replace local state.
- For M1.5, choose a conservative safe behavior:
  - If the local provider has not initialized, accept the first snapshot.
  - If already initialized, ignore later snapshots and rely on update propagation.
  - Add a code comment noting that true multi-snapshot reconciliation is future work.

Updates:

- Local `transport.publish(updates)` sends one `updates` message with a new `batchId`.
- Remote `updates` are delivered through `transport.subscribe`.
- Remote update batches are rebroadcast only once.
- Use `latestCrdtUpdateBatchTimestamp` to advance the local HLC clock on receive, matching the existing PeerJS transport.

Artifacts:

- Snapshot messages include `artifactManifest`, not full serialized artifacts.
- When a peer receives a snapshot manifest, it compares against local artifacts for the same `gameId`.
- Missing artifact contents are requested only from the connection that supplied that snapshot manifest.
- Artifact response is accepted only if every artifact matches the requested manifest entries.
- After all required artifacts are available, load them into `jigsawArtifactStore`.
- If the manifest supplier disconnects before responding, show a join error with a recover action. Do not ask unrelated peers for artifacts in M1.5.

## App Integration

### Create And Resume

In `JigsawStrangersPlaying`:

- Replace the unconditional `createLocalJigsawTransport()` with `usePeerJsMeshSync`.
- For `source: 'created' | 'resumed'`, initialize the mesh hook with:
  - `docId: session.gameId`
  - a stable actor for this browser runtime
  - `initialDocument` from `session.history.doc`
  - `initialArtifacts: session.artifacts`
- Pass `mesh.transport` into `jigsawCrdtRuntime.Provider`.
- Call `mesh.setSnapshotDocument(history.doc)` whenever the provider saves a new history so newly joined peers receive the current document.
- Keep saving local and remote-applied changes back to IndexedDB through the existing `save` callback.
- Enable "Copy invite" only when the mesh state has a local `peerId`.
- Build invite URLs with the real local peer id.
- Show a compact connection count and status in the header.

Status examples:

- `Connecting`
- `Invite ready`
- `2 peers`
- `Connection issue`

Do not add disconnect controls.

### Refresh And Resume Mesh Rebootstrap

Refreshing a page cannot restore the old WebRTC connections. It can restore local game state and retry connection to known peers.

Persist per-game mesh metadata:

```ts
export type PrivateJigsawMeshMetadata = {
    gameId: string;
    localActor: string;
    lastLocalPeerId?: string;
    knownPeers: Array<{
        peerId: string;
        actor?: string;
        lastSeenAt: string;
        lastConnectedAt?: string;
    }>;
    lastBootstrapPeerId?: string;
    updatedAt: string;
};
```

Rules:

- `localActor` should be stable for the saved game in this browser so CRDT authorship does not change on every refresh.
- `lastLocalPeerId` is informational. Do not assume it can be reused.
- `knownPeers` should exclude the current local peer id before saving.
- Keep the list bounded, e.g. most recent 10 peers.
- On resume, pass known peer ids into `usePeerJsMeshSync` as `bootstrapPeers`.
- The hook should try those peers after local PeerJS opens.
- If one connects, normal `members` exchange should rebuild the mesh.
- If none connect, remain ready/solo and expose a new invite link.
- Update metadata whenever a peer connects, sends a valid message, or is learned through `members`.

### Join

Replace `JigsawStrangersJoining` placeholder behavior:

- On mount, create a local mesh peer with `docId: gameId`.
- Connect to the invite `peerId`.
- Show stages:
  - connecting to peer
  - waiting for snapshot
  - requesting artifacts
  - loading puzzle
- After the first snapshot and all required artifacts are ready:
  - Build a `PrivateJigsawGameSession` with `source: 'joined'`.
  - Use incoming snapshot as `history.doc` with an appropriate local history wrapper.
  - Load artifacts into `jigsawArtifactStore`.
  - Save the session through `savePrivateJigsawGameSession`.
  - Route to `{kind: 'playing', session, source: 'joined'}`.
- If a saved game already exists with the same `gameId`, load it and reconcile conservatively:
  - Use local artifacts that match the incoming manifest.
  - Request only missing artifacts.
  - Prefer the incoming snapshot for initial join rendering unless there is a clear CRDT merge helper already available.
  - Save the resulting session over the existing `gameId`.

The existing `JigsawStrangersPlaying` route starts a new mesh hook. That means the join hook must either:

- Hand off the live mesh instance into playing state, or
- Combine joining and playing under a single component that owns the mesh hook for the whole lifecycle.

Prefer the second option if it keeps React hook lifetime simpler:

- `JigsawStrangersMultiplayerGame` owns mesh setup.
- It can render joining stages until `session` exists.
- Then it renders the board with the same mesh transport.

Avoid creating a PeerJS connection in `JigsawStrangersJoining`, tearing it down, and immediately opening a second PeerJS peer in `JigsawStrangersPlaying`; that would invalidate the invite chain and waste the successful join.

### Route Shape

The existing route type can stay mostly the same, but live mesh ownership may require an internal component state:

```ts
| {kind: 'joining'; gameId: string; peerId: string}
| {kind: 'playing'; session: PrivateJigsawGameSession; source: 'created' | 'resumed' | 'joined'}
```

If hook ownership is simpler with a combined route, add:

```ts
| {kind: 'mesh-playing'; session?: PrivateJigsawGameSession; source: ...; invitePeerId?: string}
```

Only change the route model if it materially simplifies the implementation.

## Session Construction From Snapshot

Add helpers in `meshSession.ts` or `privateGame.ts`:

- `privateJigsawSessionFromRemoteSnapshot(...)`
- `privateJigsawSessionFromPersistedAndRemoteSnapshot(...)` if needed.

Required fields:

- `gameId`: invite `gameId`
- `title`: derive from the board artifact title if available, otherwise a generic private puzzle title
- `createdAt`: incoming metadata does not exist yet, so use now unless a saved local record exists
- `updatedAt`: now
- `settings`: derive best-effort from the board artifact where possible, or preserve saved local settings if present
- `history`: local history wrapping the received CRDT document
- `artifacts`: full validated serialized artifacts

Be explicit if some metadata is best-effort. Public-game metadata will later provide cleaner source-of-truth details.

## Persistence Rules

- Created/resumed games keep current M1.4 save behavior.
- Joined games are saved after snapshot plus artifacts are available.
- Mesh metadata is persisted separately from CRDT history/artifacts and keyed by `gameId`.
- Mesh metadata stores known peer ids and actors only, not game state or artifacts.
- On refresh/resume, use mesh metadata only as bootstrap hints.
- Save artifact contents independently via existing persistence.
- Do not regenerate artifacts while saving or joining.
- On local or remote CRDT update application, save the latest history back to the same `gameId`.
- If save fails, show a non-blocking header error as M1.4 does.

## Error Handling

Useful user-facing errors:

- Browser cannot open PeerJS peer.
- Invite peer is unavailable.
- Connection opened but no valid snapshot arrived before timeout.
- Received invalid snapshot.
- Received snapshot for a different game id.
- Missing artifacts could not be fetched from the manifest supplier.
- Artifact response failed fingerprint validation.
- IndexedDB save failed after join.

Timeouts:

- Add a join snapshot timeout, e.g. 20 seconds.
- Add an artifact response timeout, e.g. 20 seconds.
- Keep timeout constants local and testable.

Recovery:

- Invalid/offline invite should offer Home and Saved Games if saved games exist.
- A joined-but-unsaved session should not enter the board silently if required artifacts are missing.

## Test Plan

### Protocol Tests

Add `meshProtocol.test.ts`:

- Parses valid `hello`.
- Rejects wrong version/doc id/empty actor.
- Parses valid snapshot with CRDT document and artifact manifest.
- Rejects snapshot containing serialized artifact contents instead of manifest entries.
- Rejects invalid CRDT document.
- Parses members and rejects malformed peer entries.
- Parses artifact request with non-empty ids.
- Parses artifact response with serialized artifacts under the size cap.
- Rejects artifact response over the size cap.
- `missingArtifactIds` returns only unknown artifacts.
- `validateArtifactsForManifest` rejects wrong id/kind/version/fingerprint.
- Parses valid updates and rejects empty/invalid update batches.
- Parses valid ephemeral and rejects oversized batches.

### Mesh Bookkeeping Tests

If feasible, make the hook accept a small Peer adapter/factory so tests do not require the real PeerJS signaling server.

Cover:

- Local publish broadcasts updates to all open peers.
- Remote update batch is delivered once and rebroadcast once.
- Duplicate update batch is ignored.
- Member merge ignores self and deduplicates known peers.
- Discovered peers are connected according to the tie-break rule.
- Resume bootstrap attempts recently known peers after local PeerJS opens.
- Resume bootstrap does not attempt to connect to the previous local peer id.
- Newly connected initialized peer receives snapshot manifest and members.
- Missing artifact request is sent only to the snapshot supplier.
- Artifact response validates against the supplier manifest before `onArtifacts`.
- Supplier disconnect during artifact request sets an error.

If the full hook is too hard to unit test in one pass, extract pure helpers for:

- connection canonicalization
- member merge
- seen-batch dedupe
- artifact request planning

Test those helpers directly and keep the React hook tests narrower.

### App Component Tests

Use fakes for mesh sync where possible:

- Created private game shows disabled invite while mesh initializes.
- Created private game enables copy invite with the real peer id.
- Invite URL starts in joining state and shows join stages.
- Successful join loads artifacts, saves the session, and renders the board route as `source: joined`.
- Join with missing artifact response shows error and does not render board.
- Resumed game with saved mesh metadata starts with restored state and attempts peer rebootstrap.
- Resumed game with no reachable known peers remains playable solo and exposes a fresh invite.
- Product playing screen still omits undo/redo/download/disconnect UI.
- Connection count/status appears in the header.
- Existing saved-games startup behavior still takes no-invite precedence.

### Manual Verification

Run a local dev server and check:

- Browser A creates a private game.
- A's copy invite button becomes enabled and contains A's PeerJS id.
- Browser B opens A's invite.
- B receives the board and can move pieces.
- A sees B's moves.
- B can copy its own invite.
- Browser C joins from B's invite.
- A, B, and C all receive moves from each other.
- Close A; B and C continue moving pieces.
- Browser D joins from B after A is closed.
- Refresh B while C is still online; B resumes the saved puzzle, opens a fresh peer id, reconnects through known peer metadata, and receives C's later moves.
- Refresh B after all other peers are gone; B resumes solo and gets a fresh invite.
- Create a custom-image private game and join it from a second browser.
- Mobile viewport can join, copy invite, drag pieces, and pan/zoom.

## Verification Commands

Focused tests:

```bash
npm exec vitest -- run \
  examples/react-crdt/src/lib/peerjs/meshProtocol.test.ts \
  examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx
```

If hook tests are split or not present, replace that path with the pure-helper test file created during implementation.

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

Then open:

```text
http://127.0.0.1:5176/jigsaw-strangers.html
```

## Acceptance Criteria

- Created private games open a PeerJS peer and expose a live invite link.
- Invite links contain the current local peer id and `gameId`.
- Opening an invite link connects to the invite peer and waits for a valid snapshot.
- Snapshot messages send artifact manifests only.
- Missing artifacts are requested only from the manifest supplier.
- Artifact responses are fingerprint-validated before loading.
- Joined peers render the real `JigsawBoard`.
- Moves from any peer propagate to all connected peers.
- A peer joining through a non-creator becomes part of the same mesh.
- Remaining peers continue after the original creator closes.
- Joined sessions are persisted by `gameId`.
- Refresh/resume restores local game state and creates a fresh invite link.
- Refresh/resume attempts to reconnect to recently known peers for that `gameId`.
- If at least one known peer is still online and reachable, the refreshed browser rejoins the mesh with its new peer id.
- If no known peer is reachable, the refreshed browser remains playable solo.
- Product UI shows peer/invite status but no disconnect, undo, redo, download-state, or demo document controls.
- Focused tests and `build:jigsaw-strangers` pass.

## Risks And Notes

- PeerJS tests against the real signaling server will be slow and flaky. Prefer a fake adapter or pure helper tests.
- Keeping the same live PeerJS instance across joining and playing is important. Do not join with one peer id and then silently switch to another.
- Page refresh necessarily creates a new live networking session. Persisted peer ids are bootstrap hints, not durable membership.
- The CRDT provider may need a clean way to initialize from a remote document after the hook receives a snapshot. Keep that lifecycle explicit.
- Snapshot metadata does not currently include title/settings. Deriving from artifacts is acceptable for private joined games in this step.
- Custom image artifacts may be large. The targeted request/response path should enforce size limits and avoid putting contents into snapshots.
- Full multi-snapshot reconciliation is intentionally deferred. First snapshot wins; later snapshots are ignored once initialized.
- Follow-up needed: implement snapshot merging/reconciliation for cases where a peer receives multiple valid snapshots or already has local CRDT history before a remote snapshot arrives.
- Network failures should degrade into clear route/header errors, not blank board states.

## Handoff To Product Social Layer

After this step, M1 private multiplayer should be functional. The next product-level M1a/social layer can build on the mesh transport's ephemeral channel for:

- player presence
- player names/colors
- remote cursors or piece hover/drag indicators
- lightweight in-game chat
