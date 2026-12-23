# Plan: Shared Server-Sync Architecture and Automatic Notes Persistence

Date: 2026-07-18

## Goal

Remove the manual Save model from `examples/notes-with-auth` and replace its example-local
persistence/sync implementation with the same architecture used by
`@umkehr/react-crdt-architecture-server`.

Extract the non-React protocol, replica, persistence, and synchronization behavior into a new
package, provisionally named `@umkehr/crdt-server-sync`. Refactor
`@umkehr/react-crdt-architecture-server` into a React and `ServerApp` adapter over that package.
Use the new core from `notes-with-auth` with Better Auth, account partitions, access capabilities,
HTTP provisioning, revocation handling, and periodic inactive-document polling.

## Decisions

The implementation should follow the decisions recorded in `comparison.md`:

- Move the headless controller and protocol/replica code into a new non-React package.
- Persist the current HLC clock with each local replica entry.
- Support generic application metadata through a required typed codec.
- Do not compact consecutive unacknowledged updates in this work.
- Keep one WebSocket only for the active document.
- Synchronize inactive mirrored documents by HTTP polling, initially every five minutes.
- Preserve the current sign-out policy: delete all account-partition records, including retained
  revoked copies, while leaving anonymous documents intact.

Additional implementation choices derived from the task:

- Every accepted textarea input produces a CRDT update and is queued for durable persistence. There
  is no manual commit boundary or debounce-induced data-loss window in this change.
- Local editability and remote write access are separate capabilities. A revoked copy can remain
  locally editable even though it can no longer synchronize.
- Keep the existing whole-string LWW CRDT. This work changes persistence and synchronization, not
  note conflict semantics.
- Keep `ServerApp` source-compatible for existing generic examples where practical.
- Use one shared wire protocol version and message definition rather than making the new controller
  generic over v3/v4.

## Target Package Boundaries

### `@umkehr/crdt-server-sync` (new)

Own non-React, browser/server-shared behavior:

- protocol v4 wire types and validation helpers;
- branch/event/replica types;
- pure replica creation, hydration, materialization, migration, and state transitions;
- explicit persisted HLC state;
- local replica envelope, partition key, and generic metadata codec contracts;
- replica store interface and default IndexedDB implementation;
- per-document serialized persistence queue;
- headless live-sync controller;
- capabilities, remote lifecycle, provisioning, access verification, and close policy contracts;
- HTTP poll request/response types and client polling coordinator; and
- archive conversion helpers that do not depend on React.

The package must not import React, Better Auth, or application UI. If existing wire types currently
come from `@umkehr/react-crdt` or `@umkehr/react-crdt-presence`, move or redefine the neutral data
types in this package and re-export/adapt them from the React packages.

### `@umkehr/react-crdt-architecture-server`

Own React-specific integration:

- `SyncedTransport` adapter around the headless controller;
- React hook/external-store subscriptions;
- presence/status UI adaptation;
- `ServerApp`, `ServerControls`, history, branch, and stale-review UI; and
- the default reference-server identity, document service, and remote binding.

Continue re-exporting moved public types/helpers as compatibility aliases where that avoids
unnecessary downstream churn. New code should import neutral types directly from
`@umkehr/crdt-server-sync`.

### `examples/notes-with-auth`

Continue owning product-specific behavior:

- Better Auth screens/session lifecycle;
- account settings, invitations, grants, and public snapshots;
- authenticated remote document metadata;
- anonymous-document adoption UI;
- explicit offline download action;
- account sign-out confirmation and deletion policy; and
- note editor presentation.

Replace `localDocuments.ts` and `noteSync.ts` with adapters over the shared store/controller, then
delete those modules after legacy data migration and parity tests pass.

## Target Data Model

Add a local envelope around the portable `PersistedServerReplica<TState>`:

```ts
type LocalReplicaKey = {
    partition: string;
    docId: string;
};

type PersistedReplicaEntry<TState, TMetadata> = {
    storageVersion: 1;
    key: LocalReplicaKey;
    replica: PersistedServerReplica<TState>;
    localIdentity: {
        actor: string;
        clock: HLC;
    };
    remote: {
        kind: 'local-only' | 'provisioning' | 'remote' | 'error' | 'revoked';
        capabilities: ServerCapabilities;
        provisioningId: string;
        lastAuthorizedAt?: string;
        error?: string;
    };
    metadata: TMetadata;
    createdAt: string;
    updatedAt: string;
};
```

