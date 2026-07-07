# Research M2: Public Lobby With Bun/SQLite

## Goal

M2 adds public games to the existing `jigsaw-strangers` app.

The server should remain a lobby/admission service only:

- It stores public game metadata.
- It stores a monotonic join count.
- It stores recent bootstrap PeerJS peer ids.
- It does not store CRDT document data, board artifacts, image artifacts, image ids, image URLs, image titles, or attribution.

Joined players continue through the existing PeerJS full mesh. If the lobby expires, archives, or forgets a public game, already-joined peers can keep playing and sharing peer invite links as long as at least one peer remains online.

## Current Baseline

M1/M1a work is already present in the repo:

- Dedicated app entry: `examples/react-crdt/jigsaw-strangers.html`
- Dedicated Vite build: `examples/react-crdt/vite.jigsaw-strangers.config.ts`
- App shell and routes: `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.tsx`
- Private create flow: `JigsawStrangersCreate.tsx`
- Full-screen play UI: `JigsawStrangersPlaying.tsx`
- PeerJS mesh transport: `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts`
- Mesh protocol, artifact request/response, version vectors, snapshot merge/update request messages: `meshProtocol.ts`
- Social layer: `JigsawStrangersSocial.tsx`, `socialProtocol.ts`, `socialState.ts`

Current route shape is private-only:

```ts
export type JigsawStrangersRoute =
    | {kind: 'home'}
    | {kind: 'create-private'}
    | {kind: 'saved-games'}
    | {kind: 'joining'; gameId: string; peerId: string}
    | {kind: 'playing'; session: PrivateJigsawGameSession; source: 'created' | 'resumed' | 'joined'}
    | {kind: 'error'; message: string; recoverTo?: 'home' | 'saved-games'};
```

M2 should extend this with public-specific states rather than replacing the private flow.

Suggested additions:

```ts
| {kind: 'public-lobby'}
| {kind: 'create-public'}
| {kind: 'joining-public'; gameId: string}
```

`playing.source` should probably become:

```ts
type JigsawStrangersPlayingSource =
    | 'created-private'
    | 'resumed-private'
    | 'joined-private'
    | 'created-public'
    | 'joined-public';
```

This avoids overloading private persistence assumptions onto public games.

## External Constraints Checked

Bun's current official docs say `bun:sqlite` is native, synchronous, and supports prepared statements, `.get()`, `.all()`, `.run()`, and transactions. They also recommend WAL mode for most file-backed applications because it improves the read/write pattern that SQLite handles well: many readers and one writer. Source: https://bun.com/docs/runtime/sqlite

Bun's HTTP server is still `Bun.serve`, with `fetch(req)` returning `Response` objects and configurable `port`/`hostname`. Source: https://bun.com/docs/runtime/http/server

Implication for M2: a small Bun process with one SQLite file is a good fit. The lobby's writes are tiny and mostly transactional admission updates.

## Product Boundary

Public games differ from private games in only four areas:

1. Game creation is registered with the lobby server.
2. Game image comes from a shipped client-side catalog, not file upload.
3. A user can join from the lobby using server-returned bootstrap peer ids.
4. The lobby controls public discovery/admission; it does not control local saved-game durability.

Everything after initial admission should reuse:

- `createPrivateJigsawGameSession` shape, likely renamed or wrapped as a generic `createJigsawGameSession`.
- `JigsawStrangersPlaying`.
- `usePeerJsMeshSync`.
- Social ephemeral messages.
- Saved-game persistence/resume machinery, with visibility metadata.
- Normal peer invite URLs containing `game` and `peer`.

## Catalog Images

M2 needs a curated client-side catalog before public creation can ship.

Suggested file:

- `examples/react-crdt/src/apps/jigsaw-strangers/catalogImages.ts`

Suggested type:

