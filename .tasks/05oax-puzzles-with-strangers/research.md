# Research: Puzzles With Strangers

## Goal

Build a public/private multiplayer jigsaw website on top of `examples/react-crdt/src/apps/jigsaw`.

The intended product shape is:

- A visitor can create a game or join an available public game.
- Public games expose only metadata in the lobby: board type, tile type, and tile count. The picture is hidden until joining.
- Public games are joinable for up to 20 minutes after creation and until 10 people have joined.
- Private games skip the lobby server, allow custom image upload, and use invite links containing a live peer id.
- Game data lives only among connected peers. If every player leaves, the game is gone.
- The puzzle UI should be full page, mobile-friendly, and omit demo-specific controls like undo, redo, and disconnect.

Milestones from the task:

- M1: private game functionality, no application server.
- M1.5: in-game social layer: chat, cursors, and player presence.
- M2: public games with a Bun/SQLite backend on Linode.
- M3: optional Cloudflare Durable Objects backend.

## Current Code Shape

Relevant files:

- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/model.ts`
- `examples/react-crdt/src/apps/jigsaw/schema.ts`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/lib/peerjs/usePeerJsSync.ts`
- `examples/react-crdt/src/lib/peerjs/protocol.ts`
- `examples/react-crdt/src/lib/peerjs/PeerJsApp.tsx`
- `examples/react-crdt/src/lib/peerjs/PeerJsControls.tsx`
- `examples/react-crdt/src/apps/wordsearch/WordsearchPeerJsDemo.tsx`
- `examples/react-crdt/src/style.css`
- `examples/react-crdt-server/src/index.ts`
- `examples/react-crdt-server/src/store.bun.ts`

The jigsaw app already has most of the gameplay primitives:

- Board generation is artifact-backed, not CRDT-state-backed.
- The CRDT state is small:

```ts
export type JigsawState = {
    positions: Record<string, Coord>;
    connections: Record<string, number>;
};
```

- The board artifact stores generated piece geometry, image metadata, surface type, piece count, and title.
- Uploaded images are serialized as `jigsaw-image` artifacts containing compressed data URLs.
- `JigsawPanel` already supports pointer drag, pan, wheel zoom, minimap, preview image, snapping, reshuffle, and state download.
- `JigsawPanel` currently includes demo controls that should be hidden or replaced for the strangers website: title, preview toggle, reshuffle, download state, undo, redo.
- Current CSS constrains `.jigsawViewport` to `height: min(56dvh, 620px)` with a minimum height. The new site needs a layout where the puzzle area fills the viewport below a thin header.

The current PeerJS implementation is not full mesh:

- `usePeerJsSync` has a two-role model: `host` and `client`.
- The host sends snapshots to clients.
- Clients publish updates only to `lastHostPeerIdRef`.
- The host rebroadcasts client updates and ephemeral messages to other connections.
- Current invite links are host-oriented. `PeerJsControls` only builds an invite URL when `role === 'host'`.
- `disconnect` and connection debugging UI are built into the general controls.

The Wordsearch PeerJS demo is useful as a lighter UI reference:

- It uses `PeerJsControls` with `variant="bar"`.
- It persists host session in local storage.
- It has friendlier error handling for invalid invite links.
- It still uses the same hub-and-spoke host/client transport.

The existing PeerJS protocol already transfers enough information for joining a puzzle:

- `hello` identifies actor, doc id, protocol version, and role.
- `snapshot` transfers the CRDT document plus serialized artifacts.
- `updates` transfers CRDT updates.
- `ephemeral` transfers bounded transient messages.
- `MAX_PEER_ARTIFACT_BYTES` is currently `128_000`.
- There is a test proving a generated 120-piece Voronoi jigsaw board artifact fits under the artifact cap. Custom uploaded image artifacts are more likely to exceed this cap, depending on compression and dimensions.

## Product Decisions

