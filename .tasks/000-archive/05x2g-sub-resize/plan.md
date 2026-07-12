# Plan: Per-Subboard Width And Height Resize

## Decisions

- Each subboard should have its own local width.
- Each subboard should have its own local height.
- Width and height should both persist across reloads, like open/collapsed state and placement.
- Resizing should use one corner handle per expanded subboard.
- The corner handle should resize width and height together.
- Dimensions remain local UI state. They should not be written to the shared jigsaw CRDT state.

## Phase 1: Local Dimension State

Update `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`.

- Replace the single shared `height: number` field in `JigsawSubBoardLocalState` with per-subboard dimensions.
- Suggested shape:

```ts
export type JigsawSubBoardDimensions = {
    width: number;
    height: number;
};

export type JigsawSubBoardLocalState = {
    openIds: string[];
    dimensions: Record<string, JigsawSubBoardDimensions>;
    viewports: Record<string, JigsawSubBoardViewport>;
    placements: Record<string, JigsawSubBoardPlacement>;
};
```

- Add dimension constants near the current height constants:
  - `defaultSubBoardWidth = 800`
  - `minSubBoardWidth`, likely `280` or `320`
  - `maxSubBoardWidth`, likely `1200` or `1400`
  - keep existing height defaults/min/max unless there is a clear reason to change them
- Add helpers:
  - `defaultSubBoardDimensions()`
  - `subBoardDimensionsFor(localState, id)`
  - `clampSubBoardWidth(width)`
  - `clampSubBoardHeight(height)` should continue to exist
  - `clampSubBoardDimensions(dimensions)`
- Keep helper fallbacks tolerant of older in-memory/test state that still has `height`.
- When a subboard opens, ensure it has default dimensions if none exist.
- Update the deleted-subboard cleanup effect to filter `dimensions` alongside `placements` and `viewports`.

## Phase 2: Persist Dimensions

Update the local UI persistence helpers in `JigsawBoard.tsx`.

- Extend `PersistedJigsawSubBoardUi` with dimensions:

```ts
type PersistedJigsawSubBoardUi = {
    storageVersion: typeof jigsawSubBoardUiStorageVersion;
    openIds: string[];
    placements: Record<string, JigsawSubBoardPlacement>;
    dimensions: Record<string, JigsawSubBoardDimensions>;
};
```

- Bump `jigsawSubBoardUiStorageVersion` because the stored payload shape changes.
- Save `dimensions` in `saveJigsawSubBoardLocalState`.
- Parse `dimensions` defensively in `parsePersistedJigsawSubBoardUi`:
  - keys must be non-empty strings
  - width and height must be finite numbers after clamping
  - malformed entries should be ignored
- Apply parsed dimensions in `createInitialJigsawSubBoardLocalState`.
- Preserve existing behavior when no `localUiStorageKey` is available: dimensions should still work for the current session, but not persist.

## Phase 3: Dimension Updaters

Update the local state update functions in `JigsawBoard.tsx`.

- Replace `setSubBoardHeight(height)` with an id-scoped updater:

```ts
function setSubBoardDimensions(id: string, dimensions: JigsawSubBoardDimensions) {
    updateSubBoardLocalState((current) => ({
        ...current,
        dimensions: {
            ...(current.dimensions ?? {}),
            [id]: clampSubBoardDimensions(dimensions),
        },
    }));
}
```

- Pass `setSubBoardDimensions` into `JigsawSubBoardDock`.
- Remove or stop using the shared `height` state path.
- Keep `openSubBoard(id)` initializing both viewport and dimensions for that id.

## Phase 4: Render Per-Panel Size

Update `JigsawSubBoardDock` in `JigsawBoard.tsx`.

- Stop deriving one dock-level `height`.
- For each panel, get `const dimensions = subBoardDimensionsFor(localState, id)`.
- Put CSS variables on the panel, not just the overlay root:

```tsx
style={{
    '--jigsaw-sub-board-width': `${dimensions.width}px`,
    '--jigsaw-sub-board-height': `${dimensions.height}px`,
} as CSSProperties}
```

- Keep the overlay root available for placement classes, but do not depend on one shared height for every panel.
- Any minimap offset or top/bottom group height rule that currently uses the shared height should be reviewed. Use a conservative fallback or the maximum open bottom-right panel height if a dynamic value is still needed.

