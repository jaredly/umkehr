# Plan: Derived Jigsaw Puzzle Completion

## Decisions From Research

- Completion is derived from the current `JigsawState` graph, not stored as a CRDT attribute.
- Do not add `completed`, `completedAt`, or a completion timestamp to `JigsawState`.
- Undo, remote sync, and later edits should change completion only by changing the underlying piece connections.
- A puzzle is complete when all pieces are connected in one component.
- Do not derive completion from solved/total connection counts.
- Confetti may fire both when the puzzle becomes complete live and when opening an already completed saved game.
- Do not bump the jigsaw schema fingerprint just for completion.
- Public completed games only need to disappear from listing. `archived_at` is enough; no `completed_at` lobby column or special completed error code is required.
- Public completion quorum counts only currently active lobby peers.
- If active peer count drops from two to one after one report, the next active single-peer report may archive the game.
- Saved completed games only need a badge. Do not change sorting or filtering.

## Phase 1: Jigsaw Completion Model

Goal: centralize completion math as a derived property of the current puzzle graph.

Tasks:

1. Update `examples/react-crdt/src/apps/jigsaw/schema.ts`.
   - Leave `JigsawState` unchanged.
   - Do not add a completion field or timestamp.

2. Update jigsaw app metadata.
   - Do not bump `jigsawApp.schemaVersion` solely for derived completion.
   - Do not add saved-game migration support.

3. Add completion helpers in `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`.
   - A helper that builds valid current connection edges from `board` and `state`.
   - A helper that counts connected components across all board pieces/artifacts.
   - `isJigsawPuzzleComplete(board, state)`
   - If useful for UI effects, a small helper that compares previous and next derived completion booleans.

4. Define the authoritative completion rule.
   - Completion means every board piece/artifact is reachable from every other board piece/artifact through valid current connections.
   - Do not use solved/total connection counts as the completion predicate.
   - If solved/total counts stay in the UI, keep them as display-only stats.
   - Add explicit torus and mobius tests, because wrapped boards use canonical paired connection keys in snap logic.

5. Update `JigsawBoardStats`.
   - Include `completed: boolean`.
   - Derive `completed` from the connected-component helper, not from connection counts.
   - Keep any existing joined/total counters independent from completion.

Tests:

- Add coverage in `jigsaw.test.ts` for incomplete multi-component state, complete single-component state, invalid connections, torus, mobius canonical behavior, and count-based false positives/negatives.

## Phase 2: Use Derived Completion During CRDT Updates

Goal: completion always follows the current graph, including undo and remote updates.

Tasks:

1. Update drag-drop completion in `JigsawBoard.tsx`.
   - Keep `finishDrag` focused on connection/position patches.
   - Do not append or dispatch completion metadata.
   - Let `JigsawBoardStats.completed` update from the resulting graph.

2. Update clue completion in `JigsawBoard.tsx` / `jigsaw.ts`.
   - Keep `jigsawCluePatch` focused on connection/position patches.
   - Keep clue result shape compatible with existing UI pulse behavior.

3. Preserve remote and undo behavior.
   - Remote peers should derive the same completed boolean from the synced graph.
   - Undo should make the puzzle incomplete whenever it splits the graph.
   - Do not repair, backfill, or persist a separate completion marker.

Tests:

- Add or update board/component tests so final drag/clue completion flips derived `completed` to true.
- Verify undo of the completing operation flips derived `completed` back to false when the graph splits.

## Phase 3: Celebration UI

Goal: show a lightweight completion celebration without adding a dependency.

Tasks:

1. Add a reusable completion celebration component.
   - Place it near `JigsawBoard.tsx` or in a small sibling file under `apps/jigsaw`.
   - Render it inside/over the jigsaw viewport so both regular jigsaw and strangers games get it.

2. Trigger celebration.
   - Fire once when derived `completed` changes from false to true.
   - Also fire once on mount if the loaded state is already completed.
   - Do not repeatedly fire on ordinary re-renders.
   - If an undo makes the puzzle incomplete and a later move completes it again, allow a new celebration for that new false-to-true transition.

3. Add CSS.
   - Put generic jigsaw styles in `examples/react-crdt/src/style.css`.
   - If strangers-specific layering needs adjustment, add only the narrow override in `jigsawStrangers.css`.
   - Respect `prefers-reduced-motion: reduce`.

4. Update header/status display.
   - Keep the joins count.
   - Add a compact `Completed` indicator in `JigsawPanel` and `JigsawStrangersGame` when stats say the puzzle is complete.

Tests:

- Component test for the celebration being visible on completed mount or transition.
- Test reduced-motion behavior only if it can be done without brittle browser animation assertions.

## Phase 4: Saved-Game Badge

Goal: completed saved games are recognizable in local saved-game lists.

Tasks:

1. Update `SavedJigsawGameSummary` in `privateGamePersistence.ts`.
   - Add `completed: boolean`.

2. Populate summary fields.
   - Derive completion from each saved record's current board and `record.history.doc.state`.
   - Do not persist a completion timestamp.

3. Update saved-games UI.
   - Show a compact `Completed` badge in `JigsawStrangersSavedGames`.
   - Do not change saved-game sort or filtering.

4. Keep future home consolidation compatible.
   - The badge should come from `SavedJigsawGameSummary`, so any later home screen can reuse it.

Tests:

- `privateGamePersistence.test.ts` covers completed and incomplete summaries.
- `JigsawStrangersApp.test.tsx` covers badge rendering in saved-game rows.

