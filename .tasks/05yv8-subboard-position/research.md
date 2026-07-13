# Research: Draggable Jigsaw Sub-board Positions

## Goal

Remove the sub-board placement dropdown in `examples/react-crdt` and let users drag sub-board panels by their header. Panels should be placeable anywhere in the jigsaw viewport, with drag-end snapping to the four viewport corners.

## Current Code Shape

Relevant files:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw/schema.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
- `examples/react-crdt/src/style.css`
- `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`

Sub-board existence and piece membership are shared document state. `Coord` can include `subBoardId`, and `JigsawState` can include `subBoards`, but the sub-board panel UI state is local-only.

`JigsawSubBoardLocalState` currently stores:

- `openIds`
- `dimensions`
- `viewports`
- `placements`
- legacy `height`

`placements` is a record of six enum values:

- `bottom-left`
- `bottom-center`
- `bottom-right`
- `top-left`
- `top-center`
- `top-right`

Those values drive almost all panel chrome:

- `JigsawSubBoardDock` groups sub-boards with `groupedSubBoardEntries(...)`.
- The dock renders one `.jigsawSubBoardPlacementGroup` per placement.
- CSS anchors each placement group and lays multiple boards in a row.
- `subBoardLayoutFlagsFor(...)`, `openSubBoardPanelCountsByPlacement(...)`, `displayedSubBoardDimensionsFor(...)`, and `maxDisplayedSubBoardHeight(...)` reserve/split height when boards exist on both top and bottom.
- `resizeCornerForPlacement(...)` picks the resize handle corner so resizing expands away from the anchored edge.
- `bottomRightSubBoardInset` moves the minimap when a bottom-right sub-board exists.
- The header contains the placement menu button and menu.

Both solo jigsaw (`JigsawPanel.tsx`) and jigsaw strangers (`JigsawStrangersPlaying.tsx`) initialize/save this local state through `createInitialJigsawSubBoardLocalState(...)` and `saveJigsawSubBoardLocalState(...)`.

## Important Existing Semantics

Panel placement is local UI state. It is persisted in `localStorage`, not synced through the CRDT document. Keeping draggable panel positions local matches the existing behavior unless the product wants collaborators to share panel layout.

Sub-board surface gestures already pan/zoom the contents inside a sub-board. Header dragging should be a separate gesture and should not start when interacting with the surface.

Piece drag/drop currently detects sub-board targets by checking `subBoardSurfaceRefs`, not the whole panel. This means the header is not a drop zone for puzzle pieces today. That can stay unchanged for this task.

`openIds` order already matters: `openSubBoard(...)` moves an id to the end, and hit-testing checks open ids in reverse. Arbitrary-position panels can overlap, so this order should continue to define front-to-back stacking.

Only two sub-boards can be open at once (`maxOpenSubBoards = 2`), but any number can exist as closed pills.

## Recommended Data Shape

Replace local `placements` with local viewport frames:

```ts
export type JigsawSubBoardSnap = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export type JigsawSubBoardFrame = {
    x: number;
    y: number;
    snap?: JigsawSubBoardSnap | null;
};
```

`x` and `y` should be viewport-local CSS pixel coordinates for the panel's top-left corner. `snap` should be retained so snapped panels stay attached to a corner when the viewport or panel dimensions change.

Suggested render rules:

- If `frame.snap` is set, derive the displayed top-left from the viewport size, displayed dimensions, edge inset, and snap corner.
- If `frame.snap` is null/undefined, use `x/y` clamped to keep the displayed panel inside the viewport.
- On drag start, resolve the current displayed top-left and store pointer offset.
- On drag move, update a local drag preview top-left.
- On drag end, clamp the top-left and compare it to the four corner snap positions. If within the snap threshold, store that corner snap; otherwise store the arbitrary top-left with `snap: null`.

This keeps arbitrary placement simple while preserving responsive corner snapping.

## Persistence

The current storage key includes `v2`, and the stored payload also contains `storageVersion: 2`. Changing `placements` to `frames` should bump this to `v3`.

If old local UI state should be preserved, the loader needs to try the v3 key first and then the old v2 key. A v2 migration can preserve `openIds` and `dimensions`, and map old placements as follows:

- `bottom-left` -> `snap: 'bottom-left'`
- `bottom-right` -> `snap: 'bottom-right'`
- `top-left` -> `snap: 'top-left'`
- `top-right` -> `snap: 'top-right'`
- `bottom-center` and `top-center` need a product decision; either convert to an unsnapped centered frame after the viewport is measured, or fall back to the nearest corner/default.

If preserving old panel placement is not important, v3 can simply ignore v2 placement records while keeping a simpler implementation.

## Rendering Plan

Replace the placement-group renderer with one absolute overlay layer.

Suggested changes:

- Remove the placement menu state/effect, `JigsawPlacementIcon`, `renderPlacementMenu(...)`, `setPlacement(...)`, placement labels, and placement menu CSS.
- Replace `groupedSubBoardEntries(...)` with direct iteration over `subBoards`.
- Render each open panel or closed pill as an absolutely positioned element inside `.jigsawSubBoardOverlays`.
- Add inline `left/top`, width, height, and z-index styles derived from the sub-board frame.
- Use `openIds` order for z-index. Bring a panel to the front when opening it and probably when starting a header drag.
- Keep `data-sub-board-*` attributes, but replace `data-sub-board-placement` with a more general attribute like `data-sub-board-snap` if tests need it.