```ts
export type PuzzleCatalogImage = {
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

For M2, public image identity should stay entirely client/artifact-side:

- Public creation picks an entry or random entry in the browser.
- The browser fetches/loads that image and converts it to a `JigsawImageArtifact`.
- The browser creates the board artifact locally.
- The lobby `POST /api/games` receives only game metadata and the creator peer id.
- Joining players learn the image only through the mesh snapshot/artifacts after admission.

Important implementation detail: current `JigsawImageArtifact` only stores:

```ts
{
    id: 'image';
    mimeType: 'image/jpeg' | 'image/webp';
    dataUrl: string;
    width: number;
    height: number;
    originalName?: string;
}
```

Attribution cannot be derived from this safely unless it is encoded somewhere. Avoid putting attribution into server metadata, but do add it to the replicated client artifact layer. The least invasive approach is to extend `JigsawImageArtifact` with optional public catalog fields:

```ts
catalogAttribution?: {
    title: string;
    credit: string;
    license: string;
    sourceUrl: string;
};
```

Then render attribution in `JigsawStrangersPlaying` or inside `JigsawBoard` by reading `currentJigsawImage()`. This leaks image details only after the snapshot is received, which matches the product rule.

Open point: this will change artifact fingerprints for catalog image artifacts. That is fine for new M2 games, but update normalization/tests carefully.

## Public Session Creation

Do not make public sessions a totally separate model unless necessary. Extract the generic parts of `privateGame.ts`:

```ts
type JigsawGameSettings = {
    pieceCount: JigsawPieceCount;
    type: JigsawGenerationType;
    surface: JigsawSurface;
    tabs: boolean;
    image?: JigsawImageArtifact;
};

type JigsawGameSession = {
    gameId: string;
    title: string;
    visibility: 'private' | 'public';
    createdAt: string;
    updatedAt: string;
    history: CrdtLocalHistory<JigsawState>;
    artifacts: SerializedArtifact[];
};
```

Public games should reuse the saved-game persistence path rather than being treated as transient browser state. A resumed public game is locally complete: the browser has the CRDT history and artifacts, so it can open a new PeerJS mesh and become a bootstrap peer even if no previous peer is online.

The important distinction is UI/product labeling:

- A saved public game is not necessarily still listed in the public lobby.
- Resuming a saved public game does not need to call `POST /api/games/:gameId/join`.
- Resuming should create a fresh local PeerJS id and allow the user to copy a normal peer invite.
- If the lobby record is still active, the resumed peer can heartbeat/upsert itself as a bootstrap peer.
- If the lobby record has expired or been archived, the game remains playable/invitable through direct peer invite links.

Recommended persistence refactor:

- Rename `PrivateJigsawGameSession` to a generic session type or introduce a compatible `JigsawGameSession`.
- Add `visibility: 'private' | 'public'` and optional public metadata such as `publicCreatedAt`/`publicExpiresAt`.
- Rename persistence helpers from `Private` to `Saved` where they are no longer private-specific.
- Keep private/public mesh metadata in the same IndexedDB store if the shape is identical: game id, local actor, last local peer id, and known peers.
- Saved Games should show both private and public local games, with public games labeled as local saved games rather than active lobby entries.

## Lobby API

Use JSON over HTTP. No WebSocket is needed for M2 lobby functions.

Recommended constants:

```ts
const PUBLIC_GAME_TTL_MS = 20 * 60 * 1000;
const PUBLIC_GAME_MAX_PLAYERS = 10;
const PUBLIC_PEER_HEARTBEAT_TTL_MS = 60 * 1000;
```

Endpoints:

### `GET /health`

Returns process health and can be used by Linode/systemd/nginx checks.

```json
{"ok": true}
```

### `POST /api/games`

Creates a public lobby record. Request body:

```ts
type CreatePublicGameRequest = {
    creatorPeerId: string;
    boardType: 'rectangular' | 'voronoi' | 'hat';
    surface: 'plane' | 'torus' | 'mobius';
    tabs: boolean;
    pieceCount: 9 | 12 | 30 | 60 | 120 | 600 | 1000;
};
```

Response:

```ts
type CreatePublicGameResponse = {
    game: PublicGameLobbyEntry;
};
```

Notes:

- Server generates `gameId`, `createdAt`, and `expiresAt`.
- Server sets `joinCount = 1` for the creator.
- Server inserts `creatorPeerId` into `game_peers`.
- Server rejects invalid board/surface combinations using the same product rules as the client. `hat` is plane-only today. Decide whether public M2 exposes `hex`; the original M2 scope only said rectangular, Voronoi, and hat.

### `GET /api/games`

Lists public games available for lobby join.

Response:

```ts
type ListPublicGamesResponse = {
    games: PublicGameLobbyEntry[];
};
```

Filter:

- `archived_at is null`
- `expires_at > now`
- `join_count < max_players`
- At least one recent bootstrap peer exists

The response must not include image fields.

### `POST /api/games/:gameId/join`

Atomically admits a joiner if the game is active and not full.

Request body:

```ts
type JoinPublicGameRequest = {
    peerId?: string;
};
```

Response:

```ts
type JoinPublicGameResponse =
    | {
          ok: true;
          game: PublicGameLobbyEntry;
          bootstrapPeers: PublicBootstrapPeer[];
      }
    | {
          ok: false;
          reason: 'not-found' | 'expired' | 'full' | 'no-peers';
      };
