# Plan M1.5 Implementation Log

## 2026-07-05

- Started from `plan-m1.5.md`.
- Existing worktree note: `.tasks/05oax-puzzles-with-strangers/research.md` was already modified and `plan-m1.5.md` was untracked before implementation.
- Current approach: add mesh-specific PeerJS protocol/hook instead of changing the existing host/client PeerJS hook.
- Added `meshProtocol.ts` and protocol tests covering hello/snapshot/member/artifact/update/ephemeral validation. Snapshot messages now accept artifact manifests only and reject serialized artifact payloads.
- Added `usePeerJsMeshSync.ts` implementing a PeerJS full-mesh `SyncedTransport`: hello/member exchange, snapshot manifests, targeted artifact requests, update rebroadcast with batch dedupe, ephemeral forwarding when message ids exist, and bootstrap reconnect attempts.
- Added `meshPersistence.ts` for per-game mesh metadata and `meshSession.ts` for building joined sessions from remote snapshots plus validated artifacts.
- Reworked created/resumed play to use mesh transport, save mesh metadata, enable copy invite with the live local peer id, and show compact mesh status.
- Reworked invite join so the joining component owns the mesh hook through the join and play lifecycle; it no longer opens a temporary peer and then replaces it on board render.
- Workaround: PeerJS `DataConnection` does not provide a clean public initiated-by-local flag in the hook, so duplicate connections use a first-open/first-tracked canonicalization rule. Later duplicates are closed. This is documented in code.
- Deferred issue: true multi-snapshot reconciliation is not implemented. The hook accepts the first snapshot for uninitialized peers and ignores later snapshots once initialized, relying on update propagation afterward.
- Verification:
  - `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx examples/react-crdt/src/lib/peerjs/meshProtocol.test.ts` passed.
  - `cd examples/react-crdt && npm run build:jigsaw-strangers` passed.
- Not run: multi-browser manual PeerJS verification. The automated app tests run under jsdom, which does not support WebRTC; they cover UI and persistence behavior, not real signaling/data-channel interoperability.