Use these partitions in notes:

- `anonymous`
- `account:<userId>`

Use `default` for the existing `ServerApp` behavior. Store identity must include the partition and
`docId`; UI filtering alone is not sufficient account isolation.

For authenticated notes:

- keep title in `replica.title`;
- store public visibility and account-facing remote summary fields in typed metadata;
- store `read`, `write`, `presence`, and `admin` in shared capabilities;
- store connection state separately in controller state rather than persisting `connected`; and
- retain stable `actor`, HLC clock, and `provisioningId` through reload/import/adoption.

## Phase 0: Baseline and Contract Tests

Before moving code, establish a passing baseline from the current working tree and add focused
contract tests for behavior that the extraction must preserve.

### Baseline

- Record current test/typecheck/build results for:
  - `@umkehr/react-crdt-architecture-server`;
  - `examples/react-crdt-server`;
  - `@umkehr/crdt-server-with-auth`; and
  - `@umkehr/example-notes-with-auth`.
- Preserve unrelated working-tree changes. The existing offline-support work is source material for
  the migration and must not be reverted.

### Contract coverage

Add fixtures/tests proving:

- a local update changes materialized history and creates one durable unrecorded event;
- persistence completes before an update is reported locally durable;
- two rapid local updates cannot be persisted in reverse order;
- reconnect catches up before flushing pending events;
- duplicate HLC retry does not duplicate an event;
- acknowledgement marks the matching event recorded and updates its server index;
- read-only capability prevents update/branch/presence sends;
- revocation stops live reconnect and remote flush while retaining local state;
- provisioning retains doc ID, event actors, history, title, and idempotency ID;
- account partition deletion leaves anonymous and other account partitions unchanged; and
- no update compaction occurs.

Use protocol and replica fixtures that can run against both the reference and authenticated server
implementations.

## Phase 1: Create the Neutral Package and Unify Protocol v4

### Package scaffold

Create `packages/crdt-server-sync` with:

- package metadata, TypeScript/Vitest configuration, workspace dependencies, build/typecheck/test
  scripts, and public exports;
- no React peer or runtime dependency; and
- submodules/exports for protocol, replica, store, controller, and polling if useful for keeping
  server bundles free of IndexedDB code.

### Shared wire model

Move the common protocol types into the new package:

- client/server hello;
- branch subscribe/update/snapshot/events;
- update, branch, and merge acknowledgements;
- document import;
- schema migration messages;
- presence messages; and
- errors.

Make protocol v4 the single current version. Actor fields are opaque, nonempty CRDT session IDs.
The reference UI may continue generating `<userId>:<sessionId>` actors, but parsing that shape must
not be a protocol validity rule.

Provide shared validation for structural fields and separate app-aware validation for CRDT updates,
schemas, and artifacts. Keep authenticated ownership checks server-side; never trust the message's
`userId` or actor merely because it passed structural validation.

### Migrate consumers

- Replace duplicated protocol declarations in `examples/react-crdt-server/src/protocol.ts` with
  imports/adapters from the new package.
- Replace duplicated declarations in `packages/crdt-server-with-auth/src/protocol.ts` likewise.
- Update `react-crdt-architecture-server` protocol imports and persisted protocol literals to v4.
- Preserve or adapt existing Typia validation at the authenticated server boundary.
- Update protocol fixtures and migration fixtures to v4.

### Completion criteria

- Both servers and the generic browser client use the same wire type source.
- Reference-server workflows still connect and synchronize.
- Authenticated actor binding/claim tests still reject cross-user claims.
- No React package is required by either server merely to consume protocol types.

## Phase 2: Extract the Replica Core

Move non-React replica behavior from `react-crdt-architecture-server` into the new package.

### Types and pure operations

Move or recreate:

- `ServerBranch`, update/merge event, persisted branch, and persisted replica types;
- replica creation and hydration;
- branch materialization and merge preview primitives;
- local/server schema migration;
- stale pending review model/helpers;
- event sorting, equivalence, and statistics; and
- sync/migration state derivation that is not UI-specific.

Add pure operations for:

- applying local CRDT updates;
- receiving branch metadata/events;
- acknowledging updates, branch creation, and merges;
- switching/creating/renaming/merging branches;
- replacing/importing a replica;
- deriving an import/provision payload; and
- computing current pending work.

