# Plan: Jigsaw Strangers Lobby Server Hardening

## Decisions

- Production will run one Bun lobby process behind Caddy.
- The Bun service should be reachable only from Caddy, bound to loopback by default.
- In-memory protocol-layer rate limiting is acceptable for the first production shape.
- Keep the existing SQLite create-rate check as a durable backstop.
- Remove `POST /api/games/:gameId/archive` instead of protecting it with an owner token.
- Archive games automatically when they expire, become full, or go more than 2 minutes without active peers.
- `GET /api/games` should only list unarchived, unexpired games with at least one active peer.
- Add admission tokens. New peers must get an admission token through `/join` before they can register through `/peers`.
- Persist and reuse the same admission token for saved public-game resume where practical.
- Retain expired/archived rows and creator IP records for 30 minutes, then delete them.
- Production CORS may allow cross-origin API access, but only from explicitly configured hosts.
- PeerJS relay hardening is out of scope because production will use a public relay.

## Phase 1: Request Context, IP Trust, And Deployment Defaults

Goal: make rate limits meaningful by deriving client identity from a trusted deployment boundary.

Tasks:

1. Update `examples/jigsaw-strangers-lobby/src/index.ts`.
   - Add a host setting, likely `HOST` or `JIGSAW_LOBBY_HOST`.
   - Default host to `127.0.0.1`.
   - Pass a request/security configuration object into `handleLobbyRequest`.
   - Replace the startup log URL so it uses the configured host/port.

2. Replace implicit dev CORS.
   - Stop enabling local-dev CORS from `NODE_ENV !== 'production'`.
   - Add explicit opt-in, for example `JIGSAW_LOBBY_DEV_CORS=1`.
   - Keep `NODE_ENV=production` useful, but do not rely on it as the only fail-closed switch.

3. Add trusted-proxy/IP behavior.
   - For this production shape, document and implement "behind loopback Caddy" as the supported mode.
   - Only trust `x-forwarded-for` / `x-real-ip` when the service is configured to trust the reverse proxy.
   - Prefer Caddy overwriting forwarded IP headers rather than appending user-provided values.
   - If Bun does not expose the immediate peer address cleanly to `fetch`, rely on loopback binding plus deployment docs.

4. Add focused protocol tests.
   - Spoofed `x-forwarded-for` should not be trusted unless trusted-proxy mode is enabled.
   - Trusted-proxy mode should use the forwarded client IP.
   - Local dev CORS should only be enabled by the new explicit flag.

## Phase 2: Protocol Rate Limiting

Goal: reject abusive traffic before body parsing and before SQLite work.

Tasks:

1. Add a protocol-layer in-memory rate limiter.
   - Keep it dependency-free unless a small local helper becomes too complex.
   - Use deterministic time injection in tests.
   - Support route-scoped buckets keyed by client IP and, where needed, game id.
   - Return structured `429` errors and set `Retry-After`.

2. Apply initial limits.
   - Global per-IP API bucket: `120/minute`.
   - `GET /api/games`: `30/minute/IP`.
   - `POST /api/games`: `1/minute/IP` at protocol layer, matching the store backstop.
   - Optional longer create horizon: `10/hour/IP`.
   - `POST /api/games/:gameId/join`: `20/minute/IP` and `30/minute/game`.
   - `POST /api/games/:gameId/resume`: per-IP and per-game limits; allow normal resume retries.
   - `POST /api/games/:gameId/peers`: per-IP and per-game limits that allow the 25 second heartbeat interval for legitimate participants.
   - No `/archive` bucket because the endpoint will be removed.

3. Keep health checks cheap.
   - Do not apply the strict API limiter to `GET /health`, or give it a very generous separate limit.

4. Add tests in `protocol.bun.test.ts`.
   - Each public API bucket returns `429` after the configured threshold.
   - `Retry-After` is present.
   - Requests become allowed again after the window advances.
   - Limiting happens before malformed/large body reads for POST routes.

## Phase 3: Admission Tokens And Route Semantics

Goal: stop arbitrary clients from registering fake peers directly and make saved resume use a participant credential.

Suggested model:

- Introduce an opaque admission token returned by `POST /api/games` for the creator and by `POST /api/games/:gameId/join` for joiners.
- Store only a hash of the token.
- An admission token starts unbound or creator-bound, then becomes associated with a peer id when `/peers` first redeems it.
- Subsequent `/peers` heartbeats for that peer must include the same token.
- `/resume` accepts a persisted token and uses it to heartbeat/rediscover peers for a saved public participant.
- Tokens expire when the game expires or when retention cleanup deletes the game.

Tasks:

