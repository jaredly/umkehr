# React CRDT Reference Server

This package is the Bun and SQLite reference backend for
[`@umkehr/react-crdt-architecture-server`](../../packages/react-crdt-architecture-server/README.md).
It provides document and user discovery over HTTP, synchronization and presence over WebSocket,
durable branch event logs, document imports, and coordinated schema migration.

It is a private example package rather than part of the published browser architecture package.

## Run It

From the repository root:

```sh
pnpm --filter @umkehr/example-react-crdt-server dev
```

The default server listens on `http://localhost:8787` and writes `server-sync.sqlite` in the
process working directory. Start the React example separately with:

```sh
pnpm --filter @umkehr/example-react-crdt dev
```

The server accepts these options:

```sh
pnpm --filter @umkehr/example-react-crdt-server dev -- \
  --db /path/to/server.sqlite \
  --port 8787 \
  --migration-lock-ms 60000
```

| Setting | Default | Alternative environment variable |
| --- | ---: | --- |
| `--db <path>` | `server-sync.sqlite` | None |
| `--port <positive integer>` | `8787` | `UMKEHR_SERVER_PORT` |
| `--migration-lock-ms <positive integer>` | `60000` | `UMKEHR_MIGRATION_LOCK_MS` |

Command-line numeric options take precedence over their environment variables.

## HTTP And WebSocket Surface

| Method | Path | Behavior |
| --- | --- | --- |
| `GET` | `/health` | Returns `{ok: true, port}`. |
| `GET` | `/documents` | Lists document metadata, schema, branch/event counts, and artifact manifests. |
| `GET` | `/users` | Lists known user ids and nicknames. |
| `POST` | `/users/login` | Looks up or creates a user by case-insensitive nickname. |
| `GET` | `/debug` | Shows users, documents, archived schema hashes, migration locks, clients, and recent events. |
| WebSocket | `/sync` | Carries protocol version 3 document, branch, update, migration, and presence messages. |

JSON HTTP responses include permissive CORS headers. The WebSocket protocol rejects malformed
messages and messages whose `actor` does not parse as `<userId>:<sessionId>` with the same
`userId` carried by the message.

## Storage

`ServerStore` creates and manages these SQLite tables:

- `documents`: application id, active schema version/fingerprint, and serialized artifacts;
- `document_metadata`: title, size label/rank, creation time, and last access time;
- `branches`: branch names, fork relationships, and next event indexes;
- `branch_events`: update and merge events ordered by document, branch, and event index;
- `users`: durable user ids, case-insensitive nickname keys, and timestamps;
- `archived_documents`: complete pre-migration branch/event logs keyed by schema hash;
- `migration_locks`: the session currently migrating each document.

Update append is idempotent by document, branch, and HLC timestamp. Merge append is idempotent by
document, branch, and merge id. Event indexes are assigned transactionally and independently for
each branch.

Presence and connected-client state are not stored in SQLite. They live in the server process and
are removed when a socket closes.

## Synchronization Responsibilities

The server:

1. Checks the document's application id and schema metadata during `hello`.
2. Returns branch metadata or a schema/migration response.
3. Sends events after a subscribing client's `lastSeenEventIndex`.
4. Appends and acknowledges client update and merge events.
5. Broadcasts new events only to other clients on the same document and active branch.
6. Broadcasts branch metadata changes to clients on the document.
7. Imports a complete browser replica when `serverDocumentImport` creates an unknown document.

The server stores CRDT updates but does not materialize application state during ordinary sync.
Materialization and CRDT application happen in the clients.

## Users And Sessions

Login is nickname-based identity selection, not authentication. `POST /users/login` trims the
nickname, looks it up case-insensitively, and returns the existing user or creates
`user-<uuid>`. `presenceHello` also ensures that the claimed user exists and resolves nickname
collisions for newly observed user ids.

A client actor is `<userId>:<sessionId>`. Different sessions belonging to one user are grouped in
presence responses. Reusing one session id on two connected sockets is rejected globally within
the server process.

The server does not implement credentials, cookies, tokens, document permissions, or branch roles.
Protocol validation confirms the internal consistency of actor and user ids, not ownership of an
identity.

## Presence

After `presenceHello`, the server includes the connection in document presence. Presence snapshots
group live sessions by user. Selection and ephemeral messages are broadcast only to other
presence-ready connections on the same document and branch. Ephemeral payloads are limited to
16,384 encoded bytes.

On socket close, the server broadcasts `presenceLeave`. Presence timestamps describe current live
state and are not a durable activity history.

## Branches And Merges

Every document has a `main` branch. New branches identify a source branch and fork event index.
The server validates that the source exists and that the fork index is not past its tip. Branch
names are case-insensitively unique within a document.

A merge event records the source branch and the source event index through which it is merged into
the target. The server validates the source and range, stores the merge as one target-branch event,
and leaves branch materialization to clients.

## Schema Migration

When a client's fingerprint differs from the stored document, the server reports whether the
client must upgrade, the schema is incompatible, or a server migration is available. One actor may
acquire a per-document migration lock. Other writers receive `waitForMigration` until the migration
completes or the lock expires.

The lock owner receives the document's complete branches and events, migrates them in the browser,
and uploads the replacement set. The server validates the upload, archives the old branch/event
set, installs the new schema and log transactionally, and notifies connected clients.

## Seed Database

`seed:test` runs the React example's server-fixture generator and imports its output into
`test-server-sync.sqlite` by default:

```sh
pnpm --filter @umkehr/example-react-crdt-server seed:test -- \
  --date 2026-01-02 \
  --size small

pnpm --filter @umkehr/example-react-crdt-server dev:test
```

Pass `--db <path>` to `seed:test` to choose another SQLite file. Other arguments are forwarded to
the fixture generator.

## Verification

```sh
pnpm --filter @umkehr/example-react-crdt-server test
pnpm --filter @umkehr/example-react-crdt-server typecheck
```

The test suite covers the SQLite store and CLI parsing. Cross-package browser coverage lives in
`examples/react-crdt-e2e`.
