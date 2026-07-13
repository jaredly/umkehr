# Plan Follow-up: Snapshot Reconciliation

## Goal

Replace the M1.5 first-snapshot-wins PeerJS mesh behavior with safe, efficient snapshot reconciliation.

The intended end state:

- PeerJS snapshots remain document-only.
- Local `CrdtLocalHistory.updates` remains local-only and is not replicated as undo/redo history.
- Core CRDT documents can merge through `mergeCrdtDocuments`.
- Leaf CRDT plugins are required to define merge semantics.
- Version vectors suppress redundant full snapshots.
- Retained local update logs can be used as an optional delta-sync path when coverage is known.
- Full document snapshot merge remains the correctness fallback.

## Scope

In scope:

- Core document merge support in `src/crdt`.
- Required leaf plugin merge contract.
- Version-vector helpers for document metadata.
- Optional retained-update delta sync in the PeerJS mesh protocol.
- PeerJS mesh snapshot reconciliation for initialized and joining peers.
- Saved-session join behavior that resumes locally first and then syncs.
- Focused unit/component tests for merge, vector, protocol, and jigsaw-strangers flows.

Out of scope:

- Public lobby/server work.
- M1a social features.
- General-purpose CRDT log compaction, except for designing conservative coverage metadata.
- Replicating undo/redo stacks or another peer's local command history.
- Artifact content conflict resolution beyond explicit incompatibility errors.

## Phase 1: Core CRDT Merge Contract

Add the core API surface needed for document-level reconciliation.

Tasks:

- Add `LeafMergeInput` and `LeafMergeResult` types in `src/crdt/plugins.ts`.
- Add required `merge(...)` to `LeafCrdtPlugin`.
- Update `LeafCrdtPluginAny` and any compile fallout from requiring `merge`.
- Define and export `mergeCrdtDocuments<T>(left, right)` from `src/crdt`.
- Decide error shape for failed merges, such as schema mismatch, missing plugin, plugin version mismatch, or incompatible node kinds.

Acceptance criteria:

- TypeScript forces every leaf plugin to provide merge.
- `mergeCrdtDocuments` has a stable exported API.
- Merge failures are explicit and testable, not silent replacement.

## Phase 2: Core Metadata Merge

Implement state-based joins for built-in CRDT metadata.

Tasks:

- Merge primitive metadata by timestamp.
- Merge object fields by compatible `created` timestamp and recursive field join.
- Merge record entries by compatible `created` timestamp and recursive entry join.
- Merge array items by stable item id.
- Resolve array order conflicts by order timestamp.
- Resolve live-vs-deleted and tombstone-vs-live by timestamp/version.
- Merge tagged union fields only when the tag incarnation matches; newer tag incarnation wins otherwise.
- Call `leafPlugin.merge` for leaf nodes with matching plugin ids.
- Rematerialize `state` from merged `meta`.
- Preserve the local schema context after merge.

Acceptance criteria:

- `merge(a, a)` returns an equivalent document.
- `merge(a, b)` and `merge(b, a)` converge for representative non-leaf documents.
- Merge never trusts stale `state` over `meta`.

## Phase 3: Pending Update Reconciliation

Make document merge handle unresolved dependencies safely.

Tasks:

- Union `pending` entries from both documents.
- Deduplicate pending entries by update identity/content rather than array position.
- Retry pending updates after metadata merge.
- Keep only entries that remain pending after retry.
- Add helper seams if `applyCrdtUpdate` retry behavior needs reuse without duplicating too much logic.

Acceptance criteria:

- A pending child update can settle when the other document supplies its parent.
- Duplicate pending updates do not accumulate.
- Remaining pending updates still round-trip in the merged document.

## Phase 4: Leaf Plugin Merge Implementations

Implement and prove merge semantics for built-in leaf CRDT plugins.

Tasks:

- Implement `merge` for `richTextLeafPlugin`.
- Implement `merge` for `blockRichTextLeafPlugin`.
- Ensure each plugin merge joins plugin metadata and returns a materialized value.
- Add plugin-level tests for commutativity, associativity, and idempotence on representative edits.
- Add failure tests for missing or version-mismatched leaf plugins.

Acceptance criteria:

- Rich text and block rich text documents can participate in `mergeCrdtDocuments`.
- Plugin merge laws are covered by focused tests.
- Unsupported/missing plugin cases fail loudly.

## Phase 5: Document Version Vectors

Add cheap freshness summaries for documents.

Tasks:

- Define shared `VersionVector = Record<string, HlcTimestamp>`.
- Add `documentVersionVector(document)`.
- Add or reuse `vectorDominates` and `mergeVectors`.
- Include all timestamps that can affect document merge results:
  - primitive timestamps
  - object/record/array creation timestamps
  - array order timestamps
  - array delete timestamps
  - tagged union tag timestamps
  - tombstone timestamps
  - leaf plugin-owned timestamps
- Add a leaf plugin hook if core metadata cannot fully summarize plugin-owned version state.

Acceptance criteria:

- Equal documents produce equal vectors.
- Merged document vector dominates both input vectors.
- False positives are avoided: vectors must not say "up to date" when merge could still change state.

## Phase 6: Provider-Level Document Sync