### HLC ownership

- Persist the HLC clock in `PersistedReplicaEntry.localIdentity.clock`.
- Initialize new entries from their durable actor.
- On load, receive all retained update timestamps into the stored clock as a validation/repair step.
- On remote receipt, advance the clock before publishing a new entry snapshot.
- Preserve original event origins during import and adoption.
- Do not rewrite anonymous actors when associating their sessions with an authenticated user.

### Headless controller

Create one imperative controller per loaded entry. It should:

- own the current entry synchronously;
- serialize all state transitions;
- expose subscriptions/snapshots for UI adapters;
- expose local update and branch commands;
- queue serialized persistence after every durable mutation;
- distinguish `in-memory`, `saving-locally`, and `locally-durable` state; and
- accept remote messages through methods independent of WebSocket APIs.

Do not expose a React `SyncedTransport` from the neutral package. The React package will adapt the
controller's clock, publish, and subscribe methods.

### Compatibility

Retain re-exports from `react-crdt-architecture-server` for existing public materialization,
migration, and replica types. Change internal imports first; defer downstream cleanup.

### Completion criteria

- Replica/controller tests run without React, DOM, or a real socket.
- Existing materialization, migration, branch, and stale-review test cases pass against moved code.
- Local update order and explicit HLC persistence are covered.

## Phase 3: Build the Partitioned Replica Store

### Store contract

Add a generic store interface with:

- `load(key)`;
- `list(partition?)`;
- `save(entry)`;
- `delete(key)`;
- `deletePartition(partition)`;
- `subscribe(listener)`; and
- optional transaction/import helpers required for atomic migration and sign-out.

Require a `MetadataCodec<TMetadata>` that validates, serializes, and hydrates application metadata.
Invalid records should fail per document and remain diagnosable rather than blanking the entire
workspace.

### IndexedDB implementation

- Use `idb` rather than maintaining a second raw IndexedDB wrapper.
- Key entries by partition plus `docId`.
- Implement per-key write queues so an earlier snapshot can never overwrite a later snapshot.
- Return/emit a durability completion only after the IndexedDB transaction completes.
- Support atomic `deletePartition` for sign-out.
- Expose subscription notifications after committed changes.
- Handle blocked, blocking, terminated, quota, and corrupt-record failures explicitly.
- Provide a helper for `navigator.storage.persist()` without making it a load prerequisite.

### Existing generic database migration

Upgrade `umkehr-react-crdt-server-sync` without discarding its current replicas:

- map existing `docId` records into the `default` partition;
- wrap them in the new entry shape;
- reconstruct and persist an explicit clock;
- update the stored wire protocol marker from v3 to v4 without changing event payloads;
- preserve all branch events, schema data, artifacts, and stale-review state; and
- make the migration idempotent.

Avoid the current pattern of clearing replicas as a generic version-upgrade strategy.

### Completion criteria

- Fake IndexedDB tests cover create/list/load/save/delete/partition deletion and migration.
- Rapid saves reload as the newest snapshot.
- Two accounts can store the same `docId` without collision.
- Existing generic example replicas remain readable after upgrade.

## Phase 4: Extract Live Remote Synchronization

Build the headless live-sync engine around the replica controller.

### Remote binding contract

Define injected behavior for:

- whether remote sync is enabled;
- current authenticated/display identity;
- capabilities;
- WebSocket construction from `docId` and actor;
- local-only document provisioning;
- authoritative access verification after ambiguous failures;
- retryable versus terminal close/error classification; and
- optional remote metadata reconciliation callbacks.

The core must not know Better Auth, fixed endpoints, cookies, Vite, or demo login routes.

### Live sync behavior

- Keep at most one socket and one reconnect timer per active controller.
- Send hello, presence, branch subscriptions, and pending work through shared protocol v4.
- Persist catch-up and acknowledgements before advertising updated durability/sync stats.
- Flush unrecorded events only when `write` is allowed.
- Send presence only when `presence` is allowed.
- Allow read-only catch-up without local remote writes.
- Stop reconnecting and flushing after confirmed revocation.
- Keep migration locks, schema mismatch states, branch operations, artifacts, and stale-review
  behavior from the generic implementation.
- Preserve Strict Mode safety in the React wrapper by keeping socket lifecycle outside transient
  effect instances or making controller retain/release idempotent.

