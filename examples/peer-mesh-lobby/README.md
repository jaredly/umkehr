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
- pnpm, Node, and Wrangler for the Cloudflare Worker target

The Bun target uses Bun's built-in SQLite support. The Cloudflare target uses a SQLite-backed Durable Object.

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

## Cloudflare Worker Development

The same HTTP API can run as a Cloudflare Worker. Public lobby traffic uses its existing global
SQLite Durable Object; persisted games use an owner-directory object, one SQLite Durable Object per
game, and a private R2 artifact bucket.

From this directory:

```bash
pnpm install
pnpm run dev:worker
```

Wrangler prints the local URL. Point the browser app at the Worker API base:

```bash
VITE_PEER_MESH_LOBBY_URL=http://127.0.0.1:8787/api npm run dev:jigsaw-strangers
```

Persisted games use the Worker origin rather than its `/api` suffix:

```bash
VITE_JIGSAW_PERSISTED_URL=http://127.0.0.1:8787 npm run dev:jigsaw-strangers
```

Useful Worker checks:

```bash
pnpm run typecheck:worker
pnpm run test:worker
```

To smoke test a running Worker dev server:

```bash
PEER_MESH_LOBBY_TEST_URL=http://127.0.0.1:8787 bun run test:live
```

The persisted-game smoke test logs in, creates a stock puzzle, reuses and revokes an anonymous
invite, creates a replacement, and deletes the game:

```bash
PERSISTED_GAME_TEST_URL=http://127.0.0.1:8787 \
PERSISTED_GAME_TEST_USERNAME=owner \
PERSISTED_GAME_TEST_PASSWORD='generated-password' \
pnpm run test:persisted-live
```

The Worker entrypoint preserves that forwarding behavior for ordinary lobby routes and intercepts
only `/api/auth/*` and `/api/persisted-games/*`. Cloudflare storage starts empty; there is no
migration path from a Bun SQLite database in this version.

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

### Worker Environment

Worker vars are configured in `wrangler.jsonc` or the Cloudflare dashboard:

- `PEER_MESH_LOBBY_CONFIG`: JSON object or JSON string using the config shape below. Unlike the Bun target, this is not a file path.
- `PEER_MESH_LOBBY_ALLOWED_ORIGINS`: comma-separated exact browser origins allowed for CORS and mutating requests.
- `PEER_MESH_LOBBY_DEV_CORS=1`: allows localhost/127.0.0.1 browser origins in local development.
- `PEER_MESH_LOBBY_DEV_CLIENT_IP`: local fallback when `CF-Connecting-IP` is absent.
- `PERSISTED_GAME_ALLOWED_ORIGINS`: comma-separated exact origins allowed to use login and persisted
  game APIs.
- `PERSISTED_GAME_ACCOUNTS`: versioned JSON preset-account configuration. Store this with `wrangler
  secret put PERSISTED_GAME_ACCOUNTS`; do not commit it to `wrangler.jsonc`.
- `PERSISTED_GAME_DEV=1`: permits a non-`Secure` owner cookie for local HTTP development only.
- `PERSISTED_GAME_DEV_CLIENT_IP`: local fallback used by the login limiter.

Copy `wrangler.jsonc.example` to the ignored `wrangler.jsonc`, create both R2 buckets named there,
and keep migration tag `v2` when first deploying the two persisted-game Durable Object classes.
Generate a preset owner and its high-entropy password with:

```bash
pnpm run account:generate -- owner
```

The JSON printed to stdout is the secret value; the generated password is printed separately to
stderr. Merge additional users into the same version-1 `users` array. Usernames are normalized for
login, IDs must remain stable, there is no signup or password-reset workflow, and raw passwords are
never stored by the Worker.

Persisted-game operational limits are centralized in `src/persistedLimits.ts`: ten games per owner,
a one-hour staged-creation token, 24 MiB per artifact, 32 MiB per game, and snapshot compaction after
250 accepted update events. The protocol package separately bounds message and update sizes. Worker
logs contain structured lifecycle records with game/invite IDs and counts; cookies, raw invite
capabilities, artifacts, and CRDT payloads are deliberately omitted.

Owner deletion is logically immediate. R2 and object cleanup then completes in the game object; a
directory alarm retries failed deletion and stale staged creation cleanup every five minutes. A
failed finalize can be retried with the same client request ID while its creation record remains
valid.

