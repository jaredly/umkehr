# Extract the authenticated CRDT server and notes example

## Goal

Split `examples/react-crdt-server-with-auth` into:

- `packages/crdt-server-with-auth`: a private, reusable, Bun-independent authenticated CRDT
  server library; and
- `examples/notes-with-auth`: the standalone React notes application and its Bun deployment.

The library owns authentication policy, account/document access, protocol v4, CRDT persistence,
snapshot generation, HTTP routing, WebSocket session behavior, migrations, and operational domain
commands. It accepts runtime facilities through narrow interfaces and has no React, Vite,
Playwright, Bun, concrete SQLite driver, environment, filesystem, process, or SMTP transport
concerns.

The example owns the authenticated-notes app definition, React UI, Vite proxy, Playwright suite,
Bun SQLite adapter, `Bun.serve` and WebSocket adapter, SMTP/captured-email selection, environment
defaults, process lifecycle, and executable migration/operator scripts.

Use these package names:

```text
@umkehr/crdt-server-with-auth          packages/crdt-server-with-auth
@umkehr/example-notes-with-auth        examples/notes-with-auth
```

Keep the server package private for now. Do not add publication metadata or treat its API as a
published compatibility promise in this task.

## Required invariants

The extraction is behavior-preserving. Retain:

- all current HTTP paths, methods, payloads, status codes, CORS behavior, and stable API errors;
- Better Auth magic-link and passkey behavior, session freshness, profile fields, and rate limits;
- protocol version 4 messages and authorization behavior;
- the single shared SQLite database for Better Auth and CRDT/domain data in the example;
- migration IDs, ordering, and SQL semantics;
- access levels, invitations, archival/reactivation, last-admin protection, and operator safety;
- synchronous snapshot maintenance and startup reconciliation;
- anonymous public snapshot/artifact responses, ETags, cache headers, and no realtime anonymous
  access;
- the accepted Cloudflare ten-minute stale window after a document becomes private;
- the current local ports, Vite proxy paths, environment variable names, and one-command example
  development flow; and
- the existing desktop and mobile authenticated-notes experience.

Do not combine the extraction with protocol redesign, API cleanup, schema changes, UI redesign,
multi-process support, database generalization beyond the required adapter, or a publishing pass.

## Target dependency direction

```text
examples/notes-with-auth
  -> @umkehr/crdt-server-with-auth
  -> @umkehr/crdt-app and browser dependencies
  -> Bun, bun:sqlite, Nodemailer, Vite, React, Playwright

packages/crdt-server-with-auth
  -> Better Auth and @better-auth/passkey server plugin
  -> @umkehr/branches, @umkehr/crdt, @umkehr/crdt-app
  -> Typia
  -> standard Fetch/URL/Web Crypto-compatible types
  X  Bun, bun:sqlite, React, browser Vite code, Playwright, Nodemailer
  X  examples/notes-with-auth
```

No source or generated declaration in the server package may reference a private example path or a
Bun type. The example may import only supported exports from `@umkehr/crdt-server-with-auth`, never
`packages/crdt-server-with-auth/src/...`.

## Proposed library surface

Keep the root surface narrow. Exact names can be adjusted to local conventions, but it should
provide these capabilities:

```ts
export type SqlValue = string | number | null | Uint8Array | ArrayBuffer;

export type SyncSqliteInteractor = {
    exec(sql: string): void;
    transaction<T>(fn: () => T): T;
    get<T>(sql: string, params?: readonly SqlValue[]): T | null;
    all<T>(sql: string, params?: readonly SqlValue[]): T[];
    run(sql: string, params?: readonly SqlValue[]): {changes: number};
};

export type ServerCrypto = {
    randomUUID(): string;
    randomToken(bytes?: number): string;
    sha256Hex(input: string | Uint8Array): string;
};

export type SyncSocket<TData> = {
    data: TData;
    send(message: string): void;
    close(code?: number, reason?: string): void;
};

export type InvitationUrlBuilder = (input:
    | {kind: 'user-invite' | 'recovery'; token: string; email: string}
    | {kind: 'document-invite'; token: string; email: string; docId: string}
) => string;
```

