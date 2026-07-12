# Research: Jigsaw Completion Reporting

## Goal

Update "Puzzles With Strangers" completion reporting so:

- the public lobby can show percent completion for active games
- the in-game header reports completion as `(tile count + 1 - component count) / tile count`
- in-game contribution reporting shows `your created connections / all created connections`, but only when multiple actors have contributed connections

## Relevant Files

React app:

- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersHome.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyTypes.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.test.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`

Shared lobby client:

- `examples/react-crdt/src/lib/peerjs/lobbyTypes.ts`
- `examples/react-crdt/src/lib/peerjs/lobbyClient.ts`

Lobby server:

- `examples/peer-mesh-lobby/src/store.ts`
- `examples/peer-mesh-lobby/src/store.bun.ts`
- `examples/peer-mesh-lobby/src/store.cloudflare.ts`
- `examples/peer-mesh-lobby/src/schema.ts`
- `examples/peer-mesh-lobby/src/protocol.ts`
- `examples/peer-mesh-lobby/src/protocol.bun.test.ts`
- `examples/peer-mesh-lobby/src/store.bun.test.ts`

## Current State

### In-game reporting

`JigsawBoard` emits `JigsawBoardStats` through `onStatsChange`. The current stats are:

- `title`
- `solvedConnections`
- `totalConnections`
- `completed`
- `hasClue`

The in-game strangers header renders this as:

```text
{solvedConnections}/{totalConnections} joins
```

`JigsawPanel` uses the same stats and also renders `solvedConnections/totalConnections joins` for the solo/local jigsaw app.

`solvedConnections` is `validConnections(board, state.connections).length`. `totalConnections` is all neighbor edges on the board. This is not the requested completion formula.

The core jigsaw model already has the right primitives:

- `validConnections(board, state.connections)`
- `effectiveConnections(board, explicitConnections)`
- `connectedComponents(board, connections)`
- `isJigsawPuzzleComplete(board, state)`

`isJigsawPuzzleComplete` already uses effective connections and checks for one connected component. `buildPuzzleLayout` also derives `layout.components` from effective connections.

The requested percent can be derived as:

```ts
const explicitConnections = validConnections(board, state.connections);
const connections = effectiveConnections(board, explicitConnections);
const componentCount = connectedComponents(board, connections).length;
const tileCount = board.pieces.length;
const completionRatio = tileCount === 0 ? 0 : (tileCount + 1 - componentCount) / tileCount;
```

This intentionally reports `1 / tileCount` at the untouched starting state, not `0`, because each isolated tile counts as one component.

### Public lobby reporting

The public home screen lists active games from `publicLobbyClient().listGames({kind: PUBLIC_JIGSAW_KIND})`.

`PublicLobbyGame` currently contains:

- `gameId`
- `kind`
- `kindTitle`
- `joinUrl`
- `createdAt`
- `expiresAt`
- `activePeerCount`
- `maxPlayers`
- `metadata`

`JigsawStrangersHome.ActiveGameRow` renders status, game id, active peers, slots, surface, tabs, time, and optional local updated time. There is no progress/completion field in the lobby entry type or UI.

There is already a public completion endpoint:

```ts
publicLobbyClient().reportGameCompletion(gameId, {
  peerId,
  actor,
  admissionToken,
  completed,
})
```

Both created-public and joined-public flows call this only when `stats.completed` changes. The server stores this as a per-peer boolean completion report in `game_completion_reports(game_id, peer_id, reported_at)`.

The server uses those boolean reports to archive completed games:

- one active peer requires one completed report
- two active peers require two completed reports
- stale peer reports are ignored by joining to recent active peers
- an incomplete report clears that peer's completion report

There is no persisted percentage today. To show percent completion in the lobby, the client and server need a contract change, not just UI work.

### Contribution reporting

`JigsawState` stores connections as:

```ts
connections: Record<string, number>
```

There is no application-level `createdBy` field.

The CRDT document does retain metadata for each record entry. `JigsawBoard` already uses `editor.useCrdtMeta(editor.$.positions)` to derive position versions. The same pattern can read `editor.useCrdtMeta(editor.$.connections)`.

For a connection entry, the metadata should be a primitive timestamp. The actor can be derived with:

```ts
hlc.unpack(meta.ts).node
```

That means contribution reporting can likely be implemented without changing the jigsaw schema:

- read CRDT metadata for `connections`
- count current valid connection keys by creator actor
- show contribution only when at least two distinct actors have current created connections
- use `localActor` from `JigsawStrangersGame` for "your" count

This counts current live connection entries. It would not count historical attempts that were later undone, overwritten, or cleared.

## Recommended Implementation Direction

### 1. Extend board stats

Add fields to `JigsawBoardStats` while keeping existing fields until callers are migrated:

- `tileCount`
- `componentCount`
- `completionRatio`
- maybe `completionPercent` if UI code should avoid repeated formatting
- optional `contribution` stats when a local actor is supplied

Suggested shape:

```ts
type JigsawContributionStats = {
  localConnections: number;
  totalConnections: number;
  actorCount: number;
};
```

To avoid ambiguity with the existing `totalConnections`, consider renaming new contribution fields to `localCreatedConnections` and `totalCreatedConnections`.

`JigsawBoard` already computes `projection`, and `projection.layout.components` is based on effective connections. The lowest-risk implementation may be to derive component count from `projection.layout.components.length` instead of recomputing it separately.

### 2. Update in-game UI

In `JigsawStrangersGame`, replace the connection-count header text with formatted completion percent, for example:

```text
42% complete
```

Then add contribution text only when contribution stats exist and `actorCount > 1`, for example:

```text
You: 3/9 joins
```

`JigsawStrangersGame` already has `localActor`, so it can pass that into `JigsawBoard` or use it when deriving display text from emitted stats.

Decide whether `JigsawPanel` should also switch from `joins` to percent completion. The task is scoped to "jigsaw puzzles with strangers", so this can be left unchanged if `JigsawBoardStats` keeps backwards-compatible fields.

### 3. Report progress to the lobby

Extend the public lobby completion request and response to include progress, likely as a ratio:

```ts
type ReportPublicGameCompletionRequest = UpsertPublicPeerRequest & {
  completed: boolean;
  completionRatio: number;
};

