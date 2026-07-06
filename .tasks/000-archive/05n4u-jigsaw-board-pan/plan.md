# Plan: Jigsaw Board Mouse-Wheel Panning

## Decisions From Research

- Wheel over the surface sub-canvas should pan the sub-canvas only when at least one piece is placed on the surface board.
- If no pieces are placed on the surface board, wheel over the sub-canvas should continue to pan the outer canvas.
- Ctrl/meta wheel should keep zooming the outer canvas; there is no sub-canvas zoom.
- Mobius wheel panning should be vertical-only, matching existing pointer-drag panning.
- Wheel direction should match existing outer canvas wheel panning.
- Both grids should move: the outer grid with `viewport` pan, and the inner surface grid with `torusViewport` pan.

## Phase 1: Refactor Pan Helpers

Update `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`.

Create small helpers inside `JigsawPanel` so pointer and wheel paths use the same math:

- `panOuterBy(deltaX, deltaY)` updates `viewport.panX` and `viewport.panY`.
- `panSurfaceBy(deltaX, deltaY)` updates `torusViewport` with existing wrap behavior:
  - torus: wrap both axes against `surfaceSize.width` and `surfaceSize.height`
  - mobius: keep `panX` at `0`, wrap `panY` against `surfaceSize.height * 2`

Refactor the current pointer surface pan branch in `updateDrag` to use `panSurfaceBy` semantics, or at least share the same wrapping helper. Preserve the existing drag behavior exactly:

- pointer delta is divided by `viewport.zoom`
- mobius horizontal drag has no effect
- outer pointer pan remains screen-pixel based

## Phase 2: Route Wheel Events

Update the existing `wheel` listener on `jigsawViewport`.

Keep the current ordering:

1. Call `event.preventDefault()`.
2. If `event.ctrlKey || event.metaKey`, do the existing outer cursor-centered zoom and return.
3. Otherwise decide whether the wheel should pan the surface or outer canvas.

Add a derived boolean based on rendered surface contents:

```ts
const canWheelPanSurface = renderedSurfacePlacedPositions.size > 0;
```

Route plain wheel to surface panning when all of these are true:

- `isSurfaceBoard`
- `canWheelPanSurface`
- `eventTargetIsInTorusViewport(event.target)`

When routing to surface panning:

- Use the same direction as outer wheel panning.
- Divide deltas by `viewport.zoom` because `torusViewport` is in board-local coordinates.
- For torus, apply both axes.
- For mobius, horizontal delta should have no effect through the shared mobius pan rule.

Expected shape:

```ts
if (isSurfaceBoard && canWheelPanSurface && eventTargetIsInTorusViewport(event.target)) {
    panSurfaceBy(-event.deltaX / viewport.zoom, -event.deltaY / viewport.zoom);
    return;
}

panOuterBy(-event.deltaX, -event.deltaY);
```

Make sure the wheel effect dependencies include whatever values the listener closes over, especially `viewport`, `isSurfaceBoard`, `canWheelPanSurface`, and surface dimensions.

## Phase 3: Move The Grids With Pan

Update `JigsawPanel.tsx` inline styles and `examples/react-crdt/src/style.css`.

For the outer grid:

- Add CSS custom properties to `.jigsawViewport`, derived from `viewport.panX` and `viewport.panY`.
- Use those variables in `.jigsawViewport` `background-position` so the outer grid moves with the outer canvas pan.
- Because the current outer grid is not inside `.jigsawCanvas`, this must be driven by `viewport` directly.

For the surface grid:

- Add CSS custom properties to `.jigsawTorusViewport`, derived from `torusViewport.panX` and `torusViewport.panY`.
- Use those variables in `.jigsawTorusViewport` `background-position` so the inner grid moves with the surface pan.
- Preserve clipping, border, shadow, and existing grid colors/sizes.

Likely CSS shape:

```css
.jigsawViewport {
    background-position:
        var(--jigsaw-outer-grid-x, 0px) var(--jigsaw-outer-grid-y, 0px),
        var(--jigsaw-outer-grid-x, 0px) var(--jigsaw-outer-grid-y, 0px),
        0 0;
}

.jigsawTorusViewport {
    background-position:
        var(--jigsaw-surface-grid-x, 0px) var(--jigsaw-surface-grid-y, 0px),
        var(--jigsaw-surface-grid-x, 0px) var(--jigsaw-surface-grid-y, 0px),
        0 0;
}
```

Use the same sign convention as the visual pan. If manual verification shows the grid moving opposite the pieces, adjust the custom property sign in React rather than adding divergent CSS rules.

## Phase 4: Add Smoke Coverage

Update `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`.

Add assertions to the existing torus smoke test after a piece has been placed on the surface:

1. Record:
   - `getComputedStyle(torus).backgroundPosition`
   - `getComputedStyle(viewport).backgroundPosition`
   - outer `jigsawCanvas` transform
   - a visible torus piece bounding box
   - an unplaced shelf piece bounding box
2. Wheel over the torus viewport.
3. Assert:
   - torus background position changed
   - torus piece moved
   - outer canvas transform did not change
   - outer viewport background position did not change
   - unplaced shelf piece stayed in place

Add or extend coverage for the empty-surface fallback:

1. Open a fresh torus jigsaw before placing a piece on the surface.
2. Record:
   - outer `jigsawCanvas` transform
   - outer viewport background position
   - torus background position
3. Wheel over the torus viewport.
4. Assert:
   - outer canvas transform changed
   - outer viewport background position changed
   - torus background position did not change

Keep the existing outer wheel pan and ctrl/meta zoom assertions in the first jigsaw smoke test.

Add mobius coverage only if the torus test does not adequately protect the new shared helper. If added, keep it narrow:

- wheel horizontally over mobius should not move a mobius piece or grid horizontally
- wheel vertically over mobius should move the piece/grid vertically

## Phase 5: Verify

Run focused checks from `examples/react-crdt`:

```sh
pnpm exec playwright test tests/smoke/jigsaw-solo.spec.ts
```

If the Playwright run is too broad or slow, first run the focused jigsaw smoke file and only broaden if failures suggest shared navigation behavior changed.

Manual browser verification is useful for direction:

- Plane jigsaw: wheel still pans outer canvas and outer grid.
- Torus jigsaw before placing surface pieces: wheel over board pans outer canvas and outer grid.
- Torus jigsaw after placing surface pieces: wheel over board pans board pieces and board grid only.
- Mobius jigsaw after placing surface pieces: vertical wheel pans board pieces and board grid; horizontal wheel does not pan the mobius board.

## Risks

- Wheel event closures can go stale if the `useEffect` dependencies are incomplete.
- Background-position sign may be visually inverted even if numeric tests pass.
- `renderedSurfacePlacedPositions.size` changes during drag; use the settled rendered state for wheel gating and avoid changing drag behavior.
- Tests that compare exact `backgroundPosition` strings may be browser-format sensitive. Prefer changed/not-changed comparisons over exact values.
