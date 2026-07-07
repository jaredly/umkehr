# Plan M2: Public Games With Bun/SQLite Lobby

## Goal

Add public games to `examples/react-crdt/src/apps/jigsaw-strangers` using a small Bun/SQLite lobby server.

The lobby server is only responsible for public discovery and admission:

- Store public game metadata.
- Store monotonic join count.
- Store recent PeerJS bootstrap peers.
- Enforce the 20-minute join window, 10-join cap, IP create rate limit, and active-game cap.
- Never store CRDT documents, board artifacts, image artifacts, image identity, image URLs, or attribution.

Local game durability remains browser-side. Public games should use the same saved-game listing/resume machinery as private games. If a player resumes a saved public game later, they can become the current bootstrap peer and create a fresh invite link even if no previous peer is online.

## Resolved Product Decisions

- Public and private creation should share the same board creation UI.
- The only image difference is:
  - private games can upload an image or choose a preset image
  - public games can choose a preset image or random preset image
- Public games should expose the same board options as private games, including any currently supported board type such as `hex`.
- Public catalog starts with NASA International Space Station wallpaper images from `https://www.nasa.gov/international-space-station/desktop-and-mobile-wallpapers/`.
- Use every successful public `join` as a consumed slot. No browser/player-id dedupe in M2.
- Register public games after PeerJS opens so listed games have a live creator peer id.
- Public resumed games should not relist themselves after the original lobby record expires.
- Public create should not allow uploads.
- Build a new small lobby package, not an extension of `examples/react-crdt-server`.
- Production API should be same-origin under `/api`.
- In dev, use whichever proxy is simpler. Recommended: Vite proxies `/api` to the Bun lobby on `127.0.0.1:8788`.
- Rate limit public game creation by IP to 1 game per minute.
- Cap tracked active public games at 500.
- A failed PeerJS connection after successful lobby admission does not release the consumed join slot.

## Scope

In scope:

- Generic saved jigsaw session model with `visibility: 'private' | 'public'`.
- Saved-games listing/resume for both private and public games.
- Preset catalog image selection for private and public games.
- Catalog image processing into existing jigsaw image artifacts.
- In-game catalog attribution.
- New Bun/SQLite lobby package.
- Lobby HTTP API: create/list/join/upsert peer/archive/health.
- Public create route and UI.
- Public lobby route and UI.
- Public join flow using returned bootstrap peers.
- Public resume behavior from local saved state.
- Public lobby heartbeat/upsert while the game remains active.
- Same-origin `/api` integration for production and dev.
- Focused unit/component/store tests and build verification.

Out of scope:

- Accounts, auth, moderation, reporting, blocking, or admin UI.
- Durable server-side puzzle data.
- Server-side chat/history/presence.
- TURN deployment unless real PeerJS testing shows it is required.
- Cloudflare Durable Objects M3.
- Automatic relisting of expired saved public games.

## Phase 1: Generic Saved Jigsaw Sessions

Refactor the private-only session model so public games can reuse it.

Suggested files to update:

- `examples/react-crdt/src/apps/jigsaw-strangers/types.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGame.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersSavedGames.tsx`
- Existing persistence tests.

Target model:

```ts
type JigsawGameVisibility = 'private' | 'public';

type JigsawGameSession = {
    gameId: string;
    title: string;
    visibility: JigsawGameVisibility;
    createdAt: string;
    updatedAt: string;
    publicCreatedAt?: string;
    publicExpiresAt?: string;
    history: CrdtLocalHistory<JigsawState>;
    artifacts: SerializedArtifact[];
};
```

Implementation notes:

- Keep compatibility with existing persisted private records.
- Either rename helpers to generic names, or add generic wrappers while preserving private helper exports during migration.
- Saved Games should show both private and public local games.
- Public saved games should be labeled as local saved games, not active lobby entries.
- Resume private and public games through the same board path with distinct `source` values.
- Public resume must not require a known peer to be online.
- Public resume should open a fresh PeerJS id and expose a fresh invite link.