type PublicLobbyGame = {
  ...
  completionRatio?: number;
};
```

Use a ratio in API/storage and format as percent in UI. Clamp/validate to `[0, 1]` in both client and server.

Created-public and joined-public flows should report when `completionRatio` changes, not only when `completed` changes. To avoid spamming:

- dedupe by `{gameId, peerId, admissionToken, completed, completionRatio}`
- optionally round the ratio before reporting, such as integer percent or basis points
- optionally throttle reports if drag operations can emit many stats changes

Keep the existing `completed` boolean because the server's archive behavior depends on active peers reporting completion. `completed` should continue to come from `stats.completed` / `isJigsawPuzzleComplete`, not from `completionRatio >= 1` alone unless both are guaranteed equivalent.

### 4. Store and list lobby progress

The lobby server needs schema and store changes in both SQLite and Cloudflare implementations.

Potential storage options:

- extend `game_completion_reports` with `completion_ratio real not null default 0`
- or rename/generalize the concept to progress reports in a future migration

Because this is existing schema SQL rather than an explicit migrations directory, check deployment expectations before assuming `create table if not exists` changes will update an existing database. Existing SQLite/D1 databases may need an `alter table` path.

For list rendering, `PublicGameLobbyEntry` should include the aggregated progress value. The store can aggregate active peer reports only, similar to `activeCompletionReportCount`.

Candidate aggregation policies:

- newest active report by `reported_at`
- max active report
- average active reports

Newest active report is probably closest to "latest known shared puzzle state", but it can regress if a lagging peer reports after a more up-to-date peer. Max is robust against lag for normal monotonic solving, but it will overstate progress after undo or connection removal. This needs a product decision.

### 5. Preserve completion archive behavior

Current server behavior archives and removes a public game once enough active peers report `completed: true`. That means the lobby usually will not show a 100% completed game for long. If the requested "lobby screen should report percent completion" includes seeing completed games at 100%, archive behavior would also need to change. Otherwise, progress is for in-progress listed games.

## Testing Notes

Add or update unit/component tests:

- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
  - percent formula with zero, partial, and one-component cases
  - formula should use effective Mobius connections consistently with completion
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx`
  - header renders percent instead of `solved/total joins`
  - public progress reports are sent on completion ratio changes
  - duplicate progress reports are deduped
  - contribution display appears only after multiple actors contributed connections
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
  - active lobby rows render progress percent from `PublicGameLobbyEntry`
- `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.test.ts`
  - request includes `completionRatio`
  - response/list validation accepts the new field and rejects malformed values
- `examples/peer-mesh-lobby/src/store.bun.test.ts`
  - stores progress reports
  - excludes stale peer progress from active aggregation
  - keeps existing completion archive behavior
- `examples/peer-mesh-lobby/src/protocol.bun.test.ts`
  - validates/clamps/rejects malformed progress
  - list response includes progress

Because the lobby store has both Bun SQLite and Cloudflare implementations, mirror store changes in `store.bun.ts` and `store.cloudflare.ts`.

## Open Questions

- Should the public lobby display progress for active saved local games using the local saved state, the lobby server's reported progress, or both? Current active rows merge public and saved records.
    - local saved state
- What aggregation should the lobby use when active peers report different completion ratios: newest report, max report, average report, or something else?
    - max report
- Should completion reports be rounded before sending to the server? Integer percent is simpler and avoids reporting every tiny ratio change, but ratio/basis-points preserve precision.
    - truncate to 10% increments. send it along with heartbeat
- Should a completed public game continue to appear briefly at `100% complete`, or is the current immediate archive/removal behavior still desired?
    - whatever is easier
- Should the solo `JigsawPanel` also switch from `solved/total joins` to percent completion, or should this change stay only in `JigsawStrangersGame`?
    - yes
- For contribution reporting, does "created connections" mean current live valid connections, or historical connections created over the whole session including undone/removed connections?
    - live valid connections
- If CRDT metadata is unavailable or a connection entry has non-primitive/tombstone metadata, should that connection be excluded from contribution reporting or counted as an unknown actor?
    - excluded
- Should clue-created connections count toward the local actor's contribution?
    - yes
- What exact in-game labels should be used for completion and contribution? The implementation can use concise labels like `42% complete` and `You: 3/9 joins`, but product copy is not specified.
    - sounds good
