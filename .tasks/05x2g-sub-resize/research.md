# Research: Jigsaw Sub-board Width Resize

## Summary

Jigsaw sub-boards are rendered by `JigsawSubBoardDock` in `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`. Their current height-resize support is local UI state only, not synced puzzle state. Width resize should probably follow the same pattern: add a local `width` field, clamp it, expose a `setSubBoardWidth` updater, pass it to the dock, and drive a new `--jigsaw-sub-board-width` CSS variable.

The main implementation is likely contained to:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `examples/react-crdt/src/style.css`
- `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`

## Current Behavior

- `JigsawSubBoardLocalState` currently contains `openIds`, `height`, `viewports`, and `placements`, but no width field (`JigsawBoard.tsx:144`).
- Height constants are fixed near the subboard state definitions: default `220`, min `140`, max `420` (`JigsawBoard.tsx:202`).
- `setSubBoardHeight` updates local state through `onSubBoardLocalStateChange` and clamps via `clampSubBoardHeight` (`JigsawBoard.tsx:1060`).
- `JigsawSubBoardDock` receives `setHeight`, derives `height = clampSubBoardHeight(localState.height)`, and writes `--jigsaw-sub-board-height` onto the overlay root (`JigsawBoard.tsx:1792`, `JigsawBoard.tsx:1837`, `JigsawBoard.tsx:2146`).
- `startResize` is height-only. It captures pointer movement, compares `clientY`, and flips the sign depending on top vs bottom placement (`JigsawBoard.tsx:1849`).
- The existing resize handle is a horizontal separator with `aria-orientation="horizontal"` and `cursor: ns-resize` (`JigsawBoard.tsx:1987`, `style.css:523`).
- Panel width is currently fixed by CSS to `min(800px, calc(100dvw - 20px))`, with a mobile variant of `min(800px, calc(100dvw - 12px))` (`style.css:538`, `style.css:821`).
- Placement groups are absolutely positioned flex rows and already allow horizontal overflow (`style.css:465`). This matters if a wider user-set width exceeds the available dock group width.

## Persistence

Subboard local UI persistence currently stores only open ids and placements:

- Initial state always starts height at the default (`JigsawBoard.tsx:2227`).
- Saved local storage omits height and viewports (`JigsawBoard.tsx:2244`).
- Parsed persisted state returns only `openIds` and `placements` (`JigsawBoard.tsx:2274`).

Recommendation: mirror current height behavior and do not persist width unless product intent changes. If persistence is desired, bump `jigsawSubBoardUiStorageVersion` and parse dimensions defensively.

## Implementation Notes

Suggested narrow approach:

- Add `width: number` to `JigsawSubBoardLocalState`.
- Add `defaultSubBoardWidth`, `minSubBoardWidth`, and `maxSubBoardWidth`. `800` is the current visual default. A reasonable first pass could be min `280` or `320`, max `1200` or `1400`, with CSS still capping to viewport.
- Add `clampSubBoardWidth` next to `clampSubBoardHeight`.
- Initialize width in `createInitialJigsawSubBoardLocalState`.
- Add `setSubBoardWidth` next to `setSubBoardHeight` and pass it into `JigsawSubBoardDock`.
- In `JigsawSubBoardDock`, derive `width = clampSubBoardWidth(localState.width)` and set `--jigsaw-sub-board-width` beside `--jigsaw-sub-board-height`.
- Update `.jigsawSubBoardPanel` width to `min(var(--jigsaw-sub-board-width, 800px), calc(100dvw - 20px))`, with the mobile rule using `calc(100dvw - 12px)`.
- Add a width resize affordance separate from the height handle. Prefer side handles because the existing top/bottom separator is already height-specific.

Placement-sensitive width drag:

- Left placements: dragging the right edge right should increase width.
- Right placements: dragging the left edge left should increase width.
- Center placements: either provide both side handles, or provide one side handle and let the centered group re-center as width changes.

The drag implementation can reuse the current `startResize` pattern with `clientX`, pointer id filtering, window listeners, and `event.stopPropagation()`. Consider renaming the current height-specific helper to `startHeightResize` and introducing `startWidthResize` to avoid mixing axis logic into one hard-to-read function.

## Test Coverage

The existing smoke test `supports sub-board open-by-default, pan, zoom, reset, and width cap` already opens a subboard and checks the current width cap (`jigsaw-solo.spec.ts:106`, `jigsaw-solo.spec.ts:130`). Extend this test or add a nearby one to:

- Locate the new width resize handle.
- Record the initial subboard `boundingBox().width`.
- Drag the handle outward and assert width increases.
- Drag inward and assert width decreases but stays above the configured minimum.
- Verify the panel remains near the expected placement using `expectNearPlacement` (`jigsaw-solo.spec.ts:473`).
- Verify a very wide panel remains capped by the viewport/mobile CSS rule.

Potential selectors: add explicit aria labels such as `Resize sub-board width` and `Resize sub-board height` to avoid brittle CSS-only test targeting.

## Open Questions

1. Should width be one global local preference for all open subboards, matching current height behavior, or should each subboard/placement have its own width?
    - each subboard have its own width
    - and each should have its own height as well
2. Should resized width persist across reloads? Current height does not persist, while open state and placement do.
    - yes, width/height both
3. What UX is preferred for center placements: one side handle with recentering, both side handles, or a corner resize handle?
    - one corner handle
4. Should height and width support combined diagonal resizing, or is independent height/width resizing enough for this task?
    - combined
