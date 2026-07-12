# Research: Jigsaw Sub-Board Placement Dropdown

## Goal

Add a placement control for the jigsaw sub-board dock in `examples/react-crdt`.

The requested placement options are:

- bottom left
- bottom center
- bottom right
- top left
- top center
- top right

The default should be bottom left.

## Relevant Files

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/schema.ts`
- `examples/react-crdt/src/apps/jigsaw/jigsaw.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx`
- `examples/react-crdt/src/style.css`
- `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`

## Current State

Sub-board content is shared CRDT state, but the dock UI is local React state.

Shared state:

```ts
export type JigsawSubBoard = {
    name: string;
    createdAt: string;
};

export type JigsawState = {
    positions: Record<string, Coord>;
    connections: Record<string, number>;
    subBoards?: Record<string, JigsawSubBoard>;
};
```

Local sub-board UI state currently lives in `JigsawBoard.tsx`:

```ts
export type JigsawSubBoardLocalState = {
    openIds: string[];
    height: number;
    viewports: Record<string, JigsawSubBoardViewport>;
};
```

`JigsawPanel.tsx` and `JigsawStrangersPlaying.tsx` both initialize that state with
`createInitialJigsawSubBoardLocalState()` and pass it into `JigsawBoard`.

The current dock is always anchored to the bottom and spans the viewport width:

```css
.jigsawSubBoardDock {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    ...
}
```

Expanded sub-board panels are centered by `.jigsawSubBoardPanels`. With two open
boards, the dock renders two panel columns. `maxOpenSubBoards` is currently `2`.

The minimap also assumes the dock is at the bottom:

```css
.jigsawViewport.hasOpenSubBoards .jigsawMinimap {
    bottom: calc(var(--jigsaw-sub-board-height, 220px) + 58px);
}
```

That rule should not apply when the dock is placed at the top, otherwise the
minimap will move up unnecessarily.

Pointer/drop behavior should mostly survive CSS repositioning. `targetForPointer`
checks each open sub-board surface's `getBoundingClientRect()`, and
`pointerToSubBoard` uses the actual surface rect plus the sub-board viewport
pan/zoom to calculate logical sub-board coordinates.

One resize detail is placement-sensitive. `startResize()` currently assumes a
bottom dock:

```ts
setHeight(startHeight + startY - moveEvent.clientY);
```

For a top dock, dragging the resize edge down should increase height, so the
delta needs to invert or be based on the active vertical side.

There is no icon dependency in `examples/react-crdt/package.json`. Existing
jigsaw controls use inline SVG components, such as the board background
sun/moon icons and the board creator refresh icon.

## Recommended Implementation

Treat placement as local view state, not CRDT state.

Reasons:

- Placement is a user-specific layout preference, like `openIds`, dock `height`,
  per-sub-board pan/zoom, `showPreviewImage`, and background mode.
- Adding it to `JigsawState` would change the typia schema and persistence
  fingerprint for a visual preference.
- Different collaborators may reasonably want the dock in different places.

Add a dock-level placement type in `JigsawBoard.tsx`:

```ts
export type JigsawSubBoardPlacement =
    | 'bottom-left'
    | 'bottom-center'
    | 'bottom-right'
    | 'top-left'
    | 'top-center'
    | 'top-right';
```

Extend local state:

```ts
export type JigsawSubBoardLocalState = {
    openIds: string[];
    height: number;
    viewports: Record<string, JigsawSubBoardViewport>;
    placement: JigsawSubBoardPlacement;
};
```

Set the initial placement to `bottom-left`:

```ts
export function createInitialJigsawSubBoardLocalState(): JigsawSubBoardLocalState {
    return {
        openIds: [],
        height: defaultSubBoardHeight,
        viewports: {},
        placement: 'bottom-left',
    };
}
```

Use a small helper to normalize missing/invalid values:

```ts
function subBoardPlacementFor(localState: JigsawSubBoardLocalState): JigsawSubBoardPlacement {
    return isJigsawSubBoardPlacement(localState.placement) ? localState.placement : 'bottom-left';
}
```

This keeps test mocks and any already-mounted state resilient while development
is in progress.

## Dock Layout

Use a single dock-level placement value, not per-sub-board placement. The current
UI is one dock with shared tabs, shared resize height, and up to two open panels,
so a per-board placement would need a larger layout redesign.

Recommended CSS approach:

- add a placement class or data attribute to `.jigsawSubBoardDock`
- anchor top placements with `top: 0; bottom: auto`
- anchor bottom placements with `bottom: 0; top: auto`
- align panel/tabs content with `justify-content: flex-start | center | flex-end`
- move the minimap up only for bottom placements with open panels

Example shape:

```tsx
const placement = subBoardPlacementFor(localState);

<div
    className={`jigsawSubBoardDock ${openEntries.length ? 'expanded' : 'collapsed'}`}
    data-placement={placement}
    ...
>
```

```css
.jigsawSubBoardDock[data-placement^='bottom'] {
    top: auto;
    bottom: 0;
}

.jigsawSubBoardDock[data-placement^='top'] {
    top: 0;
    bottom: auto;
}