This design is intended to remain economical on Cloudflare's free allocations, but it does not make
free-tier capacity a correctness guarantee. Durable Object requests, SQLite rows, WebSocket traffic,
Worker requests, and R2 storage/operations all depend on puzzle size and editing activity. Monitor
Cloudflare usage and structured cleanup failures, and lower the centralized limits or disable new
persisted creation before an allocation is exhausted; existing invite access should remain enabled.

The Worker trusts `CF-Connecting-IP` for client IP and ignores `X-Forwarded-For`. Configure Cloudflare rate limiting rules for public API abuse controls. The store-level create backstop remains in SQL and still uses the resolved client IP.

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
bun run test
bun run typecheck
pnpm run test:worker
pnpm run typecheck:worker
```

The typecheck uses a local `src/bun-shim.d.ts` so it does not require installing Bun type definitions in the repo root.

`bun run test:live` expects a running Bun or Worker lobby and uses `PEER_MESH_LOBBY_TEST_URL` when set.

## Deployment Shape

### Recommended Bun production layout:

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

### Recommended Worker production layout:

- Deploy from `examples/peer-mesh-lobby`:

```bash
pnpm exec wrangler deploy --config wrangler.jsonc
```

- Keep the Durable Object binding name `PEER_MESH_LOBBY`.
- Configure `PEER_MESH_LOBBY_CONFIG` as JSON in Worker vars.
- Configure `PEER_MESH_LOBBY_ALLOWED_ORIGINS` for the public app origins.
- Add a Cloudflare rate limiting rule for public request volume.

Worker vars are non-secret config values. The simplest deployment path is to edit the `vars` block in `wrangler.jsonc`, then deploy:

```jsonc
"vars": {
  "PEER_MESH_LOBBY_ALLOWED_ORIGINS": "https://jigsaw.example.com",
  "PEER_MESH_LOBBY_CONFIG": {
    "kinds": {
      "jigsaw": {
        "title": "Jigsaw Strangers",
        "joinUrlPattern": "https://jigsaw.example.com/join?game={id}",
        "maxPlayers": 10,
        "joinWindowMs": 1200000,
        "peerHeartbeatTtlMs": 60000,
        "emptyArchiveMs": 120000,
        "retentionMs": 1800000
      }
    }
  }
}
```

```bash
pnpm exec wrangler deploy --config wrangler.jsonc
```

If you set vars in the Cloudflare dashboard instead, deploy with `--keep-vars` so Wrangler does not replace dashboard-managed vars with only the values in `wrangler.jsonc`:

```bash
pnpm exec wrangler deploy --config wrangler.jsonc --keep-vars
```

This lobby does not need Worker secrets unless you add private config later. For secrets, use `pnpm exec wrangler secret put NAME --config wrangler.jsonc` instead of putting values in `wrangler.jsonc`.

Cloudflare Free plan rate limiting is intentionally small: one rate limiting rule, IP-based counting, path-based matching, a 10 second counting period, and a 10 second mitigation timeout. Use one broad rule for the lobby API and let the app's SQL create backstop keep enforcing one public game create per IP per minute.

In the Cloudflare dashboard, open the zone, then go to **Security > WAF > Rate limiting rules > Create rule**. Use:

- Name: `peer-mesh-lobby-api`
- Match expression: `starts_with(http.request.uri.path, "/api/")`
- Characteristics: `IP`
- Requests: `30`
- Period: `10 seconds`
- Action: `Block`
- Duration: `10 seconds`
- Response code: `429`

`30 requests / 10 seconds / IP` is a conservative default for the current client: public game heartbeat is every 25 seconds, create/join/resume are one-shot actions, and list requests happen from explicit lobby views. If normal traffic gets blocked behind shared networks, raise this to `60 requests / 10 seconds / IP`. If abuse still reaches the Worker, lower it to `15-20 requests / 10 seconds / IP`.

On Free, keep this Worker on a dedicated hostname or make sure `/api/` only belongs to this lobby. The Free rule cannot be split into separate create/list/join buckets, and this Worker intentionally disables the in-process protocol limiter so Cloudflare handles the broad edge throttle.

Cleanup is opportunistic in both runtimes. Requests archive expired, stale, or full games and purge old rows as they pass through the lobby; this version does not schedule Durable Object alarms.
