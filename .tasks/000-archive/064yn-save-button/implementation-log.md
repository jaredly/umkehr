# Implementation Log: Shared Server Sync and Automatic Notes Persistence

## 2026-07-18

### Phase 0: Baseline

- Confirmed the worktree is clean at implementation start; the prior `notes-with-auth`
  offline-support work is committed and available as the migration baseline.
- Created this log before implementation changes.
- Baseline verification passed:
  - `@umkehr/react-crdt-architecture-server`: 6 files / 24 tests and typecheck;
  - reference CRDT server: 19 Bun tests and typecheck;
  - `@umkehr/crdt-server-with-auth`: 12 files / 37 tests and typecheck; and
  - `@umkehr/example-notes-with-auth`: 3 server tests, 2 client files / 8 client tests, and
    typecheck.
- The authenticated and notes baselines rebuild the private server bundle as part of typecheck;
  this completed successfully.

### Phase 1: Neutral package and protocol v4

- Added `@umkehr/crdt-server-sync` as a non-React workspace package with shared protocol v4 wire
  contracts, neutral server/replica types, and initial protocol-envelope tests.
- Switched the authenticated server, reference server, and React server architecture to the shared
  protocol version constant. Upgraded reference/browser protocol literals and persisted replica
  protocol markers from v3 to v4.
- Kept the existing server Typia validator and browser app-aware parser at their boundaries; the
  shared package supplies the common contract without weakening CRDT/schema validation.
- Verification passed: new package 2 tests/typecheck/build, authenticated server typecheck,
  reference server typecheck, and React architecture 24 tests/typecheck.
- Tooling issue: adding dependencies required a workspace relink. An offline install recreated
  `node_modules` but failed because `dosido@1.1.1` was not cached. Restored dependencies with the
  approved online CI install; no source workaround was required.

### Phases 2-3: Replica core and partitioned persistence

- Added framework-independent replica creation, immediate local update application, explicit HLC
  state, pending event creation, server event merge, acknowledgement, clock repair, and pending
  event derivation.
- Added a headless replica controller with observable durability (`saving`, `durable`, `error`) and
  serialized saves. Rapid edits mutate one in-memory replica and cannot persist in reverse order.
- Added a generic metadata codec and partitioned IndexedDB store keyed by partition plus document
  ID, including committed-change subscriptions and atomic partition deletion.
- Added tests for rapid ordered updates/explicit clocks and equal document IDs in anonymous/account
  partitions. New package now passes 3 files / 4 tests, typecheck, and build.
- Bug found by typecheck: an unconstrained generic state cannot be used as a root CRDT `set` value.
  Constrained only the root-value/controller API to Umkehr's `JsonValue`; portable replica/storage
  types remain generic.
- Test issue: deleting a Fake IndexedDB database in `afterEach` blocked because the store caches its
  live connection. Tests already use UUID database names, so removed the unnecessary deletion
  rather than adding a production-only close API for test cleanup.

### Phase 4: Headless live synchronization

- Added the injected remote binding and headless live controller with one socket/reconnect timer,
  durability-before-flush, protocol v4 hello/subscription/update messages, capability-gated writes
  and presence, acknowledgement persistence, reconnect backoff, and authoritative revocation checks.
- Replaced the notes-specific socket/outbox loop with the shared live controller while retaining
  Better Auth same-origin sockets, access verification, lifecycle mapping, and download behavior.
- Removed the editor Save button and draft boundary. Every textarea change now creates a root CRDT
  update, enters the durable outbox immediately, and requests live sync automatically.
- Bug found during download integration: marking a cache downloaded on `hello` could resolve before
  branch catch-up. Download completion now waits for the server's `branchEvents` response, including
  an empty catch-up response.
- Test issue: an HLC logical counter may reset when physical time advances, so comparing counters
  alone is invalid. The clock persistence test now compares packed HLC timestamps.

### Phase 5: Inactive-document HTTP polling

- Added a versioned shared one-document poll request/response contract, structural request parser,
  controller result application, and one jittered five-minute coordinator with startup and online
  wake-up behavior.
