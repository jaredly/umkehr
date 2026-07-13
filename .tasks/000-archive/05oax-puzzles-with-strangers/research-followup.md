# Research Follow-up: Snapshot Reconciliation

## Goal

Define a safe follow-up path for reconciling PeerJS mesh snapshots in the Puzzles With Strangers private-game flow.

The current M1.5 mesh implementation deliberately uses first-snapshot-wins:

- A peer without an initialized document accepts the first valid snapshot after its artifacts are available.
- A peer that is already initialized marks the connection as having provided a snapshot, then ignores the snapshot.
- Normal convergence after initialization relies on CRDT update propagation.

That is acceptable as a first mesh milestone, but it is not enough for resumed peers, partition healing, or joiners that already have a saved local session for the same `gameId`.

## Revised Direction

Replicated snapshots should stay document-only.

Do not replicate `CrdtLocalHistory.updates` as part of the snapshot. The update log is local persistence. It supports local undo/redo and can remain private to a given peer. A peer can only undo its own changes anyway, so there is no product need for one peer to receive another peer's undo history.

Instead, implement snapshot reconciliation as a state-based CRDT document join:

```ts
mergeCrdtDocuments(left: CrdtDocument<T>, right: CrdtDocument<T>): CrdtDocument<T>
```

For this to be generally safe, every leaf CRDT plugin must define a merge function. A document containing a leaf node whose plugin cannot merge should fail reconciliation rather than silently falling back to last-snapshot-wins.

## Relevant Code

- `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts`
- `examples/react-crdt/src/lib/peerjs/meshProtocol.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/meshSession.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.ts`
- `src/crdt/apply.ts`
- `src/crdt/history.ts`
- `src/crdt/materialize.ts`
- `src/crdt/metadata.ts`
- `src/crdt/plugins.ts`
- `src/crdt/types.ts`

## Current Behavior

`usePeerJsMeshSync` keeps these transport-level refs:

- `snapshotRef`: latest local `CrdtDocument`.
- `initializedRef`: whether this peer can send and accept updates.
- `seenUpdateBatchesRef`: transport dedupe for rebroadcasted update batches.
- `artifactsRef`: currently available serialized artifacts.

When a connection opens, each side sends:

- `hello`
- `snapshot` if initialized
- `members`

`handleSnapshot` currently does this:

1. Sets `record.gotSnapshot = true`.
2. Publishes `message.document` into `snapshotStore`.
3. If `initializedRef.current` is already true, it returns without applying or merging anything.
4. If uninitialized and all artifacts are present, it accepts the remote document and calls `onSnapshotReady`.
5. If artifacts are missing, it requests them and accepts the pending document once artifacts arrive.

The joining flow then converts a remote snapshot into a fresh local history:

```ts
{
    base: input.document,
    doc: input.document,
    updates: [],
}
```

That is fine for a brand-new joiner, but not for a peer that already has a saved local session for the same game.

## Core Finding

A bare replacement of one `CrdtDocument` with another is unsafe. A real CRDT join is the right primitive.

The document already contains the state needed for a state-based merge:

- `meta` stores timestamps, tombstones, array item ids, array order timestamps, tagged union incarnation metadata, and leaf plugin metadata.
- `pending` stores operation dependencies that were not yet ready.
- `state` can be rematerialized from merged metadata.
- `schema` identifies the expected structure and registered leaf plugins.

For ordinary object/record/array/primitive metadata, a deterministic recursive join is feasible. For leaf metadata, the core library cannot invent safe semantics; the plugin that owns the leaf data must provide them.

## Leaf Plugin Contract

Require `LeafCrdtPlugin` to define `merge`.

Suggested interface addition:

```ts
export type LeafMergeInput<
    TValue extends JsonValue,
    TMetaData extends JsonValue,
> = {
    left: {
        value: TValue;
        meta: LeafMeta<TMetaData>;
    };
    right: {
        value: TValue;
        meta: LeafMeta<TMetaData>;
    };
    schema: Schema;
};

export type LeafMergeResult<
    TValue extends JsonValue,
    TMetaData extends JsonValue,
> = {
    value: TValue;
    meta: TMetaData;
};

export type LeafCrdtPlugin<...> = {
    // existing fields...
    merge(input: LeafMergeInput<TValue, TMetaData>): LeafMergeResult<TValue, TMetaData>;
};
```

