# Plan M1.7 Implementation Log

## 2026-07-05

- Audited `JigsawStrangersCreate`; existing flow already validates through jigsaw document init, forces plane-only board types to plane, blocks submit while image processing, blocks oversized/invalid images, prevents double-submit while saving, and waits for `savePrivateJigsawGameSession` before routing into play.
- Audited private-game persistence; saves use `session.artifacts` and summaries use artifact manifests, so large artifact payloads are not loaded for saved-game summaries.
- Hardened host play flow in `JigsawStrangersPlaying`:
  - Created games now persist initial mesh metadata immediately.
  - Created/resumed saves update the in-memory session ref and mesh snapshot before persistence resolves.
  - Remote artifact responses merge into the session ref so later saves include them.
  - Resume bootstrap peer selection is covered by a pure helper that excludes the previous local peer id.
  - Invite copy now has disabled/connecting status, success feedback, and a visible fallback URL if clipboard writing fails.
- Propagated the invite copy status props through the joined play path because it reuses `JigsawStrangersGame`.
- Added tests:
  - Mesh metadata stable actor, fresh local peer id, bounded known peers, and resume bootstrap filtering.
  - Custom image artifact fingerprint/data stability across save/load/save.
  - Created play invite readiness and clipboard fallback with a mocked PeerJS mesh.
  - Create save failure remains on the create form and shows the failure.
- Fixed an existing app test race by waiting for saved games to load before asserting the resumed game title.

## Verification

- `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts examples/react-crdt/src/apps/jigsaw-strangers/meshSession.test.ts examples/react-crdt/src/apps/jigsaw-strangers/meshPersistence.test.ts examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx examples/react-crdt/src/lib/peerjs/meshProtocol.test.ts`
  - Passed: 7 test files, 43 tests.
- `cd examples/react-crdt && npm run build:jigsaw-strangers`
  - Passed.
  - Existing issue/noise: command prints `Error connecting to agent: Operation not permitted` before npm output in this environment.
  - Existing Vite warning: generated JS chunk is larger than 500 kB after minification.

## Workarounds And Issues

- The earlier `Invalid hook call` / React dispatcher issue from the plan did not reproduce during M1.7 verification. `JigsawStrangersApp.test.tsx` passed after the async saved-games assertion was fixed.
- Real PeerJS cannot open WebRTC in jsdom, so invite-readiness tests use a mocked `usePeerJsMeshSync` rather than depending on browser WebRTC.
- jsdom does not define `navigator.clipboard`; the clipboard-failure test installs a minimal mocked clipboard.
- jsdom does not implement canvas `getContext`; existing app tests may still emit canvas warnings when the real board renders, but the focused verification passed.
