# Implementation Log

## Phase 1: Shared Data and Protocol Boundaries

Status: complete

- Extracted a browser-free jigsaw sync definition and artifact validators.
- Added `@umkehr/persisted-crdt-game` with versioned, size-bounded snapshot, update, acknowledgement,
  resync, artifact, ephemeral, and terminal-error messages.
- Added explicit `peer-mesh | persisted` session transport metadata; legacy records migrate to
  `peer-mesh`.

Issues and workarounds:

- Workspace relinking aborted in a non-interactive shell. Refreshed with `CI=true pnpm install
  --no-frozen-lockfile`.
- CRDT update variants do not share `ts`/`path`; update IDs combine the latest update timestamp with
  a deterministic hash of the complete payload.
- The jigsaw Vite build previously emitted only its root entry. It now emits the data-only
  `syncDefinition.js` subpath too.

## Phase 2: Cloudflare Worker Composition and Basic Auth

Status: complete

- Kept ordinary lobby routes delegated to the existing lobby Durable Object.
- Added directory and per-game Durable Object bindings, an R2 binding, exact-origin CORS, and the
  version-2 migration in `wrangler.jsonc.example`.
- Implemented preset owner accounts, opaque 30-day cookie sessions, uniform login errors, and a
  per-username/IP limiter. There is no signup, profile, email, or Better Auth dependency.
- Added owner-scoped listing, ten-game quota, and idempotent staged reservations.

Issues and workarounds:

- Wrangler could not write its default diagnostic log under sandboxing; commands set
  `WRANGLER_LOG_PATH=/tmp/...`.
- The intentionally fast salted SHA-256 verifier assumes generated high-entropy passwords. Added an
  account generator; weak user-selected passwords would require a password KDF.

## Phase 3: Persisted Game Durable Object

Status: complete

- Added SQLite snapshots/events/invites/manifests, R2 artifacts, owner and capability authorization,
  WebSocket hibernation, idempotent update acceptance, compaction, and ephemeral forwarding.
- Invites are unlimited-use and non-expiring; only hashes are stored. Owners can mint multiple
  invites and revocation disconnects matching sockets.
- Deletion closes sockets, invalidates access, deletes R2 data, and releases directory quota.
- Added alarm-driven retries for deletion and expired staged creations. Partial R2 uploads are
  recorded immediately so retries can clean them up.

Issues and workarounds:

- Directory, game-object, and R2 writes cannot share a transaction. Creation is staged and
  idempotent, with repair on retry and alarm-based cleanup.
- The server currently sends a current snapshot on every hello rather than selecting a smaller event
  delta. This favors correctness and eviction recovery but uses more bandwidth on reconnect.

## Phase 4: Browser Persistence and Offline Sync

Status: complete

- Added a separate IndexedDB database for capabilities, stable actors, snapshots, and an outbound
  update queue. Snapshot/outbox writes are transactional.
- Added merge-on-reconnect WebSocket sync, acknowledgements, retries, snapshot chunk assembly,
  artifact loading, and separate persisted connection status.
- Capability URLs are validated, cached locally, and scrubbed from browser history after bootstrap.
  Revoked/deleted/incompatible terminal errors no longer reconnect indefinitely.

## Phase 5: Product UI and Workflows

Status: complete

- Added minimal login/logout, a separate owner directory, persisted creation in simple and advanced
  private flows, open/copy/delete actions, and invite list/mint/revoke controls.
- Anonymous recipients need no login and can reopen or re-share the cached unlimited-use invite.
- Persisted games use the same board and social UI through a transport-neutral game surface; ordinary
  PeerJS and public-lobby flows remain separate.
- Custom uploads are excluded from persistence; only stock and allowlisted catalog assets are
  accepted by both UI and server.

Issues and workarounds:

- A non-memoized saved-game filter initially caused React's maximum update-depth error. Memoizing the
  peer-only list stabilized the existing activity probe.
- Refactoring transport selection initially made hook order conditional. The persisted and PeerJS
  runtimes are now separate top-level components.

## Phase 6: Limits and Operations

Status: complete

- Centralized owner quota, creation expiry, maintenance interval, artifact byte limits, and snapshot
  checkpoint frequency in `persistedLimits.ts`; protocol message limits remain in the protocol package.
- Added structured lifecycle/cleanup logs that exclude cookies, capabilities, artifacts, and CRDT
  payloads.
- Documented bindings, R2 buckets, migration, secrets, account generation, local development,
  recovery behavior, usage monitoring, and the app Worker URL.

## Phase 7: Verification

Status: complete with documented residual coverage gaps

- Passed: protocol tests (5), auth tests (3), jigsaw library tests (179), focused app persistence and
  route tests (25), Worker/app/package typechecks, protocol and jigsaw package builds, app production
  build, `git diff --check`, and Wrangler dry run.
- Passed live Wrangler smoke: owner login, stock finalize, authenticated WebSocket snapshot/artifact
  handshake, repeated anonymous bootstrap, revoke rejection, replacement invite, deletion, and
  directory cleanup.
- Dry-run Worker size: 526.95 KiB upload / 85.04 KiB gzip. App output: 908.54 KiB JavaScript /
  233.72 KiB gzip; Vite retains its existing large-chunk warning.

Issues and residual risks:

- The full app suite passes 114 of 115 tests. The existing failing test needs jsdom canvas
  `getContext`/`toBlob`, so the generated `Clue` button never appears; it also logs jsdom's expected
  lack of WebRTC. Persisted-focused tests pass and the test was not weakened.
- Bun's local smoke process required sandbox permission for loopback sockets. The first attempt was
  refused before reaching the Worker; the permitted rerun passed.
- Standalone Playwright is not installed and the in-app browser connector failed to initialize, so no
  screenshot regression was added. DOM tests and the production build provide the UI verification in
  this environment.
- The smoke test covers a real local WebSocket handshake, but not Durable Object eviction under live
  Cloudflare traffic or a quantitative multi-client/free-tier load test. Usage still depends on
  puzzle size, reconnect frequency, and edit volume and should be monitored during rollout.