### Default reference binding

Move current fixed URL, demo identity, user list/login, and socket-side unknown-document import into
a default binding/service used only by `ServerApp`.

### Authenticated binding

Add a notes-owned binding that:

- enables connection only with a valid Better Auth account session and a mirrored account record;
- creates same-origin `/sync?docId=...&actor=...` sockets;
- uses record capabilities derived from `accessLevel`;
- provisions local-only entries through `POST /api/documents/import` before opening a socket;
- retains and reuses the provisioning ID after failures/reload;
- verifies access through the authenticated document API after ambiguous disconnects; and
- maps confirmed omission/403 or policy close to revoked without deleting the local entry.

### Completion criteria

- The same controller passes against both default and authenticated bindings.
- Read-only and revoked tests prove no remote write/presence leakage.
- Strict Mode creates only one live active-document socket.

## Phase 5: Add HTTP Polling for Inactive Documents

Inactive mirrored documents should not retain WebSockets. Add a shared HTTP polling contract for
known, already-provisioned documents.

### Poll protocol

Define versioned request/response types in `@umkehr/crdt-server-sync` that support:

- document/app/schema identity;
- per-branch last-seen event indexes;
- idempotent pending update/merge/branch operations;
- returned branch metadata and later events;
- acknowledgements for accepted pending operations;
- migration/schema mismatch responses; and
- access/revocation errors.

Prefer one document per poll operation initially. This keeps authorization, payload limits, and
failure isolation simple. Batch transport can be added later without changing replica semantics.

### Server endpoints

- Add a reference-server HTTP poll endpoint using the same store operations as WebSocket sync.
- Add an authenticated poll endpoint guarded by Better Auth and per-document access checks.
- Bind actor to the authenticated CRDT session before accepting pending events.
- Apply the same update validation, schema checks, idempotency, access capabilities, and payload
  limits as live sync.
- Return structured revoked/forbidden results rather than making the client infer them from a
  network error.

Do not create a second event-append implementation in the HTTP handler. Extract shared server sync
operations if necessary so WebSocket and polling paths call the same authorization/storage logic.

### Polling coordinator

- Run one coordinator per application/store, not one timer per row.
- Poll mirrored inactive account documents once after startup/session restoration, every five
  minutes while online, and promptly after the browser returns online.
- Add small jitter so multiple tabs do not poll simultaneously on a fixed boundary.
- Cap concurrency and process each document independently.
- Skip the active document, local-only documents, provisioning documents, revoked documents, and
  account partitions not matching the current session.
- Apply results through the same controller replica transitions and serialized store writes as live
  sync.
- Stop and delete account-partition work immediately on explicit sign-out.

The first implementation should use a five-minute default exposed as configuration for deterministic
tests. Do not add background service-worker sync in this task.

### Completion criteria

- Inactive documents catch up and flush pending work without opening a WebSocket.
- Active-document and polling ownership never overlap.
- Poll authorization and idempotency match WebSocket behavior.
- Fake-timer tests cover startup, five-minute cadence, online wake-up, jitter bounds, and sign-out.

## Phase 6: Refactor `react-crdt-architecture-server`

### React adapter

Replace internal replica/sync ownership in `useServerSync` with the new controller:

- adapt controller clock/publish/subscribe to `SyncedTransport`;
- adapt controller snapshots to existing external stores;
- keep presence/status integration;
- keep `saveHistory` wired to controller durability; and
- ensure Provider history and transport publication result in one coherent serialized replica save.

Export a lower-level React API, such as `useServerReplica`, that accepts an already loaded entry,
store, remote binding, and metadata codec without rendering `ServerApp`.

### `ServerApp` compatibility

Rebuild `ServerApp` using:

- the default partition/store;
- default reference-server binding;
- existing demo user/session UI;
- existing document manager and archive UI; and
- current branch/history/stale-review controls.

Preserve current top-level props and behavior unless a breaking change is unavoidable. Document any
intentional API migration and provide compatibility re-exports.

### Downstream verification

Run the generic server-mode examples (`app-todos`, `app-whiteboard`, `app-rich-notes`, and
`app-block-notes`) against the refactored package. Confirm existing local data, branches, migrations,
presence, history, artifacts, and stale-review UI still work.

### Completion criteria