## Phase 5: Combined Corner Resize Handle

Replace the current height-only resize separator with one corner handle.

- Rename the current height-specific resize code or replace it with `startSubBoardResize(id, placement, event)`.
- On pointer down:
  - prevent default
  - stop propagation
  - capture the pointer
  - record start width, start height, start `clientX`, and start `clientY`
  - listen to window `pointermove`, `pointerup`, and `pointercancel`
- On pointer move, compute both width and height:
  - top placements grow taller when the pointer moves down
  - bottom placements grow taller when the pointer moves up
  - left and center placements can grow wider when the pointer moves right
  - right placements grow wider when the pointer moves left
- Clamp both dimensions before storing.
- Remove listeners on pointer up/cancel.
- Add an accessible button or separator with an explicit label, for example `aria-label="Resize sub-board"`.

Suggested corner placement:

- `bottom-left`: handle at the top-right corner
- `bottom-center`: handle at the top-right corner
- `bottom-right`: handle at the top-left corner
- `top-left`: handle at the bottom-right corner
- `top-center`: handle at the bottom-right corner
- `top-right`: handle at the bottom-left corner

This keeps the corner handle away from the anchored viewport edge for left/right placements and preserves intuitive height resizing for top/bottom placements.

## Phase 6: CSS Updates

Update `examples/react-crdt/src/style.css`.

- Change `.jigsawSubBoardPanel` width from the hard-coded `min(800px, ...)` rule to:

```css
width: min(var(--jigsaw-sub-board-width, 800px), calc(100dvw - 20px));
height: var(--jigsaw-sub-board-height, 220px);
```

- Keep the mobile cap using `calc(100dvw - 12px)`.
- Replace `.jigsawSubBoardResize` horizontal-bar styling with corner-handle styling.
- Use placement/corner classes or data attributes to position the handle at the correct corner.
- Cursor should match diagonal resize direction:
  - top-left and bottom-right handle positions: `nwse-resize`
  - top-right and bottom-left handle positions: `nesw-resize`
- Set `touch-action: none` and `user-select: none` on the resize handle.
- Ensure the handle does not overlap header controls in a way that blocks rename, placement, close, or delete.
- Re-check `.jigsawSubBoardOverlays.hasTopAndBottomSubBoards ...` rules, because they currently assume one shared height.
- Re-check `.jigsawViewport.hasBottomRightSubBoards .jigsawMinimap`, because it currently offsets using one shared height.

## Phase 7: Test Updates

Update `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`.

- Extend the existing subboard smoke test or add a focused nearby test.
- Add a helper that drags the new `Resize sub-board` handle by a delta.
- Test one default bottom-left panel:
  - record initial bounding box
  - drag the handle outward
  - assert width increases
  - assert height increases
  - drag inward
  - assert width and height decrease but stay at or above configured minimums
  - assert the panel is still near `bottom-left`
- Test a right-side or top-side placement if the sign logic is not otherwise covered:
  - switch to `Top right` or `Bottom right`
  - drag the handle outward
  - assert dimensions increase
  - assert the panel remains near the selected placement
- Test persistence:
  - resize a subboard
  - reload
  - assert the same subboard opens or appears with persisted dimensions when reopened
- Update the existing width cap assertion to account for user-set width plus the viewport CSS cap.

Potentially update unit/component tests if TypeScript mocks assume `JigsawSubBoardLocalState` has a shared `height`.

## Phase 8: Verification

Run focused checks from `examples/react-crdt`:

```sh
npm exec vitest -- run src/apps/jigsaw
npm run test:e2e:smoke -- tests/smoke/jigsaw-solo.spec.ts
```

Run a TypeScript/build check if touched types ripple through app shells:

```sh
npm run build:jigsaw-strangers
```

Manual checks:

- Create a jigsaw document.
- Create two subboards and resize them to different widths/heights.
- Close and reopen each subboard; confirm each keeps its own dimensions.
- Reload; confirm dimensions persist.
- Move one panel to a top placement and one to a right placement; confirm the corner resize directions feel correct.
- Drag pieces into, within, and out of a resized subboard.
- Check desktop and narrow viewport behavior so panels stay capped and controls remain usable.