The high-level runtime should accept explicit dependencies:

```ts
export type AuthenticatedCrdtRuntimeOptions = {
    config: AuthenticatedCrdtConfig;
    sqlite: SyncSqliteInteractor;
    authDatabase: NonNullable<BetterAuthOptions['database']>;
    apps: CrdtAppDefinition<unknown>[];
    email: EmailSender;
    crypto: ServerCrypto;
    invitationUrl: InvitationUrlBuilder;
};

export function createAuthenticatedCrdtRuntime(
    options: AuthenticatedCrdtRuntimeOptions,
): AuthenticatedCrdtRuntime;
```

The runtime should expose standard/request-host-neutral operations rather than start a server:

- `handleRequest(request, context?)` for normal Fetch API routes;
- `prepareSyncUpgrade(request, context?)` returning either a rejection `Response` or the initial
  `SyncClientData` for an accepted socket;
- structural WebSocket lifecycle handlers (`open`, `message`, and `close`) over `SyncSocket`;
- `revalidateDocument` and `revalidateSessions` for the host to schedule/call;
- the configured Better Auth instance for the auth handler and client type inference; and
- `dispose()` only for resources created by the runtime itself. The host remains responsible for
  its database, listening server, and revalidation timer.

Keep repositories and individual route handlers internal. Export the runtime, configuration types,
app registration input, migrations/apply helpers, operator command service, public protocol and
snapshot types, and a deliberately named Better Auth type for browser inference.

## Phase 1: Establish runtime-neutral infrastructure in place

Do this before moving directories so failures are attributable to adapter work rather than path
changes.

### 1.1 Add a synchronous SQLite interface

Add a package-local `SyncSqliteInteractor`, modeled on the proven interface in
`@umkehr/peer-mesh-lobby` but not coupled to that domain package.

Mechanically convert `AccessService`, `DocumentRepository`, `ServerStore`,
`BranchSnapshotService`, account/document/auth handlers, migrations, and session revalidation SQL
from Bun's chained API:

```ts
database.query<Row, Params>(sql).get(...params)
database.query<Row, Params>(sql).all(...params)
database.query(sql).run(...params)
database.transaction(fn)()
```

to:

```ts
sqlite.get<Row>(sql, params)
sqlite.all<Row>(sql, params)
sqlite.run(sql, params)
sqlite.transaction(fn)
```

Preserve transaction boundaries exactly, especially document creation/grant creation,
last-admin enforcement, invitation consumption, migration replacement, branch event indexing, and
snapshot writes.

Change `ServerStore` to require an injected interactor. Remove its `string | Database` constructor
and its ability to open a Bun database. The authenticated server always passes an already migrated
database today. Remove or isolate any constructor-only legacy schema bootstrapping that is unused by
this authenticated server rather than carrying a hidden database owner into the new library.

Keep a Bun adapter beside the current executable temporarily:

```ts
createBunSqliteInteractor(database: Database): SyncSqliteInteractor
```

It should forward `exec`, `transaction`, `get`, `all`, and `run` without changing parameter order,
return shape, or SQLite transaction semantics.

### 1.2 Separate Better Auth's database input

Better Auth supports a runtime-neutral database option, including adapter instances and SQLite
implementations. Change `createAuth` to accept:

- `authDatabase: NonNullable<BetterAuthOptions['database']>` for Better Auth itself; and
- the neutral `SyncSqliteInteractor` for the package's session/reactivation SQL hooks.

The Bun example will pass the same underlying `bun:sqlite` database through both views. Do not
create a second database or weaken the atomic/shared-schema assumptions.

Keep the additional Better Auth user fields and all plugins/configuration unchanged. Export a
narrow named auth type, such as `AuthenticatedCrdtAuth`, derived from `createAuth`; use that type
only as the supported input to Better Auth's client inference.

### 1.3 Remove Bun crypto usage

Replace `Bun.CryptoHasher` and direct token generation with the injected `ServerCrypto` interface.
Thread it only into services that need UUIDs, random invite tokens, or SHA-256 revisions/digests.
Avoid global mutable crypto configuration.