```

If the joiner already has a peer id, insert it into `game_peers` inside the same logical flow. If the browser only gets a PeerJS id after mounting the mesh, it can call `POST /api/games/:gameId/peers` immediately afterward.

Join count policy should be monotonic for M2. Every successful `join` consumes a slot unless the request includes a dedupe token and we decide to trust it. See open questions.

### `POST /api/games/:gameId/peers`

Advertises or heartbeats a peer id as a bootstrap candidate.

Request body:

```ts
type UpsertPublicPeerRequest = {
    peerId: string;
    actor?: string;
};
```

Response:

```ts
type UpsertPublicPeerResponse = {
    ok: true;
    peers: PublicBootstrapPeer[];
};
```

This should not increment join count. It is a heartbeat/bootstrap quality endpoint.

### `POST /api/games/:gameId/archive`

Optional for M2, but cheap to add.

Use it when:

- Creator explicitly closes public admission.
- A client discovers the game is unjoinable/no peers.
- The server lazily archives expired/full games.

No auth exists, so this endpoint should only archive. It must not delete data that affects active peers, because active game data is not on the server anyway.

## Response Types

```ts
type PublicGameLobbyEntry = {
    gameId: string;
    createdAt: string;
    expiresAt: string;
    joinCount: number;
    maxPlayers: 10;
    boardType: 'rectangular' | 'voronoi' | 'hat';
    surface: 'plane' | 'torus' | 'mobius';
    tabs: boolean;
    pieceCount: 9 | 12 | 30 | 60 | 120 | 600 | 1000;
    bootstrapPeers: PublicBootstrapPeer[];
};

type PublicBootstrapPeer = {
    peerId: string;
    actor?: string;
    lastSeenAt: string;
};
```

The lobby list can include bootstrap peers directly so the public join flow does not need an extra round trip before attempting PeerJS. If that feels too much for the listing endpoint, keep peers only in the `join` response.

## SQLite Schema

Use a dedicated server package rather than extending `examples/react-crdt-server`; that server is a document sync server and M2 should stay narrower.

Suggested location:

- `examples/jigsaw-strangers-lobby/`

or:

- `examples/react-crdt-lobby/`

Suggested schema:

```sql
create table if not exists public_games (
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
    check (join_count >= 0),
    check (max_players > 0),
    check (tabs in (0, 1))
);

create table if not exists game_peers (
    game_id text not null,
    peer_id text not null,
    actor text,
    first_seen_at text not null,
    last_seen_at text not null,
    primary key (game_id, peer_id),
    foreign key (game_id) references public_games(game_id) on delete cascade
);

create index if not exists public_games_list_idx
    on public_games (archived_at, expires_at, join_count);

create index if not exists game_peers_recent_idx
    on game_peers (game_id, last_seen_at);
