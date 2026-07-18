# Authenticated CRDT server/client extraction research

Date: 2026-07-17

## Summary

The split is feasible, but moving only `src/client` is not enough to produce an honest server
library. The current workspace package is one composition root containing:

- a Bun/SQLite authenticated CRDT server;
- a React authenticated-notes application;
- the data-only authenticated-notes app definition used by both sides;
- Vite and browser entrypoints;
- Playwright configuration and an end-to-end test; and
- server migration, operator, and development executables.

The recommended end state is two workspace packages:

```text
packages/<authenticated-crdt-server>/
  reusable Bun server library, migrations, server tests, optional server CLIs

examples/<authenticated-notes-example>/
  React UI, authenticated-notes definition, server composition entrypoint,
  Vite config, Playwright config, and end-to-end tests
```

The example should depend on the server package and pass its app definitions into a side-effect-free
server factory. The server package must not import the authenticated-notes definition, React,
React DOM, Lucide, Vite, Playwright, browser CSS, or an HTML entrypoint.

The exact package names and whether the server library is immediately publishable are open product
decisions. Those decisions should be made before moving files because they determine package paths,
exports, scripts, README ownership, and lockfile importer names.

## Current package shape

`examples/react-crdt-server-with-auth/package.json` is a private package named
`@umkehr/example-react-crdt-server-with-auth`. It has no `main`, `types`, `exports`, or `files`
fields and does not emit JavaScript. It is currently an executable example, not a consumable
library.

Its scripts mix unrelated roles:

| Script | Current responsibility |
| --- | --- |
| `dev` | Starts the Bun server and Vite client together. |
| `dev:server` | Executes `src/server/index.ts`. |
| `dev:client` | Starts Vite. |
| `dev:e2e-server` | Migrates and starts the server. |
| `dev:e2e-client` | Starts Vite on the Playwright port. |
| `build` | Typechecks all server/client source and builds the Vite application. |
| `migrate` | Applies server migrations. |
| `operator` | Runs the database operator CLI. |
| `test` | Runs Bun server tests. |
| `test:e2e` | Runs the React/server Playwright flow. |

The root workspace already includes both `packages/*` and `examples/*`, so creating one package in
each location needs no workspace-glob change. It will require two lockfile importers and updated
filter commands.

### Browser-owned files

These files are exclusively client/example concerns and can move together:

- `src/client/App.tsx` (847 lines);
- `src/client/NoteEditor.tsx` (185 lines);
- `src/client/authClient.ts`;
- `src/client/main.tsx`;
- `src/client/styles.css`;
- `index.html`;
- `vite.config.ts`;
- `playwright.config.ts`; and
- `tests/e2e/account-documents.spec.ts`.

The corresponding package-only dependencies are `react`, `react-dom`, `lucide-react`, `vite`,
`@playwright/test`, `@types/react`, and `@types/react-dom`. Better Auth's browser entrypoints and
`@better-auth/passkey/client` are also client dependencies, although the server package separately
needs Better Auth and the passkey server plugin.

### Server-owned files

Everything under `src/server` is server-side. It uses `bun:sqlite`, `Bun.serve`, Bun tests, Node
crypto/buffer APIs, Better Auth, Nodemailer, and the CRDT data packages. It has no React import.
`typiaPlugin.ts`, `bunfig.toml`, and the three SQL migrations are also server-owned.

Server code is already reasonably modular below the process entrypoint. Services such as
`AccessService`, `DocumentRepository`, `ServerStore`, `ServerAppRegistry`,
`BranchSnapshotService`, request handlers, and `createSyncRuntime` take their dependencies through
constructors or function parameters. This makes extraction practical without redesigning the
domain model.

The exceptions are executable files with import-time side effects:

- `src/server/index.ts` reads environment configuration, opens the database, constructs every
  service, reconciles snapshots, starts an interval, calls `Bun.serve`, and logs immediately.
- `src/server/migrate.ts`, `src/server/cli.ts`, and `src/server/generateAuthMigration.ts` execute
  immediately when imported.

A library root must not re-export those modules directly. Importing the package must not open a
database, start a server, read environment variables, or schedule an interval.

## Coupling that crosses the proposed boundary

### The authenticated-notes definition

`src/app/authenticatedNotes.ts` is data-only, but it is application-specific. It defines the
`authenticated-notes` app ID, string state, schema version, Typia schema, validator, initial state,
and schema fingerprints.

It is imported by:

- the React app when creating and hydrating documents;
- `NoteEditor` when speaking protocol v4;
- server startup to build `ServerAppRegistry`; and
- the snapshot/public-document server tests as a fixture.

This file should belong to the standalone authenticated-notes example, not the generic server
library. The server library should accept `CrdtAppDefinition[]` from its consumer. Server unit tests
should define a small test fixture locally rather than make the library depend back on an example.

This also preserves the architectural rule established by the snapshot work: server app
registration is data-only and must never import a React renderer.

### Server startup is hardcoded to one application

`src/server/index.ts` currently constructs:

```ts
const appRegistry = new ServerAppRegistry([authenticatedNotesApp]);
```

Once the app definition moves to the example, the server needs a callable composition API. A
reasonable initial surface is:

```ts
export type AuthenticatedCrdtServerOptions = {
    config: ServerConfig;
    apps: CrdtAppDefinition<unknown>[];
    emailSender?: EmailSender;
};

export function createAuthenticatedCrdtServer(
    options: AuthenticatedCrdtServerOptions,
): AuthenticatedCrdtServer;
```

The returned object should expose the active Bun server and an explicit `stop()`/`close()` that
clears session revalidation and closes resources owned by the factory. If tests or embedders need
to mount the routes in another Bun server, a lower-level handler/runtime constructor may be more
useful than making `Bun.serve` inseparable from construction.

The example composition entrypoint would parse its environment, pass `[authenticatedNotesApp]`,
and log the listening URL. That entrypoint is also the natural owner of the development defaults
that currently assume a Vite client at `localhost:5173`.

### Better Auth client type inference

`src/client/authClient.ts` has a type-only import of `Auth` from `../server/auth` for
`inferAdditionalFields<Auth>()`. After the split, this cannot remain a relative import.

Options are:

1. Export the server's `Auth` type from a supported package subpath and let the example take a
   type-only dependency on it.
2. Export a narrow Better Auth contract intended for client inference, avoiding imports from a
   module whose declaration surface mentions `bun:sqlite` and server services.
3. Declare the two additional user fields (`archivedAt` and `profileComplete`) in the client
   configuration rather than infer from the server factory type.

Option 2 gives the cleanest long-term contract. Option 1 is the smallest behavior-preserving move,
but it exposes a large Better Auth implementation type and may make client typechecking resolve
Bun-only declarations. This needs a compile check in the extracted example.

### URLs and deployment configuration

The browser uses same-origin relative `/api`, `/sync`, and public snapshot URLs. Vite proxies those
paths to the Bun server. This is a good example concern and can move unchanged.

`serverConfigFromEnv` currently defaults `baseUrl`, trusted origins, RP ID/origin, and RP name for
the current example. A reusable library can continue to offer an environment parser, but these
client-specific defaults should either:

- move into the example composition layer; or
- remain explicitly documented as local-development defaults that consumers must override.

The first option makes the library less surprising. The same `ServerConfig` still correctly owns
auth base URL, trusted origins, and WebAuthn settings because they affect server security.

### Invitations point at the browser application

Account recovery and document invitation URLs are built with `new URL('/', config.baseUrl)`.
This assumes the browser application is at `/` on the configured public origin. Extraction does
not require changing this behavior, but a reusable server will eventually need either a configurable
client URL/path or injected invitation URL builders. This is a server-to-client contract, not a
reason to retain React code in the server package.

## Recommended package layout

Names below are illustrative until the naming question is resolved:

```text
packages/react-crdt-server-with-auth/
  package.json
  README.md
  tsconfig.json
  bunfig.toml
  typiaPlugin.ts
  src/
    index.ts                 # side-effect-free public exports
    server.ts                # server/runtime factory
    access.ts
    api.ts
    appRegistry.ts
    auth.ts
    authHandler.ts
    config.ts
    database.ts
    documentApi.ts
    documents.ts
    email.ts
    http.ts
    migrations.ts
    migrations/*.sql
    protocol.ts
    publicDocumentApi.ts
    snapshots.ts
    store.ts
    sync.ts
    types.ts
    *.test.ts

examples/react-crdt-authenticated-notes/
  package.json
  README.md
  .env.example
  index.html
  vite.config.ts
  playwright.config.ts
  tsconfig.json
  src/
    authenticatedNotes.ts
    client/
      App.tsx
      NoteEditor.tsx
      authClient.ts
      main.tsx
      styles.css
    server.ts               # calls the server package factory
  tests/e2e/account-documents.spec.ts
```

