# Research

## Scope

Task target is `examples/react-crdt`, specifically the jigsaw puzzle game on phone/touch clients:

- Increase snap margin, probably 2x-3x.
- Collapse header buttons and statuses into a hamburger menu.
- Make the minimap about half as large.
- Fix pinch-to-zoom on the main board. Sub-board pinch already works.
- Fix double-tap to move a piece to a sub-board.

## Findings

### Snap margin

Current snap threshold is calculated in `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`:

- `snapThreshold(board)` returns `Math.max(8, Math.min(size.width, size.height) * 0.12)`.
- `JigsawBoard` computes `threshold = snapThreshold(board)` and passes it into `snapCandidates(...)` when a drag finishes.
- The drag state already records `pointerType`, so this can be made touch-specific without changing mouse behavior.

Relevant locations:

- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts:2499`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:503`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:1103`

Recommended implementation:

- Prefer a touch-only multiplier in `JigsawBoard` at drop time, e.g. `drag.pointerType === 'touch' ? threshold * 2.5 : threshold`.
- If product intent is "looser snapping everywhere", change `snapThreshold(board)` directly instead.
- Keep the same `snapDistanceForBoard(...)` behavior, since it already handles plane, outer, surface, torus, mobius, and sub-board spaces.

Risk:

- A global 3x threshold may create accidental snaps on desktop, especially in dense piece clusters. Touch-only is lower-risk.

### Header hamburger

There are two jigsaw headers that may be in scope.

Solo/local jigsaw:

- `JigsawPanel` renders title, puzzle status, completed badge, and action buttons inline.
- Mobile CSS currently only shrinks and wraps the controls; it does not collapse them.

Relevant locations:

- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx:59`
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx:69`
- `examples/react-crdt/src/style.css:16`
- `examples/react-crdt/src/style.css:59`
- `examples/react-crdt/src/style.css:718`

Multiplayer/"jigsaw strangers":

- `JigsawStrangersGame` has a separate header with more status text and actions: source label, completion, contribution, completion badge, mesh status, notices, presence, chat, preview, reshuffle, clue, invite, home.
- Mobile CSS currently stacks/wraps this header rather than collapsing it.

Relevant locations:

- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx:629`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx:643`
- `examples/react-crdt/src/apps/jigsaw-strangers/jigsawStrangers.css:597`
- `examples/react-crdt/src/apps/jigsaw-strangers/jigsawStrangers.css:608`

Recommended implementation:

- Add a local menu-open state to each header component that is in scope.
- Keep the puzzle title visible in the header; move statuses and actions into a menu on small screens.
- Use a real button with `aria-expanded`, `aria-controls`, and an accessible label such as `Jigsaw menu`.
- Keep the desktop inline layout unchanged.
- For multiplayer, preserve `JigsawStrangersHeaderNotices`, presence, and chat as menu items or grouped controls; the notices already have accessible `role="status"` / `role="alert"` behavior.

### Minimap size

Minimap size is fixed in three places:

- `JigsawMinimap.tsx` SVG constants: `132 x 92`.
- CSS `.jigsawMinimap` and `.jigsawMinimap svg`: `132 x 92`.
- `JigsawBoard.tsx` overlay collision constants: `jigsawMinimapOverlayWidth = 132`, `jigsawMinimapOverlayHeight = 92`.

Relevant locations:

- `examples/react-crdt/src/apps/jigsaw/JigsawMinimap.tsx:16`
- `examples/react-crdt/src/style.css:379`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:283`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:796`

Recommended implementation:

- If "smaller by half" means half the width and height, use about `66 x 46`.
- Update all three size sources together so collision avoidance still reserves the correct overlay rectangle.
- Consider reducing minimap padding from `6` to `3` so the inner drawing remains legible.

Risk:

- `66 x 46` is very small for touch targeting. If touch usability matters more than exact visual size, consider `88 x 61` or keep the hit target larger with a smaller SVG inside.

### Main-board pinch zoom

The main board supports wheel/trackpad zoom and one-pointer pan. It does not have a multi-pointer gesture path.

Current main-board behavior:

- Ctrl/meta wheel zooms the main viewport.
- One primary pointer pans either the outer board or the torus/mobius surface.
- `startPan` ignores non-primary pointers, which prevents a second touch from becoming part of a pinch gesture.
- `updateDrag` only handles one pan pointer or one drag pointer.

Relevant locations:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:881`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:990`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:1005`

Sub-boards already implement the gesture model needed for pinch:

- `SubBoardGesture` tracks multiple pointers.
- Two pointers scale around their midpoint.
- One pointer pans.
- When a pointer ends, the gesture baseline is reset.

