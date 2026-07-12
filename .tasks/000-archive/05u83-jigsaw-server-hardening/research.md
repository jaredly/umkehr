# Research: Jigsaw Strangers Lobby Server Hardening

## Goal

Review `examples/jigsaw-strangers-lobby` before publishing and identify security hardening work, especially IP-based rate limiting.

The lobby is intentionally small: it stores public discovery metadata and recent PeerJS bootstrap peers, not puzzle documents, CRDT history, image data, image URLs, previews, or attribution.

## Relevant Files

- `examples/jigsaw-strangers-lobby/src/index.ts`
- `examples/jigsaw-strangers-lobby/src/protocol.ts`
- `examples/jigsaw-strangers-lobby/src/store.ts`
- `examples/jigsaw-strangers-lobby/src/store.bun.ts`
- `examples/jigsaw-strangers-lobby/src/protocol.bun.test.ts`
- `examples/jigsaw-strangers-lobby/src/store.bun.test.ts`
- `examples/jigsaw-strangers-lobby/README.md`
- `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicLobby.tsx`

## Current State

The lobby exposes these routes:

- `GET /health`
- `GET /api/games`
- `POST /api/games`
- `POST /api/games/:gameId/join`
- `POST /api/games/:gameId/resume`
- `POST /api/games/:gameId/peers`
- `POST /api/games/:gameId/archive`

Security-relevant protections already present:

- JSON bodies are limited to `MAX_BODY_BYTES = 8192`.
- Most request fields have type and length validation.
- Request/response image metadata is intentionally excluded.
- SQL access uses prepared statements through `bun:sqlite`.
- CORS only allows an explicit `JIGSAW_LOBBY_ALLOWED_ORIGIN`, or localhost origins when `NODE_ENV !== 'production'`.
- Public game lifetime is capped at 20 minutes.
- Public games are capped at 10 players and 500 active tracked games.
- Peer freshness is capped by a 60 second heartbeat window.
- Public game creation is limited to one game per creator IP per minute in `SqlitePublicLobbyStore.createGame`.

Those are good foundations, but the public API is still unauthenticated and can be called directly by any client that can reach it.

## Key Findings

### 1. Rate limiting is currently too narrow

Only `POST /api/games` has a rate limit, and it lives in the store. The other public endpoints can still be abused:

- `GET /api/games` can be polled aggressively.
- `POST /api/games/:gameId/join` can be spammed to make hosts hand out bootstrap peers repeatedly.
- `POST /api/games/:gameId/resume` and `/peers` can be spammed with arbitrary peer ids.
- `POST /api/games/:gameId/archive` can be spammed or used to remove listed games.

Recommended direction:

- Add protocol-layer rate limiting before body parsing and before store calls.
- Keep the existing create-rate check as a durable backstop.
- Return `429` with a structured `{error: {code: 'rate_limited', message}}` body and a `Retry-After` header.
- Add tests in `protocol.bun.test.ts` for each limited route.

Suggested initial buckets:

- Global per-IP API bucket: moderate burst, for example 120 requests/minute.
- `GET /api/games`: tighter per-IP read bucket, for example 30 requests/minute.
- `POST /api/games`: keep one create/minute/IP; optionally add a longer horizon such as 10 creates/hour/IP.
- `POST /join`: per-IP and per-game buckets, for example 20/minute/IP and 30/minute/game.
- `POST /resume` and `/peers`: per-IP plus per-game buckets; account for the client heartbeat interval of 25 seconds, so legitimate peers need roughly 3 requests/minute each.
- `POST /archive`: require authorization first; after that, still rate limit tightly.

An in-memory limiter is likely enough for the current single Bun process deployment, but that becomes insufficient if the service runs behind multiple processes or instances.

### 2. Client IP derivation trusts spoofable headers

`clientIp(request)` currently uses the first `x-forwarded-for` value, then `x-real-ip`, then `127.0.0.1`.

That is unsafe unless the Bun process is only reachable from a trusted reverse proxy that overwrites those headers. A direct client can spoof `x-forwarded-for` and bypass IP-based limits.

Recommended direction:

- Add explicit trusted-proxy configuration, such as `JIGSAW_LOBBY_TRUST_PROXY=loopback` or a list of trusted proxy addresses.
- Only use `x-forwarded-for` / `x-real-ip` when the immediate peer is trusted. If Bun cannot expose the immediate peer address through the request object, rely on deployment isolation and document it clearly.
- Prefer nginx overwriting client IP headers over appending user-provided chains.
- Bind Bun explicitly to loopback when nginx is expected to be the public entrypoint.

### 3. Archive is unauthenticated

Anyone who knows a public `gameId` can call `POST /api/games/:gameId/archive`. Since `GET /api/games` exposes public game ids, any listed game can be removed from the lobby by any user.

Recommended direction:

- Return an unguessable archive/owner token from `POST /api/games`.
- Store only a hash of that token.
- Require the token for `POST /api/games/:gameId/archive`.
- Consider whether the public archive endpoint is needed at all; automatic TTL/full-game archiving may be enough.

### 4. Peer heartbeats can be forged

`resumeGame` and `upsertPeer` accept any `peerId` and `actor` for any open game. An attacker can add fake peer ids, then heartbeat them again to satisfy the `last_seen_at > first_seen_at` confirmation rule and force a game to become full/archived.

Recommended direction:

- Rate limit `/resume` and `/peers` by IP and game id.
- Consider issuing a short-lived admission token from `/join` and requiring it when a new peer first registers through `/peers`.
- Consider requiring creator-owned authorization for `/resume` of saved public games, or define that resume is intentionally public.
- Keep the existing one-heartbeat confirmation delay; it helps, but it is not a complete abuse control.