Move the concrete Node/Bun implementation to the example. Bun supports `node:crypto`, so the
example can implement random bytes/base64url and SHA-256 there while the library stays host-neutral.
Ensure digests and token entropy remain byte-for-byte compatible in format with the current code.

### 1.4 Make migrations data, not filesystem discovery

Remove `Bun.Glob` and `Bun.file` from migration loading. The migration definitions belong to the
library, while migration execution belongs to the example.

Export an ordered immutable migration list from the library:

```ts
export type Migration = {id: string; sql: string};
export const authenticatedCrdtMigrations: readonly Migration[];
export function applyMigrations(sqlite: SyncSqliteInteractor, migrations?: readonly Migration[]): void;
export function assertDatabaseMigrated(sqlite: SyncSqliteInteractor): void;
```

Represent the three existing SQL files as TypeScript string data or generate a checked-in
TypeScript module from them. Do not rely on runtime filesystem locations or a build step copying
SQL. Preserve IDs `001_better_auth.sql`, `002_documents_and_access.sql`, and
`003_branch_snapshots.sql` exactly.

### Phase 1 verification

- All existing server unit/integration tests pass through the temporary Bun SQLite adapter.
- Add focused adapter contract tests covering parameter binding, `get`/`all`/`run`, nested service
  transactions used by the code, and `changes` results.
- `rg "bun:sqlite|Bun\."` is limited to the temporary host adapter/entrypoints/tests, not domain
  modules.
- Migration tests prove the exported list applies in order, is idempotent, and recognizes an
  already migrated database.

## Phase 2: Extract host-neutral HTTP and WebSocket runtimes

### 2.1 Split the sync engine from Bun WebSocket types

Replace `Bun.ServerWebSocket` and `Bun.WebSocketHandler` in `sync.ts` with the structural
`SyncSocket<SyncClientData>` interface and plain lifecycle methods.

Preserve:

- the connected-client set and cleanup on close;
- message parsing and error encoding;
- access checks for every operation;
- writer-only presence;
- session expiry and revocation behavior;
- migration lock expiry/cancellation;
- document/session revalidation; and
- close code `1008` and existing reasons where observable.

The Bun example adapter should be a thin mapping from `Bun.WebSocketHandler` to these lifecycle
methods. It must not contain protocol or authorization decisions.

### 2.2 Split WebSocket authorization from upgrade mechanics

Move the `/sync` request checks into a host-neutral async operation that:

- verifies trusted origin;
- requires `docId`;
- resolves the Better Auth session;
- rejects archived/unauthenticated users;
- checks effective document access; and
- returns initialized `SyncClientData` on success.

It must not call `server.upgrade`. The Bun example receives the accepted data and performs the
actual upgrade. Preserve the current `400`, `401`, and `403` responses and messages.

### 2.3 Build a standard Fetch request handler

Compose auth, public document, account, document, CORS, development-email, and health handling into
a library runtime using standard `Request` and `Response` only.

Pass host-only request information through a small request context, for example `{clientIp?:
string}`. The library may add the internal Better Auth IP header from that explicit value; it must
not call Bun's `requestIP` API.

The captured-mail development endpoint should be enabled by an explicit runtime option/capability,
not by examining a Bun bind host. The example should preserve today's loopback-only behavior when
it constructs that option.

Do not add Vite fallback/static serving to the library. Unknown routes still return `404`.

### 2.4 Add the high-level runtime constructor

Create `createAuthenticatedCrdtRuntime` to construct the access/document/store/auth/app registry,
snapshot, sync, and request-routing services from injected dependencies.

It should:

- require at least one registered app if current behavior requires materializable documents;
- install the snapshot updater and reconcile snapshots at the same startup point as today;
- expose revalidation methods but not create a timer;
- expose the Better Auth instance/type contract without exporting repositories;
- avoid opening/closing the database; and
- have no import-time work.

### Phase 2 verification

- Add a root-import smoke test that constructs nothing and observes no timers, database access, or
  listener startup.
- Adapt existing sync tests to structural fake sockets with no Bun WebSocket types.
- Add focused tests for accepted/rejected sync upgrade preparation.
- Run account, auth, document, public snapshot, store, and sync suites against the composed runtime.
- Confirm route payloads/statuses/headers match existing assertions.