```

Use WAL mode on startup:

```ts
db.run('PRAGMA journal_mode = WAL;');
```

Atomic join should happen in a transaction. Pseudocode:

```ts
const joinGame = db.transaction((gameId: string, peerId: string | undefined, now: string) => {
    const game = selectGame(gameId);
    if (!game) return {ok: false, reason: 'not-found'};
    if (game.archivedAt || game.expiresAt <= now) return {ok: false, reason: 'expired'};
    if (game.joinCount >= game.maxPlayers) return {ok: false, reason: 'full'};

    const peers = listRecentPeers(gameId, now);
    if (peers.length === 0) return {ok: false, reason: 'no-peers'};

    incrementJoinCount(gameId);
    if (peerId) upsertPeer(gameId, peerId, now);

    return {ok: true, game: selectGame(gameId), bootstrapPeers: listRecentPeers(gameId, now)};
});
```

Whether `no-peers` should consume a join slot: no. It should fail before incrementing because the admitted user cannot get a snapshot.

## Server Code Shape

Suggested files:

- `src/index.ts`: `Bun.serve`, routing, CORS, JSON response helpers.
- `src/store.ts`: `LobbyStore` using `bun:sqlite`.
- `src/protocol.ts`: request/response validators and serializers.
- `src/cli.ts`: `--db`, `--port`, `--public-origin`, maybe `--allowed-origin`.
- `src/store.bun.ts`: Bun tests for atomic store behavior.
- `src/protocol.bun.ts`: Bun tests for validation.

Reuse patterns from `examples/react-crdt-server`:

- CLI parsing style in `src/cli.ts`.
- `Bun.serve` + CORS + `/health` style in `src/index.ts`.
- Temp SQLite database tests in `src/store.bun.ts`.

Do not reuse:

- Document branch/event schema.
- WebSocket sync protocol.
- Users/presence tables.
- Migration locks.

## Client Code Shape

Suggested new files:

- `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/catalogImages.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/catalogImageProcessing.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicLobby.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreatePublic.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/publicGame.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/publicGame.test.ts`

Environment/config:

- Vite client env var such as `VITE_JIGSAW_LOBBY_URL`.
- Default local dev URL: `http://127.0.0.1:8788`.
- Production URL should be same-origin if nginx serves both static assets and `/api`.

`publicLobbyClient.ts` should be an injectable interface for tests:

```ts
export type PublicLobbyClient = {
    listGames(): Promise<PublicGameLobbyEntry[]>;
    createGame(input: CreatePublicGameRequest): Promise<PublicGameLobbyEntry>;
    joinGame(gameId: string, input?: JoinPublicGameRequest): Promise<JoinPublicGameResponse>;
    upsertPeer(gameId: string, input: UpsertPublicPeerRequest): Promise<UpsertPublicPeerResponse>;
    archiveGame(gameId: string): Promise<void>;
};
```

Keep the HTTP client thin. Validation should exist on both server and client, but server validation is authoritative.

## Public Create Flow

Flow:

1. User chooses `Create Public Game`.
2. UI loads catalog metadata and allows image choice or random.
3. Browser processes selected catalog image into `JigsawImageArtifact`.
4. Browser creates local game session/artifacts.
5. Browser saves the public game locally.
6. Browser enters `JigsawStrangersPlaying` and opens PeerJS mesh.
7. After `localPeerId` is available, client calls `POST /api/games`.
8. While waiting, header can show `Publishing game`.
9. After create succeeds, header can show `Public lobby listed`.
10. Client sends peer heartbeat while mesh is active and game is within public admission window.

Reason for creating the lobby record after PeerJS opens: the server record needs a real bootstrap peer. Creating the lobby record before PeerJS is ready can expose dead games in the lobby. If the UX wants to show progress immediately, keep it local until PeerJS gives a peer id.

If `POST /api/games` fails after local session creation:

- The puzzle can continue as private/unlisted.
- Show a recoverable error with retry.
- Do not discard the game.

## Public Join Flow

Flow:

1. User opens `Public Lobby`.
2. Client calls `GET /api/games`.
3. UI shows board type, surface, tabs, piece count, join count, and time remaining. It does not show image.
4. User selects a game.
5. Client calls `POST /api/games/:gameId/join`.
6. If admitted, client opens mesh with returned `bootstrapPeers`.
7. Joiner waits for snapshot/artifacts exactly like invite joining.
8. Once snapshot/artifacts are accepted, client saves the public game locally.
9. Once local PeerJS id is known, client calls `POST /api/games/:gameId/peers`.
10. Heartbeat continues while connected and the game is not expired/archived.

Join count should be incremented before PeerJS snapshot success if the admission contract is "the lobby let this browser try to join." This is the simplest M2 interpretation. The stricter alternative is a two-phase reservation/confirm flow, but it adds cleanup complexity.

Recommended M2 behavior:

- A successful `join` consumes a slot.
- If no bootstrap peers are available, `join` fails and does not consume a slot.
- If PeerJS fails after admission, the slot remains consumed.

This matches the existing product language better than trying to track current connected players.

## Public Resume Flow

Public resume should reuse the private resume mechanics.

Flow:

