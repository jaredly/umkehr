# Persistence Architecture Comparison and Migration Path

Date: 2026-07-18

## Executive Summary

The current `notes-with-auth` work and `@umkehr/react-crdt-architecture-server` implement the same
fundamental local-first loop in different shapes:

1. retain a materialized CRDT history in the browser;
2. retain server events and unacknowledged local events;
3. persist the browser replica in IndexedDB;
4. catch up from a server event index;
5. send pending updates with stable HLC timestamps; and
6. mark them recorded after an acknowledgement.

The generic architecture has the stronger CRDT/sync model: immediate editor updates, complete
branch replicas, event-based pending state, schema migration, artifacts, presence, and stale-work
review. The authenticated example has the stronger product/security model: anonymous documents,
account partitioning, Better Auth identity, access levels, revocation, explicit provisioning,
remote-only download, sign-out deletion, and per-document backup.

The preferred result is not to add more behavior to `notes-with-auth/src/client/localDocuments.ts`
and `noteSync.ts`. Modify `react-crdt-architecture-server` so its replica and sync machinery can be
used without its `ServerApp` shell, then express the authenticated behaviors as adapters and local
metadata around that shared replica.

The central design change is to separate three concerns that are currently combined:

- **Replica core:** CRDT histories, branch/event log, HLC, pending events, materialization, and
  acknowledgement.
- **Remote binding:** protocol, socket creation, authenticated identity, capabilities,
  provisioning, access verification, and reconnection policy.
- **Application shell:** login, document list, account settings, access management, and editor UI.

`react-crdt-architecture-server` should own the first, provide configurable primitives for the
second, and leave the third to `ServerApp` or `notes-with-auth`.

## Current Architectures

### `notes-with-auth`

The in-progress implementation stores one `LocalDocumentRecord` per `docId` in the
`umkehr-notes-with-auth` IndexedDB database. The record mixes five categories of data:

- document/app data: title and `CrdtLocalHistory<string>`;
- sync data: server events, pending updates, cursor, HLC clock, and actor ID;
- remote lifecycle: local-only, provisioning, synced, sync-error, or revoked;
- authorization metadata: anonymous/account scope, account user ID, access level, public flag,
  download state, and last authorization time; and
- UI/operations: error text, provisioning ID, timestamps, and backup representation.

`NoteEditor` owns an additional in-memory text draft. Save converts the draft to a root-string CRDT
update through `saveLocalText`. `noteSync.ts` is a document-scoped WebSocket controller that loads
the record from IndexedDB, subscribes to `main`, merges later server events, and sends the first
pending update until it is acknowledged.

Relevant files:

- `examples/notes-with-auth/src/client/localDocuments.ts`
- `examples/notes-with-auth/src/client/noteSync.ts`
- `examples/notes-with-auth/src/client/NoteEditor.tsx`
- `examples/notes-with-auth/src/client/App.tsx`

### `react-crdt-architecture-server`

The generic package stores a `PersistedServerReplica<TState>` per `docId` in the
`umkehr-react-crdt-server-sync` IndexedDB database. A replica contains app/schema identity, all
known branches, materialized history per branch, branch metadata, server cursors, recorded and
unrecorded events, stale-review state, artifacts, and the active branch.

`ServerApp` owns startup, demo login, document selection, local replica creation, and the React
provider. `useServerSync` owns an active replica in refs, exposes a `SyncedTransport`, persists
changes, connects to the reference server, catches up, flushes all unrecorded branch events, and
handles acknowledgements, presence, branches, and migration.

Relevant files:

- `packages/react-crdt-architecture-server/src/persistence.ts`
- `packages/react-crdt-architecture-server/src/types.ts`
- `packages/react-crdt-architecture-server/src/useServerSync.ts`
- `packages/react-crdt-architecture-server/src/ServerApp.tsx`

## Side-by-Side Comparison

