# Authenticated CRDT Server

`@umkehr/crdt-server-with-auth` is the server-side account, authorization, persistence, snapshot,
and synchronization runtime used by the authenticated notes example. The package is private while
the API is being exercised in-repository.

The library does not open a database, read environment variables, start an HTTP server, upgrade a
WebSocket, deliver SMTP mail, or import a client application. A host supplies those facilities and
registers the data-only `CrdtAppDefinition` values the server may materialize.

## Runtime composition

Create a runtime with explicit dependencies:

```ts
import {
    createAuthenticatedCrdtRuntime,
    type ServerCrypto,
    type SqliteDatabase,
} from '@umkehr/crdt-server-with-auth';

const runtime = createAuthenticatedCrdtRuntime({
    config,
    sqlite,
    authDatabase,
    apps: [myAppDefinition],
    email,
    crypto,
    invitationUrl({token, email}) {
        return `https://app.example/invite?token=${encodeURIComponent(token)}&email=${encodeURIComponent(email)}`;
    },
});
```

`sqlite` is a synchronous structural database interface used by the CRDT/domain repositories.
`authDatabase` is the database or adapter passed to Better Auth. They should address the same
physical database when using the included migrations, as the account and document schemas have
foreign-key relationships.

The runtime exposes:

- `handleRequest(request, context)` for ordinary Fetch API requests;
- `prepareSyncUpgrade(request)` for authentication/authorization before a host upgrades `/sync`;
- `websocket.open`, `websocket.message`, and `websocket.close` over structural sockets;
- `revalidateDocument` and `revalidateSessions`; and
- the configured Better Auth instance.

The host owns its listener, socket upgrade, client-IP discovery, session-revalidation interval,
database lifecycle, and process shutdown.

## Injected interfaces

The package exports narrow contracts for:

- synchronous SQLite queries and transactions, including immediate transactions;
- UUID/token generation and SHA-256 hashing;
- email delivery;
- invitation URL construction; and
- WebSocket send/close/data behavior.

`examples/notes-with-auth` contains the Bun SQLite, Node crypto, Nodemailer, and `Bun.serve`
implementations. Package tests use Node's `node:sqlite`, proving the core runtime does not depend on
Bun.

## Migrations

`authenticatedCrdtMigrations` contains the ordered, embedded SQLite migrations. Their IDs are
stable:

```text
001_better_auth.sql
002_documents_and_access.sql
003_branch_snapshots.sql
```

Use `applyMigrations(sqlite)` from a host-owned executable. Normal runtime startup should call the
host's migrated-database assertion rather than mutate schema implicitly.

## Application registration

Every document app must be registered as a data-only `CrdtAppDefinition`. Registration binds app
ID, schema version, and schema fingerprint hash so snapshots can be materialized and unregistered
schemas are rejected.

Do not register React components. The UI and server should import the same definition object from
the application package/composition layer.

## Deployment model

The current implementation targets one server process and one SQLite database. The runtime is
Bun-independent, but it does not provide distributed WebSocket fanout or coordinate multiple
SQLite writers.

Public branch snapshots and artifacts are read-only HTTP resources. Their origin responses support
ETags and Cloudflare-specific ten-minute edge caching. Turning a document private is immediately
enforced at origin, but an already cached public response can remain readable until its accepted
edge freshness expires.

## Verification

```sh
pnpm --filter @umkehr/crdt-server-with-auth typecheck
pnpm --filter @umkehr/crdt-server-with-auth test
pnpm --filter @umkehr/crdt-server-with-auth build
```

Vitest runs the package suites under Node with `node:sqlite`. Vite builds the private runtime bundle
and applies the Typia protocol validator transform.