1. User opens Saved Games and chooses a saved public game.
2. Browser loads local CRDT history, artifacts, mesh metadata, and catalog attribution.
3. Browser enters `JigsawStrangersPlaying` with source `resumed-public`.
4. PeerJS opens with a fresh local peer id.
5. The resumed peer can immediately play solo and copy an invite link.
6. If saved mesh metadata has known peers, the mesh can try them opportunistically, but resume does not depend on them.
7. If the lobby record is still active, client heartbeats/upserts the fresh peer id so new lobby joiners can find this resumed peer.
8. If the lobby record is gone, do nothing server-side; the local saved game remains valid and invite-only.

This is the clean model: the lobby makes games discoverable for a limited time, while IndexedDB makes a player's own copy durable.

## Bootstrap Peer Handling

The server should store several recent peer ids per game. Public join should try more than one.

Client strategy:

- Pass all returned bootstrap peers into `usePeerJsMeshSync` as `bootstrapPeers`.
- Continue using mesh member discovery after the first connection.
- If all bootstrap peers fail before snapshot, show `Could not connect to this game` and offer back to lobby.
- Optionally call archive if the lobby returned a game with no usable peers, but avoid archiving based on one client's WebRTC failure alone.

Server strategy:

- Keep peer rows for audit/debug until game archive or cleanup.
- Only return peers with `last_seen_at >= now - PUBLIC_PEER_HEARTBEAT_TTL_MS`.
- Prefer most recent peers first.
- Limit returned peers, likely 5 to 10.

Heartbeat interval can be around 20 to 30 seconds while page is visible. On `visibilitychange`, send one heartbeat when returning to visible.

## Invite URLs

Current invite URLs are:

```text
/jigsaw-strangers.html?game=<gameId>&peer=<peerId>
```

This remains useful for public games after admission. It bypasses the lobby and depends on the peer id in the URL being online.

Do not make public invite URLs require the lobby. A user who already joined should be able to share a peer invite even after the 20-minute public admission window closes.

If a copied invite URL points at an offline peer, that specific URL cannot bootstrap. That does not make the saved game dead: any player with a local saved copy can resume the game, open a fresh PeerJS id, and create a new working invite URL.

Possible future addition:

```text
/jigsaw-strangers.html?public=<gameId>
```

This would route through the lobby and consume a public join slot. It is optional for M2; the lobby UI can be the only public join entry.

## Security And Abuse

M2 has no accounts or auth, so design for low-stakes abuse resistance:

- Strict JSON parsing and request size limits.
- CORS allowlist in production.
- No image data in requests.
- No arbitrary strings except peer id/actor, each length-limited.
- Board options whitelist.
- Simple IP or process-local rate limit for create/join/peer heartbeat if spam becomes visible.
- Do not trust client clocks. Server sets all timestamps.

A malicious client can still create many public games or consume join slots. That is acceptable for initial M2 if rate limiting is available as a small follow-up.

## Deployment Notes

Recommended Linode shape:

- Build static `jigsaw-strangers` assets with `npm run build:jigsaw-strangers`.
- Serve `dist-jigsaw-strangers` through nginx.
- Reverse proxy `/api/` to the Bun lobby process on localhost.
- Run Bun lobby under systemd.
- Store SQLite at an explicit persistent path, for example `/var/lib/puzzles-with-strangers/lobby.sqlite`.
- Back up the database if lobby analytics matter. Game data itself is not recoverable and should not be backed up by design.

Suggested server config inputs:

- `--db`
- `--port`
- `--allowed-origin`
- `--public-origin`
- `PUBLIC_GAME_TTL_MS` only if tests/deploy need override
- `PUBLIC_PEER_HEARTBEAT_TTL_MS` only if tests/deploy need override

Keep PeerJS signaling as the existing default for M2 unless real browser testing shows it is unreliable. The M1 logs already note real PeerJS/WebRTC manual verification remains the main gap.

## Testing Plan

Server store tests with Bun:

- Creates game with normalized metadata and `joinCount = 1`.
- Rejects invalid board options.
- Lists only active, not-full, unarchived games.
- Excludes games with no recent bootstrap peers.
- Join increments count atomically.
- Join fails when expired/full/archived/not found/no peers.
- Peer heartbeat upserts and updates `lastSeenAt` without incrementing join count.
- Archive hides game from list and join.

