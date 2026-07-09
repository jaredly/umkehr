# Jigsaw Strangers Lobby

Small Bun/SQLite lobby server for `examples/react-crdt/src/apps/jigsaw-strangers`.

The lobby only handles public discovery and admission. It does not store puzzle documents, CRDT history, image artifacts, image identity, image URLs, previews, or attribution. Puzzle state remains browser-side and is exchanged peer-to-peer through PeerJS.

## Responsibilities

- Store public game metadata needed for lobby display.
- Store recent PeerJS bootstrap peers for active public games.
- Issue opaque admission tokens for public participants.
- Enforce public-game limits:
  - 20 minute join window
  - 10 active PeerJS ids per game, including the creator
  - 1 public game creation per IP per minute
  - 10 public game creations per IP per hour
  - 500 active tracked public games
  - 60 second peer heartbeat freshness
  - 2 minute archive threshold for games with no active peers
  - 30 minute retention for expired/archived rows
- Hide archived, expired, and peerless games from public listings.
- Archive a game and delete its lobby peer rows once it is full or stale. Existing browser-to-browser PeerJS mesh connections are not controlled by the lobby and can continue.

## Requirements

- Bun

The package uses Bun's built-in SQLite support.

## Local Development

You need a PeerJS relay:

```bash
peerjs --port 9000 --key peerjs --path /
```

From this directory:

```bash
JIGSAW_LOBBY_DEV_CORS=1 bun run dev
```

By default the server listens on `127.0.0.1:8788` and writes SQLite data to:

```text
./jigsaw-strangers-lobby.sqlite
```

Then run the app from `examples/react-crdt`:

```bash
pnpm dev:jigsaw-strangers
```

Useful overrides:

```bash
PORT=18888 JIGSAW_LOBBY_DB=/tmp/jigsaw-strangers-lobby.sqlite JIGSAW_LOBBY_DEV_CORS=1 bun run dev
```

If you use a non-default port, point the browser app at it:

```bash
VITE_JIGSAW_LOBBY_URL=http://127.0.0.1:18888/api npm run dev:jigsaw-strangers
```

## Environment

- `HOST`: HTTP bind host. Takes precedence over `JIGSAW_LOBBY_HOST`.
- `JIGSAW_LOBBY_HOST`: fallback HTTP bind host. Defaults to `127.0.0.1`.
- `PORT`: HTTP port. Takes precedence over `JIGSAW_LOBBY_PORT`.
- `JIGSAW_LOBBY_PORT`: fallback HTTP port.
- `JIGSAW_LOBBY_DB`: SQLite database path.
- `JIGSAW_LOBBY_ALLOWED_ORIGINS`: comma-separated exact browser origins allowed for CORS and mutating requests.
- `JIGSAW_LOBBY_ALLOWED_ORIGIN`: single-origin fallback for older deploy scripts.
- `JIGSAW_LOBBY_DEV_CORS=1`: allows localhost/127.0.0.1 browser origins in local development.
- `JIGSAW_LOBBY_TRUST_PROXY=1`: trusts `X-Forwarded-For`/`X-Real-IP` from the reverse proxy. Only use when Bun is reachable only from the proxy.

## API

All JSON responses include `cache-control: no-store`.

All POST requests must use `Content-Type: application/json`.

Errors use this shape:

```json
{
  "error": {
    "code": "rate_limited",
    "message": "Too many lobby requests. Try again shortly."
  }
}
```

Rate-limited responses return `429` and include `Retry-After`.

### `GET /health`

Returns:

```json
{"ok": true}
```

### `GET /api/games`

Lists active, unexpired, unarchived games with at least one recent peer.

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
      "boardType": "voronoi",
      "surface": "plane",
      "tabs": false,
      "pieceCount": 60
    }
  ]
}
```

`joinCount` currently mirrors `activePeerCount` for lobby display compatibility.

### `POST /api/games`

Creates a public lobby record after the creator has a live PeerJS id. The response includes an admission token for the creator. The browser stores this token locally and includes it in future heartbeat/resume requests.

Request:

```json
{
  "gameId": "local-crdt-session-id",
  "creatorPeerId": "peer-id",
  "actor": "actor-id",
  "boardType": "voronoi",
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
    "boardType": "voronoi",
    "surface": "plane",
    "tabs": false,
    "pieceCount": 60
  },
  "admissionToken": "opaque-token"
}
```

### `POST /api/games/:gameId/join`

Returns recent bootstrap peers and a new admission token. A client must redeem that token through `/peers` once it has a local PeerJS id.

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
    "joinCount": 1,
    "activePeerCount": 1,
    "maxPlayers": 10,
    "boardType": "voronoi",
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
  ],
  "admissionToken": "opaque-token"
}
```