| Area | `notes-with-auth` current work | `react-crdt-architecture-server` | Target |
| --- | --- | --- | --- |
| State type | Hard-coded `string` | Generic `TState` | Generic `TState` |
| Local edit boundary | Manual Save creates root `set` | Provider immediately creates CRDT updates | Immediate provider/transport update |
| Local durable unit | `LocalDocumentRecord` | `PersistedServerReplica<TState>` | Replica plus local metadata envelope |
| IndexedDB key | `docId` | `docId` | Partition plus `docId` |
| Browser identity | Per-document anonymous actor or per-account actor | One stored demo user plus URL session actor | Injected durable actor, independent of auth session |
| HLC storage | Explicit `clock` in each record | Reconstructed from actor and retained events | Core-owned clock; persist it explicitly or guarantee reconstruction |
| Branches | Only `main` | Complete branch graph | Complete branch graph |
| Pending data | Separate `pendingUpdates` array | Unrecorded `ServerBranchEvent`s | Unrecorded events |
| Recorded data | Separate `serverEvents` array | Same event array with `recorded` flag | Same event array with `recorded` flag |
| Catch-up | One document cursor | Cursor per branch | Cursor per branch |
| Ack identity | HLC timestamp | HLC timestamp or merge ID | Existing generic behavior |
| Offline creation | Supported before login | Supported only after demo identity bootstrap | Supported with anonymous actor and no remote binding |
| Unknown document upload | Authenticated HTTP provisioning | WebSocket `unknownDocument` then import | Pluggable provisioning strategy |
| Remote discovery | Better Auth `/api/documents` | Reference `/documents` | App-supplied document service |
| Download for offline | Explicit row action/open | Opening creates/loads replica and catches up | Explicit `mirror`/download operation |
| Access control | `read`/`write`/`admin`, public, revocation | No authorization model | Injected capabilities and revocation policy |
| Read-only sync | Example avoids writes/presence by access level | Assumes writable identity | Core gates publish/flush/presence by capability |
| Sign-out | Deletes account-scoped replicas and actor setting | Clears demo user only | Store partition policy supplied by app |
| Account switching | Filters records by stored scope | One global identity and unpartitioned replicas | Partitioned storage |
| Presence | Minimal hello; no rendered presence UI | Full presence/status transport | Optional, capability-gated |
| Schema migration | No client migration path in example controller | Local and coordinated server migration | Reuse generic implementation |
| Artifacts | Provision payload uses empty artifacts | Persisted and synchronized | Reuse generic implementation |
| Stale pending review | Not implemented | Auto-merge or manual review | Reuse generic implementation |
| Export/import | Notes-specific record JSON | Generic document archive from `ServerApp` | Export shared replica plus app metadata |
| Storage validation | Explicit record shape/history validation | Normalization, hydration, and migration after typed cast | Add a public validated codec/migrator |
| Change notification | Window event causes list reload | Internal stores and explicit list refresh | Store-level subscription API |
| Persistence library | Raw IndexedDB | `idb` | Shared `idb` store abstraction |

## Data Model Mapping

Most of `LocalDocumentRecord` maps directly to the existing generic replica.

| `LocalDocumentRecord` | Generic destination |
| --- | --- |
| `docId` | `PersistedServerReplica.docId` |
| `title` | `PersistedServerReplica.title` |
| authenticated-notes app/schema constants | `appId`, `schemaVersion`, fingerprints |
| `history` | `branches.main.history` |
| `serverEvents` | `branches.main.events` with `recorded: true` |
| `pendingUpdates` | `ServerUpdateEvent`s with `recorded: false` |
| `lastSeenEventIndex` | `branches.main.lastSeenEventIndex` |
| `downloaded` | `branches.main.mirrored` plus local remote metadata |
| `updatedAt` | replica `updatedAt` |

The remaining fields should not be forced into `PersistedServerReplica` itself. They describe the
local device's relationship to a server/account, not the portable CRDT replica:

- `scope`;
- `remoteState`;
- `accessLevel`;
- `public`;
- `actorId` and possibly the explicit clock;
- `provisioningId`;
- `lastAuthorizedAt`;
- `error`; and
- `createdAt`.