Add a React CRDT runtime path for whole-document reconciliation.

Tasks:

- Add a provider/editor API such as `mergeRemoteDocument(document)` or `replaceRemoteDocument(document)`.
- Ensure this path is distinct from local commands and remote `CrdtUpdate` application.
- Preserve local undo/redo history as local context.
- Ensure undo checks still block safely when merge supersedes, deletes, or changes a local effect target.
- Make save callbacks persist the merged document.

Acceptance criteria:

- A remote merged document can update the active UI without fabricating a local command.
- Local undo/redo does not gain undo rights over remote changes.
- Existing update-based sync continues to work.

## Phase 7: PeerJS Protocol Extensions

Extend the mesh protocol without putting update logs into snapshots.

Tasks:

- Add `vector` to snapshot messages.
- Add `sync-state` with:
  - current vector
  - artifact manifest
  - optional retained update coverage
- Add `snapshot-request`.
- Add `update-request`.
- Add `update-response` with `complete: boolean`.
- Validate all new message shapes in `meshProtocol.ts`.
- Keep snapshot artifacts manifest-only; do not send serialized artifact payloads in snapshots.

Acceptance criteria:

- Old first-snapshot behavior can still initialize an empty peer.
- Initialized peers can compare vectors before full snapshot transfer.
- Protocol rejects malformed vectors, coverage, and update responses.

## Phase 8: PeerJS Mesh Reconciliation

Wire the protocol into `usePeerJsMeshSync`.

Tasks:

- Maintain the local document vector alongside `snapshotRef`.
- Send `sync-state` on connection open and after local/merged document changes.
- Suppress snapshot sends when vectors are equal or receiver dominates sender.
- Request missing updates when retained coverage can satisfy the vector gap.
- Send retained updates selected by `updatesAfterVector`.
- Apply update responses through the normal remote-update path.
- Fall back to snapshot request when update coverage is absent, incomplete, or does not converge vectors.
- Merge incoming snapshots with `mergeCrdtDocuments` for initialized peers.
- Update local vector and broadcast `sync-state` after successful merge.
- Preserve existing artifact request/response behavior.

Acceptance criteria:

- A fully up-to-date mesh does not send duplicate full snapshots to a new peer after the first accepted snapshot.
- Small gaps can sync by update delta when retained coverage is available.
- Concurrent or uncovered gaps fall back to full snapshot merge.
- Artifact conflicts surface as errors instead of silent merge.

## Phase 9: Jigsaw Saved-Session Join Flow

Fix the product flow that currently waits for a remote snapshot before playing.

Tasks:

- In the joining route, load saved `PrivateJigsawGameSession` before opening mesh.
- If a saved session exists for the `gameId`, initialize the provider immediately from saved history.
- Start mesh with `initialDocument: saved.history.doc`.
- Merge the invite peer's remote snapshot into local current state when it arrives.
- Persist the merged local session.
- Keep brand-new joiners on the current wait-for-snapshot path.

Acceptance criteria:

- Opening an invite for an already-saved game resumes local progress immediately.
- Remote progress merges in without replacing local-only moves.
- Brand-new joins still wait for snapshot and required artifacts.

## Phase 10: Verification

Add focused tests first, then run the relevant suites.

Required tests:

- Core metadata merge:
  - primitive newer timestamp wins
  - object/record union
  - array insert union
  - array order timestamp conflict
  - delete/update conflict
  - tagged incarnation handling
  - pending union and retry
- Leaf plugin merge:
  - merge required
  - rich text merge laws
  - block rich text merge laws
  - missing/version-mismatched plugin failure
- Version vectors:
  - vector summarizes core metadata timestamps
  - merged vector dominates inputs
  - equal/dominated vectors suppress snapshot sends
- Delta sync:
  - retained coverage triggers update request
  - `updatesAfterVector` selects missing updates, including `setOrder`
  - incomplete responses fall back to snapshot
  - absent coverage skips delta and requests snapshot
- PeerJS mesh:
  - initialized peer merges incoming snapshot
  - duplicate full snapshots suppressed in up-to-date mesh
  - concurrent vectors request snapshot when delta unavailable
  - artifact fingerprint conflict errors
- Jigsaw strangers:
  - saved-session join starts from local session
  - remote snapshot merges without losing local-only moves
  - brand-new join still initializes from first snapshot

Commands to run:

```bash
npm exec vitest -- run src/crdt
npm exec vitest -- run examples/react-crdt/src/lib/peerjs
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers
cd examples/react-crdt && npm run build:jigsaw-strangers
```

Record final results and any skipped manual PeerJS checks in a `plan-followup-log.md` if implementation work spans multiple sessions.

## Rollout Notes

Recommended order:

1. Land core merge and leaf plugin merge tests before touching PeerJS.
2. Land vector helpers next, because they are shared by suppression and delta sync.
3. Land provider document-merge API before wiring mesh snapshots.
4. Land protocol parsing tests before changing hook behavior.
5. Land PeerJS mesh reconciliation behind the new protocol flow.
6. Finish with saved-session join behavior and product-level tests.

The design should remain conservative: if any optimization cannot prove it is safe, skip it and use full snapshot merge.
