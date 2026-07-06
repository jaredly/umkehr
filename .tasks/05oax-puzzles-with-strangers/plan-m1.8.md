# Plan M1.8: M1 Test Coverage And Verification Close-Out

## Goal

Finish Step 8 from `plan-m1.md`: make the private "Puzzles With Strangers" milestone defensible with focused automated tests and explicit manual verification.

M1.8 should not add major product behavior. It should close coverage gaps, run the full relevant test/build set, perform desktop/mobile/manual checks, and leave a concise log of any remaining risks.

## Scope

In scope:

- Audit M1 acceptance criteria against implemented code and tests.
- Fill focused test gaps for protocol, persistence, invite URLs, create/resume/join UI states, and artifact handling.
- Add or improve pure tests for mesh bookkeeping where practical.
- Run the relevant jigsaw and jigsaw-strangers test suites.
- Run `build:jigsaw-strangers`.
- Perform manual browser checks for local create/resume/join flows.
- Attempt real multi-browser PeerJS verification.
- Record any issues, workarounds, skipped checks, or follow-up bugs in `plan-m1.8-log.md`.

Out of scope:

- New social features from M1a.
- Public lobby/server work.
- Snapshot merge/reconciliation from `followup.md`, unless a test exposes a simple bug in current first-snapshot behavior.
- TURN/signaling infrastructure changes.
- Large UI redesign.

## Current Starting Point

M1.7 verification passed:

- `privateGame.test.ts`
- `privateGamePersistence.test.ts`
- `meshSession.test.ts`
- `meshPersistence.test.ts`
- `JigsawStrangersPlaying.test.tsx`
- `JigsawStrangersApp.test.tsx`
- `meshProtocol.test.ts`
- `build:jigsaw-strangers`

Known environment notes:

- Real PeerJS/WebRTC is not covered in jsdom.
- Some tests mock `usePeerJsMeshSync`.
- jsdom lacks canvas APIs and may emit canvas warnings when real board code renders.
- `npm run build:jigsaw-strangers` may print `Error connecting to agent: Operation not permitted` before npm output in this environment, while still passing.
- Vite currently emits a chunk-size warning.

Known product follow-up:

- `followup.md` tracks true snapshot merge/reconciliation. Do not confuse that with M1.8 test close-out.

## Step 1: Coverage Audit

Create a short checklist from `plan-m1.md` Step 8 and acceptance criteria.

For each item, mark:

- covered by unit test
- covered by component test
- covered by manual check
- intentionally deferred
- missing

Required audit areas:

- Invite URL parse/build round trips.
- Private session creation with supported settings and uploaded image.
- IndexedDB persistence for multiple games by `gameId`.
- Saved-games picker list/resume/delete.
- Artifact save/load without regeneration.
- Manifest-only snapshots.
- Targeted artifact requests to manifest supplier.
- Artifact response fingerprint validation.
- Mesh member list merge/dedupe.
- Update batch dedupe/rebroadcast behavior.
- Create host flow and invite readiness.
- Invite join waits for snapshot/artifacts before board render.
- Joined session persistence.
- Refresh/resume creates fresh invite link.
- Product UI omits undo/redo/download/document/disconnect controls.
- Full-page board layout on desktop/mobile.
- Existing demo `JigsawPanel` still works after `JigsawBoard` extraction.

Put the audit results in `plan-m1.8-log.md`.

## Step 2: Fill Automated Test Gaps

Prefer small, focused tests over broad brittle integration tests.

Likely additions or improvements:

- `usePeerJsMeshSync` pure helper tests, if helper seams exist:
  - member merge ignores self
  - known peers dedupe by peer id
  - bootstrap excludes previous local peer id
  - update batch dedupe prevents repeat delivery/rebroadcast
  - pending artifact request fails when supplier disconnects
- `meshProtocol.test.ts` additions:
  - snapshot rejects serialized artifact contents
  - artifact response rejects wrong fingerprint
  - members rejects malformed entries
- `JigsawStrangersApp.test.tsx` / focused component tests:
  - valid invite URL takes precedence over saved-games redirect
  - invalid invite shows recovery UI
  - product screen lacks demo controls
  - saved-games list can resume multiple games
- `JigsawStrangersPlaying.test.tsx` additions:
  - created/resumed invite link uses current peer id
  - mesh error is non-blocking
  - save failure appears in header
- jigsaw extraction smoke:
  - `JigsawBoard` renders without header/actions
  - `JigsawPanel` still renders wrapper actions

If a full hook test would require a fake PeerJS adapter that does not exist, prefer extracting a pure helper and testing that. Do not use the real PeerJS signaling server in unit tests.