Introduce a persisted envelope around the replica, for example:

```ts
export type LocalReplicaKey = {
    partition: string;
    docId: string;
};

export type PersistedReplicaEntry<TState, TMetadata = unknown> = {
    storageVersion: 1;
    key: LocalReplicaKey;
    replica: PersistedServerReplica<TState>;
    localIdentity: {
        actor: string;
        clock?: HLC;
    };
    remote: {
        kind: 'local-only' | 'provisioning' | 'remote' | 'error' | 'revoked';
        capabilities: {read: boolean; write: boolean; presence: boolean; admin: boolean};
        lastAuthorizedAt?: string;
        provisioningId: string;
        error?: string;
    };
    metadata: TMetadata;
    createdAt: string;
    updatedAt: string;
};
```

For notes, title remains `replica.title`; `TMetadata` would hold public visibility and any
account-facing summary fields that do not belong to the CRDT replica or shared capability model.
The partition would be `anonymous` or `account:<userId>`. The default `ServerApp` could use a single
`default` partition and empty metadata, preserving its current behavior.

This envelope prevents auth policy from contaminating the event-log representation and makes
account isolation enforceable at the storage key rather than only through UI filtering.

## Persistence Behavior

### Strengths of the notes implementation

- It validates stored records and CRDT documents before exposing them.
- Account-scoped deletion and the account actor setting are removed in one IndexedDB transaction.
- Anonymous and account documents have explicit ownership scope.
- It exposes local change notifications to the document list.
- Provisioning and archive imports retain stable IDs needed for idempotency.
- It requests persistent browser storage.

### Weaknesses of the notes implementation

- It duplicates generic history/event/cursor logic.
- A record read, mutation, and write are separate asynchronous operations. Calling
  `saveLocalText` for every input without serialization can lose or reorder edits.
- Pending updates are less expressive than unrecorded branch events and must later be reconstructed
  into events.
- The state is `string`/`main` specific and bypasses branches, migrations, artifacts, presence, and
  stale-work handling.
- Lifecycle, auth metadata, sync state, CRDT state, and UI errors are all stored in one type.
- The notes-specific archive is a second archive format.

### Strengths of the generic implementation

- The persisted object is a complete portable replica, not only a latest-value cache.
- Recorded and pending work share one event model, so acknowledgement changes event metadata rather
  than moving updates between unrelated arrays.
- It supports all branches, merge events, schema migration, artifacts, and stale pending review.
- Local edits enter history and the outbox automatically through `SyncedTransport`.
- `ServerApp` already combines local and remote documents and can create a local replica before the
  server knows it.

### Weaknesses blocking authenticated reuse

- Persistence APIs and `useServerSync` are private; the package exports only `ServerApp` and a few
  types/helpers.
- The IndexedDB database, store names, and `docId` key are fixed.
- A single stored demo identity is built into bootstrap, and actor construction assumes
  `<userId>:<sessionId>`.
- `useServerSync` constructs `new WebSocket(SERVER_WS_URL)` directly. It cannot add the authenticated
  `docId`/actor query, choose same-origin routing, or defer connection until auth is available.
- Protocol version 3 is encoded as literal types throughout the replica and protocol implementation.
- The client assumes it may write and announce presence. It has no read-only or revoked capability
  model.
- Unknown document creation occurs after a successful socket connection, but the authenticated
  server must create the document/grant through HTTP before it permits the socket upgrade.
- Socket close always retries after one second unless manually offline. A policy close/revocation
  is not terminal.
- Remote document parsing assumes the reference server's summary shape and endpoints.
- Local replica lists are unpartitioned, so another authenticated account could address the same
  browser records.
- The generic store casts IndexedDB data to its TypeScript type before normalization; it does not
  expose a reusable validated storage codec or per-record failure result.