## Phase 3: Make configuration and outward effects injectable

### 3.1 Split library configuration from deployment configuration

Define `AuthenticatedCrdtConfig` with only policy needed by the library:

- public auth base URL and trusted origins;
- auth secret;
- signup mode;
- WebAuthn RP ID/name/origin;
- magic-link, user-invite, document-invite, and fresh-session windows; and
- any other current Better Auth policy fields.

Remove host, port, database path, SMTP connection fields, `Bun.env`, and local Vite defaults from
the library. Configuration validation should accept an explicit plain object or explicit env-like
record; it must not read global process state.

Create example-owned configuration parsing that retains the current `AUTH_*` names and defaults,
including ports, paths, `localhost:5173`, SMTP/capture selection, and local secret behavior.

### 3.2 Inject invitation URL construction

Replace every `new URL('/', config.baseUrl)` used for user, document, and recovery invitations
with `InvitationUrlBuilder`.

The example builder should preserve the current links:

```text
/?invite=<token>&email=<email>
```

Include invitation kind, email, token, and document ID where relevant in the builder input so a
future consumer can choose different origins/routes without parsing server state. Validate or
surface invalid builder output before sending mail.

Magic-link URLs supplied by Better Auth remain governed by Better Auth and are not rebuilt by this
function.

### 3.3 Separate email interface from transport

Keep the `EmailSender` contract, message templates, and auth callbacks in the library. Keep an
in-memory `CapturedEmailSender` if it is a runtime-neutral test/development utility.

Move Nodemailer import, SMTP construction, environment parsing, and transport selection to the
example. The example passes the resulting sender into the runtime. This keeps a concrete Node mail
transport out of the safe library root while preserving current email content and behavior.

### 3.4 Separate operational functions from executables

Refactor migration and operator code into callable library functions over the neutral SQL,
configuration, crypto, email, and URL-builder interfaces. Keep destructive confirmation as an
explicit input and preserve structured JSON result/error contracts.

Move all argument parsing, `process.argv`, stdout/stderr, exit codes, database opening/closing, and
environment reads into example-owned executable files.

Keep Better Auth migration generation executable in the example. It may call an exported
`createAuthenticatedCrdtAuth`/runtime helper with an in-memory Bun database, but the package root
must not execute generation on import.

### Phase 3 verification

- Configuration unit tests cover library validation separately from example environment defaults.
- URL-builder tests cover user, document, and recovery invitations and prove no hardcoded `/`
  remains in library invitation code.
- Existing email capture/auth integration tests pass with injected senders.
- Operator tests call the library command function directly; CLI smoke tests cover example argument
  parsing and confirmation behavior.
- `rg "Bun\.|bun:|process\.|nodemailer"` is empty in production library source.

## Phase 4: Create `packages/crdt-server-with-auth`

Once the current example works entirely through neutral interfaces, move the domain/runtime code
and its tests into the new package.

### Package structure

Use a structure similar to:

```text
packages/crdt-server-with-auth/
  package.json
  README.md
  tsconfig.json
  vitest.config.ts
  src/
    index.ts
    config.ts
    crypto.ts
    database.ts
    migrations.ts
    runtime.ts
    sockets.ts
    operator.ts
    access.ts
    api.ts
    appRegistry.ts
    auth.ts
    authHandler.ts
    documentApi.ts
    documents.ts
    email.ts
    http.ts
    protocol.ts
    publicDocumentApi.ts
    snapshots.ts
    store.ts
    sync.ts
    types.ts
    test-support/
```

Keep the package `private: true` and export source files in the same internal-workspace style as
`@umkehr/integration-tests`. Give it `typecheck` and Node-hosted `test` scripts, but no publication
build or pack script. A future publication pass can define compiled output and package metadata
without expanding this extraction. Do not add `publishConfig`, `files`, `pack:check`,
repository/license metadata, or promise a Node engine as part of this task.

The root `src/index.ts` should export only the safe surface described above. Test-support adapters
must not be root exports.

### Node-run portability tests