- "Tile type" means the current board generation type plus the `tabs` boolean.
- Public games should expose everything the jigsaw library currently supports: rectangular, Voronoi, hat monotile; plane, torus, Mobius where compatible; tabs; and piece counts 9, 12, 30, 60, 120, 600, and 1000.
- Public games use catalog images only. Private games can use uploaded images.
- Public game image identity is not part of server metadata.
- Public games can continue via peer invite links after they are archived or removed from the public lobby.
- Private games persist locally across refresh.
- The default PeerJS signaling server is acceptable for now. TURN can wait until there is evidence that connectivity failures justify it.
- The product should likely use a custom Vite config/entry, similar to the Wordsearch PeerJS demo.
- Catalog image attribution should be visible in the bottom-right corner of the game screen.
- Preview image is available immediately.
- Chat, cursors, and presence are deferred to M1.5.

## Proposed Product Architecture

Separate the product from the generic demo shell instead of trying to make `PeerJsApp` fit all requirements.

Add a dedicated app entry/shell for puzzles with strangers. It can reuse:

- `jigsawApp` validation and artifact creation logic.
- `jigsawCrdtRuntime.Provider`.
- `JigsawPanel` rendering and jigsaw command logic, after adding a product-oriented display mode.
- `peerOptions()`.
- Peer protocol validation helpers where possible.

Avoid reusing `PeerJsApp` directly because it assumes:

- A document manager.
- Host/client roles.
- Local persistence as the host authority.
- A sidebar control surface.
- Host-only invite links.

The product shell should instead have states like:

- `home`: create or join.
- `create-private`: choose custom image or stock image plus board settings.
- `create-public`: choose stock/random image plus board settings.
- `public-lobby`: list available games.
- `joining`: connecting to a peer and waiting for snapshot.
- `playing`: full-screen puzzle with a thin header.
- `error`: invalid invite, peer unavailable, game full, expired public game, unsupported browser, etc.

This should probably be a dedicated Vite entry/config, similar to the existing Wordsearch PeerJS demo, rather than only another mode inside the general demo shell.

## M1: Private Games

M1 can be client-only.

Create flow:

1. User chooses private game.
2. User configures board generation type, tabs, tile count, surface, and image.
3. The app creates a fresh CRDT history and initial jigsaw artifacts locally.
4. The local browser opens a PeerJS peer and enters the game immediately.
5. The header exposes "copy invite" using the local peer id.

Private games should persist locally across refresh. A refresh creates a new PeerJS peer id, so old invite links to that browser session may stop working, but the local puzzle document/artifacts should be restored and the refreshed player should be able to create a new invite link.

Join flow:

1. User opens an invite link containing at least the inviter peer id and a game/document id.
2. The local peer connects to that inviter.
3. The inviter sends a snapshot with CRDT document and artifacts.
4. The joining peer loads artifacts, hydrates local CRDT history, and starts publishing updates.
5. Existing peers learn about the new peer and establish direct connections.

Private invite URL shape should be explicit and stable. A likely version:

```text
/?app=jigsaw-strangers&mode=private&game=<gameId>&peer=<peerId>
```

or, if this becomes a standalone site:

```text
/join/<gameId>?peer=<peerId>
```

Invite links remain live only while the peer id in the link is online and able to provide the first snapshot.

Uploaded private images can be accepted broadly and normalized after upload through rescaling/compression before they become jigsaw artifacts.

## Full Mesh Sync Design

The main technical change is replacing the host/client transport with a peer mesh transport.

Suggested protocol additions:

```ts
type MeshPeerInfo = {
    peerId: string;
    actor: string;
};

type MeshPeerMessage<TState> =
    | ExistingHello
    | ExistingSnapshot<TState>
    | ExistingUpdates
    | ExistingEphemeral
    | {kind: 'members'; version: 1; actor: string; docId: string; peers: MeshPeerInfo[]};
```

Behavior:

- Every peer accepts inbound connections.
- Every peer can connect outbound to any known peer.
- Every peer maintains `knownPeers`, `connections`, and a dedupe set for seen update batches.
- When peer A joins peer B, B sends a snapshot and a member list.
- B announces A to all existing peers.
- A connects to all announced peers.
- Existing peers connect to A if they are not already connected.
- To avoid duplicate simultaneous connections, define a deterministic tie breaker: for a pair of peer ids, only the lexicographically smaller id initiates if both discover each other at the same time, or allow duplicate attempts but keep one canonical record per remote peer id.
- Updates and ephemeral messages are broadcast to all open peers.
- On receiving an update batch, a peer applies it locally and rebroadcasts it to all peers except the sender if the batch id has not been seen.
- Snapshots should only be used for initial join or explicit resync, not as a normal update broadcast.
- A joining peer may receive snapshots from multiple peers. The implementation should treat that as a CRDT reconciliation case, not as an error. Practically, this needs a clear merge path for snapshot documents: accept the first snapshot to initialize local state, then reconcile subsequent snapshots by ingesting their CRDT contents/updates instead of replacing local state wholesale.
- Artifacts should be attached to snapshots and possibly requestable if a peer receives state before artifacts.

Important CRDT note: the existing CRDT update path should tolerate duplicate or reordered updates, but the mesh transport should still dedupe by `batchId` to avoid message storms.

Possible new files:

- `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts`
- `examples/react-crdt/src/lib/peerjs/meshProtocol.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersHeader.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawLobby.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/gameCatalog.ts`

Alternatively, if this should stay under `apps/jigsaw`, keep product-specific files in `examples/react-crdt/src/apps/jigsaw/strangers/`.

## Jigsaw UI Changes

Make `JigsawPanel` accept a display/config prop rather than forking gameplay code.

Likely prop shape:

```ts
type JigsawPanelChrome = {
    title?: string;
    showHeader?: boolean;
    showPreviewToggle?: boolean;
    showReshuffle?: boolean;
    showDownloadState?: boolean;
    showUndoRedo?: boolean;
};
```

For the strangers game:

- Use a page shell with `height: 100dvh`.
- Header should be thin and fixed-height, with game status, connected count, preview toggle, reshuffle if desired, and invite button.
- Puzzle viewport should be `minmax(0, 1fr)` and consume all remaining height.
- Remove demo top bar and document manager.
- Do not show disconnect UI. Connection status can be a compact indicator.
- Keep preview toggle and allow the preview image immediately for both private and public games.
- Keep reshuffle only for unplaced pieces. It is local layout state today, not shared game state, so it is safe.
- Consider moving "download state" behind development/debug only.
- Show image attribution in the bottom-right corner of the game screen for catalog images.
- Mobile: keep minimap small, ensure header controls wrap without consuming too much vertical space, and verify drag/pan gestures against browser scrolling.

## Image Catalog

Public games need a curated catalog of stock images.

Recommended representation:

```ts
type PuzzleCatalogImage = {
    id: string;
    title: string;
    credit: string;
    license: string;
    sourceUrl: string;
    imageUrl: string;
    width: number;
    height: number;
};
```

For public games:

- Use only catalog images. Public games should not allow custom uploads.
- Do not store the catalog image id, title, URL, or attribution in server game metadata.
- Do not send image information in the lobby response.
- At game creation, the creator resolves the catalog entry client-side and produces jigsaw artifacts locally. A random image can also be selected client-side before game creation.
- Joining players learn the image only from the snapshot/artifacts sent by peers after they join.

Image hiding is therefore a server metadata rule and a lobby UX rule: the server does not know the image for a game, and the lobby does not display it. If the frontend ships the full catalog, a determined user can still inspect the catalog, but they cannot learn which image a specific public game uses from lobby metadata alone.

Private games can reuse the existing upload processing in `JigsawApp.tsx`:

- Max upload is currently 20 MB.
- Processed edge is currently 720 px.
- Quality is currently 0.78.
- Encoded output is WebP when possible, JPEG fallback.

Need to revisit artifact size limits for private uploaded photos. `MAX_PEER_ARTIFACT_BYTES = 128_000` may be too low for compressed uploaded images even after resize.

## M2: Public Lobby With Bun/SQLite

The public lobby server should know only metadata and live admission state.

Minimum server data:

```ts
type PublicGameRecord = {
    gameId: string;
    createdAt: string;
    expiresAt: string;
    archivedAt?: string;
    creatorPeerId: string;
    joinCount: number;
    maxPlayers: 10;
    boardType: 'rectangular' | 'voronoi' | 'hat';
    surface: 'plane' | 'torus' | 'mobius';
    tabs: boolean;
    pieceCount: number;
};
```