CSS can become much simpler:

- `.jigsawSubBoardOverlays` remains `position: absolute; inset: 0; pointer-events: none`.
- `.jigsawSubBoardPanel` and `.jigsawSubBoardPill` become `position: absolute; pointer-events: auto`.
- `.jigsawSubBoardPlacementGroup` and placement-specific selectors can be removed.
- `.jigsawSubBoardHeader` should get `touch-action: none`; header non-control areas can use `cursor: grab`.

## Header Drag Gesture

Add a panel-drag gesture inside `JigsawSubBoardDock`, separate from the existing sub-board surface pan/zoom gesture.

Recommended behavior:

- Start only on primary button/pointer.
- Stop propagation so the jigsaw viewport does not pan.
- Ignore interactive header controls such as `input`, `button`, `select`, `textarea`, and links.
- Capture the pointer on the panel/header.
- Track viewport-local top-left using `dockRef.current.getBoundingClientRect()`.
- On pointer move, update a preview frame.
- On pointer up/cancel, persist the final snapped or unsnapped frame.

The current title input occupies most of the header. If the input remains fully interactive, the actual draggable header area may be small after removing only the placement button. A dedicated drag grip in the header, or a renamed title affordance, may be needed for a good interaction.

## Initial Placement

Today every board defaults to `bottom-left`, and multiple boards in the same placement are laid out side-by-side by the placement group. With absolute positioning, blindly defaulting every board to the same corner will overlap.

Recommended default:

- First new/unknown sub-board defaults to `bottom-left`.
- Additional boards choose the first free corner among the four snap points.
- If all corners are occupied, use a small staggered offset from `bottom-left` or choose the least-overlapping corner.

This logic should consider both open panels and closed pills if pills remain positioned in the same overlay.

## Resize Behavior

The current resize behavior depends on placement. With arbitrary frames, resize should be reframed around a displayed panel rectangle.

Recommended first pass:

- For unsnapped panels, use a bottom-right resize handle and keep the top-left fixed.
- For snapped panels, use the handle opposite the snap corner so the snapped corner remains anchored while resizing.
- After resizing, clamp dimensions and recompute/clamp the frame.
- Simplify max displayed dimensions to viewport size minus edge insets; remove top/bottom split-height logic and open-panel-count width sharing.

This preserves the useful part of the existing resize model without keeping six placement modes.

## Minimap

The minimap currently moves up only when a bottom-right placement exists. Arbitrary panels can overlap it from any position.

Recommended first pass:

- Keep the minimap behavior simple and either remove the special bottom-right inset or only apply it when a displayed panel overlaps the minimap's bottom-right area.
- Since panels are draggable, overlap may be acceptable, but this should be tested visually.

If bottom-right snap is a common target, dynamic minimap avoidance will likely feel better than letting the panel cover the minimap.

## Test Plan

Update `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`.

High-value coverage:

- Creating a new sub-board opens a visible panel without the `Sub-board placement` button/menu.
- Dragging the header to an arbitrary viewport coordinate moves the panel there.
- Dragging the header near each corner snaps to that corner, at least covering bottom-left and top-right in smoke tests.
- Panel frame persists across reload.
- Closed pills reopen the corresponding panel and preserve its frame.
- Two open panels do not default to the same exact position.
- Resizing still clamps the panel inside the viewport after arbitrary placement and after corner snapping.
- Doubletap/command-click to nearest open sub-board still targets the visually nearest sub-board after panels are moved.

Suggested verification commands:

```sh
npm run build
npm run test:e2e:smoke -- tests/smoke/jigsaw-solo.spec.ts
```

Run commands from `examples/react-crdt`.

## Risks

- Header dragging can conflict with editing the sub-board name unless controls explicitly opt out or the header gets a dedicated drag grip.
- Absolute panels can overlap each other; z-order/focus behavior needs to be intentional.
- Storage migration is slightly awkward because the storage version is embedded in both the key and payload.
- Removing center placements changes existing behavior for users who relied on top-center/bottom-center.
- Current tests and selectors rely on `data-sub-board-placement` and placement menu controls.
- Minimap overlap becomes more likely with bottom-right snap.
- Touch devices need `touch-action: none` on the drag header so dragging does not scroll or select text.

## Open Questions

- Should panel positions remain local-only, matching existing placement behavior, or should they become shared/collaborative state in jigsaw strangers?
    - local-only
- What should happen to legacy `top-center` and `bottom-center` persisted placements during migration?
    - change to top-left and bottom-left
- Should closed sub-board pills be draggable, or should only open panels be draggable by header?
    - yes
- Should snapped panels stay corner-anchored while resizing and viewport resizing?
    - yes
- What snap threshold should be used for corners: a fixed value like 32-48 CSS px, or a percentage of panel size/viewport size?
    - fixed value
- Should the header title input remain directly editable, or should the header add a dedicated drag grip to avoid gesture conflicts?
    - let's add a drag grip
- Should arbitrary panels be allowed to cover the minimap, or should minimap avoidance become dynamic?
    - minimap should avoid panels, as should the floating action buttons
