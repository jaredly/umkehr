# Plan: Jigsaw Puzzle Completion State

## Decisions From Research

- Completion is explicit document state on `JigsawState`.
- Completion should be tracked in normal umkehr CRDT history, so undo can undo the completed value.
- Confetti may fire both when the puzzle becomes complete live and when opening an already completed saved game.
- Existing saved-game compatibility is not required after the schema fingerprint changes.
- Public completed games only need to disappear from listing. `archived_at` is enough; no `completed_at` lobby column or special completed error code is required.
- Public completion quorum counts only currently active lobby peers.
- If active peer count drops from two to one after one report, the next active single-peer report may archive the game.
- Saved completed games only need a badge. Do not change sorting or filtering.

## Phase 1: Jigsaw Completion Model

Goal: make completion a typed, validated part of jigsaw state and centralize completion math.

Tasks:

1. Update `examples/react-crdt/src/apps/jigsaw/schema.ts`.
   - Add a `JigsawCompletionState` type with `completedAt: string`.
   - Add optional `completed?: JigsawCompletionState` to `JigsawState`.
   - Keep `initialJigsawState` without a completed field.

2. Update jigsaw app metadata.
   - Bump `jigsawApp.schemaVersion` in `JigsawApp.tsx`.
   - Do not add saved-game migration support for old schema fingerprints.

3. Add completion helpers in `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`.
   - `totalJigsawConnections(board)`
   - `solvedJigsawConnections(board, state)`
   - `isJigsawPuzzleComplete(board, state)`
   - `completedPatch(state, completedAt)`
   - A helper to append a completion patch to a move/clue patch list when the resulting state completes the puzzle.

4. Define the authoritative completion count.
   - Start from the current UI rule: solved valid connections equals total board connections.
   - Add explicit mobius tests before relying on this rule, because mobius uses canonical paired connection keys in snap logic.

5. Update `JigsawBoardStats`.
   - Include `completed: boolean`.
   - Include optional `completedAt`.
   - Use the new helpers for solved/total counts.

Tests:

- Add coverage in `jigsaw.test.ts` for incomplete state, complete state, invalid connections, torus, mobius canonical behavior, and `completedPatch`.

## Phase 2: Mark Completion In Normal CRDT Updates

Goal: completion is undoable with the move that completed the puzzle.

Tasks:

1. Update drag-drop completion in `JigsawBoard.tsx`.
   - When `finishDrag` builds patches, compute whether `latest + patches` completes the puzzle.
   - If so, append `completedPatch(...)` to the same `editor.dispatch(patches)` call.
   - Do not dispatch completion separately in the ordinary local final-move path.

2. Update clue completion in `JigsawBoard.tsx` / `jigsaw.ts`.
   - When `jigsawCluePatch` returns patches that complete the puzzle, include the completion patch in that same patch list.
   - Keep clue result shape compatible with existing UI pulse behavior.

3. Add a conservative fallback marker.
   - If the board opens with solved connections but missing `completed`, dispatch completion only when not `readOnly`.
   - This is a repair path for odd states, not the normal final-move path.
   - Be careful not to create an undo loop when a user undoes only a repair-completion update.

4. Preserve remote behavior.
   - Peers should receive the same completed field through CRDT sync.
   - Do not use local storage or ephemeral messages as the source of truth.

Tests:

- Add or update board/component tests so final drag/clue completion produces a completed field.
- Verify undo removes the completed field when it undoes the completing operation.

## Phase 3: Celebration UI

Goal: show a lightweight completion celebration without adding a dependency.

Tasks:

1. Add a reusable completion celebration component.
   - Place it near `JigsawBoard.tsx` or in a small sibling file under `apps/jigsaw`.
   - Render it inside/over the jigsaw viewport so both regular jigsaw and strangers games get it.

2. Trigger celebration.
   - Fire once when `completed` changes from absent/false to true.
   - Also fire once on mount if the loaded state is already completed.
   - Do not repeatedly fire on ordinary re-renders.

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
   - Add optional `completedAt`.