Lobby list endpoint should return only:

- `gameId`
- `createdAt`
- `expiresAt`
- `joinCount`
- `maxPlayers`
- `boardType`
- `surface`
- `tabs`
- `pieceCount`
- available bootstrap peer ids, but not picture details

Possible endpoints:

- `POST /api/games`
  - Creates a public game metadata record.
  - Requires board options and creator peer id.
  - Does not receive or store image information.
  - Returns `gameId`, normalized settings, and maybe `expiresAt`.
- `GET /api/games`
  - Lists active games where `createdAt >= now - 20m`, `joinCount < 10`, and not archived.
  - Includes all known joined peer ids with recent heartbeats so joiners can try multiple bootstrap peers.
- `POST /api/games/:gameId/join`
  - Atomically increments join count if active and not full.
  - Returns all known peer ids for that game, plus public settings.
  - Does not return image information.
- `POST /api/games/:gameId/peers`
  - A joined peer advertises or refreshes its current peer id as a possible bootstrap peer.
- `POST /api/games/:gameId/archive`
  - Optional: creator/client can archive early if full. Server can also archive lazily.

Public invite links should continue to work after the lobby archives or forgets the game, as long as the peer id in the invite is still online and can provide a snapshot. The server should not gate peer-to-peer invite links once players are already in the game.

SQLite schema sketch:

```sql
create table games (
  game_id text primary key,
  created_at text not null,
  expires_at text not null,
  archived_at text,
  creator_peer_id text not null,
  join_count integer not null default 1,
  max_players integer not null default 10,
  board_type text not null,
  surface text not null,
  tabs integer not null,
  piece_count integer not null
);

create table game_peers (
  game_id text not null,
  peer_id text not null,
  first_seen_at text not null,
  last_seen_at text not null,
  primary key (game_id, peer_id)
);
```

The repo already has a Bun server example under `examples/react-crdt-server`, including Bun entrypoints and SQLite store tests. That server is much more than the lobby needs, but it is a useful pattern for:

- Bun HTTP server setup.
- CLI/config parsing.
- Store unit tests with temp SQLite databases.
- CORS and health endpoint style.

For this product, create a small dedicated lobby server rather than extending the CRDT branch server.

## M3: Cloudflare Durable Objects

Cloudflare Durable Objects are a reasonable optional replacement for Bun/SQLite if deployment simplicity or per-game coordination matters.

Fit:

- One Durable Object per game can hold metadata, join count, and active bootstrap peers.
- TTL/alarms can archive games after 20 minutes.
- No game data needs to be stored in the object.

Tradeoffs:

- More platform-specific code and deployment config.
- PeerJS signaling still needs to be hosted/configured separately unless using a hosted PeerJS server.
- Durable Objects are useful for admission control, but not required for M1 or basic M2.

## Risks And Edge Cases

### Bootstrap Peer Goes Offline

Invite links contain one peer id. If that peer is gone, the link cannot bootstrap. This is expected for private games, but public games should improve odds by storing several recent bootstrap peer ids in the lobby server.

### Public Join Count Accuracy

The requirement says a game fills when 10 people have joined, not when 10 are currently connected. That means `joinCount` can be monotonic. If someone refreshes repeatedly, decide whether they consume multiple slots. This remains open; the simplest M2 behavior is to count every successful join request.

### Snapshot Size

Large boards and uploaded images may exceed current PeerJS message validation caps. Generated board geometry for 120-piece Voronoi fits today. 600/1000-piece boards and uploaded images are in scope, so they need measurement and likely artifact-size tuning.

### Mesh Message Storms

Full mesh forwarding must dedupe update batches and member announcements. Without dedupe, every update can be rebroadcast indefinitely.

### Split Brain On Join

If two disconnected groups exist for the same game and later reconnect, CRDT updates should merge, but snapshots are trickier. A joining peer should accept one initial snapshot, then rely on updates. If it receives another snapshot after it already has a document, either ignore it or implement explicit resync carefully.

### Artifact Consistency