- Added authenticated `POST /api/documents/poll`. It requires a Better Auth session, binds the CRDT
  actor UUID to that account, checks document access/schema, validates updates against the registered
  app schema, and reuses the store's idempotent update/merge append operations.
- Wired one notes coordinator per authenticated workspace. It skips the active document, explicit
  downloads not yet completed, local-only/provisioning/revoked records, caps concurrency at three,
  and stops before account-partition deletion on sign-out.
- Added core fake-timer/acknowledgement tests and authenticated duplicate-HLC integration coverage.
  Core tests pass 4 files / 7 tests; authenticated server tests pass 12 files / 37 tests.
- Build warning: Typia-generated code in the authenticated protocol validator compares a nullable
  presence field against `"string "` (trailing space). The build succeeds, but this upstream codegen
  issue may weaken validation of that presence-only field and should be tracked separately.

### Phases 6-8: React adapter and notes migration

- Exported `useServerReplica` and `createServerReplicaTransport` from
  `@umkehr/react-crdt-architecture-server`. They adapt a shared controller to `SyncedTransport`,
  expose external-store snapshots, keep HLC state coherent, persist Provider publications, request
  live flushes, and forward only newly received remote updates.
- Added the authenticated note metadata codec, account/anonymous partitioned replica adapter,
  restartable lazy import of legacy records, stable actor/HLC/provisioning identity, and controller
  cache. Existing settings and backup codecs remain available through the legacy module.
- Preserved the sign-out policy: remote sign-out completes first, polling stops, then the matching
  account partition and legacy account data are deleted while anonymous records remain.
- Bug found during adoption review: changing an anonymous record to an account scope wrote the new
  partition key without removing the old key. Added atomic two-key `move` support to the shared
  IndexedDB store and reset the old controller cache after the move. A regression test covers it.
- React architecture passes 7 files / 25 tests and typecheck. Notes passes 2 client files / 8 tests
  and typecheck; editor tests assert automatic update publication and absence of a Save button.

### Phase 9: Transitional cleanup and final verification

- Converted the note textarea to the React CRDT Provider and `useServerReplica`; this example now
  exercises the new `react-crdt-architecture-server` API rather than calling root controller updates
  directly. Provider publications persist through `controller.applyUpdates` and request live flushes.
- Renamed the retained compatibility code to `legacyNotesPersistenceMigration.ts` and the active
  Better Auth binding to `authenticatedNoteRemote.ts`. Deleted the old active module names
  `localDocuments.ts` and `noteSync.ts` and documented the shared persistence/sync architecture.
- Added the reference server's `/documents/poll` endpoint using its existing actor convention and
  idempotent store methods. Reference server typecheck and all 19 tests pass.
- Playwright issue: the remote-download test deleted its offline cache from the legacy database,
  leaving the new replica entry intact. Updated it to delete the account-partition key from the new
  database so the test still exercises explicit re-download.
- Refactor bug caught by Playwright: the Provider-backed toolbar referenced the browser global
  `document.title` instead of the current note title. Corrected it to `current.title`.
- Final notes verification passes: 3 Bun server tests, 8 Vitest client tests, typecheck, production
  build, and 4 Playwright workflows. Playwright logs a benign Vite proxy `EPIPE` when a policy-close
  WebSocket is torn down during the revocation scenario; the revocation workflow passes.
- Final package verification passes: shared core 7 tests/typecheck/build, React adapter and existing
  architecture 25 tests/typecheck/build, authenticated server 37 tests/typecheck, and reference
  server 19 tests/typecheck. `git diff --check` passes.
- Verification workaround: running the React package build and notes build concurrently can remove
  the React package's `dist` declarations during notes module resolution because its build starts
  with `clean`. Final dependent builds were run serially and pass; workspace build orchestration
  should preserve dependency order.

### Compatibility note

- Existing `ServerApp` and its internal `useServerSync` implementation remain intact to avoid a
  broad data/UI regression in the generic examples. New integrations use the extracted controller
  through `useServerReplica`; migrating `ServerApp` itself onto that adapter remains follow-up work.
  Protocol version ownership is shared now, but some legacy replica/materialization helpers remain
  as compatibility wrappers in the React package.
