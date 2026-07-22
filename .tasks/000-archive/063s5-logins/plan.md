# Persisted Jigsaw Games and Basic Login Plan

## Goal

Add an optional persisted mode for private jigsaw games. Persisted games remain available while all browser peers are offline and can be resumed asynchronously over days or longer.

Authentication is deliberately small in scope:

- A fixed set of preset owner accounts can log in.
- Login is required only to create, list, manage, or delete persisted games.
- Anyone with an invite URL can join a persisted game without logging in.
- Invite URLs may be shared freely, have unlimited uses, and do not expire.
- Owners may revoke an invite and mint a replacement.
- Nothing in this feature requires Better Auth, D1, email, registration, password reset, or per-player accounts.

The existing public lobby and ordinary PeerJS public/private games must continue to work unchanged.

## Confirmed Product Decisions

- Persisted games are private-only.
- A game is either an ordinary PeerJS game or a persisted server-backed game. It does not change transport after creation.
- Existing local games cannot be promoted to persisted games.
- Existing PeerJS invite URLs do not become persisted-game URLs.
- The persisted-game owner directory is a separate section from locally saved games.
- Persisted games may use stock or catalog images. Custom images are not allowed.
- Each owner may have at most 10 non-deleted persisted games. Deleting a game frees a slot.
- There is no player cap.
- There is no event-count cap exposed to users. Internal snapshotting and event compaction are allowed.
- Completion has no server-side lifecycle meaning. A completed game remains joinable and editable until its owner deletes it.
- Offline editing is supported. The CRDT reconciles concurrent edits when clients reconnect.
- Chat, presence, cursors, and similar transient signals are not persisted.
- A join capability is cached locally after first use so reload and offline operation do not depend on keeping the token in the address bar.

## Target Architecture

### Deployment Composition

Keep `@umkehr/peer-mesh-lobby` focused on its existing public lobby responsibility. Do not add account, game-document, artifact, or jigsaw-specific state to that package.

Extend `examples/peer-mesh-lobby` as the Cloudflare deployment composition. Its Worker entry point will:

- Delegate existing lobby routes to `PeerMeshLobbyDurableObject` exactly as it does today.
- Route authentication and owner-directory requests to one global `PersistedGameDirectoryDurableObject`.
- Route persisted-game sync, invite, and artifact requests to a `PersistedJigsawGameDurableObject` named by game ID.
- Bind an R2 bucket for immutable game artifacts.
- Re-export all Durable Object classes required by Wrangler migrations.

This preserves the reusable lobby package boundary while allowing one Cloudflare Worker deployment and one public API origin.

### Cloudflare Objects

Use three kinds of server-side state:

1. `PeerMeshLobbyDurableObject`, unchanged, for public PeerJS game discovery.
2. One global `PersistedGameDirectoryDurableObject` for preset-account verification, sessions, owner game listings, quota reservations, and deletion coordination.
3. One `PersistedJigsawGameDurableObject` per persisted game for the CRDT document, updates, snapshots, invite hashes, artifact manifest, and active WebSockets.

Store immutable artifact bytes in R2. Keep authorization and the artifact manifest in the game Durable Object; do not expose public R2 URLs.

### Browser Transports

Preserve the two current paths and add a third:

- Public ordinary game: current public lobby plus PeerJS mesh.
- Private ordinary game: current PeerJS invite/mesh path.
- Persisted private game: WebSocket connection to its game Durable Object, with that object acting as the always-available authoritative CRDT participant.

The persisted path is server/client rather than emulating PeerJS inside the Durable Object. It can reuse the existing CRDT update, version-vector, snapshot, artifact, and reconciliation concepts without depending on browser-only PeerJS APIs.

## Phase 1: Shared Data and Protocol Boundaries

### 1.1 Extract a server-safe jigsaw sync definition

Create a data-only export from `packages/react-jigsaw-app` that can be imported by both the React application and a Cloudflare Worker without loading React, DOM APIs, `File`, image processing, or render components.

The export should contain only the persisted sync contract:

- Application/document type identifier.
- Schema version or schema fingerprint.
- CRDT schema and tag key.
- Serializable document and update validators.
- Artifact metadata validators needed by the server.
- Limits that are intrinsic to the jigsaw document format.

Refactor the current `jigsawApp` construction to compose this data-only definition with its existing browser document initialization and React renderers. Add a package subpath export so the Worker bundle can import the definition directly.