## Phase 5: Public Lobby Completion API

Goal: let admitted public peers report their current derived completion state, and archive public games after active-peer quorum.

Tasks:

1. Extend shared lobby types.
   - In `examples/peer-mesh-lobby/src/store.ts`, add:
     - `ReportPublicGameCompletionInput` with `completed: boolean`.
     - `ReportPublicGameCompletionResult`
     - `reportGameCompletion(...)` on `PublicLobbyStore`
   - Mirror public client types in `examples/react-crdt/src/lib/peerjs/lobbyTypes.ts`.

2. Extend the React lobby client.
   - Add `reportGameCompletion(gameId, input)` to `createPublicLobbyClient`.
   - Validate response shape.
   - Keep image-field rejection behavior.

3. Add the HTTP route in `examples/peer-mesh-lobby/src/protocol.ts`.
   - Route: `POST /api/games/:gameId/completion`.
   - Body shape: same as peer heartbeat/resume plus current derived status, `{peerId, actor?, admissionToken, completed}`.
   - Treat it as a mutation for CORS/content-type validation.
   - Add rate-limit buckets similar to peer heartbeat.

4. Add storage schema.
   - Add `game_completion_reports` to `schema.ts`.
   - Use `primary key (game_id, peer_id)`.
   - Use foreign key cascade when the public game row is deleted.
   - Keep reports even when `archiveGameSync` deletes `game_peers`.

5. Implement in `store.bun.ts`.
   - Cleanup first, require game, assert open.
   - Validate admission.
   - Upsert the reporting peer heartbeat.
   - If `completed` is true, insert/update one completion report per `(game_id, peer_id)`.
   - If `completed` is false, delete that peer's completion report and do not archive.
   - Count active peers with the existing recent-peer cutoff.
   - Count only completion reports whose peer is currently active.
   - Required reports: `activePeerCount <= 1 ? 1 : 2`.
   - If `completed` is true and reports meet the requirement, call `archiveGameSync`.
   - Return counts computed before archive.

6. Implement the same behavior in `store.cloudflare.ts`.
   - Compute async admission-token hash before `transactionSync`.
   - Keep all SQL cursor consumption synchronous.
   - Keep behavior aligned with Bun store.

Tests:

- `protocol.bun.test.ts` covers malformed bodies, image-field rejection, admission validation, report clearing, one-active-peer archive, two-active-peer quorum, and listing removal.
- `store.bun.test.ts` covers distinct reports, stale reports not counting, clearing reports when a peer becomes incomplete, active peer count dropping to one, and archive behavior.
- Add equivalent Worker/store coverage if the existing Cloudflare test path is active for this package.

## Phase 6: Public Game React Integration

Goal: public games report current derived completion state without duplicate network churn.

Tasks:

1. Thread public completion reporting into playing state.
   - Add a prop to `JigsawStrangersGame`, for example `onCompletionChange?(completed: boolean)`.
   - Call it when derived stats change between complete and incomplete.
   - Also call once on mount when the loaded state is already completed.

2. Wire created/resumed public games.
   - In `JigsawStrangersMeshPlaying`, provide an `onCompletionChange` callback when:
     - `initialSession.visibility === 'public'`
     - local PeerJS id exists
     - public lobby admission token exists
   - Call `publicLobbyClient().reportGameCompletion(...)` with the current derived boolean.
   - De-dupe by game id, peer id, admission token, and last reported completed boolean.
   - If undo makes the local graph incomplete, send `completed: false` to clear the peer's report.
   - If a later move completes it again, allow another `completed: true` report.

3. Wire joined public games.
   - In `JigsawStrangersPublicJoiningLoaded`, provide the same completion callback using `init.admission.admissionToken`.

4. Keep private games local.
   - Private games should never call `reportGameCompletion`.

5. Handle archived heartbeat/report errors benignly.
   - Once the game is completed locally, lobby `archived`, `expired`, or `not_found` responses from heartbeat/reporting should not become scary header errors.
   - Prefer a quiet status such as `Public lobby listing closed`.

Tests:

- `JigsawStrangersPlaying.test.tsx` covers public completion reporting for created/resumed/joined paths.
- The same test file covers no duplicate reports, clearing reports on undo/incomplete transitions, and no private-game report.
- Update public lobby client mocks to include `reportGameCompletion`.

## Phase 7: Validation And QA

Goal: verify core behavior, saved-game UI, public lobby protocol, and build health.

Run focused React tests:

```sh
cd examples/react-crdt
npm exec vitest -- src/apps/jigsaw/jigsaw.test.ts src/apps/jigsaw-strangers/privateGamePersistence.test.ts src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx
```

Run the focused React build:

```sh
cd examples/react-crdt
npm run build:jigsaw-strangers
```

Run focused lobby tests:

```sh
cd examples/peer-mesh-lobby
bun test src/protocol.bun.test.ts src/store.bun.test.ts
```

If Cloudflare Worker tests are wired in this checkout, run the Worker lobby tests too:

```sh
cd examples/peer-mesh-lobby
pnpm run test:worker
```

Manual smoke checks:

1. Complete a private puzzle and confirm confetti plus saved-game `Completed` badge.
2. Open a completed saved puzzle and confirm confetti fires once.
3. Complete a public puzzle with one active peer and confirm it disappears from public listing.
4. Complete a public puzzle with two active peers and confirm it remains after one report, then disappears after the second active report.
5. Confirm undo of the completing action makes the derived completed badge/status disappear when the graph splits.
