# Peer Mesh Lobby

Small Bun/SQLite lobby server for browser games that form their own PeerJS mesh.

The lobby only handles public discovery, admission, and recent bootstrap peers. It does not store game documents, CRDT history, PeerJS mesh messages, artifacts, images, image URLs, previews, or attribution. Game state remains browser-side and is exchanged peer-to-peer.

## Responsibilities

- Store small display-only public metadata for lobby listings.
- Store recent PeerJS bootstrap peers for active public games.
- Issue opaque admission tokens for public participants.
- Enforce configured per-kind limits:
  - max players
  - join window
  - peer heartbeat freshness
  - stale empty-game archive threshold
  - expired/archived row retention
- Hide archived, expired, and peerless games from public listings.
- Archive full or stale games and delete their lobby peer rows. Existing browser-to-browser PeerJS mesh connections are not controlled by the lobby and can continue.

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
PEER_MESH_LOBBY_DEV_CORS=1 bun run dev
```

By default the server listens on `127.0.0.1:8788` and writes SQLite data to:

```text
./peer-mesh-lobby.sqlite
```

Then run the app from `examples/react-crdt`:

```bash
pnpm dev:jigsaw-strangers
```

Useful overrides:

```bash
PORT=18888 PEER_MESH_LOBBY_DB=/tmp/peer-mesh-lobby.sqlite PEER_MESH_LOBBY_DEV_CORS=1 bun run dev
```

If you use a non-default port, point the browser app at it:

```bash
VITE_PEER_MESH_LOBBY_URL=http://127.0.0.1:18888/api npm run dev:jigsaw-strangers
```

## Environment

- `HOST`: HTTP bind host. Takes precedence over `PEER_MESH_LOBBY_HOST`.
- `PEER_MESH_LOBBY_HOST`: fallback HTTP bind host. Defaults to `127.0.0.1`.
- `PORT`: HTTP port. Takes precedence over `PEER_MESH_LOBBY_PORT`.
- `PEER_MESH_LOBBY_PORT`: fallback HTTP port.
- `PEER_MESH_LOBBY_DB`: SQLite database path.
- `PEER_MESH_LOBBY_CONFIG`: JSON config file path.
- `PEER_MESH_LOBBY_ALLOWED_ORIGINS`: comma-separated exact browser origins allowed for CORS and mutating requests.
- `PEER_MESH_LOBBY_ALLOWED_ORIGIN`: single-origin fallback.
- `PEER_MESH_LOBBY_DEV_CORS=1`: allows localhost/127.0.0.1 browser origins in local development.
- `PEER_MESH_LOBBY_TRUST_PROXY=1`: trusts `X-Forwarded-For`/`X-Real-IP` from the reverse proxy. Only use when Bun is reachable only from the proxy.

Legacy `JIGSAW_LOBBY_*` variables are still accepted as fallbacks during migration.

## Config

If `PEER_MESH_LOBBY_CONFIG` is omitted, the server uses a built-in `jigsaw` kind:

```json
{
  "kinds": {
    "jigsaw": {
      "title": "Jigsaw Strangers",
      "joinUrlPattern": "https://jigsaws.example/join?game={id}",
      "maxPlayers": 10,
      "joinWindowMs": 1200000,
      "peerHeartbeatTtlMs": 60000,
      "emptyArchiveMs": 120000,
      "retentionMs": 1800000
    }
  }
}
```

Each kind key is the stable public `kind`. `title` is human-readable. `joinUrlPattern` must be an absolute URL and include `{id}` exactly once. Public metadata is display-only and is not validated through JSON Schema.

Active game lifecycle uses the latest config loaded by the running process. Existing SQLite files from the old jigsaw-only schema are disposable; delete them after this schema change.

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

### `GET /api/kinds`

Returns configured public kind summaries:

```json
{
  "kinds": [
    {
      "kind": "jigsaw",
      "title": "Jigsaw Strangers",
      "joinUrlPattern": "https://jigsaws.example/join?game={id}"
    }
  ]
}
```

### `GET /api/games`

Lists active, unexpired, unarchived games with at least one recent peer. Use `GET /api/games?kind=jigsaw` to filter to one kind.

Returns:

```json
{
  "games": [
    {
      "gameId": "uuid",
      "kind": "jigsaw",
      "kindTitle": "Jigsaw Strangers",
      "joinUrl": "https://jigsaws.example/join?game=uuid",
      "createdAt": "2026-07-07T12:00:00.000Z",
      "expiresAt": "2026-07-07T12:20:00.000Z",
      "activePeerCount": 1,
      "maxPlayers": 10,
      "metadata": {
        "pieces": "60",
        "board": "Voronoi",
        "surface": "Plane",
        "tabs": "Off"
      }
    }
  ]
}
```

### `POST /api/games`

Creates a public lobby record after the creator has a live PeerJS id. The response includes an admission token for the creator. The browser stores this token locally and includes it in future heartbeat/resume requests.

Request:

```json
{
  "kind": "jigsaw",
  "gameId": "local-crdt-session-id",
  "creatorPeerId": "peer-id",
  "actor": "actor-id",
  "metadata": {
    "pieces": "60",
    "board": "Voronoi",
    "surface": "Plane",
    "tabs": "Off"
  }
}
```

Returns `201`:

```json
{
  "game": {
    "gameId": "uuid",
    "kind": "jigsaw",
    "kindTitle": "Jigsaw Strangers",
    "joinUrl": "https://jigsaws.example/join?game=uuid",
    "createdAt": "2026-07-07T12:00:00.000Z",
    "expiresAt": "2026-07-07T12:20:00.000Z",
    "activePeerCount": 1,
    "maxPlayers": 10,
    "metadata": {
      "pieces": "60",
      "board": "Voronoi",
      "surface": "Plane",
      "tabs": "Off"
    }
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
    "kind": "jigsaw",
    "kindTitle": "Jigsaw Strangers",
    "joinUrl": "https://jigsaws.example/join?game=uuid",
    "createdAt": "2026-07-07T12:00:00.000Z",
    "expiresAt": "2026-07-07T12:20:00.000Z",
    "activePeerCount": 1,
    "maxPlayers": 10,
    "metadata": {
      "pieces": "60"
    }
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
    "kind": "jigsaw",
    "kindTitle": "Jigsaw Strangers",
    "joinUrl": "https://jigsaws.example/join?game=uuid",
    "createdAt": "2026-07-07T12:00:00.000Z",
    "expiresAt": "2026-07-07T12:20:00.000Z",
    "activePeerCount": 2,
    "maxPlayers": 10,
    "metadata": {
      "pieces": "60"
    }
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

There is no public manual archive endpoint. Games are closed automatically when they expire, become full, or stay without active peers for longer than their configured stale threshold.

## Validation

- Request bodies are capped at 8 KiB.
- POST requests must be JSON.
- Mutating browser requests must come from the same origin or a configured allowed origin.
- `kind`, `gameId`, `peerId`, `creatorPeerId`, and `actor` are length-limited to 128 characters and use a conservative ASCII id format.
- `metadata` must be an object with at most 10 keys.
- Metadata keys must be short ASCII identifiers.
- Metadata values must be strings up to 160 characters.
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

- Serve each game app's static build separately.
- Run this Bun lobby as a systemd service bound to `127.0.0.1`.
- Set `PEER_MESH_LOBBY_DB` to a persistent SQLite path.
- Put Caddy in front of both:
  - static files for the app
  - `/api/*` and `/health` proxied to the Bun lobby
- Set `PEER_MESH_LOBBY_TRUST_PROXY=1` only if Caddy is the only process that can reach Bun.
- Set `PEER_MESH_LOBBY_ALLOWED_ORIGINS` to the exact public app origins that may call the API cross-origin.

Example systemd command:

```bash
HOST=127.0.0.1 PORT=8788 PEER_MESH_LOBBY_DB=/var/lib/peer-mesh-lobby/lobby.sqlite PEER_MESH_LOBBY_TRUST_PROXY=1 PEER_MESH_LOBBY_ALLOWED_ORIGINS=https://jigsaw.example.com bun run src/index.ts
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
