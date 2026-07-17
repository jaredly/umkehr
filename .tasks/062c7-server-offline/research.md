# Research: Server CRDT Architecture README

## Scope

The requested README is for `packages/react-crdt-architecture-server`, but the complete
architecture spans two packages:

- `packages/react-crdt-architecture-server` is the reusable browser/React side. It owns the app
  shell, IndexedDB replica and user persistence, WebSocket protocol client, offline queue,
  branches and merge previews, stale-change review, schema migration, and presence integration.
- `examples/react-crdt-server` is the reference Bun server. It owns the HTTP and WebSocket
  endpoints, SQLite document/event/user persistence, presence fanout, migration locks, and
  server-side protocol validation.

The published architecture package does not itself contain or start a server. Its default URLs
point at the reference server on
`http://localhost:8787` unless `VITE_UMKEHR_SERVER_HTTP_URL` is configured.

## Summary

This is a server-backed, offline-capable CRDT architecture. Every browser keeps a materialized
local replica in IndexedDB and applies edits immediately. It also records each local CRDT update
as an unrecorded branch event. When connected, the client uploads those events over WebSocket;
the server assigns monotonically increasing event indexes within each branch, persists the event
log in SQLite, acknowledges the writer, and broadcasts the event to other clients subscribed to
that document branch.

The server is authoritative for the shared event log, branch metadata, document schema, and
online presence. It is not the only place state exists: the browser replica is durable and remains
editable while the server is unavailable. This makes the mode offline-capable, but not fully
local-first in the peer-to-peer/decentralized sense used by
`packages/react-crdt-architecture-local-first`.

The CRDT handles concurrent update convergence. The surrounding architecture adds concerns that
the CRDT alone does not solve: event delivery and acknowledgement, durable document discovery,
branch history and merges, old offline-work review, users/sessions/presence, schema migration, and
artifact transport.

## Components And Data Flow

### Browser bootstrap

`ServerApp` does the following before mounting the editor:

1. Resolves the document id from the URL and computes the app schema fingerprint.
2. Creates or reuses a `session` query parameter.
3. Loads the remembered user from the `identity` IndexedDB store. If none exists, it fetches the
   server's known-user list and shows the nickname login UI.
4. Loads the document's browser replica from the `replicas` IndexedDB store, or creates/imports a
   suitable initial replica.
5. Mounts `useServerSync`, which supplies a `SyncedTransport` to the CRDT React runtime.

The client replica contains all known branch events and materialized branch histories, the last
seen server event index, local unacknowledged events, the active branch, schema metadata,
artifacts, and any persisted stale-merge review state. It is a cache plus an offline outbox, not
just a snapshot of the latest JSON value.

### Connected sync

On WebSocket open, the client sends:

- `hello`, identifying actor, user, document, app, and schema;
- `presenceHello`, supplying nickname, deterministic user color, and active branch.

For a known compatible document, the server responds with branch metadata. The client subscribes
to its active branch with its `lastSeenEventIndex`; the server returns subsequent events. Local
updates are persisted in the browser first, then flushed as `clientUpdate` messages. An `ack`
marks a matching local event as `recorded` and replaces its temporary local index with the server
event index. Remote events are deduplicated and applied to the active CRDT transport; inactive
branches are rematerialized for later use.

The event identity used for update idempotency is the HLC timestamp. The server returns an existing
event when the same document/branch/timestamp is uploaded again. Merge events similarly carry a
client-generated `mergeId` and refer to a source branch through a fixed event index.

### Offline and reconnect behavior

Going offline closes the socket but does not disable editing. `transport.publish` continues to:

- advance the session's hybrid logical clock;
- append updates to the active branch with `recorded: false`;
- apply them through the normal local CRDT flow;
- persist the replica to IndexedDB.

Offline branch creation and branch merges are also represented locally and flushed later. Presence
and other ephemeral messages are intentionally not queued; they disappear when disconnected.

On reconnect, the client first learns server branch metadata and downloads events after its last
seen index, then flushes unrecorded local work. CRDT updates can converge even when remote and local
edits overlap. The architecture additionally offers an old-pending-changes policy:

- `auto-merge` (the default) uploads pending events normally.
- `manual-review` blocks a branch only when it has pending work older than the configured threshold
  (five minutes by default) and the corresponding server branch has advanced. It builds a four-way
  review model (base, local, server, and result) and lets the user merge, fork the local work, or
  discard it.

Normal CRDT concurrency merges automatically. Manual review is a separate policy for sufficiently
old unsent work when the server branch has also changed.

### Server storage and authority

The reference server uses Bun's SQLite driver. It stores:

- document schema and artifact metadata;
- document-list metadata;
- branches and append-only branch events;
- lightweight user records;
- archived pre-migration event logs;
- temporary per-document migration locks.

Events are ordered by a branch-local integer index assigned transactionally by the server. Clients
materialize a branch from its own events, its fork point, and explicit merge events. Therefore the
server persists history and branch relationships, rather than only a current-state snapshot.

The server is also the live routing point. Update broadcasts go only to clients on the same
document and active branch. Branch metadata is broadcast document-wide. Presence selections and
ephemeral events are scoped to the same document and branch.

### Schema migration

The protocol compares both schema version and fingerprint hash. When a newer client opens an old
server document, one session may acquire a server migration lock. The server sends the complete
branch/event dump to that client; the client runs registered migrations, remaps event indexes and
merge references, then uploads the replacement log. Other writers wait for the migration or are
told that their client must upgrade. The old server log is archived before replacement.

Migration coordination is centralized: document writes are temporarily blocked while one client
performs the migration and uploads the replacement event log.

## Users, Sessions, Actors, And Presence

The implementation has three identity levels:

| Level | Example | Lifetime and purpose |
| --- | --- | --- |
| User | `user-<uuid>` plus nickname | Durable server record and remembered browser identity. Groups a person's concurrent sessions. |
| Session | `session-<uuid>` | Stored in the page URL query string. Identifies one browser tab/window session. |
| Actor | `<userId>:<sessionId>` | CRDT/HLC node id and event attribution key. Distinguishes concurrent sessions belonging to the same user. |

This separation is important. Using only a user id as the CRDT actor would let two tabs generate
timestamps as if they shared one logical clock. A session-specific actor gives each live replica
an independent clock while retaining the user id for display and grouping.

### Login and persistence

`POST /users/login` trims a nickname and performs a case-insensitive lookup. An existing nickname
returns the existing user; a new nickname creates `user-<uuid>`. `GET /users` supplies the known
nickname chooser. The browser stores the selected user under a single `default` identity key in
IndexedDB. Logging out deletes only that browser identity record; it does not delete the server
user or any document data.

On `presenceHello`, the server ensures the user exists. If a claimed user id is new but its
nickname collides, the server suffixes the nickname. If the user id already exists, the stored
server nickname wins. A user's `lastSeenAt` is updated on login/presence, though it is not exposed
by the shared `ServerUser` type.

### Multiple sessions and duplicate sessions

One user may legitimately have several sessions. The presence model groups their session records
under one user, and each session reports its actor, branch, selection, color, and last-seen time.
The initiating client filters its own actor from the displayed remote roster, not necessarily all
sessions belonging to its user.

Reusing the exact same session URL in two live tabs is rejected. The server detects duplicate
`sessionId` values across all connected sockets, sends `Session is already connected.`, and closes
the second connection. The UI offers to generate a new session id and reload. The check is global
to the server, not scoped by user or document.

### Presence versus durable attribution

Presence is in memory and connection-scoped. Disconnecting removes that actor from rosters and
clears selection/ephemeral UI on peers. Durable update events retain only the actor string, HLC
timestamp, and server receive time. Resolving an old actor to a friendly nickname therefore
depends on the separate user table and actor parsing; the event itself does not snapshot the
nickname.

### Identity boundary

The current user system implements identity, attribution, and presence. It does not implement
authentication or authorization:

- There is no password, token, cookie, or signed credential.
- Anyone who knows a nickname can obtain that existing user identity from `/users/login`.
- The protocol validates only that `actor` parses and embeds the same `userId` sent in the message.
  It does not prove that the socket owns that user or session.
- There are no per-document read/write permissions or branch roles in the reference server.
- The known-user and document-list endpoints are public, and CORS is permissive in the reference
  server.

## Differences From The Other Architectures

| Architecture | Durable authority | Collaboration topology | Offline behavior | User model | Primary purpose |
| --- | --- | --- | --- | --- | --- |
| Solo | Browser IndexedDB | None | Fully usable locally | None | One-user history editing and persistence |
| Local simulator | Browser IndexedDB | Two in-page replicas | Toggleable in-memory outboxes are persisted | Fixed demo replica identities | Deterministic CRDT/offline demonstration without networking |
| Local-first | Each browser IndexedDB replica and retained batches | PeerJS host/client mesh | Local writes remain primary; peers exchange batches/snapshots later | Replica identity, not a durable human user directory | Decentralized peer collaboration, replay, and compaction experiments |
| Server | SQLite shared event log plus browser IndexedDB replica | Clients through one WebSocket server | Durable local outbox, automatic retry, optional stale-work review | Durable cooperative user + per-tab session + actor + presence | Discoverable shared documents, centralized history/branches/migration/presence |