1. Update shared lobby types.
   - Add `admissionToken` or `participantToken` to create/join/resume response types.
   - Add token fields to peer heartbeat and resume request types.
   - Keep tokens out of public `GET /api/games` list responses and bootstrap peer responses.

2. Update SQLite schema in `store.bun.ts`.
   - Add a token table or peer-token columns. A separate table is likely cleaner:

```sql
create table if not exists game_admissions (
    game_id text not null,
    token_hash text primary key,
    peer_id text,
    created_at text not null,
    last_used_at text not null,
    foreign key (game_id) references public_games(game_id) on delete cascade
);
```

   - Add indexes for `game_id`, `peer_id`, and cleanup paths.
   - Use Web Crypto or Bun-compatible hashing for token hashes.
   - Generate at least 128 bits of random token material.

3. Change create/join/resume/peers behavior.
   - `createGame` creates the game, registers the creator peer, and returns a creator admission token.
   - `joinGame` remains public but creates and returns a new admission token along with bootstrap peers.
   - `upsertPeer` requires a valid token for the game.
   - First `/peers` call binds an unbound token to the submitted peer id.
   - Later `/peers` calls reject if the token is bound to a different peer id.
   - `resumeGame` requires a valid token and peer id, heartbeats that peer, and returns other recent peers.
   - Preserve image-free response guarantees.

4. Update the React client.
   - Persist the creator token when a public game is created.
   - Persist the joiner token after `/join`.
   - Include the token in `/peers` heartbeats.
   - Include the token in `/resume`.
   - If a saved public game does not have a token, fall back to local saved peers and do not block play.

5. Add tests.
   - `/peers` rejects missing, invalid, wrong-game, and wrong-peer tokens.
   - `/join` returns a token but does not expose tokens for other peers.
   - `/resume` succeeds with the persisted token and returns bootstrap peers.
   - `/resume` rejects missing/invalid tokens.
   - Existing public create/join/resume component tests cover token persistence and heartbeat calls.

## Phase 4: Remove Manual Archive And Add Automatic Staleness Archiving

Goal: remove the public destructive endpoint and let the server close stale lobby records itself.

Tasks:

1. Remove the public route.
   - Delete `POST /api/games/:gameId/archive` from `protocol.ts`.
   - Remove `archiveGame` from `PublicLobbyClient` and client tests unless still needed internally.
   - Update Playwright helpers/specs that call the archive endpoint.
   - Keep an internal store helper for automatic archiving.

2. Archive games with no active peers for more than 2 minutes.
   - Define a constant, for example `PUBLIC_GAME_EMPTY_ARCHIVE_MS = 2 * 60 * 1000`.
   - A game should become stale only when it has no peer with `last_seen_at >= recentPeerCutoff(now)`.
   - Archive the game once the newest peer heartbeat is older than the stale threshold.
   - Delete lobby peer rows when archiving, matching current full-game archive behavior.

3. Ensure listings remain active-only.
   - `listGames` should trigger archive cleanup before selecting rows.
   - Return only unarchived, unexpired games with at least one active peer.

4. Keep full and expired archive behavior.
   - Full games should still archive after enough confirmed recent peers.
   - Expired games should stop accepting joins/resume/peers and be eligible for retention cleanup.

5. Add tests.
   - `/archive` returns `404 not_found` after route removal.
   - Games with no active peers for less than 2 minutes are hidden if they have no active peers, but not necessarily archived yet.
   - Games with no active peers for more than 2 minutes are archived and reject joins.
   - Active games remain listed.
   - Existing PeerJS mesh behavior after server-side archive remains covered by adjusted smoke tests if applicable.

## Phase 5: Validation, Origin, And Body Handling

Goal: narrow the accepted input surface and make malformed traffic produce predictable errors.

Tasks:

1. Enforce JSON POSTs.
   - Require `Content-Type: application/json` for all POST routes.
   - Return a structured `415` or `400` error for missing/wrong content type.
   - Keep `OPTIONS` handling for CORS preflight.

2. Enforce production origin policy.
   - Add explicit allowed-origin parsing for one or more configured hosts.
   - Support exact origins, for example `https://jigsaw.example.com`, not wildcard substrings.
   - Reject mutating requests with a non-matching `Origin` when an origin header is present.
   - Continue to allow non-browser/server-to-server requests without `Origin` unless there is a deployment reason to block them.

3. Tighten body limits.
   - Check `Content-Length` before reading when present.
   - Replace `text.length` with a byte-counted limit.
   - If practical, stream-read the body and stop at 8 KiB.
   - Add multibyte over-limit coverage.

