# Follow-up Implementation Log

## 2026-07-06

### Start

- Began implementing `plan-followup.md` phase by phase.
- Initial focus: core CRDT document merge contract and built-in leaf plugin merge support.
- Existing worktree had unrelated modified files under `examples/react-crdt`; leaving them intact.

### Phase 1-4 initial core work

- Added required `LeafCrdtPlugin.merge(...)` contract.
- Added initial merge implementations for rich text and block rich text leaf plugins.
- Added `mergeCrdtDocuments` and `CrdtDocumentMergeError`.
- Added `src/crdt/merge.test.ts` covering primitive conflict, record union, array union, delete-vs-update, and rich text leaf merge smoke.
- Ran `npm exec tsc -- --noEmit --pretty false`: passed.
- Ran `npm exec vitest -- run src/crdt/merge.test.ts`: passed.

Issues/workarounds:

- Initial rich text merge test used simple timestamps and collided on the same derived actor id. Switched the test to HLC-style timestamps with distinct actor nodes.
- Leaf merge must carry merged leaf values through rematerialization; metadata alone is insufficient for current leaf plugin design.

### Phase 5-9 first integration pass

- Added `documentVersionVector`, `vectorDominates`, `mergeVectors`, `advanceTimestamp`, and `actorForTimestamp`.
- Added optional `LeafCrdtPlugin.versionTimestamps(...)` hook for plugin-owned timestamp summaries.
- Added `replaceRemoteDocument(...)` to the React CRDT synced context and example app editor type.
- Extended mesh protocol with:
  - optional snapshot `vector`
  - `sync-state`
  - `snapshot-request`
  - `update-request`
  - `update-response`
  - retained update coverage metadata
- Updated `usePeerJsMeshSync` to:
  - exchange `sync-state`
  - suppress snapshots when local vector dominates
  - request retained updates when possible
  - fall back to snapshot requests
  - merge initialized snapshots with `mergeCrdtDocuments`
  - publish reconciled documents through `snapshotStore`
- Updated jigsaw strangers:
  - saved-session invite join starts from saved session immediately
  - active game view applies reconciled mesh snapshots through `replaceRemoteDocument`
- Added focused tests for document merge, vectors, protocol messages, and retained update selection.
- Ran focused tests:
  - `npm exec vitest -- run src/crdt/merge.test.ts examples/react-crdt/src/lib/peerjs/meshProtocol.test.ts examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.test.ts`: passed.
- Ran `npm exec tsc -- --noEmit --pretty false`: passed.

Issues/workarounds:

- Snapshot `vector` is accepted as optional for now so existing snapshot senders/tests remain compatible during the protocol transition.
- The PeerJS hook uses `snapshotStore` as the reconciliation bridge to active product providers. Product code is responsible for applying the reconciled document into the active editor context.
- Retained update coverage is conservative but simple in the first pass: the hook advertises current vector coverage for retained in-memory updates and falls back to snapshots when responses are incomplete.

### Final verification pass

- Found and fixed a propagation gap: `setSnapshotDocument` updated local snapshot/vector refs but did not broadcast the new `sync-state`. It now advertises the new vector after any saved document change.
- Ran `npm exec tsc -- --noEmit --pretty false`: passed.
- Ran `npm exec vitest -- run examples/react-crdt/src/lib/peerjs/meshProtocol.test.ts examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.test.ts`: passed.
- Ran `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx examples/react-crdt/src/apps/jigsaw-strangers/meshSession.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts examples/react-crdt/src/apps/jigsaw-strangers/meshPersistence.test.ts`: passed.
- Ran `npm exec vitest -- run src/crdt`: passed.
- Ran `npm run build`: passed and refreshed root `dist` for linked example package type-checking.
- Ran `cd examples/react-crdt && npm run build:jigsaw-strangers`: passed.

Issues/workarounds:

- The first `build:jigsaw-strangers` failed because the linked root package's `dist` declarations were stale and lacked the new required `LeafCrdtPlugin.merge` method. Running the root `npm run build` fixed it.
- `build:jigsaw-strangers` still prints `Error connecting to agent: Operation not permitted` in this environment before npm output, but exits successfully.
- Vite still reports the existing chunk-size warning for the jigsaw-strangers bundle.
- I did not run real multi-browser PeerJS/WebRTC manual verification in this pass; automated coverage is focused on protocol/helpers/component behavior.
