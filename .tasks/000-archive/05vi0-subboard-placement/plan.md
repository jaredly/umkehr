# Plan: Jigsaw Sub-Board Placement

## Decisions From Research

- Placement is local UI state and persists in `localStorage` per puzzle.
- Open/collapsed state also persists in `localStorage` per puzzle.
- Placement is per sub-board, not one global dock placement.
- Default placement is `bottom-left`.
- If multiple sub-boards share a corner/edge placement, they sit next to each
  other horizontally.
- Remove the sub-board tab bar.
- Move the new sub-board button to a free-floating viewport control next to the
  dark/light button.
- Use a custom icon menu for placement, not a native select.

Closed sub-boards should not disappear. They collapse into small pills in their
respective placement groups. Clicking a pill expands that sub-board back into a
panel. Deleting remains the way to remove a sub-board from the board.

## Phase 1: Local State Shape

Update `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`.

- Add `JigsawSubBoardPlacement`:

```ts
export type JigsawSubBoardPlacement =
    | 'bottom-left'
    | 'bottom-center'
    | 'bottom-right'
    | 'top-left'
    | 'top-center'
    | 'top-right';
```

- Add a placement map to `JigsawSubBoardLocalState`:

```ts
export type JigsawSubBoardLocalState = {
    openIds: string[];
    height: number;
    viewports: Record<string, JigsawSubBoardViewport>;
    placements: Record<string, JigsawSubBoardPlacement>;
};
```

- Keep `openIds` as the expanded/collapsed state:
  - ids in `openIds` render as expanded panels
  - ids not in `openIds` render as collapsed pills
- Initialize `placements: {}` in `createInitialJigsawSubBoardLocalState()`.
- Add helpers:
  - `isJigsawSubBoardPlacement(value)`
  - `subBoardPlacementFor(localState, id)` returning `bottom-left` by default
  - `setSubBoardPlacement(id, placement)`
- Clean up placement and viewport entries for deleted sub-boards when the
  existing sub-board cleanup effect runs.

## Phase 2: LocalStorage Persistence

Persist only the sub-board placement and open/collapsed state. Do not persist
piece positions here; those already live in the CRDT document. Do not persist
sub-board pan/zoom/height in the first pass unless that becomes an explicit
follow-up.

Add a stable local UI storage scope:

- Extend `AppPanelProps` in `examples/react-crdt/src/lib/crdtApp.ts` with an
  optional `localUiStorageKey` or `documentId` field.
- Pass a stable value from each shell that can render jigsaw:
  - local-first: active `loaded.docId`
  - server: active `docId`
  - PeerJS: active `activeDocId`
  - jigsaw-strangers: `session.gameId`
  - solo can pass its active doc id if useful, though jigsaw is currently marked
    unsupported for solo
- Pass the value through `jigsawApp.renderPanel(...)` into `JigsawPanel`.
- Use it to initialize and save `subBoardLocalState`.

Recommended storage key shape:

```ts
const JIGSAW_SUB_BOARD_UI_STORAGE_VERSION = 1;

function jigsawSubBoardUiStorageKey(scope: string) {
    return `umkehr:react-crdt:jigsaw-sub-board-ui:v1:${scope}`;
}
```

Recommended stored payload:

```ts
type PersistedJigsawSubBoardUi = {
    storageVersion: 1;
    openIds: string[];
    placements: Record<string, JigsawSubBoardPlacement>;
};
```

Implementation notes:

- Read in the `useState` initializer for `subBoardLocalState`, falling back to
  `createInitialJigsawSubBoardLocalState()`.
- Validate parsed JSON defensively:
  - `storageVersion === 1`
  - `openIds` is an array of strings
  - `placements` is a record whose values pass `isJigsawSubBoardPlacement`
- Filter persisted `openIds` and `placements` against currently known
  sub-board ids after the CRDT state loads.
- Save from a `useEffect` whenever `openIds` or `placements` changes.
- Wrap localStorage reads/writes in `try/catch` and no-op when `window` or
  `localStorage` is unavailable.
- If no storage scope is available, keep the current in-memory behavior.

## Phase 3: Floating Viewport Controls