## Step 3: Focused Test Command

Run the strongest focused suite for M1:

```bash
npm exec vitest -- run \
  examples/react-crdt/src/apps/jigsaw-strangers/inviteUrl.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/privateGame.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/meshSession.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/meshPersistence.test.ts \
  examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx \
  examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx \
  examples/react-crdt/src/lib/peerjs/meshProtocol.test.ts
```

Add any new test files created during M1.8.

If time is reasonable, also run the generic jigsaw tests because M1 refactored `JigsawBoard`:

```bash
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts
```

## Step 4: Build Verification

Run:

```bash
cd examples/react-crdt
npm run build:jigsaw-strangers
```

Record:

- pass/fail
- TypeScript errors if any
- Vite warnings
- environment-only noise

Do not ignore a TypeScript or production build failure.

## Step 5: Browser Smoke Checks

Run the dev server:

```bash
cd examples/react-crdt
npm run dev -- --host 127.0.0.1 --port 5176
```

Open:

```text
http://127.0.0.1:5176/jigsaw-strangers.html
```

Basic browser checks:

- Home renders.
- Create private game opens the create form.
- Default game starts and board renders.
- Copy invite becomes enabled after PeerJS is ready.
- Preview toggle works.
- Reshuffle works.
- Clue works when available.
- Move/snap a piece.
- Refresh, resume saved game, and confirm progress remains.
- Saved-games list shows multiple games.
- Delete saved game removes it from list.
- Invalid invite URL shows error/recovery.
- Product UI has no undo/redo/download/document/disconnect controls.

If browser automation is available, capture desktop and mobile screenshots. If not, do manual checks and record that automation was unavailable.

## Step 6: Multi-Browser PeerJS Manual Verification

This is the main gap that jsdom cannot cover.

Use separate browser profiles/windows so each has separate IndexedDB and PeerJS state.

Manual script:

1. Browser A creates a private game.
2. A waits for invite readiness and copies invite.
3. Browser B opens A's invite.
4. B reaches board and can move a piece.
5. A observes B's move.
6. B copies its own invite.
7. Browser C opens B's invite.
8. A, B, and C all show mesh peer count updates.
9. Move a piece in C; A and B observe it.
10. Close A.
11. B and C continue moving pieces.
12. Browser D joins from B after A is closed.
13. Refresh B; B resumes saved puzzle and gets a fresh invite.
14. Repeat with a custom-image game at least once.

Record:

- which browsers/profiles were used
- whether PeerJS signaling connected
- whether all moves propagated
- any timing/retry required
- any artifact/image failures

If real PeerJS cannot connect in the current environment, record the exact failure and keep it as a release risk.

## Step 7: Mobile And Large Puzzle Checks

M1 explicitly needs mobile-friendly behavior.

Check a mobile-width viewport:

- home/create/saved-games screens fit
- header actions do not overflow badly
- board fills available height below header
- drag pieces
- pan/zoom
- toggle preview
- copy invite
- join state screens fit

Large puzzle smoke:

- create a 600-piece game if performance is acceptable
- try 1000-piece only as a smoke/performance check
- record if rendering or input latency is clearly poor

Do not optimize in M1.8 unless a small fix is obvious. File/log performance follow-up if needed.

## Step 8: Documentation And Log

Create or update:

- `.tasks/05oax-puzzles-with-strangers/plan-m1.8-log.md`

Include:

- tests added
- test commands run and results
- build result
- browser smoke result
- multi-browser PeerJS result
- mobile result
- large puzzle result
- unresolved issues
- follow-up recommendations

If all M1 acceptance criteria are met, state that clearly in the log.

## Acceptance Criteria

- M1 coverage audit is recorded.
- Missing high-value tests are added or explicitly deferred with reason.
- Focused M1 test suite passes.
- Generic jigsaw test suite is run, or skipped with a clear reason.
- `build:jigsaw-strangers` passes.
- Desktop browser smoke check is recorded.
- Mobile viewport smoke check is recorded.
- Multi-browser PeerJS verification is attempted and recorded.
- Custom image private game is manually checked through create/join or create/resume.
- Any remaining risks are captured in `plan-m1.8-log.md`.

## Risks And Notes

- Real WebRTC verification can fail because of network/NAT/signaling conditions. That is useful data, not just an environment annoyance.
- Avoid adding brittle tests around exact canvas geometry or pointer drag internals unless the repo already has stable helpers.
- The 600/1000-piece checks may reveal performance issues. Log them separately instead of derailing test close-out.
- Snapshot reconciliation remains a known follow-up, not an M1.8 blocker unless it breaks the documented first-snapshot behavior.
