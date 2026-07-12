# Research: Jigsaw Puzzle Completion State

## Goal

Add an explicit completed state for jigsaw puzzles, show a completion celebration, mark completed saved games, and remove completed public games from the public lobby once enough active peers report completion.

The important design choice is that completion should become part of the puzzle document, not only local UI state. Saved-game badges and peer consensus both become simpler if every peer eventually sees the same "completed" field in the CRDT document.

## Relevant Files

- `examples/react-crdt/src/apps/jigsaw/schema.ts`
- `examples/react-crdt/src/apps/jigsaw/model.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersSavedGames.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.test.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx`
- `examples/react-crdt/src/lib/peerjs/lobbyTypes.ts`
- `examples/react-crdt/src/lib/peerjs/lobbyClient.ts`
- `examples/peer-mesh-lobby/src/store.ts`
- `examples/peer-mesh-lobby/src/protocol.ts`
- `examples/peer-mesh-lobby/src/schema.ts`
- `examples/peer-mesh-lobby/src/store.bun.ts`
- `examples/peer-mesh-lobby/src/store.cloudflare.ts`
- `examples/peer-mesh-lobby/src/protocol.bun.test.ts`
- `examples/peer-mesh-lobby/src/store.bun.test.ts`

## Current Code Shape

`JigsawState` currently has only:

```ts
{
    positions: Record<string, Coord>;
    connections: Record<string, number>;
    subBoards?: Record<string, JigsawSubBoard>;
}
```

There is no persisted completion field.

`JigsawBoard` already calculates the displayed progress:

```ts
const totalConnections = board.pieces.reduce((sum, piece) => sum + piece.neighbors.length, 0) / 2;
const solvedConnections = validConnections(board, connections).length;
```

Those numbers flow through `JigsawBoardStats` to `JigsawPanel` and `JigsawStrangersPlaying`, where headers render `solvedConnections/totalConnections`.

Moves and clues only add position/connection patches. The drag path dispatches:

```ts
[
    positionPatch(latest, authorityPiece, storedAnchorPosition),
    ...newConnections.map(connectionPatch),
]
```

The clue path can also add a connection patch. There is no single command layer for all jigsaw changes, so completion marking should be handled by a shared helper plus a React effect that observes state after changes.

Saved games are stored in IndexedDB through `privateGamePersistence.ts`. `SavedJigsawGameSummary` includes title, visibility, timestamps, and artifact count, but no completion field. Summaries are produced from the saved CRDT history and artifact manifest.

Public games are listed through the shared lobby API. `PublicLobbyClient` supports list/create/join/resume/upsert peer. There is no complete/archive endpoint in the HTTP protocol. The concrete Bun and Cloudflare stores do have an internal `archiveGame()` method, and listings already omit rows with `archived_at` set.

The public lobby is intentionally metadata-only. It does not store the puzzle document, CRDT updates, images, or artifacts. Completion removal should keep that model: peers report completion to the lobby, and the lobby archives the row once the quorum rule is satisfied.

## Recommended Implementation

### 1. Add Explicit Jigsaw Completion State

Add a small optional field to `JigsawState`, for example:

```ts
export type JigsawCompletionState = {
    completedAt: string;
};

export type JigsawState = {
    positions: Record<string, Coord>;
    connections: Record<string, number>;
    subBoards?: Record<string, JigsawSubBoard>;
    completed?: JigsawCompletionState;
};
```

Keep it optional so older documents remain shape-compatible at runtime.

Add helpers in `jigsaw.ts`:

- `totalJigsawConnections(board)`
- `solvedJigsawConnections(board, state)`
- `isJigsawPuzzleComplete(board, state)`
- `completedPatch(state, completedAt)`

Use those helpers in `JigsawBoard` instead of duplicating the count logic. That gives tests one authoritative completion rule.

Mobius note: current rendering uses `effectiveConnections()` for paired mobius layout, while the UI progress uses explicit `validConnections()`. `snapCandidates()` canonicalizes mobius paired connection keys. The completion helper should define the authoritative total with tests. It may need to count unique canonical connection keys rather than raw `sum(neighbors)/2` if the current UI total overcounts paired mobius connections.

### 2. Mark Completion Idempotently

Add a completion marker effect in both jigsaw surfaces:

- `JigsawPanel` for the generic jigsaw app.
- `JigsawStrangersGame` for public/private strangers games.

The effect should:

- read the latest document state
- compute `isJigsawPuzzleComplete(currentJigsawBoard(), state)`
- no-op if `state.completed` already exists
- dispatch `completedPatch(state, new Date().toISOString())`

This makes completion eventual and idempotent. It also avoids threading completion patches through every move/clue path.

### 3. Show Confetti/Celebration

Implement this locally in React/CSS rather than adding a dependency. `examples/react-crdt` has no confetti package, and a simple overlay is enough.

Recommended shape:

- Add a `JigsawCompletionCelebration` component near `JigsawBoard` or `JigsawStrangersPlaying`.
- Render it over the board viewport when completion transitions from false to true in the current mounted session.
- Use CSS keyframes with a short lifetime, then remove the overlay.
- Respect `prefers-reduced-motion: reduce` by showing a static/shorter celebration instead of a heavy animation.

Avoid firing confetti simply because a saved completed game is opened. Initialize the previous-completed ref from the loaded state and only celebrate on a false-to-true transition.

### 4. Add Saved-Game Completion Badges

Extend `SavedJigsawGameSummary`:

```ts
completed?: boolean;
completedAt?: string;
```

Populate it in `gameRecordToSummary()` from `record.history.doc.state.completed`.

Then update `JigsawStrangersSavedGames` rows to display a small `Completed` badge near the title or visibility fact. If the consolidated home task is implemented later, the same summary field can be reused there.