Update the top-right viewport controls in `JigsawBoard.tsx` and `style.css`.

- Replace the standalone absolute `.jigsawBackgroundToggle` positioning with a
  small `.jigsawViewportControls` cluster at the current top-right location.
- Put the new sub-board button and dark/light button in that cluster.
- The new sub-board button should:
  - be icon-only with `aria-label="New sub-board"`
  - be disabled in `readOnly`
  - stop pointer down propagation so it does not start board pan
  - call the existing `createSubBoard()`
- Remove the old create button from the sub-board tab bar.
- Remove the create popover state/ref/layout code if it is no longer used.

## Phase 4: Remove Tab Bar And Render Panels By Placement

Refactor `JigsawSubBoardDock` in `JigsawBoard.tsx`.

- Stop rendering `.jigsawSubBoardTabs`.
- Stop using tab buttons to open/close sub-boards.
- Render all existing sub-boards grouped by placement:
  - expanded sub-boards render as panels
  - closed sub-boards render as compact pills
- Decide whether `maxOpenSubBoards` still applies globally. Recommended first
  pass: keep the cap to preserve current behavior, but collapsed pills make
  overflow discoverable because every board still has a visible handle.
- Keep the panel "Close" button, but change its meaning to collapse the panel
  into a pill.
- A pill should show enough identity to recover the board, likely name plus
  piece count. Clicking the pill calls `openSubBoard(id)`.
- Keep rename, piece count, view controls, placement menu, close/collapse, and
  delete in each expanded panel header.

Suggested structure:

```tsx
const entriesByPlacement = groupSubBoardsByPlacement(subBoards, localState);

return (
    <div className="jigsawSubBoardOverlays" onPointerDown={(event) => event.stopPropagation()}>
        {placements.map((placement) => (
            <div className="jigsawSubBoardPlacementGroup" data-placement={placement}>
                {entriesByPlacement[placement].map(([id, subBoard]) =>
                    localState.openIds.includes(id) ? (
                        <section className="jigsawSubBoardPanel">...</section>
                    ) : (
                        <button className="jigsawSubBoardPill">...</button>
                    ),
                )}
            </div>
        ))}
    </div>
);
```

It is fine to keep the component name `JigsawSubBoardDock` initially if that
keeps the diff smaller, but the CSS should describe the new overlay/group model.

## Phase 5: Placement Group CSS

Update `examples/react-crdt/src/style.css`.

- Replace the full-width bottom dock rules with six absolute placement groups.
- Each group should have `pointer-events: none`; panels inside should have
  `pointer-events: auto`.
- Top groups anchor to `top: 0`; bottom groups anchor to `bottom: 0`.
- Left groups anchor to `left: 0`; right groups anchor to `right: 0`; center
  groups anchor to `left: 50%; transform: translateX(-50%)`.
- Groups should lay panels out horizontally with a gap.
- Pills should participate in the same horizontal group flow as panels, but use
  compact fixed dimensions so closed boards become unobtrusive corner handles.
- For right-aligned groups, align the row to the right while keeping panels
  horizontal.
- Preserve the current panel width cap behavior as much as possible:
  - one panel can grow up to 800px
  - multiple panels in the same placement sit in a horizontal row
  - if the row cannot fit, allow horizontal overflow/scroll inside the group
    rather than overlapping unrelated viewport controls
- Keep mobile overrides for smaller panel height and button sizing, but update
  them for placement groups rather than the old dock rows/tabs.
- Add `.jigsawSubBoardPill` styling:
  - compact height similar to existing tab buttons
  - max-width with ellipsis for long board names
  - count badge if space allows
  - active hover/focus styling
  - same light/dark surface compatibility as panels

Minimap behavior:

- Remove the old `.jigsawViewport.hasOpenSubBoards .jigsawMinimap` rule or make
  it placement-aware.
- Prefer not to move the minimap for the default `bottom-left` placement.
- If a bottom-right group exists, lift or offset the minimap so it remains
  usable.
- If bottom-center can overlap the minimap at common widths, either offset the
  minimap in that case too or constrain the bottom-center group width.