Add a bundle-boundary test that imports this subpath in a Worker-like environment and proves it does not pull in React or browser globals.

### 1.2 Add a transport-neutral persisted CRDT protocol package

Add a small package, tentatively `@umkehr/persisted-crdt-game`, shared by the browser and Worker. It should have no React, PeerJS, Cloudflare, or Node runtime dependency.

Define and validate versioned messages for:

- Client hello: game ID, actor ID, schema identity, and known version vector.
- Server snapshot: snapshot generation, document chunks or assembled document, and through-vector.
- Update batches: bounded CRDT updates and their HLC/update IDs.
- Acknowledgements: update IDs durably accepted by the server.
- Resync requests and incompatible-schema errors.
- Artifact manifest and missing-artifact requests.
- Ephemeral presence, cursor, and chat envelopes.
- Terminal errors such as deleted game, revoked invite, invalid update, and unauthorized connection.

Reuse existing CRDT serialization, version-vector, validation, and merge helpers where their APIs are runtime-neutral. Extract shared helpers instead of duplicating protocol semantics from `usePeerJsMeshSync`.

Protocol requirements:

- Every wire message has an explicit protocol version and bounded encoded size.
- CRDT updates are idempotent by document/update identity.
- Unknown message types and malformed data close or reject the connection cleanly.
- Persistent CRDT updates and ephemeral signals are distinct message types.
- Snapshot fallback is always available when a client is behind compacted events.

### 1.3 Represent persistence explicitly in app models

Extend the app's game/session types so persistence and transport are explicit and are not inferred from `visibility`.

Represent at least:

- `transport: "peer-mesh" | "persisted"`.
- Persisted game ID and server origin/reference.
- Owner-facing metadata returned by the directory.
- Anonymous invite capability stored separately from synchronized game metadata.
- Creation state needed to resume an interrupted create/finalize flow.

Update serialization validators and tests before adding UI behavior. Existing serialized ordinary games must continue to load as `peer-mesh` through a backward-compatible default.

## Phase 2: Cloudflare Worker Composition and Basic Auth

### 2.1 Route the combined Worker

Replace the pass-through Worker entry in `examples/peer-mesh-lobby/src/index.worker.ts` with an explicit router while preserving current lobby routes and response shapes.

Use a distinct persisted namespace, for example:

```text
POST   /api/auth/login
POST   /api/auth/logout
GET    /api/auth/session
GET    /api/persisted-games
POST   /api/persisted-games
GET    /api/persisted-games/:gameId
DELETE /api/persisted-games/:gameId
POST   /api/persisted-games/:gameId/finalize
POST   /api/persisted-games/:gameId/invites
GET    /api/persisted-games/:gameId/invites
DELETE /api/persisted-games/:gameId/invites/:inviteId
GET    /api/persisted-games/:gameId/sync
PUT    /api/persisted-games/:gameId/artifacts/:artifactId
GET    /api/persisted-games/:gameId/artifacts/:artifactId
```

The exact route spellings may change during implementation, but owner-only and capability-authorized routes must remain visibly separate.

Add Wrangler bindings for the directory Durable Object, game Durable Objects, and R2 bucket. Add append-only migrations for both new Durable Object classes. Preserve the existing lobby binding and migration history.

### 2.2 Provision preset credentials

Store the account configuration in a versioned Wrangler secret, not in source control or D1. Give every account a stable opaque user ID independent of its display username.

Use a documented JSON schema such as:

```json
{
  "version": 1,
  "users": [
    {
      "id": "stable-user-id",
      "username": "normalized-login-name",
      "passwordVerifier": "derived-verifier"
    }
  ]
}
```

Generate high-entropy preset passwords and store only a slow password verifier or keyed verifier in the secret. Use the Web Crypto APIs supported by Workers and constant-time comparison. Do not add registration, email, recovery, roles, OAuth, or account-management screens.

Document the operational commands for generating verifiers, setting the secret, rotating a password, and removing an account. Credential rotation must not change the stable user ID or orphan that owner's directory rows.

### 2.3 Implement sessions in the directory Durable Object

On successful login, issue a random opaque session token. Store only its hash in the directory Durable Object SQLite storage with:

- Stable user ID.
- Creation time.
- Expiration time.
- Optional last-used time for operational visibility.

Set the browser cookie with `HttpOnly`, `Secure` in deployed environments, `SameSite=Lax`, a narrow path suitable for the combined API, and a 30-day lifetime. Logout deletes the session row and clears the cookie.