Migration and operator commands can take either of two shapes:

- Library-owned binaries/subpath exports, with the example scripts invoking them.
- Thin example entrypoints that call reusable `migrate`, operator, and migration-generation
  functions exported by the library.

The second shape avoids hidden executable side effects in package modules and lets an embedding
application supply configuration consistently. The operator's actual domain operations should be
refactored out of its current top-level CLI before being exported.

## Server library exports and build

At minimum, consumers need:

- the server/runtime factory;
- `ServerConfig` and configuration parsing/validation;
- `ServerAppRegistry` or an `apps` option on the factory;
- migration application support;
- `Auth` or a narrow client auth contract; and
- protocol/public snapshot types that a client may need.

Internal repositories and handlers do not all need to become a stable public API simply because
their files move. Prefer a small root export and explicit subpaths only where there is a known
consumer. In particular, avoid exporting an executable entrypoint from the root.

If this becomes a normal package under `packages/*`, repository convention is to emit `dist`,
declare `main`/`types`/`exports`, include `files`, provide `build`, `typecheck`, `test`, and
`pack:check`, and let the root `build` include it. This package is intentionally Bun-specific, so
its engine/runtime documentation should say so; making it server-only does not imply making it
Node-portable.

There is one non-TypeScript build hazard: `loadMigrations()` resolves `./migrations/` relative to
`import.meta.url`, while `tsc` does not copy `.sql` assets. A built/published library must copy the
SQL directory into `dist` or embed/export the migrations in generated TypeScript. A source-only
private workspace package avoids that immediate issue but is not consumable outside Bun's
TypeScript loader.

The current Typia Bun preload must also follow whichever package executes server tests and runtime
code. Its path in `bunfig.toml` changes if `typiaPlugin.ts` moves under `src` or if the example is
the process entrypoint. Verification must include a fresh package install/build, not only tests
against source paths.

## Dependency ownership

Expected server package runtime dependencies:

- `@better-auth/passkey`;
- `better-auth`;
- `@umkehr/branches`;
- `@umkehr/crdt`;
- `@umkehr/crdt-app`;
- `nodemailer`; and
- `typia`/`bun-plugin-typia` as required by the actual runtime build arrangement.

Expected example runtime dependencies:

- the new server package;
- `@better-auth/passkey` for its client plugin;
- `better-auth` for browser client creation;
- `@umkehr/crdt-app` for definition fingerprinting and public snapshot hydration;
- `react`;
- `react-dom`; and
- `lucide-react`.

The example retains Vite, Playwright, React type packages, and its browser TypeScript configuration.
The server package retains Bun and Nodemailer types. The extracted TypeScript projects should not
share one config with both DOM and Bun globals unless a specific source file needs both.

## README and script ownership

The current README mixes server API/security/operations with instructions for the notes UI. It
should be split rather than copied wholesale.

The server library README should cover:

- capabilities and supported Bun/SQLite deployment shape;
- configuration and security windows;
- access levels and HTTP/WebSocket contracts;
- public snapshot caching and its ten-minute revocation limitation;
- migrations and operator operations;
- application registration; and
- embedding/startup examples using the public factory.

The example README should cover:

- starting the Vite UI plus composed server;
- local email capture and magic-link/passkey flows;
- the authenticated-notes behavior;
- development ports/proxying; and
- end-to-end verification.

The convenient one-command development experience should remain in the example. A user should be
able to run its `dev` script and get both processes just as today. Server-only unit tests,
typechecking, and packaging belong to the server package; browser build and Playwright belong to
the example.

## Test migration and verification

Move all current `src/server/*.test.ts` tests with the server implementation. Replace imports of
the example's authenticated-notes definition in `snapshots.test.ts` and
`publicDocumentApi.test.ts` with a package-local test app fixture.

Keep `tests/e2e/account-documents.spec.ts` with the standalone example. It is a true integration
test across both packages: it exercises magic links, profile setup, passkeys, document creation,
WebSocket editing, public visibility, anonymous HTTP snapshots, desktop rendering, and mobile
rendering. Its Playwright web servers should invoke the example's composed server entrypoint and
Vite app.

Add extraction-specific coverage:

- Importing the server package root has no side effects.
- The server factory accepts an injected app definition and rejects an unregistered document app
  exactly as today.
- The factory can shut down its interval, Bun server, and owned database cleanly.
- The example typechecks its Better Auth client contract without importing a private server source
  path.
