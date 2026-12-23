# Plan

## Decisions

- Snap margin: touch pointers only, `2.5x` the current threshold.
- Header collapse: only `JigsawStrangersGame`, not the solo `JigsawPanel`.
- Minimap size: quarter area, which means half width and half height from `132 x 92` to about `66 x 46`.
- Pinch inside torus/mobius: zoom the whole main board, same conceptual target as cmd-scroll.
- Double-tap with no sub-board: keep current behavior and do nothing.

## Phase 1: Touch Reproductions And Test Helpers

Add focused coverage before changing behavior where practical.

- Extend `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts` with reusable touch helpers:
  - `pinchZoomViewport(...)` for two touch pointer streams on `data-testid="jigsaw-viewport"`.
  - `doubleTapTouchPoint(...)` for two touch pointer tap sequences at a piece hit point.
- Add a main-board pinch assertion to the existing local canvas navigation smoke test:
  - capture `data-testid="jigsaw-canvas"` transform,
  - dispatch the pinch touch sequence,
  - assert the transform changes.
- Add touch double-tap assertions for:
  - open sub-board jump,
  - collapsed sub-board pill jump.
- Keep the existing mouse double-tap tests intact.

## Phase 2: Main Board Touch Gesture Handling

Implement touch pinch on the main jigsaw viewport in `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`.

- Add a main-board gesture ref similar to the existing `SubBoardGesture`.
- Track active touch pointers relative to `viewportRef`.
- For one touch pointer, preserve the current pan behavior.
- For two touch pointers:
  - compute midpoint and distance,
  - compute `nextZoom = clamp(startZoom * distance / startDistance, minZoom, maxViewportZoom)`,
  - update `viewport.panX`, `viewport.panY`, and `viewport.zoom` so the logical midpoint stays anchored under the touch midpoint.
- Treat pinches inside torus/mobius surfaces as whole-board zoom.
- Keep existing wheel zoom and mouse pan behavior unchanged.
- Ensure minimap, sub-board overlays, and piece dragging continue to stop propagation so they do not accidentally start a main-board pinch.

## Phase 3: Touch Snap And Double-Tap Tuning

Keep this scoped to touch clients in `JigsawBoard.tsx`.

- When calling `snapCandidates(...)`, pass a touch-adjusted threshold:
  - mouse/pen/unknown: current `threshold`,
  - touch: `threshold * 2.5`.
- Pass the same effective threshold to snap diagnostics logging so logs reflect actual behavior.
- Make double-tap tolerance pointer-type aware if the new touch test shows current limits are too strict:
  - keep mouse values as-is,
  - use wider touch movement and double-tap-distance tolerances,
  - consider a touch double-tap max delay around `500ms`.
- Do not change `jumpPieceToNearestSubBoard(...)` target selection unless touch-specific tests show the target is wrong.
- Preserve current no-op behavior when no sub-board exists.

## Phase 4: Minimap Resize

Update all minimap dimensions together.

- In `examples/react-crdt/src/apps/jigsaw/JigsawMinimap.tsx`:
  - change SVG constants from `132 x 92` to `66 x 46`,
  - reduce padding from `6` to about `3`.
- In `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`:
  - update `jigsawMinimapOverlayWidth` and `jigsawMinimapOverlayHeight` to match.
- In `examples/react-crdt/src/style.css`:
  - update `.jigsawMinimap` and `.jigsawMinimap svg` width/height to match.
- Add or update a Playwright assertion for the minimap bounding box.

## Phase 5: Multiplayer Header Hamburger

Limit the UI collapse to `JigsawStrangersGame`.

- Update `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`:
  - add local menu open/closed state,
  - keep the title visible,
  - move header statuses and actions into a mobile menu,
  - expose a hamburger button with `aria-expanded`, `aria-controls`, and an accessible label.
- Include these existing items in the mobile menu:
  - source/completion/contribution/mesh status,
  - notices/errors,
  - presence,
  - chat,
  - preview toggle,
  - reshuffle,
  - clue,
  - copy invite,
  - home.
- Keep desktop layout visually unchanged.
- Update `examples/react-crdt/src/apps/jigsaw-strangers/jigsawStrangers.css`:
  - hide inline header overflow on mobile,
  - show the hamburger/menu panel on mobile,
  - keep menu text and buttons from overflowing on narrow screens.
- Add unit or integration coverage in `JigsawStrangersPlaying.test.tsx` for menu accessibility and button reachability.

## Phase 6: Verification

Run targeted checks first, then broader checks if the change is stable.

- Type/build:
  - `npm run build:jigsaw-strangers`
- Unit tests for multiplayer header:
  - `npm exec vitest -- src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx`
- Jigsaw smoke tests:
  - `npm run test:e2e -- tests/smoke/jigsaw-solo.spec.ts`
- If header behavior needs browser-level confirmation:
  - `npm run test:e2e:jigsaw-strangers-static`

Manual verification:

- On a phone-sized viewport, confirm the multiplayer header fits without wrapping into the board.
- Confirm hamburger menu opens, closes, and exposes every former header action/status.
- Confirm main-board pinch zoom works over the board and over torus/mobius surfaces.
- Confirm one-finger pan and piece drag still work.
- Confirm touch double-tap jumps a piece into the nearest existing sub-board.
- Confirm minimap is visually quarter-area and still usable for recentering.