- `react-crdt-architecture-server` no longer owns duplicate protocol/replica/persistence logic.
- `ServerApp` is a convenience composition, not the only entry point.
- Existing generic examples retain their behavior and local data.

## Phase 7: Migrate `notes-with-auth` Storage and Document Services

### Notes metadata and store

- Define `AuthenticatedNoteMetadata` and its strict codec.
- Configure the shared IndexedDB store for anonymous/account partitions.
- Replace document list reads/subscriptions with the shared store.
- Reconcile Better Auth `/api/documents` summaries into remote metadata/capabilities without making
  the API a prerequisite for rendering local documents.
- Preserve explicit Download and Sync to account actions.

### Legacy database importer

Add a one-time importer from `umkehr-notes-with-auth`:

1. Validate each legacy `LocalDocumentRecord` with the existing parser.
2. Select `anonymous` or `account:<userId>` partition.
3. Create one generic `main` branch and copy the materialized history.
4. Convert `serverEvents` to recorded generic update events.
5. Convert `pendingUpdates` to unrecorded events using the actor from each HLC timestamp and stable
   temporary indexes after the known tip.
6. Preserve `lastSeenEventIndex`, mirrored/downloaded state, title, actor, explicit clock,
   provisioning ID, lifecycle, access/public metadata, timestamps, last authorization, and error.
7. Verify that history updates are represented by recorded or pending events. Never silently drop
   content if a legacy record is inconsistent.
8. Save, reload, and validate the new entry before marking that record migrated.

Put the importer and the legacy record/archive codec in a dedicated
`legacyNotesPersistenceMigration.ts` module so `localDocuments.ts` can later be deleted without
removing migration compatibility. The importer must be idempotent and restartable. Keep the legacy
database until all valid records are confirmed in the new store. Do not delete or rewrite a legacy
record on partial failure.

### Sign-out/account switching

- Preserve the current pending-document warning/export flow.
- Complete remote sign-out first.
- Atomically delete the matching `account:<userId>` partition and actor/account settings.
- Leave `anonymous` untouched.
- Stop the active controller and polling coordinator before deletion.
- Never list another account's partition during auth transitions.

### Completion criteria

- Existing offline/authenticated/revoked documents survive migration with identical text and sync
  state.
- Interrupted migration and provisioning are retryable.
- Account switching cannot expose or overwrite another partition.

## Phase 8: Convert the Note Editor and Remove Save

### React CRDT runtime

Add a minimal authenticated-notes React runtime using the shared React CRDT Provider/editor context.
Keep the existing data-side `authenticatedNotesApp` definition shared with the server.

The textarea should:

- render the current CRDT string from editor context;
- submit each accepted `input` value as a root-string LWW update;
- update immediately in memory;
- enter the controller's unrecorded event log;
- persist through the serialized queue; and
- synchronize automatically through active WebSocket or inactive polling.

Do not debounce or compact updates in this task.

### Status/UI

Remove the Save button, Save icon import, `savedLocally` flag, `dirty` draft protection, and manual
`requestSync` call.

Derive status from actual controller/store state:

- `Saving locally` while the IndexedDB write is in flight;
- `Pending sync` after local durability with unrecorded remote work;
- `Synced` when writable remote work is acknowledged;
- `Saved locally` for anonymous/local-only documents;
- `Backend unavailable` when durable work is pending and the binding is offline;
- `Read only` for remote read capability without write; and
- `Sync disabled` for revoked local copies.

The UI must never show `Saved locally` before the persistence transaction completes.

### Read-only and revocation

- Render read-only remote documents without allowing Provider mutation commands.
- Also enforce `write: false` in the core so UI mistakes cannot flush.
- Keep revoked copies locally editable under current product policy, but never reopen live/poll sync.
- Preserve backup/export access for revoked copies.

### Tests

Replace Save-click assertions with tests that prove:

- input automatically calls the shared editor/controller update path;
- rapid input persists the newest value in order;
- reload immediately after durability restores the latest text;
- offline input becomes locally durable and later synchronizes;
- late catch-up does not overwrite a newer local CRDT result;
- read-only documents cannot mutate;
- revoked documents retain local edits without remote sends; and
- there is no button named Save in the document editor.

Update Playwright flows to type, wait for `Saving locally` to resolve, and reload without clicking
Save.

### Completion criteria

- Normal editing has no manual Save action or in-memory-only draft boundary.
- Every accepted edit is represented in CRDT history and the durable outbox.
- Existing authenticated, anonymous, adoption, download, revocation, public snapshot, and mobile
  flows pass.