All peers in a game must use the same board artifact and image artifact. Snapshot artifacts should be fingerprint-validated. The mesh protocol should reject conflicting artifacts for the same game id after initial load.

### Hidden Public Images

Public image identity is hidden from server metadata and the lobby UI. The creator chooses or randomly selects a catalog image client-side, generates artifacts locally, and peers learn the image only from the game snapshot after joining.

### NAT And Connectivity

PeerJS/WebRTC full mesh will fail for some users depending on NAT/firewall conditions and TURN availability. The default PeerJS server is acceptable for now. TURN can be deferred until testing shows it is necessary.

### Mobile Performance

1000 pieces plus canvas rendering, many DOM buttons, and full mesh updates may be expensive on mobile. 1000-piece games are in scope, so mobile testing needs to include high-piece-count boards and identify whether rendering optimizations are required.

## Testing Strategy

Unit tests:

- Mesh protocol validation.
- Member-list merge and connection tie-break behavior.
- Update dedupe and rebroadcast behavior.
- Artifact conflict detection.
- Snapshot reconciliation when multiple peers provide snapshots during join.
- Public lobby filtering: active, expired, full, archived.
- Atomic join count behavior in Bun/SQLite store.
- Invite URL parse/build round trips.
- Presence/chat/cursor ephemeral message validation and expiry.

Component tests:

- Private create flow enters game and exposes invite link.
- Private game survives refresh by loading persisted local state.
- Join link auto-connects and waits for snapshot.
- Invalid invite shows recovery UI.
- Public lobby hides image fields and displays board metadata.
- Full-page jigsaw shell hides undo/redo/disconnect controls.
- Bottom-right catalog attribution renders in-game.
- Chat, cursors, and presence render without blocking puzzle gestures.

E2E/manual:

- Three-browser private mesh: A creates, B joins A, C joins B, all end directly connected.
- Close A; B and C continue playing.
- Copy invite from B after A leaves; D can join through B.
- Public game disappears from lobby after 20 minutes or after 10 successful joins.
- Mobile viewport: create, drag pieces, pan/zoom, copy invite.

## Suggested Milestone Plan

### M1

1. Add a dedicated full-page jigsaw strangers shell, likely through a custom Vite config/entry similar to Wordsearch PeerJS.
2. Extract/reuse jigsaw document initialization for a non-modal create flow.
3. Add product chrome options to `JigsawPanel`.
4. Implement `usePeerJsMeshSync`.
5. Implement private create and invite-link join.
6. Persist private games locally across refresh and issue fresh invite links after reconnecting.
7. Add 3-peer mesh tests around peer forwarding, update dedupe, multiple snapshots, and continued play after bootstrap peer disconnects.
8. Verify desktop and mobile layouts with screenshots.

### M1.5

1. Add player presence over the mesh transport.
2. Add lightweight cursor/pointer sharing.
3. Add in-game chat.
4. Keep all three as ephemeral/social data, separate from jigsaw board state.
5. Verify social overlays do not interfere with mobile drag, pan, and zoom gestures.

### M2

1. Add curated catalog metadata, stock image handling, and bottom-right attribution.
2. Add Bun/SQLite lobby server with create/list/join/archive.
3. Add public create flow.
4. Add public lobby join flow.
5. Store multiple recent bootstrap peers for each public game.
6. Add server store tests and client integration tests.
7. Deploy PeerJS signaling and lobby server config for Linode.

### M3

1. Define a `LobbyClient` interface used by the frontend.
2. Implement Bun/SQLite lobby behind that interface.
3. Implement Durable Objects lobby behind the same interface.
4. Compare deployment and operational complexity before switching.

## Open Questions

1. For public games, should the lobby count every successful join request, or should it try to dedupe by a browser-local player id?
2. What is the exact CRDT API path for reconciling subsequent snapshots received after a joining peer has already initialized from the first snapshot?
3. Where should the dedicated Vite entry live, and what should the final route/build target be named?
4. What catalog image set should ship first, and what exact attribution fields are required for each source?
5. What artifact size limit is acceptable once 600/1000-piece boards and resized private uploads are measured?
