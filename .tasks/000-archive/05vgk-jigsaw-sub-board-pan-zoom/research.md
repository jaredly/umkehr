# Research: Jigsaw Sub-Board Pan And Zoom Tweaks

## Goal

Tweak the existing jigsaw sub-board dock in `examples/react-crdt`:

- sub-boards should start at a smaller zoom level
- sub-boards should zoom with explicit +/- buttons, not mouse scroll
- sub-boards should have a max width of 800px
- sub-boards should support click-drag panning
- newly created sub-boards should expand/open by default

## Relevant Files

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx`
- `examples/react-crdt/src/style.css`
- `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`

## Current State

Sub-boards are already implemented as shared CRDT board metadata plus shared piece positions. User-local sub-board UI state currently only stores open board ids and dock height:

```ts
export type JigsawSubBoardLocalState = {
    openIds: string[];
    height: number;
};
```

`JigsawPanel.tsx` and `JigsawStrangersPlaying.tsx` each create this state with `createInitialJigsawSubBoardLocalState()` and pass it into `JigsawBoard`.

The dock rendering lives in `JigsawBoard.tsx`:

- `createSubBoard()` dispatches `addSubBoardPatch(...)`, but does not open the new board.
- `openSubBoard(id)` updates local `openIds`, capped by `maxOpenSubBoards`.
- `JigsawSubBoardDock` renders open panels in `.jigsawSubBoardPanels`.
- Each panel has a `.jigsawSubBoardSurface` and renders pieces directly at their logical sub-board coordinates.
- `pointerToSubBoard(event, id)` currently returns raw surface-local screen coordinates.

There is no sub-board zoom or pan today. A sub-board surface is an untransformed, clipped coordinate space at effective zoom `1`.

The main board already has viewport pan/zoom state and helpers:

- `viewport: {panX, panY, zoom}`
- `screenToCanvas(...)`
- main board pointer pan via `startPan/updateDrag`
- main board wheel handling for pan and ctrl/meta zoom

That main board behavior is separate from sub-boards. The dock currently stops pointer down propagation with `onPointerDown={(event) => event.stopPropagation()}`, so empty-space drags inside a sub-board will not naturally reuse the main viewport pan path.

One important side effect: the viewport's native `wheel` listener is installed on `.jigsawViewport`, and the sub-board dock is a child of that element. Without an explicit guard, wheel events over a sub-board can still bubble to the main board wheel handler and pan/zoom the main viewport.

## Recommended Implementation

Keep sub-board pan and zoom user-local. It should not be shared through `JigsawState`, because it is view state similar to `openIds`, `height`, local unplaced layout, and preview visibility.

Extend local state to include a viewport per sub-board:

```ts
type JigsawSubBoardViewport = {
    panX: number;
    panY: number;
    zoom: number;
};

export type JigsawSubBoardLocalState = {
    openIds: string[];
    height: number;
    viewports: Record<string, JigsawSubBoardViewport>;
};
```

Use a helper such as `subBoardViewportFor(localState, id)` so existing saved React state and tests that mock `{openIds, height}` can still fall back safely if `viewports` is missing during development or test mocks.

Suggested constants:

```ts
const defaultSubBoardZoom = 0.55;
const minSubBoardZoom = 0.25;
const maxSubBoardZoom = 2.5;
const subBoardZoomStep = 1.2;
```

The exact default is a product tuning value. `0.5` to `0.6` seems consistent with "rather smaller" while keeping pieces usable.

### Rendering

Render an inner transformed layer inside each surface:

```tsx
<div className="jigsawSubBoardSurface" ...>
    <div
        className="jigsawSubBoardCanvas"
        style={{
            transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
        }}
    >
        {pieces.map(renderPiece)}
    </div>
</div>
```

Keep `.jigsawSubBoardSurface` as the clipped viewport and make `.jigsawSubBoardCanvas` an absolute child with `transform-origin: 0 0`. Pieces can keep their existing absolute positioning because their stored coordinates remain logical sub-board coordinates.

CSS should also update the grid background position using the pan values, probably through per-panel CSS variables:

```css
.jigsawSubBoardSurface {
    background-position:
        var(--jigsaw-sub-board-grid-x, 0) var(--jigsaw-sub-board-grid-y, 0),
        var(--jigsaw-sub-board-grid-x, 0) var(--jigsaw-sub-board-grid-y, 0),
        0 0;
}

