# Implementation Log

## 2026-07-11

- Started implementation from `plan.md`.
- Initial inspection found existing home-screen changes that were not in the research snapshot:
  - `JigsawStrangersHome.tsx` already has PeerJS self-test UI.
  - Public lobby rows and saved summaries already include progress/completion percent fields.
- Approach: keep those existing changes intact and layer private activity probing around them.
- Phase 1:
  - Added generic private presence probe protocol helpers in `examples/react-crdt/src/lib/peerjs/privatePresenceProbe.ts`.
  - Added validation, candidate selection, and response-union tests in `privatePresenceProbe.test.ts`.
- Phase 2:
  - Updated `usePeerJsMeshSync` so incoming connections with the probe label are handled before normal mesh tracking.
  - Probe responses are built from current open mesh connections and close shortly after sending.
  - Probe connections intentionally do not touch mesh connection stores, known peers, CRDT sync, artifacts, or social state.
- Phase 3/4:
  - Added `privateGameActivityProbe.ts` for cached private activity states, default PeerJS probing, test-driver injection, and cancellation.
  - Integrated private activity into `JigsawStrangersHome.tsx`.
  - Active private saved games now render in the active section with peer-ID counts; checking/unknown/inactive private saves stay in saved games.
  - Workaround/guard: explicit Refresh forces one probe pass, then later saved-game changes can reuse fresh cached activity.
- Phase 5:
  - Added component tests for active private rows, unknown probe state, and completed-game probe skipping.
  - Added a PeerJS E2E case where home probes a still-playing private peer and confirms the probe does not appear as an extra game peer.
- Verification:
  - Passed: `npm exec vitest -- run src/lib/peerjs/privatePresenceProbe.test.ts src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx src/lib/peerjs/usePeerJsMeshSync.test.ts`.
  - Passed: `npm exec tsc -- -p tsconfig.json --noEmit` in `examples/react-crdt`.
  - Passed: `npm run test:e2e:peerjs -- tests/peerjs/jigsaw-strangers-invite.spec.ts -g "private saved game home probes"`.
  - Passed after helper update: `npm run test:e2e:peerjs -- tests/peerjs/jigsaw-strangers-invite.spec.ts -g "public jigsaw strangers create"`.
  - Passed standalone: `npm run test:e2e:peerjs -- tests/peerjs/jigsaw-strangers-invite.spec.ts -g "private jigsaw saved profiles merge offline edits"`.
  - Passed standalone: `npm run test:e2e:peerjs -- tests/peerjs/jigsaw-strangers-public-smoke.spec.ts -g "public guest refreshes"`.
- Issues encountered:
  - The first full `npm run test:e2e:peerjs` run failed several public jigsaw tests because the active list aria-label changed from `Active public games` to `Active games`. Updated `tests/helpers/jigsawStrangers.ts` accordingly and verified representative affected tests.
  - The full PeerJS run also failed unrelated generic `peerjs-sync.spec.ts` tests in the older `usePeerJsSync` path. The todo failure reproduces standalone and the changed probe responder only touches `usePeerJsMeshSync`, so this is logged as an existing/unrelated verification issue rather than fixed in this task.
  - Shell commands print `Error connecting to agent: Operation not permitted` or an SSH passphrase prompt in this environment, but the relevant `tsc`/test process exit codes were still used for verification.