Server protocol tests:

- Rejects image fields in create requests.
- Rejects unknown board/surface/piece count values.
- Rejects too-long peer ids.
- Produces image-free lobby responses.

Client unit/component tests:

- Home exposes public create/join paths without regressing private paths.
- Public create chooses catalog/random image and calls lobby only after PeerJS id is available.
- Public create failure leaves the game playable as unlisted/private-like.
- Public lobby renders metadata without image fields.
- Public join handles full/expired/no-peer responses.
- Public join passes multiple bootstrap peers into the mesh.
- Public join saves the accepted snapshot/artifacts locally.
- Public resume starts from local history/artifacts without requiring any known peer to be online.
- Public resume opens a fresh PeerJS id and exposes a direct invite link.
- Public resume heartbeats to the lobby only if the lobby still accepts the game.
- Public peer heartbeat is sent after local peer id becomes available.
- Attribution renders in-game after catalog image artifact loads.

E2E/manual:

- Start local lobby server and local Vite app.
- Public creator appears in lobby.
- Joiner sees no image in lobby, joins, receives image after snapshot.
- Third browser joins using a different returned bootstrap peer.
- Public game disappears after TTL or 10 successful joins.
- Invite URL from a joined public player still works after lobby archive if that peer is online.
- A saved public game resumes after all other browsers close, opens as a solo mesh peer, and can invite a new player through the fresh invite link.

## Suggested Implementation Order

1. Add catalog image model and artifact attribution support.
2. Extract generic jigsaw session creation helpers from `privateGame.ts`.
3. Generalize saved-game persistence/listing/resume to support `visibility: 'private' | 'public'`.
4. Add dedicated Bun lobby package with store/protocol tests.
5. Add `publicLobbyClient.ts` with mocked tests.
6. Add public routes and UI screens.
7. Wire public create after PeerJS local id opens.
8. Wire public lobby join to `usePeerJsMeshSync` bootstrap peers.
9. Save public games after create/join and support resumed-public play.
10. Add heartbeat/upsert peer behavior for created/joined/resumed public games while the lobby record is active.
11. Add attribution display.
12. Add local dev scripts and deployment notes.
13. Run focused unit tests, Bun tests, `build:jigsaw-strangers`, and a local multi-browser check.

## Open Questions

1. Should join count dedupe by a browser-local public player id, or should every successful `join` consume a slot? Recommendation for M2: every successful join consumes a slot.
    - every join
2. Should `POST /api/games` happen before or after PeerJS opens? Recommendation: after PeerJS opens, so listed games always have at least one bootstrap peer.
    - sounds good
3. Should public resumed games attempt to relist themselves if the original lobby record has expired? Recommendation for M2: no; resume is local/invite-only after public admission expires.
    - no
4. Should public create allow uploaded images? Recommendation: no, catalog only.
    - no
5. Should public M2 include the current `hex` jigsaw type? Original product/research says rectangular, Voronoi, and hat. Current generic jigsaw validation includes `hex`. Decide before exposing public options.
    - public games should have the same board creation UI as private, with the single difference that you select from a preset list of images instead of uploading your own (private games should have access to the same preset list too if they want)
6. Where should the lobby package live: `examples/jigsaw-strangers-lobby`, `examples/react-crdt-lobby`, or under `examples/react-crdt-server`? Recommendation: new small package, not the document sync server.
    - new package
7. What is the first catalog source set and license policy? Need specific entries before implementation. NASA public-domain images are straightforward; Flickr/Creative Commons needs exact license and attribution strings per image.
    - grab these wallpapers https://www.nasa.gov/international-space-station/desktop-and-mobile-wallpapers/ for the start
8. What should the production public URL be, and should `/api` be same-origin behind nginx? Recommendation: same-origin `/api` to simplify CORS and client config.
    - yeah let's do same origin. for dev, we can have bun do a reverse proxy to vite, or vise versa, whichever's easier
9. What is the expected public game spam level? If this will be internet-facing immediately, add a simple rate limiter in M2 rather than waiting.
    - yeah let's rate limit by IP, max 1 game per minute.
    - let's also put a max on the number of tracked active public games. maybe like 500?
10. Should failed PeerJS connection after successful lobby admission release a join slot? Recommendation: no for M2; avoid reservation cleanup and keep join count monotonic.
    - no