- Provider history saves and transport publication both trigger non-awaited persistence. The
  package does not expose a per-document durability queue or a completion signal, so automatic
  high-frequency editing currently relies on IndexedDB transaction scheduling for write order.

## Target Package Architecture

### 1. Pure replica core

Move state transitions out of `useServerSync` into testable functions or an imperative controller:

- create/hydrate a replica;
- apply a local update and append an unrecorded event;
- merge server branch metadata/events;
- acknowledge update/merge events;
- materialize and switch branches;
- export an import payload;
- derive stats and pending work; and
- advance/reconstruct the HLC.

The controller should mutate one in-memory replica sequentially and schedule serialized persistence.
React should observe it through external stores. This avoids read-modify-write races and makes the
same machinery usable by a textarea, a full `CrdtRuntime.Provider`, or a background mirror job.

### 2. Configurable replica store

Export a store contract rather than hard-code one database:

```ts
export interface ServerReplicaStore<TState, TMetadata> {
    load(key: LocalReplicaKey): Promise<PersistedReplicaEntry<TState, TMetadata> | null>;
    list(partition?: string): Promise<PersistedReplicaEntry<TState, TMetadata>[]>;
    save(entry: PersistedReplicaEntry<TState, TMetadata>): Promise<void>;
    delete(key: LocalReplicaKey): Promise<void>;
    deletePartition(partition: string): Promise<void>;
    subscribe(listener: () => void): () => void;
}
```

Provide an IndexedDB implementation with configurable database/namespace and a codec. Keep a
default adapter using the existing database for `ServerApp`, so current examples do not need an
immediate data move.

Writes for each key must be serialized. A later snapshot must never be overwritten by an earlier
IndexedDB request that completes late.

### 3. Remote binding adapter

Replace direct URL/session assumptions with a small binding supplied by the host:

```ts
export interface ServerRemoteBinding<TState, TMetadata> {
    enabled: boolean;
    identity?: {userId: string; displayName: string; actor: string};
    capabilities: {read: boolean; write: boolean; presence: boolean; admin: boolean};
    createWebSocket(input: {docId: string; actor: string}): WebSocket;
    provision?(entry: PersistedReplicaEntry<TState, TMetadata>): Promise<RemoteDocumentResult<TMetadata>>;
    verifyAccess?(docId: string): Promise<'available' | 'revoked' | 'unknown'>;
}
```

The exact interface can be refined, but these responsibilities must be injectable. Better Auth
remains outside the package; the browser cookie is naturally included in the WebSocket upgrade.

The default binding uses the reference server, demo identity, and socket import. The authenticated
binding uses same-origin `/sync?docId=...&actor=...`, POSTs `/api/documents/import` before the first
socket for local-only documents, and checks `/api/documents` after an ambiguous disconnect.

### 4. Capability-aware sync

Separate local editability from remote write capability:

- `read` controls connection/subscription/download;
- `write` controls outbox flush and branch mutations;
- `presence` controls presence hello/selections/events;
- `admin` is exposed to the host UI but need not affect CRDT sync; and
- revoked records remain locally editable if product policy allows, while remote operations stop.

This distinction is necessary for authenticated read-only documents and for the retained local copy
after revocation.

### 5. Headless public API plus React wrapper

Export the store/controller and a hook such as `useServerReplica`. Keep `ServerApp` as a wrapper that
constructs the default store, default binding, demo identity, and existing document shell.

The package layering should become:

```text
ServerApp (reference UI and demo login)
notes-with-auth App (Better Auth and access UI)
             \       /
        useServerReplica / React Provider adapter
                       |
              server replica controller
              /                    \
      replica store           remote binding
```

Protocol message definitions should have one source of truth shared by browser and both servers.
Because the server packages should not depend on React, the cleanest home is a small neutral
protocol package or an existing non-React server/core package. Merely parameterizing literal v3/v4
types inside the React package would retain duplicated schemas.

## Migration Path

### Phase 0: Lock down behavior

Before refactoring, add contract tests around the behavior that must survive:

- a local update is materialized and persisted before remote acknowledgement;
- reconnect catches up then flushes pending events idempotently;
- duplicate HLC timestamps do not duplicate history;
- read-only clients never send writes or presence;
- revocation stops reconnect/flush but retains the local replica;
- anonymous provisioning retains document ID, actors, title, history, and pending work; and
- account partition deletion cannot affect anonymous or another account's records.

Use the existing notes repository tests, generic materialization/migration tests, and authenticated
server tests as the starting fixtures.

### Phase 1: Unify the protocol

Create one protocol v4 definition/parser used by:

- `react-crdt-architecture-server`;
- `examples/react-crdt-server`; and
- `crdt-server-with-auth`.

Upgrade the reference server/client together. Treat actor IDs as opaque nonempty session IDs; keep
the `<userId>:<sessionId>` relationship only as a default identity strategy for the reference UI.
Authenticated ownership continues to be enforced by `CrdtSessionService` and socket-bound identity,
not by trusting message fields.

Do this before extracting the sync engine so the new public API does not expose a protocol-version
generic that is not otherwise useful.

### Phase 2: Extract replica transitions from `useServerSync`

Move local publish, server-event merge, acknowledgement, branch operations, HLC handling, and stats
into a headless controller or pure reducer functions. Keep `useServerSync` as a compatibility wrapper
using the same function signature initially.

Completion criterion: existing `ServerApp` examples and package tests behave unchanged, while the
replica core can be tested without React or a real WebSocket.

### Phase 3: Introduce the store abstraction

Wrap current persistence behind `ServerReplicaStore`. Add per-key serialized writes, subscriptions,
validation, and partition-aware keys. Supply a legacy/default adapter for existing ServerApp data.

Do not immediately move current generic users out of `umkehr-react-crdt-server-sync`. The default
adapter can read its v4 records and write the new envelope under the `default` partition through an
IndexedDB schema migration.

### Phase 4: Add remote binding and capabilities

Make socket creation, identity, provisioning, access verification, and close policy configurable.
Remove direct `SERVER_WS_URL`, demo user fetches, and login bootstrap from the headless path; retain
them only in `ServerApp`'s default adapters.

Add explicit sync states for at least:

- disabled/no authenticated binding;
- connecting/connected/offline;
- provisioning;
- read-only;
- revoked; and
- error/migration states.

Pending local events must remain durable in all states. Only a writable binding may flush them.

### Phase 5: Export and consume the headless API

Export the controller/store/hook from `@umkehr/react-crdt-architecture-server`. Add the appropriate
React CRDT runtime for authenticated notes so textarea edits go through a Provider/transport rather
than calling a notes-specific `saveLocalText` function.

At this stage, remove the Save button: every accepted input becomes a local CRDT update, and the
shared transport handles persistence and background sync.

The notes app continues to own:

- Better Auth session screens and account settings;
- remote document/access APIs;
- local-document adoption prompts;
- access management and public snapshot UI; and
- account sign-out confirmation/policy.

### Phase 6: Migrate existing notes IndexedDB records

Add a one-time importer from `umkehr-notes-with-auth` into the new store. For each valid
`LocalDocumentRecord`:

1. Choose partition `anonymous` or `account:<userId>`.
2. Create a generic replica with one `main` branch.
3. Copy `history` to `main.history`.
4. Copy `serverEvents` with `recorded: true`.
5. Convert each `pendingUpdate` to a `ServerUpdateEvent` with its timestamp's actor,
   `recorded: false`, and a temporary event index after the known tip.
6. Set `lastSeenEventIndex`, `mirrored`, branch metadata, app/schema metadata, title, and timestamps.
7. Put scope, remote lifecycle, access/public flags, actor/clock, provisioning ID, authorization
   time, and error into the local envelope.
8. Verify that every update in materialized history is represented by a recorded or pending event.
   If not, retain the history and synthesize missing local events or fail that record visibly; do
   not silently drop content.