If product wants old saved games that already have all joins to show completed, summary calculation would need to load the saved board artifact and derive completion from `connections`. The current summary path only uses the game record and artifact manifest, so derived legacy completion is more work.

### 5. Add Public Lobby Completion Reports

Add a first-class lobby API instead of trying to infer completion from public metadata or PeerJS social messages.

Suggested shared types:

```ts
export type CompletePublicGameInput = UpsertPublicPeerInput;

export type CompletePublicGameResult = {
    gameId: string;
    completed: boolean;
    archived: boolean;
    activePeerCount: number;
    reportCount: number;
    requiredReportCount: number;
};
```

Suggested client method:

```ts
completeGame(gameId: string, input: CompletePublicGameInput): Promise<CompletePublicGameResult>;
```

Suggested HTTP route:

```txt
POST /api/games/:gameId/completed
```

The body can match `upsertPeer`: `{peerId, actor?, admissionToken}`. The lobby should validate admission, heartbeat/upsert that peer, record one completion report per `(game_id, peer_id)`, then archive the game if:

```ts
requiredReportCount = activePeerCount <= 1 ? 1 : 2;
reportCount >= requiredReportCount;
```

Important store details:

- Add `game_completion_reports(game_id, peer_id, reported_at)` to `schema.ts`.
- Count only reports from currently active/recent peers by joining reports to `game_peers` with the existing heartbeat cutoff.
- Keep the operation transactional in both `store.bun.ts` and `store.cloudflare.ts`.
- Reuse `archived_at` to hide from listing. Add `completed_at` only if we need to distinguish completed vs full/inactive archives later.

In React, public peers should report once when the CRDT state becomes completed and the client has:

- `session.visibility === 'public'`
- a local PeerJS id
- a public lobby admission token
- a non-expired public listing window, if available

Created/resumed public games currently keep the admission token in `JigsawStrangersMeshPlaying`; joined public games receive it in `JigsawStrangersPublicJoiningLoaded`. `JigsawStrangersGame` will need either a new prop for public lobby reporting or an `onCompleted` callback supplied by those wrappers.

### 6. Testing Targets

Focused unit tests:

- `jigsaw.test.ts`
  - helper returns incomplete for initial state
  - helper returns complete when all expected connections exist
  - helper ignores invalid connection keys
  - helper covers torus and mobius canonical connection behavior
  - `completedPatch` adds/replaces the expected field

- `privateGamePersistence.test.ts`
  - saved summary includes `completed: true` and `completedAt`
  - incomplete records omit or set `completed: false`

- `JigsawStrangersApp.test.tsx`
  - saved completed game displays a `Completed` badge
  - incomplete saved game does not

- `JigsawStrangersPlaying.test.tsx`
  - created/resumed/joined public games call `completeGame` after completion
  - completion report is not sent twice across re-renders
  - private games do not call the public lobby completion API
  - confetti/celebration appears on completion transition

- `protocol.bun.test.ts`
  - completion route rejects malformed/image-bearing bodies
  - completion route validates admission
  - one active peer can archive with one report
  - two active peers require two distinct reports
  - archived completed game disappears from `GET /api/games`

- `store.bun.test.ts`
  - completion reports are distinct per peer
  - stale peer reports do not count toward active quorum
  - archive deletes peer rows consistently with existing archive behavior

Cloudflare store behavior should mirror the Bun store. If there are existing Worker/Vitest tests for the lobby path, add equivalent completion coverage there too.

Useful validation commands:

```sh
cd examples/react-crdt
npm exec vitest -- src/apps/jigsaw/jigsaw.test.ts src/apps/jigsaw-strangers/privateGamePersistence.test.ts src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx
npm run build:jigsaw-strangers
```

```sh
cd examples/peer-mesh-lobby
bun test src/protocol.bun.test.ts src/store.bun.test.ts
```

## Risks

- Changing `JigsawState` changes the app schema fingerprint. `privateGamePersistence.ts` currently rejects saved records whose `schemaVersion` or `schemaFingerprintHash` does not match the current `jigsawApp`. Without a migration/compatibility path, existing saved games may disappear from the saved list after this change.
- Completion should be idempotent across peers. Multiple peers may dispatch the completed field with different timestamps. That is acceptable if the field is terminal, but tests should not assume a specific winner in collaborative races.
- A public game can be archived by completion while clients are still heartbeating. Heartbeat failures after archive should be ignored or surfaced as a benign completed-lobby status, not as a scary connection failure.
- If completion relies only on the current `solvedConnections/totalConnections` math, any existing progress-count bug becomes a completion bug. Consolidating and testing the helper first reduces that risk.
- Social/ephemeral messages are not enough for public lobby removal because the lobby needs a durable, admission-validated report count.

## Open Questions

1. Is completion terminal? If a user undoes the final connection in the generic jigsaw app, should `completed` remain true, or should the puzzle become incomplete again?
    - any 'undo' would also undo the completed value, as long as it's tracked in the normal umkehr crdt

2. Should confetti fire only on the live completion transition, or also when opening an already completed saved game?
    - sure it can fire when opening a completed game

3. Do we need to preserve existing saved games across the schema fingerprint change? If yes, this task needs a small jigsaw saved-game migration or legacy fingerprint acceptance path.
    - no need

4. Should the lobby distinguish completed archives from full/inactive archives with a `completed_at` column and a specific error code, or is `archived_at` enough because completed games only need to disappear from listing?
    - no need

5. For public completion quorum, should stale reports ever count? The recommended answer is no: count reports only from currently active lobby peers.
    - yeah must be active

6. If active peer count drops from two to one after one report, should the game archive immediately on the next single-peer report, or should it remember that two active peers were present when the first report happened?
    - archive

7. Should saved completed games be sorted or filtered differently, or only display a badge?
    - just display a badge
