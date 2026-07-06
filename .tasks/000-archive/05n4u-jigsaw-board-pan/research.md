# Research: Jigsaw Board Mouse-Wheel Panning

## Goal

Bring back mouse-wheel panning for the jigsaw sub-canvas/board in `examples/react-crdt`, with a grid background that visibly moves with that pan. If no pieces have been placed on the board yet, wheel input over the sub-canvas may need to fall back to the outer-canvas pan instead of panning the empty board.

The affected UI is the jigsaw app's surface board mode: torus and mobius documents render a bounded inner board inside the larger outer canvas/shelf.

## Current State

Relevant files:

- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/style.css`
- `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`

`JigsawPanel` keeps two independent view states:

```ts
const [viewport, setViewport] = useState<JigsawViewport>({panX: 0, panY: 0, zoom: 1});
const [torusViewport, setTorusViewport] = useState<TorusViewport>({panX: 0, panY: 0});
```

`viewport` is the outer canvas transform used by `.jigsawCanvas`. `torusViewport` is the inner board/sub-canvas pan used by torus and mobius rendering.

The existing wheel handler is attached to `jigsawViewport` in `JigsawPanel.tsx` around lines 268-296. It currently does this:

- `ctrlKey`/`metaKey` wheel zooms the outer canvas around the cursor.
- Plain wheel always pans the outer canvas by changing `viewport.panX` and `viewport.panY`.
- It does not inspect whether the wheel target is inside `.jigsawTorusViewport`/`.jigsawMobiusViewport`.
- It does not update `torusViewport`.

Pointer-drag panning already has the desired split between outer and surface panning. `startPan` chooses `mode: 'surface'` when the pointer target is inside the torus/mobius viewport, and `updateDrag` updates `torusViewport` for that mode. For mobius, horizontal panning is intentionally locked to `0`; vertical pan wraps over `surfaceSize.height * 2`.

The inner board is rendered in `JigsawPanel.tsx` around lines 858-941:

- `.jigsawTorusViewport`/`.jigsawMobiusViewport` is positioned at `boardGeometry.imageOffset`.
- `.jigsawTorusCanvas`/`.jigsawMobiusCanvas` contains preview image tiles and placed surface pieces.
- Outer placed pieces and unplaced shelf pieces are siblings of the inner viewport inside `.jigsawCanvas`.

The CSS already gives both the outer viewport and inner board static grid backgrounds:

- `.jigsawViewport` uses a 32px grid.
- `.jigsawTorusViewport` uses a 28px grid.

The inner grid does not currently move with `torusViewport`, so wheel or pointer pan can move surface pieces while the board grid appears fixed.

## Existing Behavior To Preserve

The smoke tests already cover local canvas navigation and surface interactions:

- `contains jigsaw pieces and supports local canvas navigation` asserts plain wheel over the jigsaw viewport pans the outer `.jigsawCanvas`, and `ctrlKey` wheel zooms it.
- `renders torus pieces through wrapped sub-canvas interactions` verifies dragging a placed torus piece pans the inner board, while unplaced shelf pieces do not move.
- `renders mobius pieces through reflected vertical surface panning` verifies horizontal mobius panning is locked and vertical panning moves placed mobius pieces.

The new wheel behavior should preserve:

- Outer wheel pan when the wheel target is outside the sub-canvas.
- Outer cursor-centered zoom for `ctrlKey`/`metaKey` wheel, even if the cursor is over the sub-canvas, unless product intent says otherwise.
- Mobius horizontal lock.
- Existing pointer-drag panning behavior.
- Unplaced shelf pieces remaining stationary during inner board pan.

## Implementation Direction

Add a small helper in `JigsawPanel.tsx` to apply a surface pan delta. Reuse it from both pointer-drag surface panning and wheel surface panning to keep torus/mobius wrap semantics identical:

```ts
function panSurfaceBy(deltaX: number, deltaY: number) {
    setTorusViewport((current) => ({
        panX: isMobiusBoard ? 0 : positiveModulo(current.panX + deltaX, surfaceSize.width),
        panY: positiveModulo(
            current.panY + deltaY,
            isMobiusBoard ? surfaceSize.height * 2 : surfaceSize.height,
        ),
    }));
}
```

For wheel input:

- Keep `event.preventDefault()` to avoid page scroll.
- Keep the current ctrl/meta zoom branch first.
- If `isSurfaceBoard`, the event target is inside the torus/mobius viewport, and surface wheel panning is enabled, update `torusViewport` instead of `viewport`.
- Convert wheel deltas into board coordinates by dividing by `viewport.zoom`, matching pointer-drag surface panning.
- Direction should match pointer drag behavior. Existing outer wheel uses `pan -= delta`; pointer drag uses `pan += pointerDelta`. Wheel surface panning probably wants `pan -= delta / zoom` so normal trackpad scroll direction moves content in the same visual direction as outer wheel pan. Verify with Playwright because wrapped torus copies can make direction confusing.

The enabled condition can be derived from already-computed `placedPieces`:

```ts
const canWheelPanSurface = placedPieces.size > 0;
```

Then route wheel input like:

```ts
if (
    isSurfaceBoard &&
    canWheelPanSurface &&
    eventTargetIsInTorusViewport(event.target)
) {
    panSurfaceBy(-event.deltaX / viewport.zoom, -event.deltaY / viewport.zoom);
    return;
}
```

If there are no placed surface pieces, do not intercept into `torusViewport`; let the existing outer `setViewport` pan path run. This matches the task's suggestion to use outer-canvas pan before any board pieces are placed.

For the moving grid:

- Keep the grid on `.jigsawTorusViewport` so it remains clipped to the board.
- Drive `background-position` from `torusViewport`.
- Use CSS custom properties in the inline style on `.jigsawTorusViewport`, for example `--jigsaw-surface-grid-x` and `--jigsaw-surface-grid-y`.
- Apply those variables in CSS:

```css
.jigsawTorusViewport {
    background-position:
        var(--jigsaw-surface-grid-x, 0px) var(--jigsaw-surface-grid-y, 0px),
        var(--jigsaw-surface-grid-x, 0px) var(--jigsaw-surface-grid-y, 0px),
        0 0;
}
```

Grid movement should use the same visible coordinate space as pieces. Because `.jigsawTorusViewport` is inside `.jigsawCanvas`, its CSS background is already scaled by outer zoom. The variables can be based on `torusViewport.panX`/`panY` directly:

```ts
'--jigsaw-surface-grid-x': `${torusViewport.panX}px`,
'--jigsaw-surface-grid-y': `${torusViewport.panY}px`,
```

Mobius should only move the grid vertically if horizontal pan is locked. For torus, both axes should move. If direction feels inverted relative to pieces during manual verification, flip the sign in one place with the wheel/pointer pan helper rather than special-casing CSS.

## Test Plan

Update `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`.

Suggested coverage:

1. In the torus test, after a piece has been placed on the torus board, record:
   - first torus copy bounding box
   - first unplaced outer piece bounding box
   - `getComputedStyle(torus).backgroundPosition`
   - outer `jigsawCanvas` transform
2. Wheel over the torus viewport.
3. Assert:
   - torus piece copy moved
   - unplaced outer piece did not move
   - torus background position changed
   - outer canvas transform did not change
4. Before any piece has been placed on a fresh torus board, wheel over the empty torus viewport and assert:
   - outer `jigsawCanvas` transform changes
   - torus background position does not change

The first existing smoke test should still cover plain outer wheel pan and ctrl/meta zoom. Keep it passing.

## Open Questions

- Should wheel over the sub-canvas pan the board only when there is at least one placed piece anywhere, or only when there is at least one piece placed on the surface board? `placedPieces.size > 0` includes outer placed pieces too. If the intent is "board has content," use `renderedSurfacePlacedPositions.size > 0`.
    - only when placed on the surface board
- Should ctrl/meta wheel always zoom the outer canvas, or should it zoom/pan the sub-canvas when the cursor is inside the board? Current behavior is outer zoom everywhere; preserving that is least surprising relative to existing tests.
    - no zooming of the sub-canvas
- Should mouse-wheel panning be enabled for mobius as vertical-only, matching pointer panning, or disabled on mobius because horizontal wheel input would be ignored? The current pointer behavior suggests vertical-only wheel panning is correct.
    - yeah vertical only for mobius
- What direction should wheel panning use on the sub-canvas? The implementation should be verified visually and with tests; the likely match for current outer wheel behavior is subtracting wheel deltas from `torusViewport`.
    - match outer
- Should the moving grid be visible only on surface boards, or should the outer `.jigsawViewport` grid also move with outer pan? The task specifically calls out the jigsaw sub-canvas/board grid; outer grid movement is not required for this change.
    - outer should move with outer pan please