All owner APIs must derive the owner ID from the validated session. They must never accept an owner ID supplied by the client.

Add bounded login rate limiting in the directory object by normalized username plus a coarse client key. Return the same failure response for unknown usernames and wrong passwords. Prune expired sessions and old rate-limit buckets opportunistically and with an alarm if needed.

### 2.4 Implement owner directory and quota reservations

Create directory records with explicit lifecycle states:

```text
creating -> ready -> deleting
```

Store game ID, owner ID, title/listing metadata, timestamps, schema identity, and state. Do not store invite tokens or the CRDT document here.

Creating a game must transactionally count the owner's `creating` and `ready` rows and reject the eleventh game. Count in-progress creations so concurrent requests cannot bypass the quota. Generate the game ID server-side and make creation idempotent with a client request ID.

Only return an owner's own directory rows from the listing API. Anonymous capability holders cannot enumerate games.

Use alarms to expire abandoned `creating` reservations and retry incomplete deletion coordination.

## Phase 3: Persisted Game Durable Object

### 3.1 Define durable storage

Use Durable Object SQLite tables for:

- Singleton game metadata and schema identity.
- Ordered CRDT events with unique update/HLC identity.
- Snapshot generations and bounded snapshot chunks.
- Invite records containing invite ID, token hash, creation time, and revocation state.
- Artifact manifest records containing immutable object key, kind, hash, byte size, and content type.
- Idempotency records needed by create/finalize/delete operations.

Do not store raw invite tokens. Do not persist presence, cursor, chat, socket lists, or completion state.

Snapshot documents may exceed the per-row SQLite limit, so split their serialized representation into bounded chunks from the initial implementation. Install a new snapshot generation atomically, then compact events covered by its through-vector. Compaction is an implementation detail and must never prevent an old client from recovering through the current snapshot.

### 3.2 Implement staged game creation

Creation spans the directory object, game object, and R2, so make it resumable rather than pretending it is one transaction:

1. Authenticated create request reserves an owner slot and returns a server-generated game ID plus a short-lived creation capability.
2. The game Durable Object initializes immutable metadata and records the allowed image source as `stock` or `catalog`.
3. The client uploads the bounded initial artifact set through authenticated Worker routes.
4. The client sends the initial CRDT snapshot and manifest to `finalize`.
5. The game object validates and durably installs the snapshot and manifest.
6. The directory transitions the row to `ready` and the owner can mint the first invite.

Every step must be idempotent under retries. A failed browser session can resume a `creating` game, and stale reservations are eventually cleaned up.

Reject custom-image metadata on both the client and server. Server creation accepts only the shared stock image identity or a catalog image ID recognized by the shared catalog metadata, plus bounded artifact kinds and sizes. This is a product restriction rather than a claim that arbitrary client-supplied pixels can be cryptographically identified as catalog content.

### 3.3 Implement invite capabilities

Generate invite tokens with cryptographically secure random bytes. Return the raw token only when it is minted; persist only a hash.

Invite properties:

- Unlimited successful uses.
- No expiration time.
- May be re-shared by any recipient.
- Grants join/sync/artifact access to exactly one game.
- Does not grant directory listing, deletion, invite management, or owner privileges.
- Can be revoked by the owner.

Support multiple invite records per game so an owner can mint a replacement before revoking an old URL. The owner-facing invite list shows IDs and creation/revocation metadata, never token plaintext.

Use a distinct URL shape such as:

```text
/?game=<game-id>&invite=<raw-capability>
```

Do not overload the existing `peer` query parameter. Scrub the invite parameter from browser history after it has been validated and stored locally, while keeping an explicit copy-invite action available to the recipient.

### 3.4 Implement authenticated WebSocket sync

Authorize a WebSocket upgrade with either:

- The owner's valid session cookie for that game, or
- A valid, non-revoked invite capability for that game.

Use the Durable Objects WebSocket hibernation APIs. Store only the minimum attachment metadata needed to restore a socket, such as actor ID and access/invite ID. Revalidate revocation when appropriate and disconnect sockets tied to an invite when it is revoked.

For each persistent update:

1. Decode and enforce message/update size limits.
2. Validate document ID, schema identity, and CRDT update structure.
3. Apply it to the authoritative materialized state or replay model.
4. Insert the event idempotently in SQLite.
5. Acknowledge only after the storage transaction succeeds.
6. Broadcast it to other connected clients.

