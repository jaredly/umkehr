# Plan: Jigsaw Doubletap To Sub-board

## Decisions

- When multiple sub-boards are open, jump to the visually nearest open sub-board.
- Doubletapping a connected piece moves the whole connected component, matching drag behavior.
- Doubletap should work for main-board pieces in all main-board spaces: unplaced, plane, outer, torus surface, and mobius surface.
- Pieces already in a sub-board should not doubletap into another sub-board.
- Bounding-rectangle overlap avoidance is acceptable.
- Do not create snap connections during the automatic jump. Users can still drag within the sub-board to snap intentionally.
- Reuse the existing position model: store a single authority position with `subBoardPosition(...)`; do not change the schema.

## Phase 1: Placement Helper

Goal: add deterministic non-overlap placement that can be tested without React.

1. Add a pure helper in `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`.
   - Suggested name: `findNonOverlappingPiecePlacement` or `findNonOverlappingComponentPlacement`.
   - Inputs should include:
     - `board`
     - moving component pieces
     - authority piece
     - moving piece offsets from the authority piece
     - occupied sub-board positions
     - preferred authority position
   - Output should be the chosen authority position, or `null` only for invalid inputs.

2. Use existing geometry primitives.
   - Compute piece bounds with `rectForPiece(...)`.
   - Reject candidates with `rectsOverlap(...)`.
   - Treat the moving connected component as one shape by checking every moving piece rect against every occupied piece rect.
   - Exclude moving pieces from occupied positions if the helper is ever reused for an intra-sub-board move.

3. Candidate search.
   - Try the preferred position first.
   - Then search a deterministic square/spiral grid around it.
   - Use a step based on estimated piece size plus a small gap.
   - Keep expanding outward; sub-board logical space is unbounded, so the helper should find a slot with a reasonable iteration cap and fallback.

4. Unit tests in `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`.
   - Preferred placement is used when empty.
   - A colliding preferred placement chooses a nearby non-overlapping slot.
   - Multiple occupied pieces are avoided.
   - A connected multi-piece component is checked as a whole.

## Phase 2: Nearest Sub-board Targeting

Goal: choose the destination sub-board from the visual layout, not local open order.

1. Add a helper inside `JigsawBoard.tsx` to choose the nearest open sub-board.
   - Use the tap point or tapped piece visual center as the source point.
   - Compare against currently open sub-board surface or panel bounding rects.
   - Use distance to rect, not just distance to center, so a point near an edge chooses the intuitive target.
   - Filter out stale open ids that no longer exist in shared `subBoards` or lack a mounted surface ref.

2. Add a helper to compute the preferred logical sub-board position.
   - Use the destination sub-board surface's visible center.
   - Convert through that sub-board's pan/zoom:

     ```ts
     x: (surfaceRect.width / 2 - subViewport.panX) / subViewport.zoom
     y: (surfaceRect.height / 2 - subViewport.panY) / subViewport.zoom
     ```

   - Adjust this to an authority-piece position before calling the placement helper, because `rectForPiece(...)` applies the piece's bounds around the stored logical point.

## Phase 3: Doubletap Detection

Goal: recognize doubletap without regressing drag behavior.

1. Extend drag/tap state in `JigsawBoard.tsx`.
   - Add start client coordinates, start timestamp, and origin piece to `DragState`.
   - Track the previous completed tap in a `useRef`.

2. Detect completed taps in `finishDrag(...)`.
   - A tap is a primary-pointer interaction with movement below a small threshold, roughly 8-12 px.
   - A doubletap is the same piece within roughly 300-400 ms and within roughly 20-30 px.
   - Clear the tap ref after a successful doubletap so triple taps do not fire repeated jumps.

3. Keep drag semantics intact.
   - Normal drags should continue through the existing `finishDrag(...)` path.
   - On the second tap of a recognized doubletap, run the jump command and return instead of doing an unnecessary no-op drag dispatch.
   - Ignore doubletap when the origin target is `subBoard`.

4. Avoid relying only on `dblclick`.
   - The current pointer-down path calls `preventDefault()`, and mobile/touch doubletap is more reliable with explicit pointer tracking.

## Phase 4: Jump Command

Goal: move the selected main-board component into the chosen sub-board using existing CRDT position updates.

1. Add a command in `JigsawBoard.tsx`, for example `jumpPieceToNearestOpenSubBoard(piece, sourceClientPoint)`.

2. Validate eligibility.
   - Return when `readOnly`.
   - Return when there is no mounted open sub-board.
   - Return when the latest projected piece is already in `subBoard`.
   - Allow all other main-board spaces, including torus/mobius surface pieces.

3. Build latest movement context.
   - Use `editor.latest()` and `projectJigsawBoard(...)` so placement uses fresh state.
   - Determine the connected component and authority piece with the same layout data used by drag.
   - Compute moving piece offsets from the authority piece using latest projected positions.
   - Read occupied positions from the destination sub-board projection.

4. Place without overlap.
   - Choose the visually nearest open sub-board.
   - Compute preferred logical position from that sub-board's visible center.
   - Call the new placement helper.
   - Dispatch `positionPatch(latest, authorityPiece, subBoardPosition(targetId, chosenPosition))`.

5. Keep local layout consistent.
   - Remove moved pieces from local unplaced layout with `removeLocalPositions(...)`.
   - Suppress local move animation for the jump, as drag-to-sub-board already does for cross-space moves.
   - Do not add connection patches.

## Phase 5: Playwright Coverage

Goal: cover the user-visible behavior and regressions around targeting and overlap.

1. Add a focused smoke test in `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`.
   - Create/open a jigsaw document.
   - Create one sub-board.
   - Doubletap a visible main-board piece.
   - Assert that piece appears inside `.jigsawSubBoardSurface`.
   - Doubletap a second main-board piece.
   - Assert both sub-board piece bounding boxes do not overlap.
   - Assert the moved pieces are no longer rendered as unplaced pieces in the main `.jigsawCanvas`.

2. Add nearest-sub-board coverage.
   - Open two sub-boards.
   - Place or resize them so one is visually nearer to the tapped piece.
   - Doubletap a main-board piece.
   - Assert it lands in the nearest sub-board, not simply the most recently opened one.

3. Add surface-board coverage.
   - Use the existing torus or mobius smoke setup.
   - Move a piece onto the surface.
   - Doubletap that visible surface piece.
   - Assert it lands in an open sub-board.

4. Use robust test helpers.
   - Prefer hit-testable piece helpers instead of fixed coordinates.
   - Use two pointer/click interactions if Playwright `dblclick` does not trigger the custom pointer-based detector consistently.
   - Compare bounding boxes with strict rectangle intersection checks.

## Phase 6: Verification

Run focused unit tests from `examples/react-crdt`:

```sh
npm exec vitest -- run src/apps/jigsaw/jigsaw.test.ts
```

Run focused browser coverage:

```sh
npm exec playwright -- test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts
```

Run a typecheck if the touched code is more than local helpers and one component path:

```sh
npm exec tsc -- -p tsconfig.json --noEmit
```

## Implementation Notes

- Keep the helper API small and geometry-oriented; React refs and DOM rects should stay in `JigsawBoard.tsx`.
- Preserve current drag-to-sub-board behavior. The new doubletap path should share model/update primitives, not replace drag logic.
- Be careful with torus/mobius rendered copies: the tapped visual position should resolve through the latest projection, and the command should store a sub-board position rather than a surface/outer position.
- Do not alter sub-board persistence or local UI storage for this task.
- Existing worktree edits in `JigsawBoard.tsx` and jigsaw smoke tests may be unrelated; merge around them rather than reverting.
