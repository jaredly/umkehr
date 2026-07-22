# Authenticated CRDT server extraction implementation log

## 2026-07-17 - Baseline

- Recorded the dirty worktree and left unrelated task, block-editor, and jigsaw changes untouched.
- Verified the original example: 34 Bun server tests and its TypeScript typecheck passed.

## Phase 1 - Runtime-neutral foundations

- Added structural synchronous SQLite contracts, including immediate transactions, and injected the
  database into the server store.
- Replaced host crypto calls with an injected `ServerCrypto` contract.
- Embedded the three existing SQL migrations under their original stable IDs and exposed migration
  application and startup assertion APIs.

Issues/workarounds:

- Access updates require `BEGIN IMMEDIATE`; the first generic transaction contract omitted that
  behavior. The contract and Node adapter were extended explicitly rather than weakening locking.

## Phase 2 - Host-neutral runtime

- Added a Fetch API runtime with request handling, authenticated sync-upgrade preparation, structural
  WebSocket handlers, and session/document revalidation.
- Removed Bun request, server, and socket types from production library source.

Issues/workarounds:

- Found and fixed an authorization bug in the former upgrade path: access level `none` is a truthy
  string, so unauthorized authenticated users could complete a WebSocket handshake. Upgrade
  preparation now rejects `none` with 403, covered by a regression test.

## Phase 3 - Injected host concerns

- Reduced core configuration to security and policy values.
- Injected invitation URL construction and email delivery; moved environment parsing, SMTP,
  development email capture, Node crypto, listener settings, and database opening into the example.
- Moved operator command behavior into the library while keeping argv, output, and process lifecycle
  in the example CLI.

## Phase 4 - Server-only package

- Created private package `@umkehr/crdt-server-with-auth` with a narrow public entry point and no
  React, Vite, Playwright, Nodemailer, Bun, or example imports in production source.
- Ported server tests to Vitest under Node using a `node:sqlite` adapter. Final result: 10 files and
  33 tests pass.
- Added package composition, migration, deployment, and verification documentation.

Issues/workarounds:

- Importing unbuilt workspace TypeScript bypassed Typia's transform and failed at runtime. The package
  now builds JavaScript with Vite plus `@typia/unplugin`; example scripts prepare that build first.
- Declaration emit could not name Better Auth's transitive pnpm types. Because the package remains
  private, runtime imports use `dist/index.js` while the package `types` condition points at source,
  preserving exact auth/client inference without brittle generated declarations.
- Node reports its expected experimental warning for `node:sqlite` during tests.

## Phase 5 - Standalone example

- Replaced `examples/react-crdt-server-with-auth` with `examples/notes-with-auth` and moved all client,
  Bun composition, Vite, Playwright, SMTP, and executable concerns there.
- Preserved client routes, invitation URLs, migration IDs, operator workflows, Vite defaults, and
  the authenticated notes behavior.
- Verified example config tests, build, typecheck, migration generation, operator migration/find-user
  smoke behavior, and the full Playwright account/document/sync/publication flow.

Issues/workarounds:

- An offline lockfile refresh failed because the existing `dosido` tarball was not cached after
  `node_modules` recreation. A normal approved install restored dependencies and refreshed the lock.
- Sandboxed Playwright attempts could not bind local Bun/Vite ports and surfaced as `EADDRINUSE`.
  Running the local E2E command with approved network/process permissions passed.

## Phase 6 - Final verification

- Passed package-wide builds, library typecheck/tests/build, example config tests/build/typecheck,
  final Playwright E2E, lockfile install, reference scans, server-only import scans, and
  `git diff --check`.
- Active workspace manifests, lockfile, packages, and examples contain no references to the old path
  or package name.

Outstanding external issue:

- `pnpm typecheck:examples` stops in concurrent, unrelated work at
  `examples/app-block-notes/src/BlockNotesPanel.tsx:49`: an `unknown` value is passed where
  `BlockRichText` is required. `@umkehr/example-notes-with-auth` typechecks independently.