There is no player cap, but retain protocol size limits, per-connection backpressure, bounded message rates, and idle cleanup to protect the object. A temporary overload response is acceptable; a product-level maximum number of players is not.

Forward ephemeral chat/presence/cursor messages only to current sockets. Do not write them to SQLite or include them in snapshots.

### 3.5 Snapshot and compact without a user event quota

Checkpoint after a measured event-count or byte threshold, and also before event replay becomes expensive. The initial threshold should be selected from profiling rather than treated as a public limit.

Snapshot flow:

1. Materialize the current validated CRDT document.
2. Serialize and chunk it below SQLite row and protocol-frame limits.
3. Write a new snapshot generation and its through-vector atomically.
4. Mark that generation current.
5. Delete only events fully covered by the installed snapshot.

An interrupted checkpoint must leave the previous current generation readable. Add cleanup for orphaned generations.

### 3.6 Store and authorize artifacts

Write immutable artifact objects under game-scoped R2 keys. Validate kind, content type, declared hash, actual hash, and byte size before adding them to the manifest. Never accept an arbitrary R2 key from the browser.

Artifact downloads go through the Worker and require either an owner session for that game or a valid invite. Support conditional/cache headers keyed by immutable content hash, but do not make the bucket public.

The game snapshot references artifact IDs/hashes, not external URLs. A joining client receives the manifest, compares it with local storage, and downloads only missing artifacts.

### 3.7 Implement owner deletion

Deletion must immediately remove the game from the owner's quota and eventually remove all storage:

1. Directory verifies ownership and moves the row to `deleting`; `deleting` rows do not count toward the 10-game quota.
2. The game object marks itself deleted, rejects new joins, closes active sockets, and makes all invites unusable.
3. Delete R2 objects from the durable manifest.
4. Delete game object SQLite state after external cleanup is confirmed.
5. Remove or tombstone the directory row so retries remain idempotent.

Use alarms/retries for partial R2 or object cleanup. A deleted game URL must consistently return a terminal deleted/not-found result even while physical cleanup is still retrying.

## Phase 4: Browser Persistence and Offline Sync

### 4.1 Extend IndexedDB deliberately

Bump the private-game IndexedDB schema and add stores/indexes for:

- Persisted game metadata and last materialized snapshot.
- Invite capability keyed by game ID and service origin.
- Stable local actor identity.
- Durable outbound CRDT updates awaiting server acknowledgement.
- Cached artifact manifest/artifact presence.
- Interrupted creation state.

Migrate existing local ordinary games without changing their behavior. Keep raw invite capabilities out of synchronized session metadata and UI logs.

Persist a local CRDT edit and its outbound update in one IndexedDB transaction before considering the edit queued. Remove an outbox row only after the server acknowledges durable receipt.

### 4.2 Add a persisted WebSocket sync client

Create a transport-specific hook/controller alongside `usePeerJsMeshSync`, backed by the shared persisted protocol.

It must:

- Connect with an owner session or cached invite.
- Reconnect with bounded exponential backoff and jitter.
- Exchange version vectors and request the smallest valid delta.
- Accept a full snapshot when server history has been compacted.
- Merge the server state with locally saved offline state through CRDT reconciliation.
- Replay the durable outbox idempotently after reconciliation.
- Download only missing artifacts.
- Expose connection, reconnecting, unauthorized, revoked, deleted, incompatible, and offline states to the UI.
- Continue allowing local moves while offline after the game has been loaded once.

The normal move path should remain one durable CRDT update per completed drag/drop, not one update per pointer movement.

### 4.3 Separate the board UI from the PeerJS transport

Refactor the current playing component so the jigsaw board and shared game controls consume a transport-neutral synchronization interface. Keep transport-specific controls separate:

- Peer ID and peer invite controls for ordinary private games.
- Persistent invite and server connection controls for persisted games.

Do not force the persisted client through a fake `PeerJsMeshSync` implementation. The common interface should reflect the state the board actually needs: editor/document, artifacts, connection state, peers/presence, and ephemeral send methods.

### 4.4 Parse and retain persisted invites

Add a separate parser for persisted capability URLs. On first load:

1. Parse and validate game ID and invite shape locally.
2. Store the capability in IndexedDB before replacing the URL.
3. Remove the token from the visible URL/history.
4. Attempt the authorized game load.
5. If the server rejects it, clear the cached capability and show the specific revoked/deleted/invalid state.

Provide copy-invite using the cached capability. Do not send it to analytics, logs, error reporting, lobby listings, or other peers as application metadata.

