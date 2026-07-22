# Persisted jigsaw games and login research

Date: 2026-07-17

## Recommendation

Use a server/client architecture for persisted games. Keep the current PeerJS mesh unchanged for
non-persisted public and private games.

For the Cloudflare deployment, route each persisted game to its own SQLite-backed Durable Object.
Browsers connect to that object over an authenticated WebSocket. The object persists accepted CRDT
updates, maintains an authoritative materialized snapshot, broadcasts updates to connected clients,
and can hibernate when nobody is active. Store the jigsaw image and other potentially large
artifacts in R2, with only manifests and object keys in Durable Object SQLite.

Use deliberately small preset-account authentication. A separate global directory Durable Object
can validate the configured username/password allowlist, issue opaque sessions, and list games by
owner. Do not add Better Auth, signup, email, password reset, profiles, or per-player accounts.
Persisted-game join URLs are bearer capabilities: anyone with the URL can open and edit the game
without logging in.

This recommendation deliberately creates two transports:

- ordinary games: the existing browser-to-browser PeerJS mesh;
- persisted private games: browser-to-Durable-Object WebSockets.

Trying to make a Cloudflare Durable Object look like an existing PeerJS member is not the smallest
Cloudflare implementation. The current mesh is implemented around PeerJS `DataConnection` and a
React hook (`packages/react-crdt-architecture-peerjs-mesh/src/usePeerJsMeshSync.ts:1-2` and
`:72-134`). Cloudflare Workers expose WebSockets but do not list `RTCPeerConnection` among their
runtime APIs. That makes a Worker-side PeerJS/WebRTC participant unsupported by the current
runtime, not merely a matter of moving the hook to the server. This conclusion is an inference from
the current Cloudflare runtime API list and the repository's transport implementation.

## Product interpretation

The task implies the following initial product boundary:

- Login remains optional. Logged-out users keep all existing peer-to-peer behavior and may join a
  persisted game through a capability URL.
- Login is required only to create a persisted game or list the persisted games owned by that user.
- Only a private game can be made persisted. Public lobby games keep their short-lived lifecycle.
- A logged-in creator can list their persisted games from any browser.
- A persisted game remains joinable while every browser is offline.
- Anonymous invitees do not become account members and cannot list the game later unless they retain
  the join URL or its capability in browser storage.
- The server stores game progress, not just lobby metadata or a last-known peer ID.
- Existing local IndexedDB persistence remains useful as an offline replica/cache.

## What exists now

### Game state is already durable in each browser

`examples/app-jigsaw-with-strangers/src/privateGamePersistence.ts` already stores every game in
IndexedDB as:

- metadata including ID, title, visibility, timestamps, schema identity, and artifact manifest
  (`:47-91`);
- a serializable `CrdtLocalHistory` (`:94-122`); and
- artifacts in a separate object store (`:75-91`).

Save and load already clone/hydrate the CRDT history and validate artifact manifests
(`privateGamePersistence.ts:94-179`). This is the right browser-side representation to retain for
persisted games. The missing capability is an authoritative remote replica plus owner-scoped
discovery.

The home screen currently merges two sources: active public games from the lobby and locally saved
games from IndexedDB (`JigsawStrangersHome.tsx:33-69`, `:146-160`). Private-game activity is
determined by probing remembered PeerJS peers (`:75-134`). A persisted-game list would be a third
source and would replace PeerJS activity probing for those rows.

### The mesh already has a capable CRDT wire protocol

The mesh exchanges validated CRDT snapshots, version vectors, retained updates, artifact manifests,
artifact chunks, membership, and ephemeral messages. It merges concurrent documents with
`mergeCrdtDocuments` and requests either incremental updates or a snapshot depending on retained
coverage (`usePeerJsMeshSync.ts:377-560`).

This protocol provides useful validation and artifact-manifest helpers, but the transport and
reconciliation engine are currently embedded in one React hook. A server implementation cannot
reuse it directly. The reusable pieces are:

- CRDT document/update validators in `@umkehr/peerjs/crdt-protocol`;
- mesh message validation and artifact manifest helpers in `meshProtocol.ts`;
- version vectors, document merging, and update application in `@umkehr/crdt`;
- the data-only `jigsawApp`, already exported by `@umkehr/react-jigsaw-app`.

Persisted-game work should reuse or extract those primitives, not copy the entire PeerJS hook.

### The lobby is intentionally not a game server

`@umkehr/peer-mesh-lobby` explicitly excludes documents, CRDT history, messages, artifacts, images,
previews, and attribution (`packages/peer-mesh-lobby/README.md:44-46`). Its schema contains only
public-game metadata, recent peers, admission tokens, and completion reports
(`packages/peer-mesh-lobby/src/schema.ts:1-60`).

The Cloudflare adapter routes all current lobby traffic to one Durable Object named `global`
(`packages/peer-mesh-lobby/src/cloudflare.ts:74-103`). Its synchronous SQLite adapter and admission
token generator are reusable patterns, but expanding the lobby tables into a game-state database
would violate the package boundary and leave all games serialized through one object.

### There is an authenticated server architecture, but it is not a drop-in Cloudflare backend

`@umkehr/crdt-server-with-auth` already has Better Auth, account/document access, an event log,
materialized snapshots, an offline client outbox, and WebSocket sync. Its concepts should guide the
new work, especially:

- register a data-only app definition on the server;
- validate app ID, schema version, and schema fingerprint;
- persist accepted updates before acknowledging them;
- deduplicate updates by HLC timestamp;
- keep the browser replica and unsent work in IndexedDB; and
- rebuild stored snapshots from authoritative events when necessary.

The package currently targets one server process and one SQLite database, and its README explicitly
says it does not provide distributed WebSocket fanout. Its Better Auth tables and document access
tables also rely on one physical database. A per-game Durable Object cannot query a separate
object's SQLite database or preserve those cross-table foreign keys. Porting this package wholesale
would be a larger project than implementing the narrower jigsaw service.

## Architecture comparison

| Option | Cloudflare fit | Implementation shape | Runtime cost | Recommendation |
| --- | --- | --- | --- | --- |
| Headless server as a PeerJS mesh member | Poor | Requires a Worker-side WebRTC implementation or a separate long-lived Bun/Node service, plus a non-React headless mesh runtime | An always-connected peer per game cannot hibernate cleanly | Reject for the current Cloudflare target |
| Hybrid mesh plus server WebSocket replica | Feasible | Browsers run PeerJS and a WebSocket, then bridge/deduplicate every durable update across both networks | Duplicate fanout and more failure modes | Defer unless measurements prove server fanout too expensive |
| Server/client only for persisted games | Strong | One WebSocket connection per browser to one game object; server persists and broadcasts | O(number of clients) fanout; hibernates when idle | Recommended |
| Move every game to server/client | Strong technically | Replace the existing lobby/mesh architecture | Pays server cost for the non-exclusive feature and expands scope | Not part of this task |

### Why the PeerJS-server option is deceptive

On a traditional Bun/Node host, a headless peer would still require more than creating a Peer
instance:

- PeerJS expects WebRTC APIs, so Node needs a compatible native WebRTC implementation.
- The existing state machine is a React hook with refs, effects, and external stores rather than a
  headless engine.
- Today there is one `Peer` instance per mounted game. Keeping thousands of games available would
  imply thousands of signaling identities/connections unless a new multiplexed peer protocol were
  designed.
- A server peer must durably install each update before advertising a version vector or sending a
  snapshot. The current mesh retains update coverage only in memory.
- Large artifact transfers are designed for transient peer connections, not durable object storage.

That option could be valid if the deployment target changes to a long-lived host and preserving a
single wire protocol is more important than operational cost. It is not the low-work option under
the stated Cloudflare constraint.

## Proposed Cloudflare design

### Components

1. **Worker router**
   - Routes the small login/logout/session API to a global directory Durable Object.
   - Validates session cookies only for owner create/list/manage routes.
   - Routes `/api/persisted-games/{gameId}/sync` upgrades to the Durable Object named by `gameId`.
   - For the creator, validates the owner session before forwarding an upgrade. For everyone else,
     forwards the invite capability for validation by the game object.
   - Proxies artifact upload/download after validating either owner access or the invite capability.

