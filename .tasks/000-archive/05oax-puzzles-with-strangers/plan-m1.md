# Plan M1: Private Puzzles With Strangers

## Scope

M1 delivers private multiplayer jigsaw games with no application server.

In scope:

- Dedicated private-game entrypoint and full-page UI.
- Private create flow with board generation type, tabs, surface, tile count, and image selection/upload.
- IndexedDB persistence for multiple private games keyed by `gameId`, including a visible saved-games picker/resume UI.
- PeerJS full-mesh sync with peer forwarding.
- Invite links containing a live peer id.
- Jigsaw game UI using almost all available viewport space.
- Mobile-friendly create, join, invite, drag, pan, and zoom workflows.

Out of scope for M1:

- Public lobby.
- Catalog image attribution.
- Server-side game metadata.
- Chat, cursors, and presence. These are M1.5.
- Cloudflare Durable Objects.

## Deliverable Shape

Prefer a dedicated Vite entry, matching the Wordsearch PeerJS demo pattern:

- `examples/react-crdt/vite.jigsaw-strangers.config.ts`
- `examples/react-crdt/jigsaw-strangers.html`
- `examples/react-crdt/src/jigsaw-strangers-main.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/*`

The product should not depend on `PeerJsApp` or the general `DemoTopBar`. Those abstractions carry host/client assumptions, document-manager UI, and demo controls that conflict with M1.

## Implementation Steps

### 1. Product Entry And Shell

- Add the Vite config, HTML entry, and React main file.
- Add a top-level `JigsawStrangersApp`.
- Model the app as a small state machine:
  - `home`
  - `create-private`
  - `saved-games`
  - `joining`
  - `playing`
  - `error`
- Parse invite URLs on boot. If `peer` and `game` are present, start in `joining`.
- Define invite URL helpers with a stable shape:

```text
/?game=<gameId>&peer=<peerId>
```

or, if the entry gets its own HTML page:

```text
/jigsaw-strangers.html?game=<gameId>&peer=<peerId>
```

### 2. Reusable Jigsaw Initialization

- Extract the useful document-init pieces from `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx` so the new shell can create games without the generic document manager.
- Keep validation aligned with `jigsawApp.documentInit.validate`.
- Reuse existing upload behavior:
  - Max input file size: 20 MB unless there is a reason to change it.
  - Rescale/compress after upload before creating artifacts.
  - WebP first, JPEG fallback.
- Support the current board options:
  - Generation type: rectangular, Voronoi, hat monotile.
  - Surface: plane, torus, Mobius where compatible.
  - Tabs boolean.
  - Piece counts: 9, 12, 30, 60, 120, 600, 1000.
- Create a `PrivateGameSession` object containing:
  - `gameId`
  - `history`
  - artifact manifest
  - `createdAt`
  - `updatedAt`
  - selected board settings for display
  - optional display title

### 3. Private Persistence

- Add IndexedDB persistence for private games keyed by `gameId`.
- Support storing multiple games, not just the most recent game.
- Add a visible saved-games picker/resume UI.
- Store a cloned serializable CRDT history, artifact manifest, and artifact contents.
- Include schema version and schema fingerprint hash so stale persisted state can be rejected safely.
- Track `createdAt` and `updatedAt` for display and sorting.
- Save local CRDT history after local edits.
- Save artifacts independently so large image artifacts can be loaded/requested by id.
- On refresh:
  - Show saved games if there is no invite link.
  - Allow resuming any valid stored game by `gameId`.
  - Restore jigsaw artifacts before rendering.
  - Open a fresh PeerJS peer.
  - Generate a fresh invite link using the new peer id.
- On invite join:
  - Persist the joined game under its `gameId` after a valid snapshot and required artifacts are available.
  - If a stored game with the same `gameId` exists, reconcile with the incoming snapshot instead of creating a duplicate saved game.
- Do not promise that old invite links survive refresh. The old peer id may be gone.

### 4. Full-Page Jigsaw UI

