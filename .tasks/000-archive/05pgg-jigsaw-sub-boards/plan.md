# Plan: Shared Jigsaw Sub-Boards

## Decisions

- Collapsed sub-board tabs show the shared name plus a piece count.
- Expanded sub-boards use one local height value, shared across the open panels.
- Users can delete sub-boards. Pieces whose persisted position references a deleted sub-board are treated as unplaced.
- The Clue button remains limited to main-board placement spaces.
- Dropping from a sub-board onto the main board should snap against main-board pieces.
- Existing saved jigsaw-strangers games do not need migration support; old schema/fingerprint records may be rejected.
- Shared sub-board ordering is by `createdAt`, with id as a deterministic tie-breaker.

## Phase 1: Shared Schema And State Helpers

Update `examples/react-crdt/src/apps/jigsaw/schema.ts`.

- Extend `Coord` with optional `subBoardId?: string`.
- Add `JigsawSubBoard`:

```ts
export type JigsawSubBoard = {
    name: string;
    createdAt: string;
};
```

- Add `subBoards?: Record<string, JigsawSubBoard>` to `JigsawState`.
- Keep `subBoards` optional in the type/schema so generic local/PeerJS documents with older state can still be normalized as empty.
- Set `initialJigsawState.subBoards` to `{}`.
- Bump `jigsawApp.schemaVersion` from `1` to `2` in `JigsawApp.tsx`.
- Do not add a jigsaw-strangers saved-game migration. Its strict `schemaVersion`/`schemaFingerprintHash` checks can reject old saved games.

Add helper functions, likely in `jigsaw.ts`:

- `subBoardsForState(state)` returns `state.subBoards ?? {}`.
- `sortedSubBoardEntries(state)` sorts by `createdAt`, then id.
- `subBoardPosition(subBoardId, point)` stores `{x, y, subBoardId}`.
- `isSubBoardPosition(position)` checks for a non-empty `subBoardId`.
- `validSubBoardIdForPosition(state, position)` returns a sub-board id only if the id exists in `state.subBoards`.
- Store helpers should never write both `outer: true` and `subBoardId`; if malformed state has both, valid sub-board id should take precedence only while the referenced sub-board still exists.

## Phase 2: Placement, Layout, And Projection

Update the jigsaw layout model in `jigsaw.ts`.

- Extend `ComponentPlacementSpace` to include `'subBoard'`.
- Extend `PuzzleLayout` with sub-board identity maps:

```ts
componentSubBoardIds: Map<number, string>;
pieceSubBoardIds: Map<number, string>;
```

- Update `buildPuzzleLayout` so anchor selection ignores positions that reference deleted sub-boards.
- If a component has only stale deleted-sub-board positions, leave it without a layout position so it becomes unplaced.
- For valid sub-board anchors, derive connected component positions in that sub-board's local coordinate space.
- Ensure `unplacedPieces` treats valid sub-board pieces as placed and stale deleted-sub-board pieces as unplaced.

Update projection:

- Add `render.subBoards: Map<string, Map<number, ProjectedPiece>>` to `JigsawBoardProjection`.
- Add `subBoardId?: string` to `ProjectedPiece`, or expose identity via the new layout maps.
- Route valid sub-board pieces into `render.subBoards.get(id)`.
- Keep `render.all` populated with every rendered placed/unplaced piece.
- Keep main-board minimap behavior unchanged; sub-board pieces should not appear in the main minimap.

Update local tray cleanup in `JigsawBoard.tsx`:

- Pieces with valid shared positions, including sub-board positions, should be removed from `localLayout`.
- Pieces whose only persisted position references a deleted sub-board should be eligible for local unplaced arrangement.

## Phase 3: Snapping And Drop Targets

Replace the board-only drag target model with an identity-carrying target.

Suggested internal type in `JigsawBoard.tsx`:

```ts
type PlacementTarget =
    | {kind: 'plane'}
    | {kind: 'surface'}
    | {kind: 'outer'}
    | {kind: 'subBoard'; id: string};
```

Implementation work:

- Replace `DragSpace = 'outer' | 'surface'` with `PlacementTarget` or keep `DragSpace` for legacy paths and add a target wrapper.
- Register expanded sub-board panel elements and hit-test them by `clientX/clientY` during pointer-captured drags.
- Add pointer conversion for sub-board panels: screen coordinates become local panel coordinates, independent of board pan/zoom.
- Extend `projectJigsawDrag` or add a wrapper so dragged component positions can be projected into sub-board local coordinates.
- Add a store path for sub-board drops: `positionPatch(..., subBoardPosition(id, point))`.

Snapping rules:

- Main-board drops snap against the current main placement space. This includes pieces dragged from a sub-board onto the main board.
- Sub-board drops snap only against pieces already in the same sub-board.
- No cross-sub-board snapping.
- No snapping from a sub-board to hidden/collapsed sub-board pieces unless that sub-board is the active drop target.
- Clue generation stays unchanged for now: `jigsawCluePatch` should ignore sub-board spaces.

Delete behavior:

- Deleting a sub-board removes the `subBoards[id]` record only.
- Persisted `positions` entries with that `subBoardId` may remain as stale references.
- Layout/projection treats those stale references as unplaced, so the pieces return to the local unplaced tray without extra mutation.

## Phase 4: Sub-Board UI State And Controls

Add local UI state to both board hosts:

- `JigsawPanel.tsx`
- `JigsawStrangersPlaying.tsx`

Suggested state:

```ts
type JigsawSubBoardLocalState = {
    openIds: string[];
    height: number;
};
```

Behavior:

- New remote/shared sub-boards appear collapsed by default.
- Opening a sub-board appends its id to `openIds`.
- If opening would exceed two boards, remove the oldest local open id.
- Closing a board removes it from `openIds`.
- If a shared sub-board is deleted remotely, remove its id from local `openIds`.
- Height is one local value, clamped to reasonable min/max values.

Shared commands:

- Create sub-board:
  - generate a stable id, such as `sub-${crypto.randomUUID()}`.
  - assign default name `Board N`, where `N` is derived from current shared sub-board count.
  - set `createdAt` to `new Date().toISOString()`.
  - dispatch an add patch under `subBoards`.
- Rename sub-board:
  - replace the `name` field.
  - keep concurrent rename behavior as normal CRDT last-writer-wins.
- Delete sub-board:
  - remove the `subBoards[id]` entry.
  - do not patch piece positions.

## Phase 5: Dock Rendering And Piece Rendering

Add a dock component, either inside `JigsawBoard.tsx` initially or as `JigsawSubBoardDock.tsx` if the JSX grows too large.

Responsibilities:

- Render collapsed tabs for all shared sub-boards sorted by `createdAt`, then id.
- Show `Name (count)` or equivalent compact text on collapsed tabs.
- Count pieces from the current projection for each valid sub-board.
- Render one expanded panel full width.
- Render two expanded panels as equal-width columns.
- Render a top resize handle for the shared local height.
- Render rename and delete controls for each sub-board.

Piece rendering:

- Reuse the existing `JigsawPieceView`/`PieceCanvas` path so pieces look the same in sub-boards.
- Add a render mode for panel-local coordinates. Current `renderPiece` treats outer pieces as image-to-canvas coordinates with `boardGeometry.imageOffset`; sub-board pieces should not get that offset.
- Sub-board pieces should render in viewport CSS pixels, not inside the zoomed/panned `.jigsawCanvas`.
- Dragging a sub-board piece should use the same pointer interaction path as main-board pieces.

Overlay ordering:

- Render the dock as a sibling of `.jigsawCanvas` inside `.jigsawViewport`.
- Keep it above board pieces.
- Keep social/chat popovers in jigsaw-strangers above the dock.
- Move the minimap above the dock while panels are open, or give it a dynamic bottom inset.

## Phase 6: Styling

Update `examples/react-crdt/src/style.css`.

Add styles for:

- `.jigsawSubBoardDock`
- collapsed tab row
- expanded panel grid
- one-open and two-open layouts
- panel header/action controls
- panel-local piece surface
- resize handle
- count text next to the name
- minimap bottom offset when the dock is expanded

Use `examples/react-crdt/src/apps/jigsaw-strangers/jigsawStrangers.css` only for shell-specific z-index or viewport overrides.

Responsive requirements:

- On narrow screens, two open sub-boards still split the width without text overflow.
- Header controls and tab labels should truncate cleanly.
- The expanded dock height should not consume the whole viewport; clamp against viewport height.

## Phase 7: Tests

Add focused unit coverage in `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`.

- `validateJigsawState` accepts state with `subBoards`.
- Missing `subBoards` is treated as empty by helpers.
- `sortedSubBoardEntries` sorts by `createdAt`, then id.
- `placementSpaceForPosition`/layout classifies valid `subBoardId` positions as sub-board placement.
- Deleted-sub-board positions are ignored by layout and become unplaced.
- Connected component positions derive inside the same sub-board.
- `projectJigsawBoard` includes `render.subBoards`.
- Sub-board pieces do not appear in main-board minimap positions.
- `unplacedPieces` excludes valid sub-board pieces and includes stale deleted-sub-board pieces.
- Snapping works within the same sub-board.
- Snapping does not work across sub-boards.
- Dropping from a sub-board onto the main board can produce normal main-board snap candidates.
- `jigsawCluePatch` ignores sub-board-only pieces.

Add component coverage where practical.

- Shared sub-board tabs render collapsed by default.
- Tab labels show a piece count.
- Opening a third sub-board leaves only two open.
- One open board is full width; two open boards split width.
- Resize handle updates the local height.
- Rename dispatches a shared patch.
- Delete dispatches only the sub-board removal patch and causes stale pieces to show as unplaced.
- Dropping a local unplaced piece into a sub-board dispatches a position with `subBoardId`.
- Dropping a sub-board piece onto the main board dispatches a position without `subBoardId`.

Update existing jigsaw-strangers tests if the mocked `JigsawBoard` props need the new local sub-board state props.

## Phase 8: Verification

Run focused tests:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers
```

Run build checks:

```sh
cd examples/react-crdt
npm run build:jigsaw-strangers
```

Manual checks:

- Create a jigsaw document.
- Create, rename, open, close, resize, and delete sub-boards.
- Confirm collapsed tabs show name plus count.
- Confirm only two panels can be open locally.
- Drag a local unplaced piece into a sub-board and verify it disappears from another replica's unplaced tray and appears in the shared sub-board.
- Drag a sub-board piece back onto the main board and verify snapping works.
- Delete a sub-board with pieces in it and verify those pieces become unplaced locally.
- Repeat the core flow in `jigsaw-strangers.html`.
