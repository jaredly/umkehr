# Server CRDT Architecture

`@umkehr/react-crdt-architecture-server` is the browser and React side of Umkehr's
server-backed CRDT architecture. It combines an immediately editable browser replica with a
central event-log server. The browser persists its replica and unsent work in IndexedDB, while the
server assigns branch event indexes, stores shared history, coordinates schema migrations, and
routes live updates and presence.

The package contains the client architecture, not the server process. The repository's Bun and
SQLite reference implementation is documented in
[`examples/react-crdt-server`](../../examples/react-crdt-server/README.md).

## Architecture

```text
React application
      |
      | SyncedTransport
      v
ServerApp / useServerSync
      |                 \
      |                  +-- IndexedDB
      |                      user identity
      | WebSocket            branch histories
      |                      pending events
      v
Reference server
      |
      +-- SQLite: documents, users, branches, events, migration archives
      +-- memory: connected sessions and presence
```

The browser replica is more than a cache of the latest application value. For each known branch it
stores the branch's event log, its materialized CRDT history, the last server event index it has
seen, and any events that have not yet been acknowledged. It also stores branch metadata, schema
metadata, artifacts, the active branch, and an in-progress stale-change review.

The server is authoritative for the shared event log, branch metadata, document schema, and live
presence. The local replica remains durable and editable when that server is unavailable.

## Synchronization

When a WebSocket opens, the client sends a `hello` with its actor, user, document, app, schema
version, and schema fingerprint. It separately sends `presenceHello` with its nickname, color, and
active branch.

For a known document with a compatible schema, the server returns the branch list. The client then
subscribes to its active branch with `lastSeenEventIndex`, and the server sends all later branch
events. Live update broadcasts are limited to clients viewing the same document and branch;
branch metadata changes are broadcast to every client on the document.

Local CRDT updates follow this path:

1. The editor applies the update immediately through the local CRDT runtime.
2. `useServerSync` appends it to the active branch as an unrecorded event.
3. The browser replica is saved to IndexedDB.
4. If connected, the event is sent as `clientUpdate`.
5. The server assigns the next branch-local event index and stores the event.
6. An `ack` marks the local event as recorded and replaces its temporary index with the server
   index.
7. Other clients on the branch receive and apply the event.

Update retries are idempotent by document, branch, and HLC timestamp. Merge retries use a
client-generated `mergeId`. A client can therefore reconnect and retry pending work without
creating a second copy of an already stored event.

## Offline Behavior

Manual offline mode and an unavailable server both leave the document editable. While offline,
the client continues to:

- advance its hybrid logical clock;
- apply local CRDT updates immediately;
- append unrecorded update events to the active branch;
- persist the replica and outbox in IndexedDB;
- create branches and record branch merges locally.

Presence selections and other ephemeral messages are not queued. They are connection-scoped and
disappear when the socket closes.

On reconnect, the client obtains current server branch metadata, downloads events after its last
seen index, and flushes its unrecorded events. Ordinary concurrent CRDT edits converge
automatically. Applications may choose one of two policies for older pending work:

- `{kind: 'auto-merge'}` is the default and uploads pending events normally.
- `{kind: 'manual-review', thresholdMs?}` blocks a branch when it has pending work older than the
  threshold and the corresponding server branch has advanced. The default threshold is five
  minutes. The review compares base, local, server, and merged histories and lets the user merge,
  fork, or discard the pending work.

Manual review is an intent-review workflow around old unsent work; it is separate from normal CRDT
conflict resolution.

## Documents, Branches, And History

Documents are identified by `docId` and tied to an application id and schema fingerprint. The app
shell lists both server documents and locally cached browser replicas. If a browser has a local
replica for a document the server does not know, it uploads the complete branch/event set with
`serverDocumentImport`.

Each document begins with a `main` branch. A branch records its source branch and the source event
index at which it forked. Its own updates start a new branch-local event sequence. Merges are
explicit events that refer to a source branch through a fixed event index; they do not copy every
source update into the target branch.

This event model supports:

- reconstruction and preview at an earlier event index;
- offline branch creation;
- branch renaming and bounded merges;
- merge previews with changed paths and optional path reverts;
- durable undo checkpoints and branch rematerialization.

Serialized app artifacts are stored with the document and transferred in document hello,
snapshot, import, and migration flows.

## Schema Compatibility And Migration

Every connection supplies both a schema version and a fingerprint hash. The server distinguishes:

- an older client that must upgrade;
- a newer client that can migrate the server document;
- equal versions with incompatible fingerprints;
- another client already performing the migration.

For a server migration, one session acquires a per-document lock. The server sends that client the
complete branch and event log. The client runs the application's registered migrations, remaps
event indexes and merge references, and uploads the replacement log. The server archives the old
log before installing the migrated one. Other writers wait while the lock is active. The reference
server's default lock lifetime is 60 seconds.

## Users, Sessions, And Actors

The architecture represents a person, a browser session, and a CRDT actor separately:

| Identity | Shape | Purpose |
| --- | --- | --- |
| User | `user-<uuid>` and nickname | Durable server identity, remembered by the browser and used to group sessions. |
| Session | `session-<uuid>` | One tab/window identity stored in the page's `session` query parameter. |
| Actor | `<userId>:<sessionId>` | CRDT clock node and durable event attribution for one session. |

A session-specific actor gives two tabs belonging to the same user independent hybrid logical
clocks while retaining the user relationship for display and presence.

### Login

The UI calls its identity-selection flow **login**. Login is nickname-based identity selection,
not authentication:

- `GET /users` supplies the known nickname list.
- `POST /users/login` performs a case-insensitive nickname lookup.
- An existing nickname returns its existing user id; a new nickname creates a user id.
- The browser remembers the selected user in the `identity` store of the
  `umkehr-react-crdt-server-sync` IndexedDB database.
- Logout clears only that browser identity. It does not delete the server user, documents, or
  events.

The current protocol has no password, credential, token, or document access-control model. It
checks that the actor embeds the message's user id, but does not authenticate ownership of that
identity. The user model supplies attribution and presence rather than authorization.

### Multiple Sessions

One user can have several live sessions. Presence groups those sessions under the user, while each
session retains its own actor, active branch, selection, and last-seen value. The current client
filters its own actor from the remote roster, so another session belonging to the same user can
still appear as a collaborator.

Opening the exact same session URL in two connected tabs is rejected. Duplicate detection uses the
session id across all sockets connected to the reference server. The second client receives an
error and can generate a new session id and reload.

### Presence And Attribution

Presence is held in server memory and scoped to a connection. It includes the user's current live
sessions, branch, selection, and deterministic user color. Selection messages and arbitrary
ephemeral app messages are sent only to presence-ready clients on the same document and branch.
Disconnecting broadcasts a leave and clears that actor's ephemeral UI on peers.

Durable update events retain the actor, HLC timestamp, and server receive time. They do not snapshot
the nickname. Presence is therefore transient, while event attribution is durable at the actor-id
level.

## How It Differs From The Other Modes

| Mode | Durable state | Collaboration | Offline model | Human users |
| --- | --- | --- | --- | --- |
| Solo | Browser IndexedDB | None | Local history only | None |
| Local simulator | Browser IndexedDB | Two replicas in one page | Persisted simulated outboxes | Fixed demo replicas |
| PeerJS | Browser IndexedDB | Direct host/client PeerJS connections | Local document plus per-connection queues | Actor/peer identity, no server user directory |
| Local-first | Per-browser IndexedDB replicas and retained batches | PeerJS host/client mesh | Version vectors, batch exchange, snapshot replay, and compaction | Replica identity, no durable human user directory |
| Server | Browser IndexedDB plus a SQLite shared event log | Clients rendezvous through one WebSocket server | Durable local outbox with server catch-up and optional stale-work review | Durable user, per-tab session, actor, and presence |

Unlike solo and the local simulator, server mode collaborates across browsers and machines. Unlike
ordinary PeerJS mode, it supplies durable server-side documents, history, branches, discovery,
users, and schema coordination. Unlike local-first mode, it has a central authority that assigns
branch event indexes and coordinates migrations; it does not use peer version vectors, retained
batch exchange, or snapshot replay as its source of shared truth.

Server mode is offline-capable, but live sync, discovery, acknowledgement, presence, and migration
coordination depend on the server.

## Advantages

- Immediate local editing and a durable offline outbox.
- A stable shared source of truth for document history and branch ordering.
- Document discovery and multi-device rendezvous through one endpoint.
- Full event history for previews, branches, bounded merges, and debugging.
- Automatic CRDT convergence for ordinary concurrent edits.
- Session-level clocks and attribution grouped into user-level presence.
- Coordinated schema checks and migrations.
- Integrated presence, selection indicators, last-edit status, and ephemeral app messages.
- Idempotent retry after disconnects.

## Costs And Limitations

- The central service is required for all live collaboration and shared coordination.
- The reference backend is one Bun process using one SQLite database.
- Login identifies users but does not authenticate or authorize them.
- Clients retain the full known event set; the protocol does not implement event-log compaction,
  snapshots, pagination, or catch-up backpressure.
- Ephemeral state is lost offline.
- Schema migrations temporarily block other writers and execute migration code in one client.
- Duplicate-session detection and presence are server-process-local and in memory.
- Durable events store actor ids, not nickname snapshots.

## Configuration

The client uses `http://localhost:8787` by default and connects to its `/sync` WebSocket endpoint.
Set `VITE_UMKEHR_SERVER_HTTP_URL` at build or development time to use another origin:

```sh
VITE_UMKEHR_SERVER_HTTP_URL=https://sync.example.test pnpm dev
```

`ServerApp` accepts the app definition, CRDT runtime, top-bar renderer, optional seed service, an
optional `ServerSchemaConfig`, and the optional `oldPendingChangesPolicy` described above. The
package also exports the server protocol version, replica/event types, branch materialization, and
migration helpers.

See the [reference server README](../../examples/react-crdt-server/README.md) for the expected
backend and local startup commands.
