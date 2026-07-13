# Plan: Jigsaw Completion Reporting

## Decisions

- In-game completion uses the requested formula: `(tile count + 1 - component count) / tile count`.
- In-game percent labels can use rounded integer percent, for example `42% complete`.
- The solo `JigsawPanel` should also switch from `solved/total joins` to percent completion.
- Public lobby progress reports should be truncated to 10% increments before they are sent.
- Public lobby progress should be sent with the normal public peer heartbeat rather than as a separate high-frequency reporting loop.
- Public lobby aggregation uses the maximum active peer progress report.
- If a public lobby row has a saved local game, display progress from the local saved state instead of the server aggregate.
- Completed public games can keep the current easiest behavior. Do not add a special "show at 100%" delay unless the implementation naturally does so.
- Contribution reporting counts current live valid connections only.
- Connections without usable CRDT metadata are excluded from contribution reporting.
- Clue-created connections count for the actor who applied the clue.
- Contribution copy can be concise, for example `You: 3/9 joins`, and should only appear when multiple actors have contributed current valid connections.

## Phase 1: Core Completion And Contribution Stats

Goal: make the board emit the metrics every caller needs without changing the jigsaw document schema.

Tasks:

1. Add reusable completion helpers in `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`.
   - Add a helper that accepts a board and state, uses effective connections, and returns:
     - `tileCount`
     - `componentCount`
     - `completionRatio`
   - Keep the zero-tile guard even though normal jigsaw boards should have pieces.
   - Use `effectiveConnections(board, validConnections(board, state.connections))` so the formula matches `isJigsawPuzzleComplete`, including Mobius paired connections.

2. Extend `JigsawBoardStats` in `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`.
   - Add `tileCount`, `componentCount`, and `completionRatio`.
   - Keep `solvedConnections` and `totalConnections` temporarily for compatibility with existing callers/tests.
   - Prefer deriving `componentCount` from `projection.layout.components.length` because the layout already uses effective connections.

3. Add contribution stats to `JigsawBoard`.
   - Add an optional prop such as `localActor?: string`.
   - Read CRDT metadata for `editor.$.connections` with the existing `hasCrdtMeta` pattern.
   - Count only explicit live valid connection keys returned by `validConnections`.
   - For each valid key, require a primitive metadata entry and derive actor with `hlc.unpack(meta.ts).node`.
   - Exclude connections whose metadata is missing, tombstoned, or not primitive.
   - Emit contribution stats only when at least two distinct actors remain after filtering.
   - Suggested stat shape:

```ts
type JigsawContributionStats = {
  localCreatedConnections: number;
  totalCreatedConnections: number;
  actorCount: number;
};
```

4. Add focused helper tests in `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`.
   - Untouched puzzle returns `1 / tileCount`.
   - A partial puzzle follows `(tileCount + 1 - componentCount) / tileCount`.
   - A one-component puzzle returns `1`.
   - Mobius paired effective connections produce completion stats consistent with `isJigsawPuzzleComplete`.

## Phase 2: In-Game UI

Goal: replace join-count progress text with completion percent and add contribution text where useful.

Tasks:

1. Update `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`.
   - Pass the existing `actor` prop into `JigsawBoard` as `localActor`.
   - Replace `{solvedConnections}/{totalConnections} joins` with formatted percent completion.
   - Keep the existing completed badge behavior.

2. Update `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`.
   - Pass `localActor` into `JigsawBoard`.
   - Replace the strangers header join-count text with `formatCompletionPercent(stats.completionRatio)`.
   - Render contribution text only when `stats.contribution` exists.
   - Use the accepted copy pattern, for example `You: 3/9 joins`.

3. Add formatting helpers close to the UI or in a small shared jigsaw utility.
   - `formatCompletionPercent(ratio)` should clamp to `[0, 1]` and display an integer percent.
   - Avoid using the 10% lobby bucket for in-game display.

