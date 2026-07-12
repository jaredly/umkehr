# Plan: Jigsaw Board Background Toggle

## Decisions

- The toggle is local per viewer, not shared CRDT state.
- The choice resets to light when the board host remounts or the page reloads.
- The control remains visible in read-only mode because it only changes local presentation.
- The icon is sun/moon. No icon package is currently installed in `examples/react-crdt`, so use a small inline SVG rather than adding a dependency.
- The dark mode should affect all jigsaw board surfaces:
  - the outer `.jigsawViewport`
  - the torus/Mobius `.jigsawTorusViewport`
  - the sub-board `.jigsawSubBoardSurface`
- Do not reuse the artifact-level `backgroundColor` name for UI state. That field is already used for piece-canvas rendering.

## Phase 1: Board Background API

Update `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`.

- Add a local display-mode type near the board prop types:

```ts
export type JigsawBoardBackgroundMode = 'light' | 'dark';
```

- Extend `JigsawBoardProps` with optional props:

```ts
boardBackgroundMode?: JigsawBoardBackgroundMode;
onBoardBackgroundModeChange?(mode: JigsawBoardBackgroundMode): void;
```

- Default `boardBackgroundMode` to `'light'`.
- Keep the props optional so existing tests/mocks and any secondary callers are not forced to change immediately.
- Use a class on the viewport root, for example `darkBoardBackground`, when the mode is dark.
- Keep the existing `className` prop behavior intact.

No changes are needed in:

- `schema.ts`
- `artifacts.ts`
- `jigsawApp.schemaVersion`
- saved-game persistence
- local storage

## Phase 2: Floating Toggle Control

Add the button inside the `.jigsawViewport` root in `JigsawBoard.tsx`, as a sibling of `.jigsawCanvas`, `JigsawSubBoardDock`, and `JigsawMinimap`.

Button behavior:

- `type="button"`
- `className="jigsawBackgroundToggle"`
- `aria-pressed={boardBackgroundMode === 'dark'}`
- accessible label is action-oriented:
  - light mode: `Use dark board background`
  - dark mode: `Use light board background`
- `onPointerDown` calls `preventDefault()` and `stopPropagation()` so the viewport does not begin panning.
- `onClick` calls `stopPropagation()` and flips the mode.
- The button should not be disabled by `readOnly`.

Icon behavior:

- Show a moon icon while the action is to switch to dark.
- Show a sun icon while the action is to switch to light.
- Implement the icons as small inline SVG helpers in `JigsawBoard.tsx`, marked `aria-hidden="true"` and `focusable="false"`.
- Do not render visible explanatory text inside the button.

Positioning:

- Top-right of the viewport, not inside the transformed canvas.
- Place above normal board pieces and the minimap with a z-index slightly above `.jigsawMinimap`.
- Keep the button compact enough that it does not overlap puzzle content significantly.

## Phase 3: Host Integration

Update `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`.

- Import `JigsawBoardBackgroundMode` from `JigsawBoard`.
- Add local state:

```ts
const [boardBackgroundMode, setBoardBackgroundMode] =
    useState<JigsawBoardBackgroundMode>('light');
```

- Pass `boardBackgroundMode` and `setBoardBackgroundMode` into `JigsawBoard`.
- Do not persist this state or include it in downloaded puzzle state.

Update `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`.

- Add the same local state inside `JigsawStrangersGame`.
- Pass it into the direct `JigsawBoard` call.
- Keep it independent per browser/player.
- Existing mocked `JigsawBoard` tests should continue to work because the props are optional, but update mock prop types if TypeScript complains.

## Phase 4: Surface Styling

Update `examples/react-crdt/src/style.css`.

Refactor the light outer viewport colors into CSS custom properties:

- `--jigsaw-board-bg`
- `--jigsaw-board-grid`
- optionally `--jigsaw-board-border` if the dark mode needs a border adjustment

Apply them to `.jigsawViewport` so the current light appearance remains the default.

Add dark-mode overrides on the root:

```css
.jigsawViewport.darkBoardBackground {
    --jigsaw-board-bg: ...;
    --jigsaw-board-grid: ...;
}
```

Add dark-mode overrides for all board surfaces under the dark viewport:

- `.jigsawViewport.darkBoardBackground .jigsawTorusViewport`
- `.jigsawViewport.darkBoardBackground .jigsawSubBoardSurface`

Keep these surfaces visually related but not identical if contrast needs it. The main requirement is that the background reads as dark and the grid remains subtle but visible.

Style `.jigsawBackgroundToggle`:

- absolute `top/right` insets matching the minimap's desktop spacing
- matching mobile inset under the existing `@media (max-width: 620px)` block
- fixed square dimensions
- border, background, color, hover/focus, and active states with adequate contrast in both modes
- visible focus outline
- `touch-action: none`
- `user-select: none`
- cursor pointer

Check overlay interactions:

- The button should not collide with the minimap at the bottom.
- With sub-boards open, it should stay clear of the dock because it is top-right.
- It should not obscure jigsaw-strangers cursor overlays enough to matter.

## Phase 5: Tests

Prefer focused component/app coverage rather than geometry tests.

Add or update a React test where the board UI can mount cleanly. Possible paths:

- add a focused `JigsawPanel`/`JigsawBoard` component test if the required editor/canvas setup is manageable
- otherwise add coverage through `JigsawStrangersApp.test.tsx`, which already exercises the jigsaw board UI after game creation

Assertions to cover:

- The button is present by accessible name: `Use dark board background`.
- It is visible in read-only paths if there is an existing convenient read-only render.
- Clicking it flips `aria-pressed` to true.
- The viewport with `data-testid="jigsaw-viewport"` gets the dark class.
- Clicking it again restores the light class and `aria-pressed` false.

If testing through mocked `JigsawBoard` in `JigsawStrangersPlaying.test.tsx`, do not assert the visual behavior there; that mock does not render the real viewport.

## Phase 6: Validation

Run targeted tests first:

```sh
cd examples/react-crdt
npm exec vitest -- src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx
```

Run broader validation:

```sh
cd examples/react-crdt
npm run build
```

Manual visual pass:

- normal plane puzzle, light and dark
- torus puzzle, light and dark
- Mobius puzzle, light and dark
- sub-board dock open, light and dark
- mobile-width viewport
- jigsaw-strangers playing screen with social overlays

## Non-Goals

- No schema migration.
- No synced/collaborative background preference.
- No local-storage persistence.
- No changes to generated board artifacts or piece-canvas `backgroundColor`.
- No new icon dependency.