2. **One global `PersistedGameDirectoryDurableObject`**
   - Validates a small preset credential allowlist supplied through Worker secrets/config.
   - Stores hashed opaque sessions with expiration.
   - Stores owner-to-game directory rows used for listing.
   - Handles low-volume create/list/delete coordination. It does not receive game moves or artifacts.
   - This is the cross-game query layer; do not attempt owner listing by scanning game objects.

3. **One `PersistedJigsawGameDurableObject` per game**
   - Owns one game's CRDT event log, snapshot, artifact manifest, and connected sockets.
   - Serializes concurrent writes for that game.
   - Uses the Hibernation WebSocket API so idle connections do not keep JavaScript running.
   - Reconstructs connection metadata from WebSocket attachments after hibernation.
   - Treats SQLite and R2 as durable truth; in-memory state is only a cache.

4. **R2 artifact bucket**
   - Stores processed image/board artifacts under immutable or revisioned keys such as
     `persisted-games/{gameId}/artifacts/{artifactId}/{fingerprint}`.
   - Keeps content type, byte length, and fingerprint in the game manifest.
   - Deletes objects when a game is permanently deleted, preferably through a retryable cleanup
     job rather than inside the user-facing transaction.

Cloudflare describes Durable Objects as a coordination primitive for collaborative apps and games,
and recommends their Hibernation WebSocket API for idle connections. A SQLite-backed object is
single-threaded, can persist up to the plan limit, and has a 2 MB maximum SQL string/BLOB/row.
Those constraints favor one object per game and R2 for artifacts rather than a single global game
object or inline data URLs. See the official [Durable Objects overview](https://developers.cloudflare.com/durable-objects/),
[WebSocket guidance](https://developers.cloudflare.com/durable-objects/best-practices/websockets/),
and [Durable Object limits](https://developers.cloudflare.com/durable-objects/platform/limits/).

### Directory schema

Conceptual global directory Durable Object tables:

```text
auth_session
  tokenHash primary key
  userId
  createdAt
  expiresAt
  lastUsedAt

persisted_game
  gameId primary key
  ownerUserId
  title
  schemaVersion
  schemaFingerprintHash
  createdAt
  updatedAt
  completionPercent
  completedAt nullable
  deletedAt nullable
```

Preset users do not need a database table if their stable user IDs and credential verifiers come
from secret configuration. The directory object and a game object cannot transact atomically, so
create/delete operations still need explicit states and idempotent retries.

### Per-game schema

Conceptual Durable Object SQLite tables:

```text
game
  singleton integer primary key check (singleton = 1)
  gameId
  appId
  schemaVersion
  schemaFingerprintHash
  title
  createdAt
  updatedAt
  nextEventIndex
  completionPercent
  completedAt nullable

game_event
  eventIndex integer primary key
  hlcTimestamp text unique
  actor text
  receivedAt text
  updateJson text

game_snapshot
  singleton integer primary key check (singleton = 1)
  throughEventIndex
  versionVectorJson
  documentJson
  generatedAt

artifact_manifest
  artifactId primary key
  kind
  version
  fingerprintHash
  objectKey
  byteLength
  contentType nullable

game_invite
  tokenHash primary key
  createdAt
  expiresAt nullable
  revokedAt nullable
```

If `documentJson` approaches Cloudflare's 2 MB row limit, chunk it across rows or put the serialized
snapshot in R2. Event payloads must also be bounded individually. The existing peer artifact limit
is 32 MB and custom uploads are allowed up to 20 MB, so artifacts cannot safely be stored in one
Durable Object row. R2 supports direct Worker-bound uploads and is the appropriate blob store; see
the official [R2 upload documentation](https://developers.cloudflare.com/r2/objects/upload-objects/).

## Sync contract

Persisted games should use a small WebSocket protocol rather than impersonating a PeerJS
`DataConnection`:

```ts
type ClientMessage =
    | {kind: 'hello'; protocolVersion: 1; gameId: string; actor: string; have: VersionVector}
    | {kind: 'updates'; batchId: string; updates: CrdtUpdate[]}
    | {kind: 'snapshot-request'; have: VersionVector}
    | {kind: 'ephemeral'; messages: EphemeralMessage[]};

type ServerMessage =
    | {kind: 'ready'; snapshot?: SerializableCrdtDocument; updates?: CrdtUpdate[]; throughEventIndex: number}
    | {kind: 'ack'; batchId: string; accepted: string[]; throughEventIndex: number}
    | {kind: 'updates'; updates: CrdtUpdate[]; throughEventIndex: number}
    | {kind: 'ephemeral'; actor: string; messages: EphemeralMessage[]}
    | {kind: 'error'; code: string; message: string};
```

Important rules:

- Validate every update against `jigsawApp` before storage or broadcast.
- Persist a valid update and advance the authoritative snapshot before acknowledging it.
- Deduplicate by the CRDT update's HLC timestamp, not only by connection-local `batchId`.
- A reconnect sends its version vector. Return retained updates when coverage is complete; otherwise
  return the latest snapshot.
- The client keeps unsent updates in IndexedDB and retries them until acknowledged. Current mesh
  retained updates are memory-only, so this needs a durable outbox similar to
  `@umkehr/react-crdt-architecture-server`.
- Presence, cursor, and chat messages remain ephemeral. They can be broadcast without SQLite writes
  and disappear when no clients are connected.
- Snapshot compaction must not delete events still needed by a client unless the snapshot path can
  always replace them. A simple first release can retain all events with periodic snapshots, then
  add retention after measuring real puzzle histories.
- Store actor identity separately from authenticated user identity. One user can have multiple
  browser actors; authorization is based on the user, CRDT idempotency is based on the actor/HLC.

Server/client fanout is more efficient than retaining the full mesh for persisted games. In the
mesh, each update is forwarded to every open peer connection and membership causes peers to connect
to one another. With one game object, each client uploads once and the server fans out once to each
other client.

## Authentication

Do not use `@umkehr/crdt-server-with-auth` or Better Auth for this feature. The required surface is
small:

```text
POST /api/login                  username + password -> session cookie
POST /api/logout                 delete current session
GET  /api/session                current preset user or anonymous
GET  /api/persisted-games       owner session required
POST /api/persisted-games       owner session required
```

Recommended implementation:

- Configure a small allowlist of stable user IDs, normalized usernames, and credential verifiers
  through a Wrangler secret. Keep actual credentials out of the repository and ordinary vars.
- Generate server-assigned passwords with enough entropy that a fast keyed verifier is acceptable
  for this intentionally basic system. For example, store an HMAC-SHA-256 verifier over
  `normalizedUsername + NUL + password`, keyed by a separate Worker secret, and verify with Web
  Crypto. If users choose weak passwords, use a real password KDF instead.
- On successful login, generate at least 32 random bytes, set the raw token in a `Secure`,
  `HttpOnly`, `SameSite=Lax` cookie, and store only its SHA-256 hash in directory-object SQLite.
- Apply a short per-IP/per-username login rate limit even though the accounts are low value.
- Check `Origin` on login, logout, create, delete, and invite-management mutations.
- Give sessions a fixed expiration and let removing a user from the allowlist invalidate future
  session validation.
- Return the same login error for unknown usernames and incorrect passwords.

This avoids signup, email, recovery, profiles, account discovery, and framework migrations. Login
is an entitlement check for owner operations, not the persisted game's access-control system.

## Invitations and anonymous access

### Recommended server/client behavior

Do not preserve a fake `peer` query parameter for persisted games. Use a stable capability URL:

```text
https://jigsaws.example/?game={gameId}&invite={unguessableToken}
```

The invite token is stable until expiry/revocation, while the server endpoint is inherently stable.
Store only its hash in the game Durable Object. Anyone holding the raw token may connect, fetch the
game artifacts, and edit the puzzle. There is no redemption into an account and no player-membership
table.

On first open, save the capability with the local IndexedDB game record. The app may then replace
the address bar with a clean game URL to reduce accidental leakage; the **Copy invite** action can
reconstruct the URL from the locally stored capability. A new browser needs the full URL again.

The creator does not need to retain an invite token to open a listed game: the Worker validates the
owner session and forwards owner authority to the game object through an internal request. To copy
an invite, the creator asks the game object to mint a new random capability. Because only hashes are
stored, an old capability cannot be displayed again from the server; the browser can retain it, or
the creator can mint another. Multiple live capabilities make revocation granular.

The UI can call this **Copy stable invite** or simply retain **Copy invite**. The task's proposed
**Copy server invite** is useful terminology only for the server-as-PeerJS-peer design. In the
recommended design, every persisted invite already reaches the server, so a separate current-peer
invite is unnecessary.

Existing non-persisted invites remain `?game={gameId}&peer={peerId}` and keep their current behavior
(`examples/app-jigsaw-with-strangers/src/inviteUrl.ts`). The route parser should distinguish the two
forms explicitly and reject partial/mixed parameters.

## Client and UI changes

### Lobby

- Add a compact login action and signed-in account menu to the existing home header.
- Logged out: show current public games and local saved games exactly as today.
- Logged in: additionally fetch `GET /api/persisted-games` and show games created by that preset user
  even when nobody is online.
- Merge remote and local entries by `gameId`; a persisted remote row is authoritative for ownership,
  title, and server progress, while IndexedDB provides cached state, any anonymous invite capability,
  and offline readiness.
- Label rows by transport/state, for example `Persisted`, `Local`, `Public`, `Offline changes`, and
  `Completed`. Do not run `probePrivateGameActivities` for persisted rows.
- Logging out closes persisted-game sockets but must not delete the local replica.

### Creation

The simplified new-game modal already derives visibility and creates/saves the complete session
before routing to play (`JigsawStrangersNewGameModal.tsx:110-153`). Add a **Persist game** checkbox
that is:

- visible only for private visibility;
- enabled only while authenticated;
- off by default for a conservative rollout; and
- accompanied by login affordance when logged out.

When selected, creation becomes a staged operation:

1. Create and save the local session.
2. Upload artifacts to authorized R2 endpoints.
3. Create the owner-directory row and game Durable Object idempotently using `gameId` as the operation
   key.
4. Install the initial snapshot/manifest in the game object.
5. Enter the persisted WebSocket playing route.

Show recoverable progress if artifact upload succeeds but finalization fails. Retrying with the same
`gameId` must resume rather than create a second game.

The advanced creator needs the same persistence control or must carry the modal's selection into the
advanced route; otherwise the feature will behave differently depending on which creator is used.

### Playing and offline behavior

Introduce an explicit session mode such as:

```ts
type JigsawGamePersistence =
    | {kind: 'local-mesh'}
    | {kind: 'server'; access: 'owner-session' | 'invite-capability'};
```

Avoid deriving transport from today's `visibility`; both persisted and non-persisted games are
private. Render the same jigsaw board and social layer over a transport-neutral interface. Extract
the current PeerJS-specific status/invite UI from `JigsawStrangersGame` so it can show server sync
state for persisted games.

Offline editing should remain allowed after a persisted game has been opened once. The browser
persists local CRDT history plus an outbox, and reconnect merges remote state before flushing local
updates. A first-time open with no cached snapshot still requires the server.

## Suggested implementation sequence

### Phase 1: contracts and transport boundary

- Add `persistence.kind` to the saved session format with backward-compatible normalization to
  `local-mesh`.
- Extract a transport-neutral playing component from `JigsawStrangersPlaying.tsx`.
- Define and unit-test the persisted-game WebSocket protocol and jigsaw validators.
- Add a durable browser outbox keyed by game, actor, and HLC timestamp.

### Phase 2: Cloudflare backend

- Add a global directory Durable Object, a per-game Durable Object binding, and R2.
- Add the preset credential verifier and minimal session API.
- Add owner-directory and per-game invite migrations/APIs.
- Add the per-game Durable Object with WebSocket hibernation, event persistence, snapshot rebuild,
  and idempotent create.
- Keep this code separate from `@umkehr/peer-mesh-lobby`; share only small runtime-neutral utilities.

### Phase 3: product integration

- Add login/session state to the home screen.
- Add the persisted-private creation control and staged upload flow.
- Add owner game listing and anonymous capability invites.
- Add persisted-game joining/resuming routes and server sync status.
- Keep current public lobby and private PeerJS paths passing unchanged.

### Phase 4: lifecycle and operations

- Owner delete/archive and R2 cleanup.
- Invite minting, expiry, and revocation.
- Quotas per user, per game, and total artifact bytes.
- Snapshot compaction, metrics, alarms/reconciliation, and orphan cleanup.
- Schema migration strategy before changing `jigsawApp` in production.

## Test strategy

Unit and Worker tests should cover:

- login success/failure, removed preset users, rate limiting, logout, and expired sessions;
- owner listing isolation;
- invite hashing, anonymous use, expiry, revocation, and concurrent validation;
- owner-session and invite-capability HTTP/WebSocket access;
- create retries across each partial-failure point;
- valid/invalid updates, duplicate HLC timestamps, duplicate batches, and schema mismatch;
- reconnect by update coverage and reconnect by snapshot fallback;
- concurrent offline clients converging after reconnect;
- Durable Object restart/hibernation with no reliance on in-memory snapshot state;
- artifact size, fingerprint, content type, authorization, and orphan cleanup;
- completion metadata propagation from the game object to the owner directory;
- backward-compatible loading of current IndexedDB records; and
- unchanged PeerJS private/public behavior.

End-to-end tests should use at least two browser contexts and cover:

1. A logged-in owner creates a persisted private puzzle, closes every browser, then resumes it.
2. A logged-out browser opens the stable invite while the owner is offline.
3. Both edit offline, reconnect in opposite orders, and converge.
4. The anonymous browser resumes from its locally retained capability without logging in.
5. A revoked capability cannot fetch artifacts or upgrade the socket.
6. Existing non-persisted invites still require a live peer and use the old route.

Use `cloudflare:test`/Miniflare for object-level tests, but also deploy a staging Worker to verify
real WebSocket hibernation, R2, cookies, and Cloudflare limits.

## Risks

- **Two architectures:** persisted and non-persisted games will have different transports. Keep the
  editor behind `SyncedTransport` and make routing/session mode explicit to contain this complexity.
- **Cross-resource atomicity:** the directory object, game object, and R2 cannot share a transaction.
  Every lifecycle operation needs idempotency, visible intermediate states, and repair jobs.
- **Large snapshots/artifacts:** Durable Object SQLite rows are capped at 2 MB. Measure real 500-piece
  snapshots early and support chunking/R2 fallback before launch.
- **CPU during materialization:** large snapshot rebuilds must fit the per-invocation CPU budget.
  Apply updates incrementally and benchmark worst-case reconnect/rebuild.
- **Schema evolution:** persisted games can outlive a deployment. Store app/schema identity and
  reject or migrate incompatible games intentionally.
- **Credential operations:** even basic preset accounts need secrets kept out of source, session
  expiration/revocation, and brute-force protection. There is intentionally no recovery workflow.
- **Capability leakage:** anyone with a join URL can read artifacts and edit the game. Tokens need
  enough entropy, should not appear in logs, and must be individually revocable.
- **Local/server divergence:** never mark an outbox update delivered until the server acknowledges a
  durable, validated write.
- **Privacy:** custom images become server-stored content. Define retention/deletion and ensure R2
  reads always pass authorization rather than exposing a public bucket URL.

## Confirmed decisions

- Authentication is intentionally basic and uses preset username/password accounts. Better Auth is
  out of scope.
- Login is required only to create persisted games and list games owned by that preset user.
- Persisted-game join URLs work anonymously. Possession of the capability URL authorizes game sync
  and artifact access.
- Anonymous invitees are not registered as members and do not gain account-scoped game listing.

## Open Questions

1. **How are preset credentials provisioned and rotated?**
   - Recommended default: a versioned Wrangler secret containing stable user IDs, normalized
     usernames, and keyed credential verifiers; deploy a new secret to add/remove/rotate users.
     Generate high-entropy initial passwords rather than accepting weak user-selected passwords.

2. **How long should owner sessions last?**
   - Recommended default: 30 days with logout and server-side expiration. Because login gates only
     create/list operations, long sessions are reasonable.

3. **Are all preset accounts allowed to create persisted games?**
   - Recommended default: yes, with per-owner quotas in the directory object.

4. **Are persisted games private-only?**
   - Recommended default: yes, matching the task. Persisted public games would need discovery,
     moderation, retention, and capacity rules beyond the current short public join window.

5. **Should custom images be allowed for persisted games?**
   - Recommended default: yes if server storage is part of the feature, but only after R2,
     authorization, byte quotas, deletion, and content-policy decisions exist. Otherwise launch with
     catalog/stock images only.

   - no custom images for persisted games

6. **What are invite lifetime and revocation semantics?**
   - Recommended default: no automatic expiry, unlimited uses, and owner-controlled per-token
     revocation. This matches "invite anyone" while still allowing a leaked URL to be retired.

7. **Can anonymous players re-share the invite?**
   - They necessarily can if the browser retains the bearer token. Recommended default: allow
     re-sharing the same URL, but only the owner can mint or revoke capabilities through the API.

    - definitely yes. unlimited uses, no expiry on the invite link

8. **Should an anonymous capability survive URL cleanup?**
   - Recommended default: save it in IndexedDB before removing it from the address bar. Clearing
     site data then requires opening the full invite URL again.

9. **What is the player cap for a persisted game?**
    - The current public kind defaults to ten players, but private meshes have no equivalent durable
      rule. Since there are no member accounts, enforce only a simultaneous connection cap in the
      game object. Recommended default: ten.

    - no player cap

10. **Can owners delete games, and what is retention after completion/inactivity?**
    - Define immediate logical deletion, delayed physical deletion, recovery window, and R2 cleanup.

    - owners can delete games
    - people can join after completion until the game is deleted

11. **Is offline editing required for persisted games, or only asynchronous online sessions?**
    - The product motivation suggests offline-tolerant reconnect is appropriate, but it adds a
      durable outbox and conflict test matrix. Recommended default: support it because the existing
      CRDT/browser persistence already provides most of the model.

    - definitely this is a crdt world

12. **Should existing local games be promotable to persisted games?**
    - Recommended default: not in the first release. New-game-only persistence avoids deciding which
      peer snapshot is authoritative during promotion. Add promotion later as an explicit upload.

    - no

13. **Should the stable invite retain the old `peer` URL shape?**
    - Recommended default: no. Use a distinct `invite` capability route and leave `peer` exclusively
      for live PeerJS invites.

    - no

14. **Should the owner directory be a new global Durable Object or part of the existing lobby object?**
    - Recommended default: a new object/class. The data volume is tiny either way, but keeping public
      discovery separate from owner auth/listing preserves the lobby package's current boundary.

    - separate

15. **What quota defines the exclusive feature?**
    - Decide persisted games per owner, total bytes, custom image bytes, event count, inactive age,
      and whether completed games count against the quota.

    - no custom images
    - 10 games per owner (deletion frees up a slot)
    - no event count cap

16. **Is completion terminal?**
    - Decide whether completed puzzles stay editable, become read-only, or can be reopened. This
      affects event retention and directory status.

    - no distinction for completed puzzles. the owner can delete a game at any time

17. **Does chat need durable history?**
    - Recommended default: no. Keep chat/presence/cursors ephemeral; only puzzle CRDT state is
      persisted unless product explicitly requires asynchronous messages.

    - no

## Decision summary

The least risky path under Cloudflare is not an always-on PeerJS server peer. It is a separate,
authenticated server transport for the games that explicitly pay the persistence cost. Durable
Objects provide per-game serialization, WebSocket coordination, basic owner sessions, and
owner-scoped listing. Anonymous join URLs provide game access, R2 handles artifacts too large for
Durable Object rows, and the existing CRDT and IndexedDB work remains reusable on the client.