4. Update component tests.
   - `JigsawStrangersPlaying.test.tsx` mocked `JigsawBoard` stats need the new fields.
   - Add assertions that the strangers header shows percent completion.
   - Add assertions that contribution text is hidden with one contributing actor and visible with multiple contributing actors.
   - Update any solo/local app tests that asserted `joins` text.

## Phase 3: Saved Local Progress For Lobby Rows

Goal: let active public rows with local saved state show the local progress answer.

Tasks:

1. Extend saved-game summaries in `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.ts`.
   - Add `completionRatio` or `completionPercent` to `SavedJigsawGameSummary`.
   - Reuse the persisted board artifact lookup currently used by `persistedGameIsComplete`.
   - Compute progress from persisted board plus `record.history.doc.state`.
   - If the board artifact is missing, invalid, or has a bad fingerprint, return `0` progress and keep `completed: false`.

2. Add a lobby progress bucket helper.
   - Public lobby display should use a 10% bucket for consistency with reports.
   - Suggested behavior: `Math.floor(clampedRatio * 10) * 10`, with a special case that completed games display `100`.
   - Use integer percent values for lobby display, not floating ratios.

3. Update `JigsawStrangersHome.ActiveGameRow`.
   - Add a `Progress` fact.
   - If `savedGame` exists, use its local saved progress.
   - Otherwise use the public lobby entry's server-reported progress.
   - Keep the active/saved row de-duplication behavior unchanged.

4. Update `JigsawStrangersApp.test.tsx`.
   - Active public rows display server progress when there is no saved game.
   - Active public rows display local saved progress when a saved game exists.
   - Inactive saved games can keep the existing completed badge, with progress optional unless the UI explicitly adds it.

## Phase 4: Lobby API Contract

Goal: carry bucketed progress through heartbeat payloads and list responses.

Tasks:

1. Extend shared lobby types in `examples/react-crdt/src/lib/peerjs/lobbyTypes.ts`.
   - Add `completionPercent: number` to `PublicLobbyGame`.
   - Add optional progress fields to `UpsertPublicPeerRequest`:

```ts
completed?: boolean;
completionPercent?: number;
```

   - Keep `ReportPublicGameCompletionRequest` for compatibility, but make it use the same progress fields or route it through the same server logic.

2. Update `examples/react-crdt/src/lib/peerjs/lobbyClient.ts`.
   - Validate `completionPercent` in list/create/join/resume/completion responses.
   - Validate outgoing `completionPercent` is an integer between `0` and `100`.
   - Continue recursively rejecting image/attribution/data URL fields.
   - Keep `/completion` support unless removing it is clearly safe across tests and helpers.

3. Update app-level public lobby types and fixtures.
   - `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyTypes.ts`
   - `JigsawStrangersApp.test.tsx` `publicLobbyGame(...)`
   - `JigsawStrangersPlaying.test.tsx` `completionLobbyGame(...)`
   - `publicLobbyClient.test.ts`

4. Update public heartbeat calls.
   - Created-public and resumed-public heartbeat in `JigsawStrangersPlaying.tsx` should include the latest bucketed `completionPercent` and `completed`.
   - Joined-public heartbeat in `JigsawStrangersPublicJoining.tsx` should do the same.
   - Store the latest stats in a ref so the heartbeat interval can read current progress without rescheduling unnecessarily.
   - Also send immediately when the bucket changes so lobby progress does not wait up to 25 seconds.
   - Stop relying on completion-change-only calls for normal progress reporting.

5. Preserve archive behavior.
   - `completed: true` in a heartbeat should still participate in the current completion archive logic.
   - If a peer later sends `completed: false`, clear only that peer's completion flag while preserving its latest progress percent.

## Phase 5: Lobby Server Storage And Aggregation

Goal: persist per-peer progress and expose max active progress in public game listings.

Tasks:

1. Update store interfaces in `examples/peer-mesh-lobby/src/store.ts`.
   - Add `completionPercent` to `PublicGameLobbyEntry`.
   - Add optional heartbeat progress fields to `UpsertPublicPeerInput`.
   - Add the same fields to `ReportPublicGameCompletionInput`.