Tests:

- Existing private saved-game tests still pass.
- Existing private records migrate/load as private sessions.
- Public sessions save/list/load/delete.
- Saved Games can resume a public session.
- Resumed public session is playable from local history/artifacts without bootstrap peers.

## Phase 2: Catalog Images And Attribution

Add preset images that both private and public creation can use.

Suggested files:

- `examples/react-crdt/src/apps/jigsaw-strangers/catalogImages.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/catalogImageProcessing.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/publicGame.ts`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsawImageProcessing.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`

Catalog shape:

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

Recommended first catalog:

- Start with a curated subset of NASA ISS wallpaper image-only assets.
- Prefer desktop image-only wallpaper variants for puzzle source images.
- Store image title, NASA credit, source page URL, direct image URL, dimensions when known, and a concise license/usage label.
- Keep catalog metadata client-side only.

Artifact change:

```ts
type JigsawImageArtifact = {
    id: 'image';
    mimeType: 'image/jpeg' | 'image/webp';
    dataUrl: string;
    width: number;
    height: number;
    originalName?: string;
    catalogAttribution?: {
        title: string;
        credit: string;
        license: string;
        sourceUrl: string;
    };
};
```

UI requirements:

- Private create: upload, choose preset, or random preset.
- Public create: choose preset or random preset; no upload.
- Public lobby never shows image title, image preview, image URL, image id, or attribution.
- In-game screen shows attribution after the game snapshot/artifacts are loaded.

Tests:

- Catalog image metadata validates.
- Catalog image processing returns a valid `JigsawImageArtifact`.
- Artifact normalization preserves attribution.
- Private create supports preset image selection without breaking upload.
- Public create cannot upload.
- Attribution renders only in game, not lobby.

## Phase 3: Lobby Server Package

Create a dedicated Bun/SQLite package.

Suggested location:

- `examples/jigsaw-strangers-lobby/`

Suggested files:

- `package.json`
- `tsconfig.json`
- `bunfig.toml`
- `src/index.ts`
- `src/store.ts`
- `src/protocol.ts`
- `src/cli.ts`
- `src/store.bun.ts`
- `src/protocol.bun.ts`

Core constants:

```ts
const PUBLIC_GAME_TTL_MS = 20 * 60 * 1000;
const PUBLIC_GAME_MAX_PLAYERS = 10;
const PUBLIC_PEER_HEARTBEAT_TTL_MS = 60 * 1000;
const PUBLIC_CREATE_RATE_LIMIT_MS = 60 * 1000;
const PUBLIC_ACTIVE_GAME_LIMIT = 500;
```

SQLite schema:

```sql
create table if not exists public_games (
    game_id text primary key,
    created_at text not null,
    expires_at text not null,
    archived_at text,
    creator_peer_id text not null,
    creator_ip text not null,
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
```

Recommended store behavior:

- Enable WAL mode.
- Generate server timestamps and ids.
- Use a transaction for create and join.
- `POST /api/games` fails if active unarchived game count is at least 500.
- `POST /api/games` fails if the requester IP created a game in the last minute.
- `GET /api/games` lists only unarchived, unexpired, not-full games with at least one recent peer.
- `POST /api/games/:gameId/join` increments join count for every successful admission.
- Join fails without consuming a slot if no recent bootstrap peer exists.
- `POST /api/games/:gameId/peers` upserts/heartbeats a peer without changing join count.
- Archive hides the game from list and join.

HTTP API:

- `GET /health`
- `POST /api/games`
- `GET /api/games`
- `POST /api/games/:gameId/join`
- `POST /api/games/:gameId/peers`
- `POST /api/games/:gameId/archive`

Validation:

- Reject image fields in all lobby requests.
- Board options match the app-supported creation options.
- Peer id and actor are length-limited.
- Request body size is capped.
- Server ignores client-provided timestamps.
- CORS is same-origin in production, permissive only for local dev if needed.

Tests:

- Store creates game with `joinCount = 1`.
- Store enforces IP rate limit.
- Store enforces 500 active-game cap.
- Store lists only active, not-full, unarchived games.
- Store excludes games without recent peers.
- Join increments count atomically.
- Join fails for expired/full/archived/not-found/no-peers.
- Peer heartbeat does not increment join count.
- Archive hides game from list and join.
- Protocol rejects malformed/oversized/image-bearing requests.
- Protocol produces image-free responses.

## Phase 4: Lobby Client And Dev Proxy

Add a browser-side lobby client and wire dev/prod API routing.

Suggested files:

- `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyTypes.ts`
- `examples/react-crdt/vite.jigsaw-strangers.config.ts`

Client API:

```ts
type PublicLobbyClient = {
    listGames(): Promise<PublicGameLobbyEntry[]>;
    createGame(input: CreatePublicGameRequest): Promise<PublicGameLobbyEntry>;
    joinGame(gameId: string, input?: JoinPublicGameRequest): Promise<JoinPublicGameResponse>;
    upsertPeer(gameId: string, input: UpsertPublicPeerRequest): Promise<UpsertPublicPeerResponse>;
    archiveGame(gameId: string): Promise<void>;
};
```

Configuration:

- Default API base should be same-origin `/api`.
- For local dev, configure Vite proxy for `/api` to the lobby server on `http://127.0.0.1:8788`.
- Keep an env override such as `VITE_JIGSAW_LOBBY_URL` only if it stays simple.

Tests:

- HTTP client builds correct URLs.
- HTTP client handles success and structured error responses.
- HTTP client rejects image-bearing response shapes if validation exists client-side.
- Dev config remains compatible with `build:jigsaw-strangers`.

## Phase 5: Public Routes And Screens

Add route states and screens for public create, public lobby, and public joining.

Suggested files:

- `examples/react-crdt/src/apps/jigsaw-strangers/types.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/routes.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersHome.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicLobby.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/jigsawStrangers.css`

Route additions:

```ts
| {kind: 'create'; visibility: 'private' | 'public'}
| {kind: 'public-lobby'}
| {kind: 'joining-public'; gameId: string}
```

Implementation notes:

- Prefer one create component parameterized by `visibility` over duplicated private/public forms.
- Public create hides upload controls and requires a preset/random image.
- Private create shows upload and preset/random image choices.
- Public lobby shows only board type, surface, tabs, piece count, join count, max players, and time remaining.
- Public lobby should never render image title, preview, attribution, or catalog id.
- Public join should call lobby `join`, then use returned bootstrap peers for mesh join.

Tests:

- Home exposes create private, create public, public lobby, and saved games.
- Private create still supports upload.
- Private create supports preset/random image.
- Public create supports preset/random image and no upload.
- Public lobby hides image details.
- Public lobby handles loading, empty, error, expired/full/no-peer states.
- Public join passes multiple bootstrap peers to mesh.

## Phase 6: Public Create, Join, Resume, And Heartbeats

Wire the public lifecycle into the existing PeerJS mesh and saved-game flow.

Public create flow:

1. Build session/artifacts locally from selected preset image and board settings.
2. Save session locally with `visibility: 'public'`.
3. Enter playing.
4. Open PeerJS mesh.
5. After local peer id exists, call `POST /api/games`.
6. Store returned `publicCreatedAt`/`publicExpiresAt` on the saved session.
7. Start heartbeat/upsert while the lobby record is active.

Public join flow:

1. `POST /api/games/:gameId/join`.
2. Open PeerJS mesh with returned bootstrap peers.
3. Wait for snapshot/artifacts.
4. Save accepted public session locally.
5. Upsert local peer id when available.
6. Heartbeat while lobby record is active.

Public resume flow:

1. Load saved local session/artifacts.
2. Enter playing with source `resumed-public`.
3. Open PeerJS mesh with a fresh peer id.
4. Try saved known peers opportunistically.
5. Allow solo play immediately.
6. Enable copy invite when fresh peer id exists.
7. If the original lobby record is still active, heartbeat/upsert this fresh peer id.
8. If the lobby record is expired or absent, remain invite-only.

Heartbeat behavior:

- Interval around 20 to 30 seconds while visible.
- Send on return to visible.
- Stop when public expiration is reached.
- Do not relist expired public games.
- Do not increment join count.

Tests:

- Public create does not call create endpoint until local PeerJS id exists.
- Public create failure leaves the game saved/playable as unlisted invite-only.
- Public create stores lobby timestamps after success.
- Public join saves accepted snapshot/artifacts.
- Public resume starts without any online peer.
- Public resume creates a fresh invite URL.
- Heartbeat starts/stops correctly.
- Heartbeat does not run for private games.

## Phase 7: Attribution And UI Polish

Finish user-facing details and mobile behavior.

Tasks:

- Render catalog attribution in the game screen, likely bottom-right.
- Keep attribution visible but unobtrusive on mobile.
- Ensure public lobby list is dense and scannable.
- Ensure public create and private create share visual language.
- Add clear labels for saved public games versus active public lobby games.
- Keep no undo/redo/download/document/disconnect controls in product UI.
- Confirm header controls still fit on small mobile viewports.

Tests/checks:

- Attribution renders for preset images.
- Attribution does not render for uploaded private images unless intended.
- Header controls do not overlap on mobile.
- Public lobby text does not expose image metadata.

## Phase 8: Verification And Deployment Prep

Run focused automated tests:

```bash
npm exec vitest -- run \
  examples/react-crdt/src/apps/jigsaw-strangers \
  examples/react-crdt/src/lib/peerjs/meshProtocol.test.ts \
  examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.test.ts
```

Run jigsaw tests:

```bash
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw
```

Run lobby tests:

```bash
cd examples/jigsaw-strangers-lobby
bun test
bun run typecheck
```

Run build:

```bash
cd examples/react-crdt
npm run build:jigsaw-strangers
```

Manual browser checks:

- Private create with upload.
- Private create with preset image.
- Private resume.
- Public create appears in lobby.
- Public join hides image until snapshot.
- Public join receives image/artifacts and saves locally.
- Public resume after all other browsers close starts solo and produces a fresh invite.
- Public game disappears from lobby after 20 minutes or 10 joins.
- Public create rate limit blocks the second create from the same IP within one minute.
- Active-game cap behavior is covered by store tests; manual check optional.
- Mobile viewport create/join/play/header.

Deployment notes to produce or update:

- Static build served from `dist-jigsaw-strangers`.
- Bun lobby process runs behind nginx/systemd.
- nginx routes `/api/` to Bun lobby.
- SQLite path is explicit and persistent.
- Environment/config for port, database path, allowed origin, rate-limit settings, and active-game cap.

## Implementation Log

When implementing, keep a concise log in:

- `.tasks/05oax-puzzles-with-strangers/implementation-log.md`

For each phase, record:

- files changed
- tests run
- failures and fixes
- environment issues
- skipped manual checks
- follow-up risks

## Done Criteria

M2 is done when:

- Public create/list/join/resume work locally.
- Private flows still work.
- Public and private games share saved-game persistence.
- Public lobby never exposes image details.
- Catalog attribution appears after joining/playing.
- Lobby server enforces 20-minute expiry, 10 joins, 1-create-per-minute IP rate limit, and 500 active games.
- Same-origin `/api` works for dev/prod shape.
- Focused frontend tests pass.
- Lobby Bun tests pass.
- `build:jigsaw-strangers` passes.
- A multi-browser manual check confirms public join and saved public resume behavior.