### 5. Mutating requests should enforce origin and content type

CORS controls whether browsers can read responses, not whether they can send every possible request. The server also does not currently require `Content-Type: application/json`.

Because the API is unauthenticated, CSRF is not a conventional account takeover issue. It can still be used for drive-by abuse from a victim's IP, especially once IP-based rate limits matter.

Recommended direction:

- Require `Content-Type: application/json` on POST requests.
- Reject non-matching `Origin` headers for mutating requests in production, unless cross-origin access is explicitly configured.
- Keep same-origin nginx deployment as the simplest production shape.

### 6. Body size limiting reads the whole body first

`readJsonBody` calls `request.text()` and then checks `text.length`. That protects the logical JSON size after the body is already read, and `string.length` is not the same as bytes.

Recommended direction:

- Check `Content-Length` before reading when present.
- Use a streaming read with an 8 KiB byte cap if Bun's request APIs make that practical.
- Add a test for over-limit multibyte input, not just `'x'.repeat(9000)`.

### 7. Validation should be tightened

Current validation is mostly length/type based. Gaps:

- `gameId`, `peerId`, and `actor` allow arbitrary strings up to 128 characters.
- Route `gameId` values are decoded but not passed through the same validator used by create.
- Malformed percent-encoding in a route can fall into the generic `500 internal_error` path.
- `pieceCount` accepts any positive integer.
- `boardType` and `surface` are validated independently, so `monotile` plus `torus` is accepted.
- Server-side image-field rejection is top-level only, while the client checks recursively.
- Unknown JSON fields are generally accepted.

Recommended direction:

- Restrict ids to the actual formats we expect, or at least printable ASCII with a conservative character set.
- Validate decoded route ids and return `400`/`404` for malformed paths instead of `500`.
- Bound `pieceCount` to the public client's supported range or to a documented maximum.
- Enforce cross-field rules, such as `monotile` requiring `surface: 'plane'`.
- Reject unknown fields and recursively reject forbidden image/attribution keys.

### 8. SQLite data can grow without a retention policy

Expired games are hidden from listings and active-count checks, but old `public_games` rows remain. Archived peer rows are deleted, but expired game rows and their peer rows can persist.

Recommended direction:

- Add a cleanup path that deletes expired/archived games older than a retention window.
- Add indexes for the query patterns used by active-game checks, rate checks, listings, and peer freshness:
  - `public_games(creator_ip, created_at)`
  - `public_games(archived_at, expires_at, created_at)`
  - `game_peers(game_id, last_seen_at)`
- Consider `pragma busy_timeout` for friendlier behavior under concurrent writes.

### 9. Deployment defaults should fail closed

`devCors` is enabled whenever `NODE_ENV !== 'production'`. The README tells production deploys to set `NODE_ENV=production`, but a missed env var leaves localhost-origin CORS enabled.

Recommended direction:

- Make dev CORS opt-in, for example `JIGSAW_LOBBY_DEV_CORS=1`.
- Add an explicit `JIGSAW_LOBBY_HOST` / `HOST` setting and bind to `127.0.0.1` by default for reverse-proxy deployments.
- Document nginx as the TLS, request-size, static-file, and security-header boundary.

### 10. Docs drift should be fixed before publishing

The README still says supported board types include `rectangular`, `hat`, and `hex`, while current code accepts `voronoi` and `monotile`. It also documents fixed piece counts, while the protocol currently accepts any positive integer.

The README also describes `joinCount` as a monotonic consumed join count, but the current store returns it from recent active peer counts.

This is not directly a security issue, but accurate docs matter for hardening because they define the intended validation surface.

## Suggested Implementation Sequence

1. Add a protocol-level rate limiter abstraction and tests for `429` behavior, `Retry-After`, and route-specific buckets.
2. Fix client IP trust: trusted proxy config, explicit host binding, and README/nginx guidance.
3. Protect or remove `POST /api/games/:gameId/archive`.
4. Add admission/heartbeat abuse controls for `/join`, `/resume`, and `/peers`.
5. Enforce `application/json`, production `Origin` checks, route-id validation, bounded metadata, and recursive forbidden-key checks.
6. Add SQLite cleanup and indexes.
7. Update README so deployment and validation docs match the implementation.

## Open Questions

- Will production run exactly one Bun process behind nginx, or can there be multiple processes/instances? This decides whether an in-memory limiter is acceptable.
    - one bun process behind caddy
- Can the Bun service be made unreachable except from nginx on the same host? If yes, bind to loopback and trust only nginx-provided IP headers.
    - yes, behind caddy
- What are the desired public rate limits? The numbers above are starting points, but production limits should match expected lobby traffic.
    - those look good for now
- Should public games have an owner/archive token, or should manual public archive be removed?
    - let's remove the /archive endpoint
    - additionally, any game that goes longer than 2 minutes without any active peers should be archived
    - the /api/games list should only list games that have at least one active peer
- Should `/peers` require a join/admission token before a new peer id can be registered?
    - seems reasonable
- Is saved-game `/resume` intentionally public for anyone with the game id, or should it require a token persisted by the original participant?
    - could we use the same admission token?
- What exact public metadata values should be accepted for `boardType`, `surface`, `tabs`, and `pieceCount`?
    - use your judgement
- How long should expired lobby rows and creator IPs be retained?
    - 30 minutes
- Is the PeerJS relay part of the same publishing effort? The lobby can be hardened while the relay remains a separate abuse surface.
    - we'll be using a public relay for production
- Should production be same-origin only, or do we need cross-origin public API access?
    - let's allow cross-origin from specific hosts