## Phase 5: Product UI and Workflows

### 5.1 Add minimal login UI

Add a compact login form in the lobby/home view with username, password, submit, failure, loading, and logout states. The password is submitted only to the configured service origin over HTTPS.

On application startup, call the session endpoint to restore logged-in owner state from the cookie. Do not persist the password or mirror the session token into JavaScript storage.

### 5.2 Add a separate persisted-game directory

When logged in, show an owner-only persisted games section separate from:

- Public lobby games.
- Locally saved ordinary private games.

The directory should show title, image/puzzle summary, updated time, creation/error state, and actions to open, copy/mint invite, manage invites, and delete. Merge local cached state with the server row by game ID for connection/offline status, but keep the server listing authoritative for ownership and deletion.

Do not run the existing private PeerJS activity probe for persisted rows.

### 5.3 Add persisted creation to both creation flows

Add a `Persist game` control to the standard new-game modal and the advanced board creator handoff.

Behavior:

- Available only for private visibility.
- Requires a logged-in owner.
- Disabled or cleared when custom image is selected, with a concise validation message.
- Shows remaining owner slots from the directory response.
- Uses the staged creation flow and can resume a failed upload/finalize.
- Creates a persisted transport game from the outset.
- Does not offer conversion of an existing local game.

The server remains authoritative for all restrictions even if a client bypasses UI validation.

### 5.4 Add invite and deletion management

For owners:

- Mint a server invite and copy the resulting URL.
- See invite creation and revocation status.
- Revoke an invite with confirmation.
- Delete a game with destructive confirmation and clear local cached game/capability/outbox data after the server accepts deletion.

For anonymous invitees:

- Join directly from the URL without seeing a login gate.
- Re-copy the same unlimited-use invite URL from the game UI.
- See a clear terminal state if the invite is revoked or game deleted.

Do not add owner transfer, membership lists, per-invite use counts, invite expiry controls, or completion/archive controls.

## Phase 6: Limits, Operations, and Free-Tier Discipline

### 6.1 Make limits explicit and centralized

Define shared constants for:

- 10 games per owner.
- Session lifetime.
- Login throttling windows.
- Protocol message and update byte limits.
- Initial snapshot/chunk limits.
- Artifact kinds and per-artifact/total-game byte limits.
- WebSocket backpressure thresholds.
- Snapshot checkpoint thresholds.

Do not add a player count or total CRDT event count limit. Keep implementation-protection limits distinguishable from product quotas in errors and documentation.

### 6.2 Add observability without leaking capabilities

Emit structured metrics/logs for:

- Login success/failure category without username/password values.
- Session creation/expiry counts.
- Owner game count and quota rejection.
- Game create/finalize/delete outcomes.
- Active and hibernated socket counts.
- Persistent updates accepted, deduplicated, and rejected.
- Snapshot duration, size, event compaction, and failures.
- R2 bytes/requests by operation type.
- Durable Object requests, storage rows/bytes, and alarm retries.

Redact cookies, invite query parameters, raw invite tokens, artifact bytes, and complete CRDT payloads from logs.

### 6.3 Document Cloudflare setup and recovery

Update deployment documentation with:

- Required Wrangler secrets and bindings.
- R2 bucket creation.
- Durable Object migrations.
- Local Wrangler development commands.
- Preset account generation/rotation.
- Quota and cost assumptions.
- How to inspect and retry stuck `creating`/`deleting` operations.
- What happens when an account is removed while its games still exist.
- Backup/export expectations, if any, for this initially non-sensitive service.

Keep the local Bun lobby server available for existing lobby-only tests. Use Wrangler for full persisted-game development because Durable Object SQLite, hibernating WebSockets, alarms, and R2 behavior are part of the feature.

## Phase 7: Verification and Rollout

### 7.1 Unit and protocol tests

Cover:

- Every protocol parser, version mismatch, and size boundary.
- CRDT update idempotency and ordering independence.
- Snapshot chunk assembly and interrupted generation cleanup.
- Event compaction followed by old-client snapshot recovery.
- Serializable jigsaw document/update validation in the Worker runtime.
- Existing serialized local games migrating to ordinary PeerJS transport.
- Invite URL parsing and token redaction.

### 7.2 Directory and auth tests

Cover:

- Correct and incorrect preset credentials with indistinguishable failure responses.
- Login throttling and cleanup.
- Session issue, restore, expiry, logout, and credential rotation behavior.
- Cookie attributes in development and production modes.
- Owner isolation for listing and management.
- Ten-game quota under concurrent creates.
- Abandoned creation cleanup.
- Deletion immediately freeing a slot.
- Anonymous denial for all directory and owner-management APIs.

### 7.3 Game Durable Object tests

Cover:

- Idempotent staged creation and finalize.
- Server rejection of public persisted games and custom-image creation.
- Owner-session and invite authorization.
- Unlimited repeated invite use with no expiry.
- Multiple simultaneous invites and revocation.
- Revocation closing or invalidating associated sockets.
- Many concurrent sockets without a hard player-count rejection.
- Storage transaction succeeding before acknowledgement.
- Duplicate update replay after lost acknowledgement.
- Object eviction/restart followed by correct replay.
- Concurrent offline edits converging after reconnect.
- Ephemeral messages never appearing after reconnect.
- Completed board remaining joinable/editable.
- Delete denying joins immediately and eventually removing R2/SQLite state.

### 7.4 Browser integration and end-to-end tests

Run the current public/private PeerJS suites unchanged, then add Wrangler-backed scenarios:

1. Log in, create a persisted stock-image game, mint an invite, and join anonymously in a second browser context.
2. Log in, create a persisted catalog-image game, and verify artifact recovery in a clean browser context.
3. Attempt persisted creation with a custom image and verify client and server rejection.
4. Make edits with all other peers offline, close the owner browser, reopen from the directory, and verify state.
5. Take two clients offline, make concurrent edits, reconnect in both orders, and verify the same final materialized document.
6. Reload an anonymous game after the invite has been removed from the address bar and verify cached access.
7. Re-share the same invite repeatedly and verify all recipients can join.
8. Revoke one invite, verify its clients lose access, and verify a replacement invite works.
9. Delete a completed game, verify quota recovery, terminal invite behavior, and cleanup retries.
10. Create ten games, reject the eleventh, delete one, and create another.

Include desktop and mobile Playwright coverage for login, directory, creation, invitation, offline/reconnecting, revoked, and deleted states. Check that controls do not overlap at supported viewport sizes.

### 7.5 Performance and free-tier validation

Profile representative small, medium, and 500-piece games using the actual Worker protocol and Miniflare/Wrangler storage path. Measure:

- Serialized snapshot and chunk sizes.
- Typical completed-drag update size.
- SQLite writes per accepted move.
- CPU time to validate, apply, materialize, and checkpoint.
- Cold-start replay time before and after compaction.
- R2 storage and request count per game creation/join.
- WebSocket messages per move for representative concurrency.

Use those measurements with the current published Cloudflare free-tier limits before deployment. The architecture is intended to fit the free tier at low usage, but rollout should be guarded by usage telemetry because Durable Object request/storage and R2 operation quotas are workload-dependent.

### 7.6 Rollout order

Deploy in this order:

1. Worker bindings, new object classes, migrations, and inactive endpoints.
2. Preset credential secret and an internal owner account.
3. Persisted creation/listing behind a build-time or server feature flag.
4. Internal stock/catalog game soak test, including eviction, offline replay, and deletion.
5. Anonymous invite access and revocation testing.
6. Enable the UI for preset owners.
7. Monitor object requests, storage growth, R2 operations, checkpoint latency, and errors before adding more preset accounts.

The feature flag must affect only persisted UI and routes; disabling it must not disturb the current public lobby or ordinary PeerJS games.

## Implementation Completion Criteria

The feature is complete when:

- Preset users can log in with the basic cookie-session flow and no Better Auth/D1 dependency.
- Logged-in owners can list only their persisted games and create at most 10.
- Persisted creation supports stock/catalog images and rejects custom images.
- Anonymous users can join from unlimited-use, non-expiring invite URLs without logging in.
- Invitees can re-share the URL, owners can revoke it, and replacement invites work.
- A persisted game survives all browsers disconnecting and Durable Object eviction.
- Offline concurrent CRDT edits converge after reconnect without losing acknowledged or queued moves.
- Artifacts are recovered through authorized R2-backed routes.
- Owners can delete games at any time, including after completion, and deletion frees quota immediately.
- Chat/presence/cursors are absent after reconnect because they were never persisted.
- Existing public lobby, ordinary private PeerJS invitations, and local saved-game behavior pass their regression suites.
- Measured resource use is documented and acceptable against the then-current Cloudflare free-tier limits.

