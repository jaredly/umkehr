# CRDT Proof-Confidence Tests

The CRDT invariant suite lives mainly in `proof.test.ts`, with shared helpers in
`proofTestHelpers.ts`.

The tested claim is intentionally precise:

> For valid CRDT updates produced by honest replicas from the same initial document and schema,
> replicas converge in materialized state and canonical metadata under arbitrary duplicate and
> reordered eventual delivery, except that permanently missing causal parents may leave non-ready
> updates pending.

The suite covers:

- targeted regression cases for LWW fields, records, arrays, tagged unions, pending updates,
  duplicate delivery, and HLC suffix ordering;
- array `insert`, `setOrder`, child edit, delete, restore, and concurrent whole-item replace across
  reordered delivery;
- generated histories from two replicas that edit concurrently;
- generated histories with `fast-check`;
- bounded exhaustive permutations for the highest-risk record, array, and tagged-union cases;
- a test-only reference model that is independent of production `apply`, `path`, `metadata`, and
  `materialize` helpers;
- migration replay/convergence checks in `src/migration/migration.test.ts`.

The suite does not claim Byzantine tolerance, root tombstone support, tombstone garbage collection,
or fractional-order rebalancing. Update validation is tested at network/storage boundaries and is
not part of `applyCrdtUpdate` itself.

Array inserts are modeled as their own CRDT update kind. Array item paths carry stable item ids and
parent incarnation timestamps, but not order values. Deleted array item metadata stores the deletion
timestamp and the item's last position. The position is its own last-writer-wins register, so moves
keep updating it while the item is deleted, and a newer `set` or `insert` can restore the item there.

When no order key fits between two neighbours, for example because concurrent inserts gave them equal
keys, an insert or move also gives new keys to the fewest neighbours needed. If two replicas re-space
different neighbours in the same range at once, they still converge, but those neighbours can change
relative order.

An `insert` or `setOrder` names its array by path, and by when that array was created. If the array
has been replaced since, the update is dropped. If the replacement has not arrived yet, the update
waits for it. Updates stored by versions that did not send the creation time are applied to whatever
array is at the path, and replicas can differ if that array was replaced while they were made.

Edits to a leaf, such as rich text, do not yet say which leaf they were made for. If a leaf is
replaced as a whole, edits that arrive before the replacement are lost, and later ones apply to the
new content.