The merge function should be required for all registered leaf plugins, not optional. Existing rich text and block rich text plugins must implement it before general document reconciliation ships.

For plugins whose operation metadata is already a CRDT state, `merge` should join that metadata directly. For plugins that cannot provide a lawful join, the plugin should not be usable in documents that participate in snapshot reconciliation.

## Core Metadata Merge Semantics

`mergeCrdtDocuments` should require matching schemas:

- Same root schema/tag key.
- Same required leaf plugin descriptors.
- Compatible registered leaf plugin ids and versions.

Then recursively merge `meta` and materialize the resulting state.

Recommended rules:

- Primitive vs primitive: keep the value/meta with the newer `ts`; tie-break deterministically if needed.
- Object vs object: require compatible `created`; union fields and recursively merge matching fields.
- Record vs record: require compatible `created`; union entries and recursively merge matching entries.
- Array vs array: require compatible `created`; union item ids.
- Array live vs live: recursively merge item values and keep newer order timestamp for item order.
- Array live vs deleted: compare delete timestamp against the live item version; keep the newer side.
- Array deleted vs deleted: keep newer delete timestamp.
- Tagged vs tagged: if the tag incarnation matches, merge fields; if tag timestamps differ, keep the newer incarnation and discard older-incompatible fields.
- Tombstone vs live node: compare tombstone timestamp against the live node version; keep the newer side.
- Tombstone vs tombstone: keep newer delete timestamp.
- Leaf vs leaf: require same plugin id; call `leafPlugin.merge`.
- Different incompatible node kinds: choose by node version/tombstone timestamp when that is meaningful; otherwise fail as schema-incompatible.

After merging metadata:

1. Merge `pending` by update identity, not by array position.
2. Retry pending updates against the merged metadata, using the same retry behavior as `applyCrdtUpdate`.
3. Materialize `state` from final metadata.
4. Preserve the local schema context.

## Pending Updates

Pending updates are part of document state and can be included in the document-level merge.

Rules:

- Union pending entries from both documents.
- Deduplicate equivalent pending updates.
- Retry all pending updates after the metadata join.
- Keep only updates that remain genuinely pending after retry.

This lets a snapshot carry unresolved dependencies without requiring update-log replication.

## Version Vector Optimization

Maintain a version vector alongside each local document.

This is not a substitute for `mergeCrdtDocuments`; it is a cheap freshness summary that lets peers avoid sending full snapshots when the receiver already has equivalent or newer state.

The vector can be derived from document metadata and then updated incrementally:

- Each primitive has a `ts`.
- Array item order entries have order timestamps.
- Array item deletes have delete timestamps.
- Object, record, array, tagged, tombstone, and leaf nodes carry creation/deletion/version metadata.
- Leaf plugins should expose any plugin-owned timestamps needed for a faithful vector, or their `merge` metadata should include enough version information for the core scanner to summarize it.

Suggested helpers:

```ts
type VersionVector = Record<string, HlcTimestamp>;

documentVersionVector(document: CrdtDocument<unknown>): VersionVector;
vectorDominates(left: VersionVector, right: VersionVector): boolean;
mergeVectors(left: VersionVector, right: VersionVector): VersionVector;
```

The vector should be persisted with the local private-game session if it is cheap to do so, but it can also be recomputed from `history.doc` on load. The important point is that the vector summarizes the document state, not a replicated update log.

Peer behavior:

- Include `vector` in `hello`, `members`, and snapshot metadata.
- If a peer sees that its local vector dominates the remote vector, it does not need the remote snapshot.
- If the remote vector dominates local, prefer missing-update sync when the remote peer advertises retained-log coverage for the gap; otherwise request or accept a full snapshot.
- If neither vector dominates, prefer bidirectional missing-update sync when both peers have retained-log coverage for the gaps; otherwise exchange full snapshots and merge documents.
- If vectors are equal, do not send a full snapshot.