### `POST /api/games/:gameId/resume`

Heartbeats a saved public participant and returns current bootstrap peers without creating a new admission. The request must include the participant's persisted admission token.

Request:

```json
{
  "peerId": "peer-id",
  "actor": "actor-id",
  "admissionToken": "opaque-token"
}
```

Returns:

```json
{
  "game": {
    "gameId": "uuid",
    "createdAt": "2026-07-07T12:00:00.000Z",
    "expiresAt": "2026-07-07T12:20:00.000Z",
    "joinCount": 2,
    "activePeerCount": 2,
    "maxPlayers": 10,
    "boardType": "voronoi",
    "surface": "plane",
    "tabs": false,
    "pieceCount": 60
  },
  "peer": {
    "peerId": "peer-id",
    "actor": "actor-id",
    "firstSeenAt": "2026-07-07T12:00:00.000Z",
    "lastSeenAt": "2026-07-07T12:00:25.000Z"
  },
  "bootstrapPeers": [],
  "admissionToken": "opaque-token"
}
```

### `POST /api/games/:gameId/peers`

Upserts or heartbeats a peer. The request must include an admission token returned by `/api/games` or `/join`. The first successful `/peers` call binds an unbound token to that peer id; future requests with the same token must use the same peer id.

Request:

```json
{
  "peerId": "peer-id",
  "actor": "actor-id",
  "admissionToken": "opaque-token"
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

There is no public manual archive endpoint. Games are closed automatically when they expire, become full, or stay without active peers for more than 2 minutes.

## Validation

- Request bodies are capped at 8 KiB.
- POST requests must be JSON.
- Mutating browser requests must come from the same origin or a configured allowed origin.
- `gameId`, `peerId`, `creatorPeerId`, and `actor` are length-limited to 128 characters and use a conservative ASCII id format.
- Supported board types: `voronoi`, `monotile`.
- Supported surfaces: `plane`, `torus`, `mobius`.
- `monotile` must use `plane`.
- `pieceCount` must be a positive integer up to `1000`.
- Unknown fields are rejected.
- Lobby requests recursively reject image-bearing fields: `image`, `imageUrl`, `imageId`, `imageData`, `dataUrl`, `attribution`.

## Testing

```bash
bun test
bun run typecheck
```

The typecheck uses a local `src/bun-shim.d.ts` so it does not require installing Bun type definitions in the repo root.

## Deployment Shape

Recommended production layout:

- Serve the React static build from `examples/react-crdt/dist-jigsaw-strangers`.
- Run this Bun lobby as a systemd service bound to `127.0.0.1`.
- Set `JIGSAW_LOBBY_DB` to a persistent SQLite path.
- Put Caddy in front of both:
  - static files for the app
  - `/api/*` and `/health` proxied to the Bun lobby
- Set `JIGSAW_LOBBY_TRUST_PROXY=1` only if Caddy is the only process that can reach Bun.
- Set `JIGSAW_LOBBY_ALLOWED_ORIGINS` to the exact public app origins that may call the API cross-origin.

Example systemd command:

```bash
HOST=127.0.0.1 PORT=8788 JIGSAW_LOBBY_DB=/var/lib/jigsaw-strangers/lobby.sqlite JIGSAW_LOBBY_TRUST_PROXY=1 JIGSAW_LOBBY_ALLOWED_ORIGINS=https://jigsaw.example.com bun run src/index.ts
```

Example Caddy sketch:

```caddyfile
jigsaw.example.com {
    root * /srv/jigsaw-strangers
    file_server

    handle /api/* {
        reverse_proxy 127.0.0.1:8788 {
            header_up X-Real-IP {remote_host}
            header_up X-Forwarded-For {remote_host}
        }
    }

    handle /health {
        reverse_proxy 127.0.0.1:8788
    }
}
```