.jigsawSubBoardCanvas {
    position: absolute;
    inset: 0;
    transform-origin: 0 0;
}
```

### Pointer Math

Change `pointerToSubBoard(event, id)` to account for the sub-board viewport:

```ts
return {
    x: (event.clientX - rect.left - subViewport.panX) / subViewport.zoom,
    y: (event.clientY - rect.top - subViewport.panY) / subViewport.zoom,
};
```

This keeps drag/drop storage unchanged:

- piece positions in CRDT state remain logical sub-board coordinates
- `subBoardPosition(id, point)` stays the storage helper
- snapping in `jigsaw.ts` can stay in logical coordinates

### Pan

Add empty-surface pointer panning inside `JigsawSubBoardDock` or through callbacks from it. Since piece pointer down already calls `stopPropagation()` in `startDrag`, panning can start from pointer down on `.jigsawSubBoardSurface` without stealing piece drags.

Recommended interaction:

- left-button primary pointer only
- `preventDefault()` and `stopPropagation()`
- set pointer capture on the surface
- update that sub-board's local `panX/panY` by pointer delta
- do not divide pan deltas by zoom, because pan is stored in screen pixels for the CSS transform

This mirrors the main outer viewport pan model, while keeping it independent from the root `PanState`.

### Zoom Buttons

Add small +/- controls to each sub-board header, likely near the piece count and close/delete buttons. The buttons should:

- use accessible labels such as `Zoom in sub-board` and `Zoom out sub-board`
- stop pointer down propagation so they do not trigger pan
- clamp zoom between min and max
- adjust `panX/panY` around the center of the sub-board surface, so zooming does not jump to the top-left

Center-preserving zoom formula:

```ts
const before = {
    x: (surfaceWidth / 2 - panX) / zoom,
    y: (surfaceHeight / 2 - panY) / zoom,
};

const nextZoom = clamp(zoom * factor, minSubBoardZoom, maxSubBoardZoom);

return {
    zoom: nextZoom,
    panX: surfaceWidth / 2 - before.x * nextZoom,
    panY: surfaceHeight / 2 - before.y * nextZoom,
};
```

No mouse-wheel zoom should be added for sub-boards. Also stop wheel bubbling from the dock, or make the main viewport wheel handler ignore events inside `.jigsawSubBoardDock`, so scrolling over a sub-board does not pan or zoom the main board accidentally.

### Max Width

If the intent is "each expanded sub-board panel maxes at 800px", use CSS like:

```css
.jigsawSubBoardPanels {
    justify-content: center;
    grid-template-columns: minmax(0, 800px);
}

.jigsawSubBoardDock.twoOpen .jigsawSubBoardPanels {
    grid-template-columns: repeat(2, minmax(0, 800px));
}
```

This preserves the current one-open and two-open grid model while capping each panel. On narrow screens, each track shrinks because it is `minmax(0, 800px)`.

If the intent is "the entire dock/panel group maxes at 800px", cap `.jigsawSubBoardPanels` instead with `width: 100%; max-width: 800px; margin: 0 auto;`.

### Create Opens By Default

Update `createSubBoard()` to open the newly created id after dispatching the CRDT patch:

```ts
editor.dispatch(addSubBoardPatch(...));
openSubBoard(id);
```

This should use the existing `openSubBoard` behavior so creating a third board still respects `maxOpenSubBoards` and drops the oldest open id.

## Tests

Useful test coverage:

- Extend `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts` with a focused sub-board UI test:
  - create a jigsaw document
  - click `New sub-board`
  - assert the new panel is visible immediately
  - assert the panel width is `<= 800`
  - drag an unplaced piece into the sub-board
  - click zoom out and assert the sub-board piece's bounding box shrinks or the sub-board canvas transform changes
  - drag empty sub-board surface and assert the sub-board canvas transform changes
  - wheel over the sub-board and assert the main `jigsaw-canvas` transform does not change

- Keep existing model tests in `src/apps/jigsaw/jigsaw.test.ts` unchanged unless a helper is added.

- Update `JigsawStrangersPlaying.test.tsx` mock for `createInitialJigsawSubBoardLocalState` if the type shape becomes strict. Prefer making production helper fallbacks tolerate missing `viewports`, but the mock should still reflect the current shape.

Useful commands:

```sh
cd examples/react-crdt
npm exec vitest -- src/apps/jigsaw
npm run test:e2e:smoke -- tests/smoke/jigsaw-solo.spec.ts
```

## Open Questions

- Does "max width of 800px" apply to each expanded sub-board panel, or to the total sub-board dock/panel group?
    - each expanded
- What exact default zoom should be used? A fixed `0.5` or `0.55` is simple, but a fit-to-content or fit-to-panel default may be better once boards contain pieces.
    - fixed default
- Should each sub-board remember its own zoom/pan after close and reopen during the same session, or reset on every open?
    - remember, local state
- Should there be a reset/recenter button next to +/- controls?
    - yes
- Should zoom buttons use plain `+` and `-` text to match the current UI, or should this task introduce icon buttons for the sub-board header?
    - sure
- When wheel events occur over a sub-board, should they be completely ignored, or should normal page scrolling be allowed when possible? The current app prevents default on viewport wheel events, so the safest scoped fix is to stop them from reaching the main board handler.
    - it should pan the main board