This should make the common mesh case efficient: a new peer accepts one full snapshot plus vector from one member, then other members can say "that vector is already up to date" without sending duplicate full snapshots.

## Missing Update Delta Optimization

Keep update logs out of replicated snapshots, but allow peers to use retained local logs as an optional delta-sync source.

This is an efficiency optimization, not the correctness foundation:

- If a peer can cover the vector gap with retained local updates, it can send those missing updates.
- If it cannot prove coverage, the receiver falls back to full snapshot merge.
- A receiver must not depend on every peer retaining complete logs.

Add retained-log coverage metadata to `sync-state`:

```ts
type RetainedUpdateCoverage = {
    from?: VersionVector;
    through: VersionVector;
};
```

For non-compacted private games, `from` can be omitted or empty and `through` is the current document vector. If log compaction is added later, `from` marks the compacted boundary; update-log delta sync is only valid when the requester's `have` vector is dominated by `from` or otherwise known to be covered by retained updates after that boundary.

Suggested messages:

```ts
type MeshUpdateRequestMessage = {
    kind: 'update-request';
    version: 1;
    actor: string;
    docId: string;
    requestId: string;
    have: VersionVector;
};

type MeshUpdateResponseMessage = {
    kind: 'update-response';
    version: 1;
    actor: string;
    docId: string;
    requestId: string;
    updates: CrdtUpdate[];
    vector: VersionVector;
    complete: boolean;
};
```

`complete: false` means "these updates may help, but I cannot prove they cover the full gap." The receiver can apply them, recompute its vector, and still request a full snapshot if it remains behind or concurrent.

Update selection can reuse the local-first vector helpers:

```ts
function updatesAfterVector(updates: CrdtUpdate[], have: VersionVector) {
    return updates.filter((update) =>
        timestampsForUpdate(update).some((ts) => {
            const actor = actorForTimestamp(ts);
            const known = have[actor];
            return !known || compareTimestamps(ts, known) > 0;
        }),
    );
}
```

This is conservative and may send an already-applied update, especially for `setOrder` with multiple timestamps. That is acceptable if update application remains idempotent or no-op for already-observed effects.

Use this path when:

- The document is large and the vector gap is small.
- A peer has a retained update log covering the gap.
- The receiver can apply updates through the normal transport/provider path.

Do not use it as the only path:

- Logs may be compacted.
- Logs may be missing after import or recovery.
- Concurrent vectors may need updates from multiple peers.
- Document merge is still the fallback when coverage is unknown.

## PeerJS Snapshot Flow

Keep the mesh snapshot document-only, but add vector metadata:

```ts
type MeshSnapshotMessage<TState> = {
    kind: 'snapshot';
    version: 1;
    actor: string;
    docId: string;
    document: CrdtDocument<TState>;
    artifacts: MeshArtifactManifestEntry[];
    vector: VersionVector;
};
```

No update log and no undo/redo history should be added to this message.

Add a lightweight sync summary message so peers can compare vectors before sending snapshots:

```ts
type MeshSyncStateMessage = {
    kind: 'sync-state';
    version: 1;
    actor: string;
    docId: string;
    vector: VersionVector;
    retainedUpdates?: RetainedUpdateCoverage;
    artifacts: MeshArtifactManifestEntry[];
};

type MeshSnapshotRequestMessage = {
    kind: 'snapshot-request';
    version: 1;
    actor: string;
    docId: string;
    requestId: string;
    have: VersionVector;
};
```

Connection flow should become:

1. Peers exchange `hello`, `members`, and `sync-state`.
2. If vectors are equal or the receiver's vector dominates the sender's vector, no snapshot is sent.
3. If the sender can cover the receiver's gap with retained updates, the receiver requests updates.
4. A peer sends a full `snapshot` when the receiver is uninitialized, asks for one, or the update-delta path cannot prove coverage.
5. If vectors are concurrent, either side can request missing updates where coverage exists; otherwise either side can request a snapshot and merge it with local state.

For initialized peers, `handleSnapshot` should become:

1. Validate artifact manifest as today.
2. If required artifacts are missing, request them before exposing merged state that depends on them.
3. If the local vector dominates `message.vector`, ignore the snapshot body.
4. Otherwise merge `snapshotRef.current` with `message.document`.
5. If the merge changes the document, publish the merged document into the active CRDT provider and persist it.
6. Recompute or merge the local vector.
7. Update `snapshotRef.current` to the merged document so future sync-state messages advertise the reconciled state.
8. Broadcast a fresh `sync-state`; peers that are behind can request the merged snapshot.

For uninitialized peers, first snapshot can still initialize as today.

For initialized peers, `handleUpdateResponse` should:

1. Ignore responses whose request id is unknown.
2. Apply updates through the normal remote-update path.
3. Recompute the local vector and broadcast `sync-state` if it advanced.
4. If `complete` is false, or if the resulting vector is still behind/concurrent with the responder, request a full snapshot as fallback.

## Local History And Undo/Redo

Local history remains local.

Receiving and merging a remote snapshot should not append the remote peer's update log to local `CrdtLocalHistory.updates`, because that log is not replicated. It also should not give the receiver undo rights over remote changes.

The local provider needs a new operation distinct from normal remote update application:

```ts
replaceRemoteDocument(document: CrdtDocument<TState>): void
```

or:

```ts
mergeRemoteDocument(document: CrdtDocument<TState>): void
```

This operation updates `history.doc` to the merged document while preserving local history as local undo/redo context as much as possible. It should be treated as synchronization state replacement, not a local command and not a remote command that enters the undo stack.

Important caveat: existing undo cache code derives from `CrdtLocalHistory.updates`. After a document-level merge, local undo may need to validate against the new `history.doc` and block if the local effect target was superseded, deleted, or moved. That is already the right behavior for undo safety.

## Joiner With Saved Session

A joiner that already has a saved session for the same `gameId` should not wait for a remote snapshot and then rebuild from it.

Better flow:

1. Load saved `PrivateJigsawGameSession`.
2. Start the provider from saved `history`.
3. Start mesh sync with `initialDocument: saved.history.doc`.
4. When the invite peer snapshot arrives, merge it into the local current document.
5. Persist the merged local session.

This makes old invite links behave like "resume then sync" instead of "remote snapshot replaces local session."

## Already Initialized Peer Receives Snapshot

Current behavior ignores the snapshot. Follow-up behavior should treat it as merge input:

1. Record that the peer has a snapshot.
2. Merge remote document into local document.
3. Persist if changed.
4. Keep artifacts in sync through the existing manifest/request flow.

The existing mesh member exchange already connects peers broadly, so this can happen with any mesh member, not only the invite peer.

## Partition Heal

If two partitions progressed independently, document merge should converge them without update-log exchange:

- Side A and side B exchange vectors.
- If retained logs cover the gaps, each side can first exchange missing updates.
- If neither vector dominates after delta sync, side A receives side B's document snapshot and computes `merge(A, B)`.
- Side B can either receive side A's snapshot or receive the merged snapshot later.
- Both results should be equivalent, assuming `mergeCrdtDocuments` and all leaf plugin merges are commutative, associative, and idempotent.
- The merged vector can then propagate through lightweight `sync-state`; only behind peers need the merged full snapshot.

The correctness target should be a true join-semilattice:

- `merge(a, a) = a`
- `merge(a, b) = merge(b, a)`
- `merge(merge(a, b), c) = merge(a, merge(b, c))`

## Artifact Reconciliation

The existing manifest/request flow is still needed.

Rules for private jigsaw:

- Artifact ids are stable (`board`, `image`, etc.).
- Matching requires id, kind, version, and `fingerprintHash`.
- When receiving new artifacts for missing manifest entries, merge by id only after validation.
- If two initialized peers advertise the same artifact id with different fingerprint hashes for the same game, treat it as an incompatible/corrupt session, not as a last-write-wins conflict.

Document merge should not silently reconcile incompatible artifacts. For jigsaw, the artifact set is effectively part of the document identity.

## Implementation Plan