## Phase 9: Remove Transitional Implementations

After the migrated editor and polling path pass all verification:

- delete `examples/notes-with-auth/src/client/localDocuments.ts`;
- delete `examples/notes-with-auth/src/client/noteSync.ts`;
- remove their tests or migrate useful fixtures to the shared package/adapter tests;
- stop writing the notes-specific archive format after shared archive migration is verified, but
  retain a read-only legacy importer so previously exported backups remain usable;
- remove any development flag selecting old versus new sync;
- remove duplicated protocol/type definitions left in either server;
- update package dependencies and lockfile; and
- update README architecture/setup/verification documentation.

Do not run old and new sync controllers for the same document during rollout. A development flag may
select one implementation, but ownership must be exclusive.

## Verification Matrix

### New core package

Run:

```sh
pnpm --filter @umkehr/crdt-server-sync test
pnpm --filter @umkehr/crdt-server-sync typecheck
pnpm --filter @umkehr/crdt-server-sync build
pnpm --filter @umkehr/crdt-server-sync pack:check
```

Cover protocol validation, replica transitions, HLC persistence, store ordering/partitioning,
controller reconnect/ack behavior, polling, migrations, and archive conversion.

### Generic React architecture

Run:

```sh
pnpm --filter @umkehr/react-crdt-architecture-server test
pnpm --filter @umkehr/react-crdt-architecture-server typecheck
pnpm --filter @umkehr/react-crdt-architecture-server build
pnpm --filter @umkehr/react-crdt-architecture-server pack:check
```

Also run the existing integration/E2E suites that exercise server mode and verify at least one full
reference-server workflow with two clients, offline edits, reconnect, branches, and migration.

### Authenticated server and notes app

Run:

```sh
pnpm --filter @umkehr/crdt-server-with-auth test
pnpm --filter @umkehr/crdt-server-with-auth typecheck
pnpm --filter @umkehr/crdt-server-with-auth build
pnpm --filter @umkehr/example-notes-with-auth test
pnpm --filter @umkehr/example-notes-with-auth typecheck
pnpm --filter @umkehr/example-notes-with-auth build
pnpm --filter @umkehr/example-notes-with-auth test:e2e
```

Add authenticated HTTP poll integration tests for read, write, idempotency, actor claims, schema
mismatch, payload limits, and revocation.

### Browser scenarios

Verify with Playwright on desktop and mobile widths:

1. Create an anonymous note, type without Save, reload, and retain text.
2. Sign in and explicitly adopt it without changing document/event/actor IDs.
3. Edit an authenticated document offline, reload, reconnect, and receive acknowledgement.
4. Edit two clients concurrently and observe the existing whole-string LWW result.
5. Download a remote-only document without opening it, then open it with the backend unavailable.
6. Leave a mirrored document inactive, change it elsewhere, wait on a shortened test poll interval,
   and observe local catch-up without a WebSocket.
7. Revoke a writer, retain/edit/export the local copy, and confirm no further live or poll writes.
8. Sign out with pending documents, export if desired, complete sign-out, and confirm the account
   partition is deleted while anonymous documents remain.
9. Open a read-only document and confirm no write or presence messages are emitted.
10. Confirm the active editor creates one WebSocket under React Strict Mode and inactive documents
    create none.

## Completion Criteria

- `notes-with-auth` has no manual document Save button or unsaved React-only draft state.
- Every accepted note edit is immediately represented in local CRDT history and durably persisted
  through a serialized queue.
- The notes app no longer owns a second replica/outbox/WebSocket implementation.
- `@umkehr/crdt-server-sync` is the shared non-React owner of protocol, replica, persistence
  contracts, live sync, and polling behavior.
- `@umkehr/react-crdt-architecture-server` uses the shared core while preserving existing
  `ServerApp` workflows and stored replicas.
- Active documents use one WebSocket; inactive mirrored documents use periodic HTTP polling and no
  WebSockets.
- Better Auth identity, access levels, provisioning, revocation, account partitions, and sign-out
  deletion are enforced without entering the neutral core as product-specific dependencies.
- Existing generic and authenticated unit, integration, typecheck, build, packaging, and E2E suites
  pass.
- Legacy notes and generic IndexedDB records migrate idempotently without silent content loss.