2. Populate summary fields.
   - Read from `record.history.doc.state.completed`.
   - Do not derive completion for old saved games from joins and artifacts.

3. Update saved-games UI.
   - Show a compact `Completed` badge in `JigsawStrangersSavedGames`.
   - Do not change saved-game sort or filtering.

4. Keep future home consolidation compatible.
   - The badge should come from `SavedJigsawGameSummary`, so any later home screen can reuse it.

Tests:

- `privateGamePersistence.test.ts` covers completed and incomplete summaries.
- `JigsawStrangersApp.test.tsx` covers badge rendering in saved-game rows.

## Phase 5: Public Lobby Completion API

Goal: let admitted public peers report completion, and archive public games after active-peer quorum.

Tasks:

1. Extend shared lobby types.
   - In `examples/peer-mesh-lobby/src/store.ts`, add:
     - `CompletePublicGameInput`
     - `CompletePublicGameResult`
     - `completeGame(...)` on `PublicLobbyStore`
   - Mirror public client types in `examples/react-crdt/src/lib/peerjs/lobbyTypes.ts`.

2. Extend the React lobby client.
   - Add `completeGame(gameId, input)` to `createPublicLobbyClient`.
   - Validate response shape.
   - Keep image-field rejection behavior.

3. Add the HTTP route in `examples/peer-mesh-lobby/src/protocol.ts`.
   - Route: `POST /api/games/:gameId/completed`.
   - Body shape: same as peer heartbeat/resume, `{peerId, actor?, admissionToken}`.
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
   - Insert/update one completion report per `(game_id, peer_id)`.
   - Count active peers with the existing recent-peer cutoff.
   - Count only completion reports whose peer is currently active.
   - Required reports: `activePeerCount <= 1 ? 1 : 2`.
   - If reports meet the requirement, call `archiveGameSync`.
   - Return counts computed before archive.

6. Implement the same behavior in `store.cloudflare.ts`.
   - Compute async admission-token hash before `transactionSync`.
   - Keep all SQL cursor consumption synchronous.
   - Keep behavior aligned with Bun store.

Tests:

- `protocol.bun.test.ts` covers malformed bodies, image-field rejection, admission validation, one-active-peer archive, two-active-peer quorum, and listing removal.
- `store.bun.test.ts` covers distinct reports, stale reports not counting, active peer count dropping to one, and archive behavior.
- Add equivalent Worker/store coverage if the existing Cloudflare test path is active for this package.

## Phase 6: Public Game React Integration

Goal: public games report completion exactly once per active peer/admission token.

Tasks:

1. Thread public completion reporting into playing state.
   - Add a prop to `JigsawStrangersGame`, for example `onCompleted?()`.
   - Call it when stats indicate completed.
   - Allow it to run on completed saved-game mount as well as live transition.

2. Wire created/resumed public games.
   - In `JigsawStrangersMeshPlaying`, provide an `onCompleted` callback when:
     - `initialSession.visibility === 'public'`
     - local PeerJS id exists
     - public lobby admission token exists
   - Call `publicLobbyClient().completeGame(...)`.
   - De-dupe by game id, peer id, admission token, and completed timestamp.

3. Wire joined public games.
   - In `JigsawStrangersPublicJoiningLoaded`, provide the same completion callback using `init.admission.admissionToken`.

4. Keep private games local.
   - Private games should never call `completeGame`.

5. Handle archived heartbeat/report errors benignly.
   - Once the game is completed locally, lobby `archived`, `expired`, or `not_found` responses from heartbeat/reporting should not become scary header errors.
   - Prefer a quiet status such as `Public lobby listing closed`.

Tests:

- `JigsawStrangersPlaying.test.tsx` covers public completion reporting for created/resumed/joined paths.
- The same test file covers no duplicate reports and no private-game report.
- Update public lobby client mocks to include `completeGame`.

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
5. Confirm undo of the completing action removes the completed state.