Relevant locations:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:2578`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:2601`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:2636`

Recommended implementation:

- Add a main-board gesture ref similar to `SubBoardGesture`.
- Track pointers relative to the main `jigsawViewport`.
- For one pointer, preserve current pan behavior.
- For two pointers, compute `nextZoom = clamp(startZoom * distance / startDistance, minZoom, maxViewportZoom)` and update `panX/panY` so the logical midpoint remains under the touch midpoint.
- Do not start the main-board gesture when dragging a piece, interacting with a sub-board, or using the minimap. Existing event propagation mostly supports this already.
- Decide whether a two-finger pinch that starts inside the torus/mobius surface should zoom the whole main board or manipulate only the surface. Whole-board zoom is the simpler interpretation of "main board pinch to zoom".

### Double-tap jump to sub-board

The double-tap jump path already exists:

- `startDrag(...)` records a potential tap in the drag state, including `pointerType`, start client point, start time, and the source piece rect.
- `finishDrag(...)` calls `completedPieceTapForDrag(...)`, compares it with `lastPieceTapRef`, and calls `jumpPieceToNearestSubBoard(...)` when it sees a matching double-tap.
- `jumpPieceToNearestSubBoard(...)` moves the component into the nearest open sub-board surface, or the nearest collapsed sub-board pill when no sub-boards are open.
- A meta-click shortcut also calls the same jump function.

Relevant locations:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:932`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:1035`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:1177`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:1194`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:1231`

Current thresholds:

- Double-tap max delay: `400ms`.
- Tap movement tolerance: `10px`.
- Double-tap point distance tolerance: `30px`.

Relevant location:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx:298`

Existing tests cover the behavior, but only with mouse input:

- `doubletap jumps a main-board piece to the closest open sub-board`
- `doubletap jumps a main-board piece to the closest collapsed sub-board pill when none are open`
- Torus-to-sub-board jump also uses the same `doubleTapPoint(...)` helper.
- `doubleTapPoint(...)` uses `page.mouse.click(...)`; it does not dispatch `pointerType: 'touch'`.

Relevant locations:

- `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts:327`
- `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts:429`
- `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts:599`
- `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts:940`

Recommended implementation:

- Add a touch double-tap Playwright helper similar to `pinchZoomSurface(...)` that dispatches two `pointerdown` / `pointerup` pairs with `pointerType: 'touch'` on the piece hit point.
- If the touch test fails because `completedPieceTapForDrag(...)` returns null, make tap tolerances pointer-type aware. For touch, use a larger movement tolerance and double-tap distance tolerance, e.g. `18-24px` movement and `44-60px` double-tap distance.
- Consider increasing touch double-tap delay to around `500ms`; `400ms` may be tight on phones.
- If the failure is caused by `pointercancel`, make sure the new main-board pinch gesture work does not clear `lastPieceTapRef` for ordinary single-touch taps.
- Avoid changing `jumpPieceToNearestSubBoard(...)` until a touch reproduction shows target selection is wrong; mouse coverage suggests the move logic itself is working.

## Test Targets

Existing Playwright coverage is a good place to extend:

- `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts` already checks main-board wheel pan/zoom and minimap recentering.
- The same file already has a reusable synthetic touch helper for sub-board pinch (`pinchZoomSurface`) and asserts sub-board pinch changes the canvas transform.

Recommended tests:

- Add a main-board pinch assertion to `contains jigsaw pieces and supports local canvas navigation`: dispatch two touch pointer streams on `data-testid="jigsaw-viewport"` and assert `data-testid="jigsaw-canvas"` transform changes.
- Keep or adapt the existing sub-board pinch test to prevent regression.
- Add touch-pointer double-tap coverage for open and collapsed sub-board jump. The current double-tap coverage uses mouse clicks only.
- Add a minimap size assertion, either CSS size or bounding box.
- Add mobile header coverage with a phone viewport: inline controls hidden, hamburger visible, menu opens, expected actions/statuses are reachable.
- If snap threshold is touch-only, add either a focused unit around the chosen threshold helper or an interaction test that uses `pointerType: 'touch'`.

## Open Questions

- Should the snap margin increase apply only to `pointerType === 'touch'`, or to mouse/trackpad clients too?
    - only touch pointer
- Should the multiplier be 2x, 2.5x, or 3x? I would start at 2.5x for touch only.
    - sure 2.5 sounds good
- Does "header buttons and statuses" include both solo `JigsawPanel` and multiplayer `JigsawStrangersGame`, or only one surface?
    - just the strangersgame
- For the minimap, does "smaller by half" mean half width/height (`66 x 46`, quarter area), or half area (`~93 x 65`)?
    - 1/4 area
- For torus/mobius puzzles, should a two-finger pinch inside the surface zoom the whole board, or should it be reserved for surface-local behavior?
    - whole board, same as cmd-scroll
- Should double-tap do nothing when no sub-board exists, as it does today, or should it create/open a default sub-board?
    - same as today