- Refactor the existing jigsaw UI into a UI-free `JigsawBoard` plus wrapper components.
- `JigsawBoard` should contain the board viewport, pieces, minimap, drag/pan/zoom/snap behavior, and rendering logic.
- `JigsawBoard` should not render headers, undo/redo, download-state, document-manager, invite, or other product/demo chrome.
- The existing demo-facing `JigsawPanel` should become a wrapper around `JigsawBoard` and preserve the current demo behavior.
- The new strangers app should use `JigsawBoard` directly with its own page/header chrome.
- Parent components should own local UI state, including:
  - preview visibility
  - local unplaced-piece layout/reshuffle seed
  - any selected board view controls
- Pass parent-owned state and callbacks into `JigsawBoard`.
- Add `JigsawStrangersHeader`:
  - Compact game title/status.
  - Connected peer count.
  - Copy invite button.
  - Preview toggle.
  - Reshuffle button if retained.
  - Error/connection indicator.
- Add full-page CSS:
  - Root shell `height: 100dvh`.
  - Header fixed/minimal height.
  - Puzzle area `minmax(0, 1fr)`.
  - `JigsawBoard` and `.jigsawViewport` fill available height in this product mode.
- Ensure there is no visible disconnect UI.

### 5. Mesh PeerJS Protocol

- Add mesh protocol support separately from the existing host/client transport.
- Suggested files:
  - `examples/react-crdt/src/lib/peerjs/meshProtocol.ts`
  - `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts`
- Reuse validation logic from `protocol.ts` where practical.
- Message kinds:
  - `hello`
  - `snapshot`
  - `updates`
  - `ephemeral`
  - `members`
  - `artifact-request`
  - `artifact-response`
- `members` should include known peer ids and actors.
- Snapshots should include the CRDT document and artifact manifest only, not artifact contents.
- If a peer sees an artifact id/fingerprint it does not have locally, it should request that artifact's contents.
- Artifact requests should go only to the peer that supplied the manifest that referenced the missing artifact.
- Artifact responses should include full serialized artifact contents and must be fingerprint-validated before loading.
- If the manifest supplier disconnects before serving required artifacts, the join should surface an error or retry the join path; do not broadcast the request to unrelated peers in M1.
- Every peer should:
  - Accept inbound connections.
  - Connect to discovered peers.
  - Send a snapshot manifest to a newly connected peer if it has initialized game state.
  - Serve requested artifact contents for artifacts it has locally.
  - Announce a newly connected peer to existing peers.
  - Broadcast local CRDT updates to all open peers.
  - Rebroadcast unseen remote update batches to all peers except the sender.
  - Deduplicate update batches by `batchId`.
  - Keep one canonical connection per remote peer id.
- Use a deterministic duplicate-connection policy. A simple option:
  - If both sides connect at once, keep the connection initiated by the lexicographically smaller peer id and close/ignore the duplicate.
- Treat multiple snapshots during join as a CRDT reconciliation path:
  - First valid snapshot initializes local state.
  - Later snapshots must not blindly replace local state.
  - If direct snapshot merge is awkward, defer full multi-snapshot ingestion and document the chosen safe behavior in code/tests.

### 6. Join Flow

- When opening an invite link:
  - Create a local actor.
  - Open a local PeerJS peer.
  - Connect to the invite peer id.
  - Wait for a snapshot with artifact manifest.
  - Compare the manifest with locally stored artifacts for the same `gameId`.
  - Request missing artifact contents from the peer that supplied the manifest.
  - Load validated artifacts into `jigsawArtifactStore`.
  - Initialize `jigsawCrdtRuntime.Provider`.
  - Persist the joined game in IndexedDB.
  - Enter `playing`.
- Show useful waiting/error states:
  - Connecting to peer.
  - Waiting for snapshot.
  - Requesting missing artifacts.
  - Invalid or offline invite peer.
  - Snapshot/artifact validation failure.
  - Manifest supplier disconnected before required artifacts were received.
- After joining, expose a copy invite button using the joining peer's own peer id.

### 7. Host/Create Flow

- When creating a private game:
  - Generate `gameId`.
  - Generate initial history and artifacts.
  - Persist the game locally.
  - Open a local PeerJS peer.
  - Enter `playing`.
  - Copy invite should use the local peer id once PeerJS is ready.
- Save local CRDT history after local edits.
- Save/update the game record in IndexedDB by `gameId`.
- Keep artifacts stable. Do not regenerate artifacts on every save.

### 8. Test Coverage

Unit tests:

- Mesh protocol accepts valid messages and rejects invalid doc ids, protocol versions, actors, snapshots, artifacts, and empty update batches.
- Snapshot messages carry artifact manifests, not artifact contents.
- Missing artifacts are requested only from the peer that supplied the manifest.
- Artifact responses are fingerprint-validated before loading.
- Member list merge ignores self and deduplicates peers.
- Duplicate connection tie-break behavior is deterministic.
- Update batch dedupe prevents rebroadcast loops.
- Invite URL parse/build round trips.
- IndexedDB private game persistence stores multiple games by `gameId`.
- Saved game records validate schema version/fingerprint and reject stale data.
- Artifact save path serializes current artifacts without regenerating new board artifacts.

Component tests:

- Private create flow enters the game and shows copy invite once PeerJS is ready.
- Saved-games picker lists multiple stored games and resumes the selected game.
- Private refresh can restore a selected persisted game and produce a fresh invite link.
- Invite join flow waits for snapshot before rendering the puzzle.
- Invite join flow requests missing artifacts from the snapshot supplier before rendering the puzzle.
- Invalid invite shows recovery UI.
- Product shell uses `JigsawBoard` without undo/redo/download/disconnect UI.
- Existing demo `JigsawPanel` still renders its wrapper UI around `JigsawBoard`.
- Full-page puzzle shell keeps the viewport inside the visible page on desktop and mobile sizes.

E2E/manual tests:

- Browser A creates a private game.
- Browser B joins from A's invite.
- Browser C joins from B's invite.
- A, B, and C end with direct mesh connections.
- Moving/snapping pieces in any browser updates the others.
- Close A; B and C continue playing.
- D joins from B after A is closed.
- Refresh B; B reloads the persisted puzzle and gets a fresh invite link.
- Create multiple private games and resume each from the saved-games picker.
- Mobile viewport: create, copy invite, drag pieces, pan, zoom, and toggle preview.

## Acceptance Criteria

- A user can create a private game with supported jigsaw settings and an uploaded image.
- The creator immediately lands in a full-page puzzle UI.
- The creator can copy an invite link after PeerJS is ready.
- Another user can open the invite link, receive the game snapshot manifest, request any missing artifacts from that peer, and play.
- Any joined user can copy their own invite link.
- A third user joining through a non-creator peer becomes part of the same mesh.
- If the original creator leaves after others have joined, the remaining peers can continue playing.
- A refreshed creator or joined player can choose from saved private games, restore one, and issue a new invite link.
- Multiple private games can be stored locally and resumed by `gameId`.
- Snapshot sync sends artifact manifests first, then missing artifact contents on targeted request to the manifest supplier.
- Undo, redo, download-state, document manager, and disconnect controls are not visible in the product UI.
- The puzzle viewport fills the page below a thin header on desktop and mobile.
- Tests cover the mesh protocol, persistence, invite URLs, and core private create/join flows.

## Dependencies And Risks

- PeerJS default signaling is acceptable for M1, but WebRTC connectivity can still fail under some NAT/firewall setups.
- Current `MAX_PEER_ARTIFACT_BYTES` may be too low for private uploaded images after compression. Measure realistic uploaded artifacts during implementation.
- Lazy artifact loading reduces snapshot size, but artifact responses still need size limits and validation.
- 600/1000-piece boards may be expensive on mobile. M1 should verify high-piece-count rendering even if no optimization is done yet.
- Multiple-snapshot reconciliation needs careful handling. It should not replace already-active local state with an arbitrary snapshot.
- The current jigsaw artifact store is module-global. The product shell must load artifacts before rendering and avoid accidental regeneration.
- IndexedDB introduces async loading paths around app startup, game resume, artifact restoration, and join completion.

## Suggested Work Order

1. Add entrypoint/shell and product routing states.
2. Extract jigsaw initialization helpers.
3. Add IndexedDB private-game and artifact persistence.
4. Refactor `JigsawPanel` into `JigsawBoard` plus wrapper UI.
5. Build the full-page private create/play UI.
6. Implement mesh protocol and hook, including manifest-first artifact requests.
7. Wire create, resume, and join flows to mesh sync.
8. Add tests for protocol, artifact requests, persistence, URLs, and UI states.
9. Run desktop/mobile visual verification.