2. Update schema in `examples/peer-mesh-lobby/src/schema.ts`.
   - Extend the existing `game_completion_reports` table or introduce a `game_progress_reports` table.
   - A practical extension is:

```sql
completed integer not null default 1,
completion_percent integer not null default 100
```

   - Existing rows should represent completed peers at `100`.
   - Add a migration/upgrade path for existing SQLite and Cloudflare D1 databases; `create table if not exists` alone will not add columns.

3. Update `store.bun.ts` and `store.cloudflare.ts`.
   - When `/peers` receives progress fields, upsert a per-peer progress row.
   - Count completed peers with `completed = 1` and recent active peer joins.
   - Aggregate listed progress as max `completion_percent` among recent active peers.
   - Default listed progress to `0` when there are no active progress reports.
   - Keep stale peer reports out of the aggregate.
   - Keep completion archive behavior based on active completed peer count.

4. Update protocol validation in `examples/peer-mesh-lobby/src/protocol.ts`.
   - `completionPercent`, when present, must be an integer multiple of 10 between `0` and `100`.
   - `completed`, when present on heartbeat, must be boolean.
   - `/completion` may require both fields or may preserve the old boolean-only shape by defaulting percent to `100` for completed and `0` for incomplete.

5. Add server tests.
   - `store.bun.test.ts` stores progress from heartbeat.
   - `store.bun.test.ts` list aggregation uses max active progress.
   - `store.bun.test.ts` stale peer progress is ignored.
   - `store.bun.test.ts` completed peer counting still archives as before.
   - `protocol.bun.test.ts` validates heartbeat progress fields.
   - `protocol.bun.test.ts` list responses include `completionPercent`.
   - `protocol.bun.test.ts` rejects non-10% increments and out-of-range values.

## Phase 6: Client Report Scheduling

Goal: avoid noisy progress traffic while still making lobby progress feel current.

Tasks:

1. Add a client bucket helper.
   - Convert `completionRatio` to a 10% integer bucket.
   - Truncate downward, except completed puzzles should report `100`.
   - Clamp all values to `[0, 100]`.

2. Deduplicate heartbeat progress.
   - Track the last reported `{gameId, peerId, admissionToken, completed, completionPercent}`.
   - Normal 25 second heartbeats can resend the same value because they also keep the peer active.
   - Immediate progress reports should only fire when the bucket or completed flag changes.

3. Keep error handling non-blocking.
   - Heartbeat progress failures should behave like existing heartbeat failures.
   - If a completed heartbeat receives `archived`, `expired`, or `not_found`, set the existing public lobby closed status when practical.
   - Do not block local play on progress-report failures.

4. Update tests in `JigsawStrangersPlaying.test.tsx` and `JigsawStrangersPublicJoining` coverage if present.
   - Public heartbeat includes progress fields.
   - Bucket changes trigger an immediate heartbeat.
   - Duplicate stats in the same bucket do not trigger extra immediate calls.
   - Completion true reports `100`.

## Phase 7: Validation

Run focused tests first:

```sh
cd examples/react-crdt
npm exec vitest -- src/apps/jigsaw/jigsaw.test.ts
npm exec vitest -- src/apps/jigsaw-strangers/publicLobbyClient.test.ts
npm exec vitest -- src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx
npm exec vitest -- src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx
```

Run lobby server tests:

```sh
cd examples/peer-mesh-lobby
bun test src/store.bun.test.ts src/protocol.bun.test.ts
```

Run broader validation:

```sh
cd examples/react-crdt
npm run build
```

Manual checks:

- solo jigsaw header shows percent completion
- strangers in-game header shows percent completion
- contribution appears only after multiple actors create live valid connections
- clue-created joins count for the actor who clicked clue
- active public lobby rows show progress
- active public rows with local saved state prefer local saved progress
- completed public games still close from the lobby according to existing archive behavior

## Non-Goals

- No jigsaw document schema change for contribution tracking.
- No historical contribution accounting for undone or removed joins.
- No special completed-game retention UX in the public lobby.
- No new progress polling endpoint.
- No image or artifact data in public lobby payloads.
