# Follow-up: Snapshot Merging

## Snapshot Reconciliation

The M1.5 mesh implementation intentionally uses a conservative first-snapshot-wins rule:

- Uninitialized joiners accept the first valid snapshot plus validated artifacts.
- Peers that are already initialized ignore later snapshots and rely on CRDT update propagation.

This still needs a proper follow-up implementation for snapshot merging/reconciliation, especially when:

- A peer receives multiple valid snapshots from different mesh members.
- A refreshed/resumed peer has local CRDT history and then receives a remote snapshot.
- A joiner receives a snapshot while already holding a saved local session for the same `gameId`.
- Peers reconnect after being partitioned and both sides have progressed independently.

The follow-up should define a safe merge path for CRDT documents, pending updates, and local history preservation before replacing or combining snapshot state.
