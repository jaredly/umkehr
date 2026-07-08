# Plan M1.8 Implementation Log

## 2026-07-05

### Coverage Audit

- Invite URL parse/build round trips: covered by `inviteUrl.test.ts`.
- Private session creation with supported settings and uploaded image: covered by `privateGame.test.ts`; browser custom-image upload was not completed because browser automation timed out during board interactions.
- IndexedDB persistence for multiple games by `gameId`: covered by `privateGamePersistence.test.ts`.
- Saved-games picker list/resume/delete: covered by `JigsawStrangersApp.test.tsx`; added a multiple-saved-games selected-resume test.
- Artifact save/load without regeneration: covered by `privateGamePersistence.test.ts`.
- Manifest-only snapshots: covered by `meshProtocol.test.ts`.
- Targeted artifact requests to manifest supplier: covered by `usePeerJsMeshSync` implementation path; no real PeerJS unit test because jsdom cannot exercise PeerJS/WebRTC.
- Artifact response fingerprint validation: covered by `meshProtocol.test.ts`.
- Mesh member list merge/dedupe: added pure helper coverage in `usePeerJsMeshSync.test.ts`.
- Update batch dedupe/rebroadcast behavior: added pure helper coverage in `usePeerJsMeshSync.test.ts`; full rebroadcast loop remains browser/WebRTC-dependent.
- Create host flow and invite readiness: component-covered with mocked mesh; browser create reached the board, but real PeerJS invite readiness failed with `Lost connection to server.`
- Invite join waits for snapshot/artifacts before board render: covered by component/protocol tests from earlier M1 work.
- Joined session persistence: covered by `meshSession.test.ts` and persistence tests.
- Refresh/resume creates fresh invite link: component-covered with mocked current peer id.
- Product UI omits undo/redo/download/document/disconnect controls: covered by `JigsawStrangersApp.test.tsx` and desktop browser smoke for create screen state.
- Full-page board layout on desktop/mobile: desktop browser reached board; mobile saved-games viewport fit at 390px width with no horizontal overflow. Mobile board interaction was not completed due browser automation timeouts.
- Existing demo `JigsawPanel` still works after `JigsawBoard` extraction: covered by generic jigsaw test suite and retained wrapper code.

### Tests Added

- `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.test.ts`
  - member merge ignores self and dedupes unchanged peers
  - known peer actor updates replace the peer entry
  - bootstrap peer ids dedupe and exclude previous local peer id
  - update batch ids are marked once to prevent repeat delivery/rebroadcast
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
  - multiple saved games are listed and the selected record resumes
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx`
  - mesh error appears without unmounting the board or disabling a ready invite link

### Implementation Notes

- Extracted small pure helpers from `usePeerJsMeshSync.ts` for member merging, bootstrap peer filtering, and update-batch dedupe. Runtime behavior is intended to match the existing hook logic.
- Did not introduce a fake PeerJS adapter. The remaining hook behavior that depends on real connection lifecycle is left to browser/manual verification because unit tests would otherwise need a broad PeerJS simulation.

### Verification

- `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts examples/react-crdt/src/apps/jigsaw-strangers/meshSession.test.ts examples/react-crdt/src/apps/jigsaw-strangers/meshPersistence.test.ts examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx examples/react-crdt/src/lib/peerjs/meshProtocol.test.ts examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.test.ts`
  - Passed: 9 files, 55 tests.
- `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
  - Passed: 1 file, 127 tests.
- `npm run build:jigsaw-strangers` from `examples/react-crdt`
  - Passed.
  - Environment noise: `Error connecting to agent: Operation not permitted`.
  - Vite warning: generated JS chunk is larger than 500 kB after minification.

### Browser Smoke

- Dev server command: `npm run dev -- --host 127.0.0.1 --port 5176`.
  - Port 5176, 5177, and 5178 were already in use; Vite served at `http://127.0.0.1:5179/`.
- Desktop checks completed:
  - App opened at `/jigsaw-strangers.html`.
  - Saved-games startup rendered when prior local games existed.
  - Create private game opened the create form.
  - Default game started and board rendered.
  - Product header showed preview, reshuffle, clue, copy invite, and home controls.
  - Undo/redo/download/disconnect controls were absent in the created-game header.
- Desktop checks blocked/partial:
  - Copy invite did not become enabled because PeerJS entered `Connection issue` with `Lost connection to server.`
  - Preview/reshuffle/resume follow-up automation timed out after board interactions; unit/component tests cover these controls.
- Mobile viewport check:
  - At 390x844, saved-games screen fit with `scrollWidth === clientWidth === 390`.
  - Further mobile home/create/board interactions timed out in the browser automation runtime.
- Browser automation issue:
  - The in-app browser `domSnapshot()` API failed with `TypeError: o.incrementalAriaSnapshot is not a function`, so checks used targeted Playwright locators and read-only page evaluation.

### Multi-Browser PeerJS Verification

- Attempted real PeerJS verification from the browser-created host flow.
- Result: blocked because the host page reported `Connection issue` and `Lost connection to server.` before invite readiness.
- No A/B/C/D multi-browser propagation result was obtained in this environment.
- Release risk: real PeerJS signaling/WebRTC remains the main unverified M1 acceptance area.

### Large Puzzle Check

- Manual browser 600/1000-piece rendering was not completed because the browser runtime repeatedly timed out during board interactions.
- Automated generic jigsaw coverage does generate/check 600- and 1000-piece boards, including rectangular/Voronoi generation, neighbor offsets, stock image sizing, and packing.

### Remaining Risks And Follow-Ups

- Real PeerJS signaling and multi-browser propagation need verification in an environment where PeerJS can connect.
- Browser automation for this local app was brittle in the current in-app browser runtime; repeat manual checks in a normal Chrome profile if release sign-off requires visual interaction.
- Large-puzzle browser rendering/input latency remains a manual follow-up.
- Snapshot merge/reconciliation remains deferred to `followup.md`; M1.8 did not change that behavior.
