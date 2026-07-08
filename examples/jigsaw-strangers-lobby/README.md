# Jigsaw Strangers Lobby

Small Bun/SQLite lobby server for `examples/react-crdt/src/apps/jigsaw-strangers`.

The lobby only handles public discovery and admission. It does not store puzzle documents, CRDT history, image artifacts, image identity, image URLs, previews, or attribution. Puzzle state remains browser-side and is exchanged peer-to-peer through PeerJS.

## Responsibilities

- Store public game metadata needed for lobby display.
- Store a monotonic consumed join count.
- Store recent PeerJS bootstrap peers until a game is full or archived.
- Enforce public-game limits:
  - 20 minute join window
  - 10 distinct PeerJS ids per game, including the creator
  - 1 public game creation per IP per minute
  - 500 active tracked public games
  - 60 second peer heartbeat freshness
- Hide archived, expired, and peerless games from public listings.
- Archive a game and delete its lobby peer rows once it reaches the distinct PeerJS id limit. Existing browser-to-browser PeerJS mesh connections are not controlled by the lobby and can continue.

## Requirements

- Bun

The package uses Bun's built-in SQLite support.

## Local Development

- you need a peerjs relay `peerjs --port 9000 --key peerjs --path /`
- `pnpm dev` from this directory
- and then `pnpm dev:jigsaw-strangers` from the examples/react-crdt directory



From this directory:

```bash
bun run dev
```

By default the server listens on `127.0.0.1:8788` and writes SQLite data to:

```text
./jigsaw-strangers-lobby.sqlite
```

The React app's jigsaw-strangers Vite config proxies `/api` to `http://127.0.0.1:8788` in dev.

Useful overrides:

```bash
PORT=18888 JIGSAW_LOBBY_DB=/tmp/jigsaw-strangers-lobby.sqlite bun run dev
```

If you use a non-default port, point the browser app at it:

```bash
VITE_JIGSAW_LOBBY_URL=http://127.0.0.1:18888/api npm run dev:jigsaw-strangers
```

## Environment

- `PORT`: HTTP port. Takes precedence over `JIGSAW_LOBBY_PORT`.
- `JIGSAW_LOBBY_PORT`: fallback HTTP port.
- `JIGSAW_LOBBY_DB`: SQLite database path.
- `JIGSAW_LOBBY_ALLOWED_ORIGIN`: production CORS origin.
- `NODE_ENV=production`: disables permissive local-dev CORS.

## API

All JSON responses include `cache-control: no-store`.

Errors use this shape:

```json
{
  "error": {
    "code": "rate_limited",
    "message": "Create another public game in a minute."
  }
}
```

### `GET /health`

Returns:

```json
{"ok": true}
```

### `GET /api/games`

Lists active, unexpired, unarchived games with at least one recent peer. A game is archived and removed from listings once the lobby sees `maxPlayers` distinct PeerJS ids.

Returns:

```json
{
  "games": [
    {
      "gameId": "uuid",
      "createdAt": "2026-07-07T12:00:00.000Z",
      "expiresAt": "2026-07-07T12:20:00.000Z",
      "joinCount": 1,
      "activePeerCount": 1,
      "maxPlayers": 10,
      "boardType": "rectangular",
      "surface": "plane",
      "tabs": false,
      "pieceCount": 60
    }
  ]
}
```

### `POST /api/games`

Creates a public lobby record after the creator has a live PeerJS id.

`gameId` must be the browser's local jigsaw session id. Public joiners use the lobby `gameId` as the PeerJS mesh document id, so it must match the creator's CRDT document id.

Request:

```json
{
  "gameId": "local-crdt-session-id",
  "creatorPeerId": "peer-id",
  "actor": "actor-id",
  "boardType": "rectangular",
  "surface": "plane",
  "tabs": false,
  "pieceCount": 60
}
```

Returns `201`:

```json
{
  "game": {
    "gameId": "uuid",
    "createdAt": "2026-07-07T12:00:00.000Z",
    "expiresAt": "2026-07-07T12:20:00.000Z",
    "joinCount": 1,
    "activePeerCount": 1,
    "maxPlayers": 10,
    "boardType": "rectangular",
    "surface": "plane",
    "tabs": false,
    "pieceCount": 60
  }
}
```

### `POST /api/games/:gameId/join`

Increments the historical join count and returns recent bootstrap peers. A failed PeerJS connection after this response still leaves `joinCount` incremented.

`joinCount` is the number of admitted joins, including disconnected joiners. `activePeerCount` is based on peers with a recent heartbeat and can drop while `joinCount` stays the same. Full-game closure uses distinct PeerJS ids recorded by `/peers`, not `joinCount`.

Request body is an empty object:

```json
{}
```

Returns:

```json
{
  "game": {
    "gameId": "uuid",
    "createdAt": "2026-07-07T12:00:00.000Z",
    "expiresAt": "2026-07-07T12:20:00.000Z",
    "joinCount": 2,
    "activePeerCount": 1,
    "maxPlayers": 10,
    "boardType": "rectangular",
    "surface": "plane",
    "tabs": false,
    "pieceCount": 60
  },
  "bootstrapPeers": [
    {
      "peerId": "peer-id",
      "actor": "actor-id",
      "firstSeenAt": "2026-07-07T12:00:00.000Z",
      "lastSeenAt": "2026-07-07T12:00:00.000Z"
    }
  ]
}
```

### `POST /api/games/:gameId/peers`

Upserts or heartbeats a peer without incrementing join count. If this request records the `maxPlayers`th distinct PeerJS id for the game, the lobby archives the game, deletes its lobby peer rows, and returns `409 full`. The existing PeerJS mesh is not disconnected by the lobby.

Request:

```json
{
  "peerId": "peer-id",
  "actor": "actor-id"
}
```

Returns:

```json
{
  "peer": {
    "peerId": "peer-id",
    "actor": "actor-id",
    "firstSeenAt": "2026-07-07T12:00:00.000Z",
    "lastSeenAt": "2026-07-07T12:00:25.000Z"
  }
}
```

### `POST /api/games/:gameId/archive`

Archives a game so it no longer appears in listings or accepts joins.

Request body is an empty object:

```json
{}
```

Returns:

```json
{"ok": true}
```

## Validation

- Request bodies are capped at 8 KiB.
- `gameId`, `peerId`, `creatorPeerId`, and `actor` are length-limited to 128 characters.
- Supported board types: `rectangular`, `voronoi`, `hat`, `hex`.
- Supported surfaces: `plane`, `torus`, `mobius`.
- `hat` and `hex` must use `plane`.
- Supported piece counts: `9`, `12`, `30`, `60`, `120`, `600`, `1000`.
- Lobby requests reject image-bearing fields: `image`, `imageUrl`, `imageId`, `imageData`, `dataUrl`, `attribution`.

## Testing

```bash
bun test
bun run typecheck
```

The typecheck uses a local `src/bun-shim.d.ts` so it does not require installing Bun type definitions in the repo root.

## Deployment Shape

Recommended production layout:

- Serve the React static build from `examples/react-crdt/dist-jigsaw-strangers`.
- Run this Bun lobby as a systemd service.
- Set `JIGSAW_LOBBY_DB` to a persistent SQLite path.
- Put nginx in front of both:
  - static files for the app
  - `/api/` and `/health` proxied to the Bun lobby
- Set `NODE_ENV=production`.
- Set `JIGSAW_LOBBY_ALLOWED_ORIGIN` to the public app origin if cross-origin requests are needed.

Example systemd command:

```bash
PORT=8788 JIGSAW_LOBBY_DB=/var/lib/jigsaw-strangers/lobby.sqlite NODE_ENV=production bun run src/index.ts
```

Example nginx location:

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:8788;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}

location /health {
    proxy_pass http://127.0.0.1:8788;
}
```