The most important server versus local-first distinction is authority. Server mode has a stable
central ordering/index for every branch, centralized discovery, and one place to coordinate
migrations and presence. Local-first mode uses version vectors, retained batches, peer discovery,
snapshot acceptance/replay, and explicit compaction risk because no authoritative server event log
exists. Server mode can work temporarily without its server, but creation/discovery, live sync,
presence, acknowledgements, and migration coordination ultimately depend on that service.

The local simulator is not a deployable multi-user architecture: both replicas and their offline
queues live in one browser application. Solo mode stores ordinary application history rather than
a synchronized CRDT replica/event protocol.

PeerJS (the separate non-local-first mode composed by the example app) is also peer-mediated and
invitation-oriented, but it does not supply the server architecture's durable document directory,
user directory, SQLite event history, or centralized schema migration.

## Advantages

- Immediate offline-capable editing with a durable browser outbox.
- A stable shared source of truth for documents, branches, and event ordering.
- Straightforward multi-device rendezvous through document ids and a central endpoint.
- Full event history enables time previews, explicit branches, bounded merges, and audit/debug
  inspection beyond a latest-state snapshot.
- CRDT convergence handles ordinary concurrent edits without server-side operational transforms.
- Session-specific actors preserve correct clock/attribution behavior across multiple tabs for one
  user.
- Centralized schema checks and migration locks prevent mixed-schema writes during upgrades.
- Presence, selection indicators, last-edit status, and ephemeral app messages are integrated into
  the same document/branch session.
- Idempotent update acknowledgement makes reconnect/retry practical.
- The browser can seed an unknown server document by importing its complete local replica.

## Costs And Limitations

- The central server is required for live collaboration, discovery, acknowledgement, presence, and
  migration coordination.
- The reference backend runs as one Bun process against one SQLite database.
- The user model provides attribution and presence, not authentication or authorization.
- The client stores the full known event set and repeatedly materializes branches; neither the
  client protocol nor the reference server implements event-log compaction or snapshots.
- The WebSocket protocol has no pagination or backpressure mechanism for large catch-up ranges or
  migration dumps.
- Ephemeral messages are best-effort and lost offline by design.
- Central migrations block other writers and execute application migration code in one client.
- A browser automatically imports its local replica when the server reports an unknown document;
  the reference server does not apply an ownership or permission check to that import.
- Duplicate-session detection is in-memory and server-process-local.
- Presence `lastSeenAt` is generated while snapshots are assembled; it is not a durable heartbeat
  history.
- Durable events store actor ids but not display-name snapshots.

## Open Questions

These are documentation-scope questions only; they do not imply architecture changes:

1. Should the package README describe the reference implementation in
   `examples/react-crdt-server` in detail, or only describe the browser package's required server
   contract?
    - let's make a readme for that directory too
2. In "how it differs from the others," does "others" include the separately composed PeerJS mode,
   or only the sibling `solo`, `local`, and `local-first` architecture packages?
    - including the peerjs mode
3. Should the README use the UI's existing term "login," while explicitly noting that it is
   nickname-based identity selection rather than authentication?
    - yes

## Primary Code References

- Browser shell and identity bootstrap: `packages/react-crdt-architecture-server/src/ServerApp.tsx`
- Sync, offline queue, reconnect, presence, and branch operations:
  `packages/react-crdt-architecture-server/src/useServerSync.ts`
- Browser IndexedDB identity/replica storage:
  `packages/react-crdt-architecture-server/src/persistence.ts`
- Protocol message types and client-side parsing:
  `packages/react-crdt-architecture-server/src/protocol.ts`
- User/session/actor and persisted replica types:
  `packages/react-crdt-architecture-server/src/types.ts`
- Actor construction and URL session lifecycle:
  `packages/react-crdt-architecture-server/src/session.ts`
- Branch materialization and merge preview:
  `packages/react-crdt-architecture-server/src/materialize.ts`
- Stale pending-work review: `packages/react-crdt-architecture-server/src/staleReview.ts`
- Client-driven server migration: `packages/react-crdt-architecture-server/src/migration.ts`
- Reference WebSocket/HTTP server: `examples/react-crdt-server/src/index.ts`
- Reference protocol validation: `examples/react-crdt-server/src/protocol.ts`
- Reference SQLite store: `examples/react-crdt-server/src/store.ts`
- Comparison implementations: `packages/react-crdt-architecture-solo`,
  `packages/react-crdt-architecture-local`, and `packages/react-crdt-architecture-local-first`