- A built package includes and can load all SQL migrations.
- `npm pack --dry-run` contains only intended server artifacts if the library is publishable.

Suggested final commands, adjusted for the chosen names:

```sh
pnpm --filter @umkehr/<authenticated-crdt-server> test
pnpm --filter @umkehr/<authenticated-crdt-server> typecheck
pnpm --filter @umkehr/<authenticated-crdt-server> build
pnpm --filter @umkehr/<authenticated-crdt-server> pack:check
pnpm --filter @umkehr/example-<authenticated-notes> typecheck
pnpm --filter @umkehr/example-<authenticated-notes> build
pnpm --filter @umkehr/example-<authenticated-notes> test:e2e
```

Also run the root package build/typecheck commands so the new `packages/*` library participates in
the same checks as other publishable packages.

## Implementation order

1. Decide package names, location, and publication intent.
2. Extract a side-effect-free server factory while everything remains in the current package; make
   the existing server entrypoint call it and keep tests green.
3. Separate executable migration/operator logic from importable functions.
4. Create the server package, move server source/tests/config/assets, establish exports/build, and
   verify migration asset loading.
5. Create the standalone example package and move the React/Vite/Playwright files plus
   `authenticatedNotes.ts` into it.
6. Add the example server composition entrypoint and resolve the Better Auth client type contract.
7. Split README/config/dependencies/scripts, update the lockfile, and run unit, build, pack, and E2E
   verification.

Keeping the factory extraction separate from filesystem moves makes behavior changes reviewable.
The final split should preserve the existing API paths, protocol v4 behavior, database schema,
security behavior, cache headers, and user-visible example flow.

## Risks and non-goals

- Do not make the server import the example app just to preserve snapshot registration; that
  reverses the desired dependency direction.
- Do not duplicate the authenticated-notes definition between server and client. Fingerprint drift
  would break document creation, sync, or public snapshot hydration.
- Do not turn every internal server module into public API during extraction.
- Do not redesign the account/document API or WebSocket protocol as part of the package move.
- Do not claim Node or multi-process support. The implementation is Bun/SQLite and intentionally
  supports one server process.
- Preserve SQL migration identity and ordering. Moving migration assets must not cause already
  applied migrations to be renamed or reapplied.
- Preserve the current public snapshot caching contract and accepted ten-minute edge staleness.
- Watch generated declaration files for accidental client exposure to `bun:sqlite`, Nodemailer, or
  large Better Auth implementation types.

## Open questions

1. **What are the two package names?** A clear default would be a server library under
   `packages/react-crdt-server-with-auth` and an example such as
   `examples/react-crdt-authenticated-notes`. Reusing the current name for either side makes the
   other side harder to name and can confuse existing filter commands.
    - server library `packages/crdt-server-with-auth`
    - example app `examples/notes-with-auth`
2. **Is the server library intended to be published now?** If yes, it needs a stable minimal export
   surface, compiled output, copied/embedded SQL assets, package metadata, `pack:check`, and runtime
   documentation. If no, it can initially remain private, but it should still have a real package
   boundary and side-effect-free imports.
    - we can wait on that
3. **Should `createAuthenticatedCrdtServer` own `Bun.serve` and the database, or should the core
   library expose a Fetch/WebSocket runtime that an application mounts?** The former is simpler;
   the latter is more reusable and easier to test. Both can be offered, with the high-level factory
   built on the lower-level runtime, if there is a concrete embedding use case.
    - let's make the server library indepentent of Bun
4. **Where should server executables live?** Decide whether migration/operator commands are package
   binaries or example-owned wrappers around library functions. The current top-level CLI modules
   should not be public imports in either case.
    - they live in the example app
5. **What is the supported Better Auth client typing contract?** A narrow, browser-safe contract is
   preferable to requiring the example to import the full server `Auth` type, but it is a small
   additional API design task.
    - use your judgement
6. **Should invitation URLs remain rooted at `config.baseUrl`, or should consumers inject a client
   application URL/path or URL builders?** Root-relative links preserve current behavior but limit
   embedding the server behind a distinct application path or origin.
    - lets allow consumers to provide a url builder fn
7. **Should local Vite defaults remain in `serverConfigFromEnv`?** Moving them to the example makes
   the library configuration less application-specific, but changes what happens when consumers
   omit environment values.
    - move to the example
8. **Does the server package expose low-level repositories/handlers, or only the high-level runtime,
   configuration, app registry, migration functions, and shared protocol types?** The latter is the
   safer initial public surface.
    - let's go with safe