## Phase 6: Per-Panel Placement Menu

Add a custom icon menu in each sub-board panel header.

- Add an inline SVG placement icon component in `JigsawBoard.tsx`.
- Add local menu state inside `JigsawSubBoardDock`, for example:

```ts
const [placementMenuId, setPlacementMenuId] = useState<string | null>(null);
```

- The placement button should:
  - be icon-only
  - use `aria-label="Sub-board placement"`
  - use `aria-haspopup="menu"`
  - use `aria-expanded`
  - stop pointer down propagation
- The menu should render six `menuitemradio` options:
  - Bottom left
  - Bottom center
  - Bottom right
  - Top left
  - Top center
  - Top right
- Selecting an item updates `localState.placements[id]` and closes the menu.
- Close the menu on Escape, blur/outside pointer down, and after a selection.
- Ensure the menu does not start board pan or sub-board pan.
- Style the menu compactly and keep it within the viewport near the panel header.

## Phase 7: Resize, Pan, Drop, And Layering

Review interaction code after the layout change.

- Change resize math so it depends on vertical placement:
  - bottom placements: dragging upward increases height
  - top placements: dragging downward increases height
- Move the resize handle into each panel edge now that there is no shared dock
  row.
- Keep height shared for the first pass to avoid adding per-board height scope.
  If one panel resize handle changes height, all sub-board panels update.
- Confirm `targetForPointer()` only targets expanded panel surfaces. Collapsed
  pills should be clickable handles, not piece drop targets.
- Confirm `pointerToSubBoard()` still works using `getBoundingClientRect()` and
  per-board viewport pan/zoom.
- Confirm drag rendering still chooses the correct sub-board target while a
  panel is in top/center/right placements.
- Preserve current wheel behavior unless intentionally changed: wheel over a
  sub-board currently bubbles to the main viewport path in the smoke test.
- Check z-index ordering against:
  - minimap
  - floating viewport controls
  - background toggle
  - jigsaw-strangers social overlays

## Phase 8: Tests

Update `examples/react-crdt/tests/smoke/jigsaw-solo.spec.ts`.

- Update the existing sub-board test for the missing tab bar and floating create
  button.
- Assert a newly created sub-board defaults to bottom-left placement.
- Click the panel Close button and assert it collapses into a bottom-left pill.
- Click the pill and assert the sub-board expands again with its pieces intact.
- Reload the page and assert the expanded/collapsed state is restored.
- Open the placement icon menu and choose `Top right`.
- Assert the panel's bounding box moves near the viewport top/right.
- Reload the page and assert the `Top right` placement is restored.
- Collapse the top-right panel and assert its pill remains near the viewport
  top/right.
- Drag an unplaced piece into the top-right panel and assert it appears inside
  that panel's `.jigsawSubBoardSurface`.
- Create a second sub-board, set it to the same placement, and assert the two
  boards sit horizontally next to each other, whether expanded panels or pills.
- Assert the minimap remains usable and is not unnecessarily moved for only
  bottom-left panels.
- If bottom-right placement is tested, assert the minimap is not covered.

Update `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx`.

- Update the mocked `createInitialJigsawSubBoardLocalState()` shape to include
  `placements: {}` if the test mock still needs to mirror the real type.
- If `AppPanelProps` gains a storage key field, update mocks and render helpers
  that construct panel props manually.

Consider focused tests only if the custom menu becomes complex.

## Phase 9: Validation

Run targeted validation from `examples/react-crdt`:

```sh
npm exec vitest -- src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx
npm exec playwright test -c playwright.config.ts tests/smoke/jigsaw-solo.spec.ts
npm run build
```

Manual/visual checks:

- Desktop default: new sub-board button is next to dark/light button.
- Mobile default: controls do not overlap panel headers.
- Top-right panel does not cover the floating controls in an unusable way.
- Two boards in the same placement are side by side, including collapsed pills.
- Closed boards are recoverable by clicking their pills.
- Delete removes a panel and its local placement state.
- Page reload restores sub-board placement and expanded/collapsed state for the
  same puzzle.
- A different puzzle starts from default `bottom-left` placement and default
  open/collapsed state.