.jigsawSubBoardDock[data-placement$='left'] .jigsawSubBoardPanels,
.jigsawSubBoardDock[data-placement$='left'] .jigsawSubBoardTabs {
    justify-content: flex-start;
}

.jigsawSubBoardDock[data-placement$='center'] .jigsawSubBoardPanels,
.jigsawSubBoardDock[data-placement$='center'] .jigsawSubBoardTabs {
    justify-content: center;
}

.jigsawSubBoardDock[data-placement$='right'] .jigsawSubBoardPanels,
.jigsawSubBoardDock[data-placement$='right'] .jigsawSubBoardTabs {
    justify-content: flex-end;
}
```

For top placement, consider reordering the dock rows so the tabs/control strip is
at the top and the resize handle is at the bottom edge of the open panels. If
the row order stays unchanged, resize math still needs to account for top vs
bottom placement.

The current `.jigsawSubBoardPanels` uses a max-width-style grid track. That can
remain, with `justify-content` controlling left/center/right alignment.

## Placement Control

Add the placement control to `JigsawSubBoardDock`, probably in
`.jigsawSubBoardTabs` near the new sub-board button. That keeps it available even
when all boards are collapsed, and avoids adding the same control to every open
panel header.

Avoid adding an icon package. Use a small inline SVG placement icon consistent
with the existing jigsaw icon pattern.

Two viable UI implementations:

- Native `<select aria-label="Sub-board placement">` with a compact icon wrapper.
  This is simpler and accessible by default, but may look less like an icon
  dropdown.
- Icon button plus custom menu with `aria-haspopup="menu"`, `aria-expanded`, and
  six `menuitemradio` options. This better matches "placement icon w/dropdowns",
  but needs outside-click and Escape handling.

If using a custom menu, stop pointer down propagation on the button and menu so
it does not trigger board pan:

```tsx
onPointerDown={(event) => {
    event.preventDefault();
    event.stopPropagation();
}}
```

Use user-visible option labels exactly matching the task wording:

- Bottom left
- Bottom center
- Bottom right
- Top left
- Top center
- Top right

## Interaction Notes

The root jigsaw viewport owns a non-passive wheel listener. Wheel events inside
the dock can still bubble to the main board and pan/zoom it. The current smoke
test path appears to expect wheel over a sub-board to affect the main viewport,
so this feature should either preserve that behavior or deliberately change it
with a matching test update.

Dragging pieces into a top-positioned dock should work without changing CRDT
storage. The drop target is determined by actual sub-board surface bounds, and
stored positions remain logical sub-board coordinates via `subBoardPosition(id,
point)`.

The board background toggle sits at the viewport top-right with high z-index.
Top-right placement can visually compete with it, so top placements need a quick
visual pass at desktop and mobile widths.

## Tests

Recommended coverage:

- Extend `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`:
  - create a sub-board
  - assert the default placement is bottom left
  - use the placement dropdown to choose top right
  - assert the dock moves near the viewport top/right
  - assert the minimap is no longer lifted by the bottom-dock offset
  - drag an unplaced piece into the repositioned sub-board and assert it appears
    inside `.jigsawSubBoardSurface`
  - optionally switch back to bottom left and verify the bottom offset/minimap
    behavior returns

- Update the `JigsawStrangersPlaying.test.tsx` mock for
  `createInitialJigsawSubBoardLocalState()` to include `placement:
  'bottom-left'` if the type or expectations require it.

- If custom menu logic is non-trivial, add a focused component-level test for
  the placement control's ARIA state and selection callback, or cover it through
  the smoke test if extracting the control is not worth it.

Likely validation commands:

```sh
cd examples/react-crdt
npm exec vitest -- src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx
npm exec playwright test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts
npm run build
```

## Risks

- The current minimap offset is keyed only by `hasOpenSubBoards`; it needs to
  become bottom-placement-aware.
- Top placement changes resize direction. The existing height delta is correct
  for bottom placement only.
- A custom dropdown can accidentally start board pan if pointer events are not
  stopped.
- Top-right placement may overlap the background toggle or social overlays in
  the jigsaw-strangers shell.
- Mobile CSS currently has sub-board-specific overrides that assume a bottom
  dock. Top placement needs a mobile check.

## Open Questions

- Should placement be local per viewer, or shared with everyone in the puzzle?
  Recommended: local per viewer.
- Should the placement apply to the whole sub-board dock, or should each
  sub-board have its own placement? Recommended: whole dock.
    - each sub-board should have its own placement. if two boards are in the same corner, they sit next to each other horizontally
- Should the placement reset on page reload, or persist as a local user
  preference?
    - persist sub-board placement and open/collapsed state in localStorage
- Should the placement control be visible when no sub-boards exist yet?
  Recommended: yes, in the tab bar next to the new sub-board button.
    - no. the new sub-board button should be free-floating now, next to the dark/light button.
- For top placement, should the tab bar appear above the panels or below them?
  Recommended: above the panels, with the resize handle on the panel edge.
    - no tab bar now
- Should the dropdown be a native select or a custom icon menu? Recommended:
  native select if speed/accessibility is the priority; custom menu if the icon
  affordance is a hard requirement.
    - custom icon menu