Move core tests from `bun:test` to Vitest and run them under Node. Use `node:sqlite`'s
`DatabaseSync` in test support to implement the same `SyncSqliteInteractor`; pass the same
`DatabaseSync` to Better Auth where supported. This proves the library is not only type-erased from
Bun but executable without it.

Configure the Typia transform for Vitest using the repository's existing unplugin pattern. Do not
retain a Bun preload in the library.

Keep Bun-adapter-specific integration coverage in the example. If a test genuinely exercises the
host adapter rather than server policy, move it there instead of importing Bun into package tests.

### Phase 4 verification

```sh
pnpm --filter @umkehr/crdt-server-with-auth typecheck
pnpm --filter @umkehr/crdt-server-with-auth test
```

Additionally:

- import the package root in a Node-hosted Vitest smoke test without constructing a runtime;
- scan production source and emitted declarations, if any, for `Bun`, `bun:`, React, Nodemailer,
  Vite, and example-relative imports;
- verify no test relies on a generated `dist` directory from a previous run; and
- confirm root `pnpm typecheck` includes the new package.

## Phase 5: Create `examples/notes-with-auth`

Move all application/deployment concerns out of the old package:

- `src/client/App.tsx`;
- `src/client/NoteEditor.tsx`;
- `src/client/authClient.ts`;
- `src/client/main.tsx`;
- `src/client/styles.css`;
- `src/app/authenticatedNotes.ts`;
- `index.html`;
- `vite.config.ts`;
- `playwright.config.ts`;
- `.env.example`;
- Bun/SQLite/crypto/WebSocket adapters;
- environment and SMTP configuration;
- server, migrate, operator, and auth-migration-generation executables; and
- `tests/e2e/account-documents.spec.ts`.

Suggested example source layout:

```text
examples/notes-with-auth/src/
  app/authenticatedNotes.ts
  client/*
  server/
    index.ts
    config.ts
    bunSqlite.ts
    bunCrypto.ts
    bunWebSocket.ts
    email.ts
    invitationUrl.ts
    migrate.ts
    operator.ts
    generateAuthMigration.ts
```

### 5.1 Compose the Bun host

The example server entrypoint should:

1. parse current `AUTH_*` environment configuration and local defaults;
2. open one `bun:sqlite` database and apply the same pragmas;
3. create the neutral SQL wrapper and pass the raw database as Better Auth's database;
4. assert migrations are applied;
5. construct email, crypto, invitation URL, and app-definition dependencies;
6. call `createAuthenticatedCrdtRuntime` with `[authenticatedNotesApp]`;
7. call `Bun.serve` and delegate normal requests to `handleRequest`;
8. use `prepareSyncUpgrade` and `server.upgrade` for `/sync`;
9. forward Bun WebSocket lifecycle events to the neutral sync runtime;
10. schedule 60-second session revalidation and `unref` where Bun supports it; and
11. clear the timer, stop the server, and close the database during controlled shutdown/tests.

Keep client IP lookup and the loopback-only captured-email endpoint decision in this layer.

### 5.2 Keep the app definition example-owned

The exact same `authenticatedNotesApp` object must be passed to the server registry and imported by
the client for creation, protocol identity, snapshot validation, and hydration. Do not duplicate
schema/fingerprint constants or make the server package depend on the example.

Library snapshot tests use a package-local fixture; the actual example E2E test proves the shared
definition composition.

### 5.3 Resolve browser auth typing

Change `authClient.ts` from the relative server import to the narrow public type:

```ts
import type {AuthenticatedCrdtAuth} from '@umkehr/crdt-server-with-auth';
```

Continue using `inferAdditionalFields<AuthenticatedCrdtAuth>()` unless the extracted declaration
causes browser type resolution to pull server-only implementation types. If it does, expose a
smaller explicit client inference type from the library rather than importing internal auth source
or duplicating user-field types in the example.

The acceptance criterion is that the example typechecks and builds without Bun globals in client
files and without private source imports.

### 5.4 Restore package scripts

Rename the package to `@umkehr/example-notes-with-auth` and preserve equivalent commands:

- `dev` runs `dev:server` and `dev:client` in parallel;
- `dev:server` runs the Bun composition entrypoint;
- `dev:e2e-server` migrates and starts that entrypoint;
- `dev:client` and `dev:e2e-client` retain their ports;
- `migrate`, `operator`, and auth migration generation run example executables;
- `build` typechecks and builds Vite;
- `typecheck` checks the example; and
- `test:e2e` runs Playwright.

Add a focused Bun adapter test script if adapter coverage does not fit the E2E suite.

### Phase 5 verification

```sh
pnpm --filter @umkehr/example-notes-with-auth typecheck
pnpm --filter @umkehr/example-notes-with-auth build
pnpm --filter @umkehr/example-notes-with-auth test:e2e
```

Also manually start `dev`, confirm the documented URL, complete a captured magic-link login, edit a
document over WebSocket, and open its public snapshot link. Verify the browser console is clean and
that public viewing creates no `/sync` socket.

## Phase 6: Documentation, references, and cleanup

### 6.1 Split the README

Create `packages/crdt-server-with-auth/README.md` covering:

- the library's responsibilities and Bun-independent host model;
- required injected interfaces and a minimal runtime composition example;
- application registration;
- auth/access/security behavior;
- HTTP, WebSocket, snapshot, and migration responsibilities;
- single-process/SQLite expectations despite host independence; and
- the fact that it is currently private and not a published stable API.

Create `examples/notes-with-auth/README.md` covering:

- local setup and the one-command development flow;
- environment variables and defaults;
- Bun/SQLite and SMTP/capture deployment composition;
- magic links, passkeys, account recovery, and operator commands;
- authenticated notes and public snapshot links;
- Cloudflare cache-rule guidance and the stale window; and
- new filter names for verification commands.

### 6.2 Update repository references

Update current, user-facing references to the old path/package name, including scripts and lockfile
importers. Historical `.tasks` research/plan/log files should remain historical unless they contain
an active command consumed by tooling; do not rewrite archived narrative merely to erase the old
name.

Remove `examples/react-crdt-server-with-auth` only after every owned file has an explicit new home.
Do not leave forwarding source imports or a duplicate package.

### 6.3 Dependency cleanup

Regenerate the lockfile and confirm:

- the library has no React, React DOM, Lucide, browser Vite, Playwright, Bun type, or Nodemailer
  runtime dependency; Typia's Vitest/Vite transform may remain a development dependency;
- the example owns the server package workspace dependency and all host/browser dependencies;
- Better Auth/passkey dependencies are present on the side where their server/client entrypoints
  are used; and
- Typia tooling is configured separately for Node/Vitest library tests and Bun/Vite example code.

## Final verification

Run from a clean state with no reliance on stale build output:

```sh
pnpm install
pnpm --filter @umkehr/crdt-server-with-auth typecheck
pnpm --filter @umkehr/crdt-server-with-auth test
pnpm --filter @umkehr/example-notes-with-auth typecheck
pnpm --filter @umkehr/example-notes-with-auth build
pnpm --filter @umkehr/example-notes-with-auth test:e2e
pnpm typecheck
pnpm typecheck:examples
pnpm build
```

Inspect the final dependency/runtime boundary:

```sh
rg -n "Bun\.|bun:|react|vite|playwright|nodemailer" packages/crdt-server-with-auth/src
rg -n "react-crdt-server-with-auth|example-react-crdt-server-with-auth" \
  package.json pnpm-workspace.yaml pnpm-lock.yaml packages examples
```

The first scan may find documentation/type names containing ordinary words only if intentional; it
must find no runtime imports or globals. The second should find no active old package/path
references.

Acceptance requires all of the following:

- Node-hosted Vitest can import the package root and execute the server library tests;
- the library root has no side effects and no Bun/runtime host types;
- the Bun example uses only public library exports;
- one Bun SQLite database still backs Better Auth and CRDT data;
- migrations remain compatible with an existing database created by the old package;
- all server unit/integration behavior remains covered;
- the complete Playwright account/document/public-read flow passes;
- local development remains one command with the same browser/server ports; and
- only the example contains client UI and deployment concerns.