9. Save and reload the new entry, validate it, and record a migration marker.

Keep the old database until all records have been successfully imported and the new records have
passed validation. Re-running the importer must be idempotent. Existing HLC timestamps make remote
event retries idempotent, but interrupted provisioning must also retain its original
`provisioningId`.

### Phase 7: Remove example-local persistence/sync

After unit and end-to-end parity:

- delete `localDocuments.ts` and `noteSync.ts`;
- replace the notes-specific archive with the shared archive plus typed local metadata;
- remove tests that assert manual Save and replace them with immediate persistence tests;
- keep authenticated product tests for adoption, download, sign-out deletion, revocation, and
  public snapshots; and
- document the authenticated adapter as a supported package use case.

## Suggested Change Sets

Keep the migration reviewable rather than combining it into one large rewrite:

1. Shared protocol v4 and reference-server upgrade.
2. Pure replica controller extraction with no UI changes.
3. Store interface, serialized persistence, validation, and default compatibility adapter.
4. Remote binding/capability interface with default `ServerApp` adapter.
5. Authenticated adapter and notes runtime, initially reading freshly created generic records.
6. Legacy notes IndexedDB importer.
7. Automatic editing/Save removal and old client deletion.

Each change set should leave the existing generic examples working. The authenticated app can run
the old and new stores behind a development flag during phases 5-6, but only one sync controller
should own a document at a time.

## Risks

- **Actor semantics:** generic v3 derives actors from user/session while authenticated v4 uses
  opaque claimable UUID sessions. Changing actor generation without preserving old event origins
  can break HLC attribution or provisioning ownership.
- **Persistence ordering:** moving autosave onto every input will expose any stale asynchronous
  write behavior. Serialized per-document persistence is a prerequisite, not a later optimization.
- **Partition collisions:** keying only by `docId` can reveal or overwrite another account's local
  cache. Partitioning must be in storage identity, not only list filtering.
- **Provisioning races:** the authenticated server must grant access before a socket can connect.
  Socket-side unknown-document import cannot be the only creation strategy.
- **Read-only behavior:** a provider may still generate local updates unless the host renders it
  read-only. The sync core must also refuse remote flush as defense in depth.
- **Revocation ambiguity:** a failed WebSocket does not by itself prove revocation. The authenticated
  adapter needs an authoritative access check before marking a record terminal.
- **Schema/storage migration:** generic replica schema version, wire protocol version, and IndexedDB
  version are distinct. They should not be advanced or interpreted as one version number.
- **Two active clients:** running `noteSync` and the generic controller simultaneously can create
  duplicate sockets and confusing acknowledgement races even though server writes are idempotent.

## Open Decisions

1. Should the headless controller remain in `react-crdt-architecture-server`, or should non-React
   replica/protocol code move to a new package? Recommendation: expose it through the current
   package first; move the neutral protocol to a non-React package so both servers can consume it.
    - yeah let's move to a new package
2. Should the replica store persist an explicit HLC clock, or continue reconstructing it from all
   retained events? Recommendation: persist it in the envelope if event compaction is anticipated.
    - persist in store sounds good
3. Should account metadata use a generic `TMetadata` codec or a fixed extensible metadata record?
   Recommendation: generic typed metadata with a required codec, while capabilities/lifecycle stay
   in shared fields.
    - generic w/ codec
4. Should consecutive unacknowledged whole-string updates be compacted? Recommendation: do not add
   compaction during migration; preserve event semantics first and optimize with separate tests.
    - no compaction as of yet
5. Should inactive mirrored documents synchronize in the background? The current implementations
   primarily sync the opened/downloaded document. A headless controller makes background sync
   possible, but connection count and resource policy should be a separate decision.
    - inactive documents should sync via periodic polling (every 5 minutes?) instead of a websocket
6. Should revoked documents remain in their account partition after sign-out? Current policy deletes
   all account-scoped records on sign-out, including retained revoked copies; preserve that behavior
   unless the product requirement changes.
    - sounds fine
