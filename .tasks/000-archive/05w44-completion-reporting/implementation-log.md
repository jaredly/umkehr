# Implementation Log: Jigsaw Completion Reporting

## 2026-07-10

- Started implementation from `plan.md`.
- Noted unrelated existing worktree changes: `.tasks/future.md`, `.tasks/05vke-reconnect/implementation-log.md`, and `.tasks/05w4h-lobby-private/`. Leaving them untouched.
- Added core jigsaw completion helpers and started threading percent completion through `JigsawBoard`, `JigsawPanel`, and `JigsawStrangersPlaying`.
- Added saved-game `completionPercent` derivation so active lobby rows can prefer local saved progress.
- Extended the shared lobby contract and both lobby stores with `completionPercent`.
- Changed public peer heartbeats to carry bucketed progress and added max-active progress aggregation on the server.
- Workaround/compatibility: kept the existing `/completion` endpoint while also allowing `/peers` to drive completion archiving, so older tests/callers can be migrated incrementally.
- Completed Phase 1/2: board stats now include component-based completion and optional multi-actor contribution stats; solo and strangers headers render percent completion, with `You: x/y joins` only for multi-actor contributions.
- Completed Phase 3: saved local game summaries now derive `completionPercent` from persisted board state, and active lobby rows prefer saved local progress over the server aggregate.
- Completed Phase 4/5/6: shared lobby types, client validation, protocol validation, Bun store, and Cloudflare store now carry bucketed progress on peer heartbeats, aggregate max active progress, and keep completion archiving based on active completed peers.
- Validation passed:
  - `cd examples/react-crdt && npm exec vitest -- src/apps/jigsaw/jigsaw.test.ts src/apps/jigsaw-strangers/publicLobbyClient.test.ts src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
  - `cd examples/react-crdt && npm exec vitest -- src/apps/jigsaw/jigsaw.test.ts`
  - `cd examples/react-crdt && npm run build`
  - `cd examples/peer-mesh-lobby && bun test src/store.bun.test.ts src/protocol.bun.test.ts`
  - `cd examples/peer-mesh-lobby && bun run typecheck && bun run typecheck:worker`
  - `cd examples/peer-mesh-lobby && bun run test:worker`
  - `git diff --check`
- Issue/workaround: the first sandboxed `bun run test:worker` attempt failed with `listen EPERM: operation not permitted 127.0.0.1`; rerunning with approved escalation passed.
- Environment note: several commands printed local SSH/agent messages such as `Error connecting to agent: Operation not permitted`; the affected test/build commands still exited successfully.

## 2026-07-11

- Follow-up: inactive saved game rows, including private games, now display local saved `completionPercent`.
- Validation passed: `cd examples/react-crdt && npm exec vitest -- src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`.
