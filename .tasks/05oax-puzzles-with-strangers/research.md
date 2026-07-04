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

## M1: Private Games

M1 can be client-only.

Create flow:

1. User chooses private game.
2. User configures board type, tile type, tile count, and image.
3. The app creates a fresh CRDT history and initial jigsaw artifacts locally.
4. The local browser opens a PeerJS peer and enters the game immediately.
5. The header exposes "copy invite" using the local peer id.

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
- Keep preview toggle; it is useful during play, but decide whether public games should allow preview immediately or after a delay.
- Keep reshuffle only for unplaced pieces. It is local layout state today, not shared game state, so it is safe.
- Consider moving "download state" behind development/debug only.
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

- Store only the catalog image id in lobby metadata.
- Do not send the image title or URL in the lobby response if the picture must remain hidden.
- At game creation, resolve the catalog entry client-side or server-side and produce jigsaw artifacts.
- If the site is static plus Bun lobby, simplest is shipping the catalog JSON with the frontend and letting clients generate artifacts from the selected image.

Open issue: if the frontend bundle contains the full catalog, a determined user can infer image choices before joining. If "do not see the picture" means UX only, that is fine. If it means hard secrecy, the server must hide catalog details and issue image/artifact data only after joining, which conflicts with "server only knows metadata, not data."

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
    catalogImageId: string;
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
- possibly creator/connection health, but not picture details

Possible endpoints:

- `POST /api/games`
  - Creates a public game metadata record.
  - Requires board options, catalog image id or random request, and creator peer id.
  - Returns `gameId`, normalized settings, and maybe `expiresAt`.
- `GET /api/games`
  - Lists active games where `createdAt >= now - 20m`, `joinCount < 10`, and not archived.
- `POST /api/games/:gameId/join`
  - Atomically increments join count if active and not full.
  - Returns a peer id to connect to, usually `creatorPeerId` for M2, plus public settings.
  - Later can return multiple known online peer ids if clients post heartbeats.
- `POST /api/games/:gameId/peers`
  - Optional: a joined peer advertises its current peer id as a possible bootstrap peer.
- `POST /api/games/:gameId/archive`
  - Optional: creator/client can archive early if full. Server can also archive lazily.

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
  piece_count integer not null,
  catalog_image_id text not null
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

The requirement says a game fills when 10 people have joined, not when 10 are currently connected. That means `joinCount` can be monotonic. If someone refreshes repeatedly, decide whether they consume multiple slots. A browser-local player id could make joins idempotent, but that creates privacy and persistence questions.

### Snapshot Size

Large boards and uploaded images may exceed current PeerJS message validation caps. Generated board geometry for 120-piece Voronoi fits today. 600/1000-piece boards and uploaded images need measurement.

### Mesh Message Storms

Full mesh forwarding must dedupe update batches and member announcements. Without dedupe, every update can be rebroadcast indefinitely.

### Split Brain On Join

If two disconnected groups exist for the same game and later reconnect, CRDT updates should merge, but snapshots are trickier. A joining peer should accept one initial snapshot, then rely on updates. If it receives another snapshot after it already has a document, either ignore it or implement explicit resync carefully.

### Artifact Consistency

All peers in a game must use the same board artifact and image artifact. Snapshot artifacts should be fingerprint-validated. The mesh protocol should reject conflicting artifacts for the same game id after initial load.

### Hidden Public Images

If public image identity must be truly secret before joining, the server cannot remain purely metadata-only unless image ids are opaque and the frontend does not ship the catalog. Clarify whether this is a UX rule or a security/privacy rule.

### NAT And Connectivity

PeerJS/WebRTC full mesh will fail for some users depending on NAT/firewall conditions and TURN availability. The current `peerOptions()` supports configuring a PeerJS server but does not specify ICE server/TURN policy. For strangers on mobile networks, TURN may become necessary.

### Mobile Performance

1000 pieces plus canvas rendering, many DOM buttons, and full mesh updates may be expensive on mobile. M1 should test 120 and 600 pieces on phones before promising 1000-piece public games.

## Testing Strategy

Unit tests:

- Mesh protocol validation.
- Member-list merge and connection tie-break behavior.
- Update dedupe and rebroadcast behavior.
- Artifact conflict detection.
- Public lobby filtering: active, expired, full, archived.
- Atomic join count behavior in Bun/SQLite store.
- Invite URL parse/build round trips.

Component tests:

- Private create flow enters game and exposes invite link.
- Join link auto-connects and waits for snapshot.
- Invalid invite shows recovery UI.
- Public lobby hides image fields and displays board metadata.
- Full-page jigsaw shell hides undo/redo/disconnect controls.

E2E/manual:

- Three-browser private mesh: A creates, B joins A, C joins B, all end directly connected.
- Close A; B and C continue playing.
- Copy invite from B after A leaves; D can join through B.
- Public game disappears from lobby after 20 minutes or after 10 successful joins.
- Mobile viewport: create, drag pieces, pan/zoom, copy invite.

## Suggested Milestone Plan

### M1

1. Add a full-page jigsaw strangers shell.
2. Extract/reuse jigsaw document initialization for a non-modal create flow.
3. Add product chrome options to `JigsawPanel`.
4. Implement `usePeerJsMeshSync`.
5. Implement private create and invite-link join.
6. Add 3-peer mesh tests around peer forwarding, update dedupe, and continued play after bootstrap peer disconnects.
7. Verify desktop and mobile layouts with screenshots.

### M2

1. Add curated catalog metadata and stock image handling.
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

1. Should "tile type" map to the current `tabs` boolean, to board generation type, or to a new piece-edge style option?
    - board generation type (+ tabs boolean)
2. Which board settings should public games allow? Current code supports rectangular, Voronoi, hat monotile; plane, torus, Mobius; tabs; and piece counts 9, 12, 30, 60, 120, 600, 1000.
    - everything the jigsaw library supports
3. Are 600 and 1000-piece games in scope for mobile/public play, or should public games cap lower?
    - sure
4. Should public image hiding be a casual UX constraint or a hard anti-spoiler/security constraint?
    - the server won't have access to the image in its game metadata
5. For public games, should the lobby count unique browser/player ids or every successful join request?
    - no opinion
6. Should public games keep accepting invite-link joins after the lobby has archived the game?
    - yes
7. Should public invite links include only the peer id and game id, or also a server-issued join token?
    - the server should provide peerids for all known joined players, in case some have dropped
8. Should private games persist locally across refresh, or is a refresh treated as leaving and creating a new peer/session?
    - yes persist
9. Should the first private creator be able to upload any image, or should there be stricter size/dimension/type limits for PeerJS reliability?
    - we can do rescaling post-upload
10. Should public games ever allow uploaded images, or only catalog images?
    - no custom images for public games
11. What PeerJS signaling server will production use, and do we need TURN servers for reliability?
    - the default peerjs server is fine for now
12. Should the product be a route inside `examples/react-crdt`, a standalone Vite app, or a separate deployable package?
    - maybe a custom vite confic? similar to the wordsearch
13. What attribution UI is required for NASA/Flickr/Creative Commons images?
    - we should have attribution in the bottom right corner of the screen
14. Should preview image be available in-game for public puzzles immediately, hidden until some progress, or disabled?
    - available immediately
15. What is the desired behavior when a joining peer receives multiple snapshots from different peers?
    - that's what the crdt is for :) it should all reconcile
16. Should chat, cursors, or player presence be included, or is piece movement the only collaborative signal for M1/M2?
    - let's add those as milestone 1.5