4. Tighten request validation.
   - Validate route `gameId` values with the same rules as create.
   - Catch malformed percent-encoding and return a structured protocol error.
   - Restrict ids to a conservative printable format, likely UUID/random-id friendly ASCII.
   - Reject unknown fields in create/join/resume/peer bodies.
   - Recursively reject forbidden image/attribution/data-url keys.
   - Bound `pieceCount`.
   - Enforce cross-field rules:
     - `boardType: 'voronoi'` may use `plane`, `torus`, or `mobius`.
     - `boardType: 'monotile'` must use `surface: 'plane'`.
   - Keep `tabs` as boolean.

5. Use a practical metadata whitelist.
   - Accept `boardType: 'voronoi' | 'monotile'`.
   - Accept `surface: 'plane' | 'torus' | 'mobius'` with the cross-field rule above.
   - Accept positive integer piece counts within a documented maximum.
   - A reasonable first maximum is `1000`, matching existing jigsaw test coverage and the README's older highest documented count.

6. Add tests.
   - Wrong content type is rejected.
   - Bad origin is rejected while configured allowed origins pass.
   - Malformed percent-encoding does not become `500`.
   - Unknown and nested forbidden fields are rejected.
   - Monotile torus/Mobius is rejected.
   - Excessive piece counts are rejected.

## Phase 6: Retention, Indexes, And SQLite Robustness

Goal: keep the lobby database small and keep common queries predictable.

Tasks:

1. Add a 30 minute retention cutoff.
   - Delete expired games older than 30 minutes.
   - Delete archived games older than 30 minutes.
   - Let foreign keys cascade peer/admission rows.
   - Run cleanup opportunistically from public operations such as create/list/join/resume/peers.

2. Add indexes for current and new query paths.
   - `public_games(creator_ip, created_at)`
   - `public_games(archived_at, expires_at, created_at)`
   - `game_peers(game_id, last_seen_at)`
   - `game_admissions(game_id, peer_id)`
   - `game_admissions(last_used_at)`

3. Add SQLite runtime pragmas.
   - Keep WAL and foreign keys.
   - Add `pragma busy_timeout = ...` to avoid immediate failures during short concurrent write contention.

4. Add tests.
   - Cleanup removes old archived/expired games and cascades peers/tokens.
   - Cleanup keeps recent archived/expired rows within the 30 minute window.
   - Create-rate limiting still works after adding retention cleanup.

## Phase 7: Documentation And Caddy Deployment Notes

Goal: make the publishing instructions match the hardened implementation.

Tasks:

1. Update `examples/jigsaw-strangers-lobby/README.md`.
   - Replace nginx examples with Caddy-oriented guidance, or add Caddy as the primary production example.
   - Document loopback binding.
   - Document trusted proxy/IP header assumptions.
   - Document explicit CORS hosts.
   - Document rate limits and `429` behavior.
   - Document admission-token behavior at the API level without exposing implementation details.
   - Remove `/archive` from the API docs.
   - Document stale empty-game archive after 2 minutes.
   - Document 30 minute retention.

2. Fix validation docs drift.
   - Supported board types are `voronoi` and `monotile`.
   - Supported surfaces are `plane`, `torus`, and `mobius`, with monotile limited to plane.
   - Document the chosen piece-count maximum.
   - Update `joinCount` docs so they match active-peer semantics.

3. Add environment reference.
   - `HOST` / `JIGSAW_LOBBY_HOST`
   - `PORT` / `JIGSAW_LOBBY_PORT`
   - `JIGSAW_LOBBY_DB`
   - allowed origins setting
   - dev CORS opt-in setting
   - trusted proxy setting if exposed

## Phase 8: End-To-End Verification

Goal: prove the hardened lobby still supports the public jigsaw flow.

Tasks:

1. Update unit tests.
   - `examples/jigsaw-strangers-lobby`: protocol and store tests for all new hardening paths.
   - `examples/react-crdt`: public lobby client tests for token fields and removed archive API.
   - Component tests for public create/join/resume token persistence.

2. Update Playwright helpers/specs.
   - Remove direct `/archive` calls.
   - Adjust any "continues after lobby archive" smoke to trigger automatic full/stale archive or split it into a store/protocol test.
   - Ensure create, join, refresh, and saved public resume all include admission tokens.

3. Run focused verification.
   - `bun test` in `examples/jigsaw-strangers-lobby`.
   - `bun run typecheck` in `examples/jigsaw-strangers-lobby`.
   - Relevant `examples/react-crdt` unit tests around `jigsaw-strangers`.
   - Relevant Playwright public lobby smoke tests.

4. Manual production-shape smoke.
   - Run Bun bound to loopback.
   - Proxy through Caddy.
   - Confirm allowed cross-origin hosts work and disallowed origins fail.
   - Confirm spoofed forwarded IP headers do not bypass limits through the public path.