1. Add a required `merge` method to `LeafCrdtPlugin` in `src/crdt/plugins.ts`.
2. Implement `merge` for built-in rich text and block rich text leaf plugins.
3. Add `mergeCrdtDocuments` and lower-level metadata merge helpers in `src/crdt`.
4. Reuse `materialize` after metadata merge instead of trying to JSON-diff states.
5. Add pending-update union/retry logic.
6. Add document version-vector helpers, including leaf plugin support for plugin-owned timestamps if needed.
7. Add a provider/runtime path for document replacement or document merge, distinct from applying `CrdtUpdate`.
8. Add retained-update coverage calculation and `updatesAfterVector` selection from local history.
9. Update `usePeerJsMeshSync` so peers exchange `sync-state` before sending full snapshots.
10. Add optional `update-request`/`update-response` delta sync when retained coverage is sufficient.
11. Update `usePeerJsMeshSync` so initialized peers merge incoming snapshots instead of ignoring them.
12. Update saved-session join so saved local history initializes the provider immediately, then remote snapshots merge into it.
13. Keep snapshot messages document-only; do not add replicated history/update logs.
14. Add tests for core metadata merge, leaf plugin merge, version-vector suppression of duplicate snapshots, delta sync, PeerJS snapshot reconciliation, saved-session join, and partition healing.

## Tests To Add

- Primitive fields converge by newer timestamp.
- Record/object fields union and recursively merge.
- Array item inserts from both sides union.
- Array order conflicts resolve by order timestamp.
- Delete vs update resolves by timestamp/version.
- Tagged union older incarnation fields do not leak into newer incarnation.
- Pending updates from both sides are deduped and retried.
- Leaf merge is called and required.
- Missing or version-mismatched leaf plugin fails document merge.
- Document version vectors summarize primitive, array order, delete, tagged, tombstone, and leaf metadata timestamps.
- Equal/dominated vectors suppress redundant snapshot sends.
- Concurrent vectors trigger snapshot request and document merge.
- Retained-update coverage triggers `update-request` instead of full snapshot when it covers the gap.
- Incomplete update responses apply available updates and then fall back to snapshot merge.
- Missing retained-log coverage skips delta sync and requests a full snapshot.
- Rich text and block rich text leaf merge are commutative, associative, and idempotent for representative edits.
- Jigsaw partition case: two histories with independent moves merge to the same document from either direction.
- Saved-session join starts from saved local history and merges remote snapshot without losing local-only moves.
- Artifact conflict case: same artifact id with mismatched fingerprint is surfaced as an error.

## Risks And Open Questions

- The current React CRDT transport receives updates, not whole-document merge events. The provider needs an explicit sync path for merged documents.
- Local undo after document-level merge must continue to block safely when local effects no longer apply cleanly.
- Leaf plugin merge laws need real tests; a plugin-level merge that is not commutative/idempotent would break mesh convergence.
- Version vectors must include all timestamps that can affect merge results. If a leaf plugin hides causal/version information from the core vector scanner, it needs an explicit vector-summary hook.
- Retained-log coverage must be conservative. False negatives only cause extra snapshots; false positives can leave peers believing they synced when they did not.
- `CrdtDocument.state` and `meta` can diverge if callers mutate or deserialize incorrectly. Merge should trust `meta` as source of truth and rematerialize `state`.
- Artifact incompatibility is not solved by CRDT metadata. It needs explicit validation at the mesh layer.

## Recommendation

Implement snapshot reconciliation as `mergeCrdtDocuments`, with required leaf plugin merge support.

For PeerJS replication:

- Keep snapshots document-only.
- Keep update logs local-only.
- Maintain and exchange version vectors as cheap freshness summaries.
- Suppress full snapshot sends when vectors show the receiver is already up to date.
- Use retained local update logs as an optional delta path when coverage is known.
- Merge competing/resumed/partitioned snapshots as CRDT state.
- Preserve local undo/redo history locally.
- Fail fast when a document includes a leaf plugin that cannot provide lawful merge semantics.

This gives the desired seamless behavior without replicating undo history or requiring peers to retain and exchange complete update logs.
