# Research: Jigsaw Board Background Toggle

## Goal

Add a small floating control in the top-right of the jigsaw outer area that toggles the board background between the current light treatment and a dark treatment.

The likely target is the viewport background in `JigsawBoard`, not the generated puzzle artifact's `backgroundColor` field.

## Relevant Files

- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawMinimap.tsx`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw/schema.ts`
- `examples/react-crdt/src/style.css`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx`

## Current Code Shape

`JigsawApp` registers the app and renders `JigsawPanel` through `jigsawApp.renderPanel(...)`.

`JigsawPanel` owns user-local UI state around the board:

- `showPreviewImage`
- `localLayout`
- `subBoardLocalState`
- `stats`
- `clueRequestId`

That makes it the right owner for a local visual preference such as light/dark board background. It already passes local state into `JigsawBoard`.

`JigsawBoard` owns the actual viewport, drag/pan state, minimap, sub-board dock, and puzzle rendering. Its root render is:

```tsx
<div
    ref={viewportRef}
    className={`${className ? `jigsawViewport ${className}` : 'jigsawViewport'} ${
        subBoardLocalState.openIds.length ? 'hasOpenSubBoards' : ''
    }`}
    data-testid="jigsaw-viewport"
    ...
>
    <div className="jigsawCanvas">...</div>
    <JigsawSubBoardDock ... />
    <JigsawMinimap ... />
    {overlay?.(...)}
</div>
```

The floating button should be a sibling of `jigsawCanvas`, not a child of it. Anything inside `jigsawCanvas` is transformed by board pan/zoom.

The existing minimap is the closest pattern for a viewport-fixed control:

- absolute positioned inside `.jigsawViewport`
- uses a high z-index
- stops pointer events on `onPointerDown`
- avoids triggering board pan

## Existing Backgrounds

The current outer board background is CSS-only:

```css
.jigsawViewport {
    background:
        linear-gradient(#d8e0ea 1px, transparent 1px),
        linear-gradient(90deg, #d8e0ea 1px, transparent 1px), #edf2f7;
    background-position:
        var(--jigsaw-outer-grid-x, 0) var(--jigsaw-outer-grid-y, 0),
        var(--jigsaw-outer-grid-x, 0) var(--jigsaw-outer-grid-y, 0),
        0 0;
    background-size: 32px 32px;
}
```

`JigsawBoard` also has `backgroundColorForPieces(board)`, but that is different. The board artifact's optional `backgroundColor` is used when drawing piece canvases for margin/hex/monotile cases. It should not be repurposed as the app viewport background toggle.

Other backgrounds are separate:

- `.jigsawTorusViewport` has its own grid and base color.
- `.jigsawSubBoardSurface` has its own grid and base color.
- `.jigsawMinimap` has an internal white SVG background.

Given the wording "outer area", the first implementation should probably only change `.jigsawViewport`. If the intent is a full dark board theme, the torus viewport and sub-board surfaces need additional dark-mode overrides.

## Recommended Implementation

Keep the preference local and ephemeral unless persistence/collaboration is explicitly required.

Suggested state in `JigsawPanel`:

```ts
type JigsawBoardBackgroundMode = 'light' | 'dark';

const [boardBackgroundMode, setBoardBackgroundMode] =
    useState<JigsawBoardBackgroundMode>('light');
```

Pass the mode and toggle callback into `JigsawBoard`:

```tsx
<JigsawBoard
    ...
    boardBackgroundMode={boardBackgroundMode}
    onBoardBackgroundModeChange={setBoardBackgroundMode}
/>
```

In `JigsawBoard`, render a small button inside `.jigsawViewport`:

```tsx
<button
    type="button"
    className="jigsawBackgroundToggle"
    aria-label={
        boardBackgroundMode === 'dark'
            ? 'Use light board background'
            : 'Use dark board background'
    }
    aria-pressed={boardBackgroundMode === 'dark'}
    onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
    }}
    onClick={(event) => {
        event.stopPropagation();
        onBoardBackgroundModeChange(
            boardBackgroundMode === 'dark' ? 'light' : 'dark',
        );
    }}
>
    ...
</button>
```

The `onPointerDown` handling matters because `.jigsawViewport` starts panning on pointer down. The minimap already uses this pattern.

For CSS, convert `.jigsawViewport` to use custom properties so light and dark share the same background expression:

```css
.jigsawViewport {
    --jigsaw-board-bg: #edf2f7;
    --jigsaw-board-grid: #d8e0ea;
    background:
        linear-gradient(var(--jigsaw-board-grid) 1px, transparent 1px),
        linear-gradient(90deg, var(--jigsaw-board-grid) 1px, transparent 1px),
        var(--jigsaw-board-bg);
}

.jigsawViewport.darkBoardBackground {
    --jigsaw-board-bg: #111827;
    --jigsaw-board-grid: rgb(148 163 184 / 18%);
}
```

The button can sit at `top: 14px; right: 14px; z-index: 7100;`, above the minimap's `z-index: 7000`. Add a mobile override matching the minimap's `8px` inset.

Avoid adding an icon dependency for this one control. A compact swatch or simple text-free indicator with an accessible label is enough and fits the existing codebase.

## State And Persistence

Recommended default: local React state only.

Reasons:

- This is a display preference, similar to `showPreviewImage` and sub-board open state.
- Persisting it in `JigsawState` would change the CRDT schema and the schema fingerprint.
- `JigsawState` currently only stores shared puzzle state: `positions`, `connections`, and optional `subBoards`.
- `jigsaw-strangers` saved-game loading is stricter about schema fingerprints, so adding shared state has persistence/migration cost.

If the mode must persist per game or sync across collaborators, model that as an explicit product decision before editing `schema.ts`.

## Testing Notes

The repo already has React component tests with `@testing-library/react`, and the jigsaw-strangers app tests mount enough UI to assert user-visible controls.

Useful coverage:

- A component/app test that starts a jigsaw game and finds the floating button by accessible name.
- Click the button and assert:
  - `aria-pressed` flips.
  - `data-testid="jigsaw-viewport"` receives the dark-mode class or data attribute.
  - clicking the button does not dispatch a board pan/drag side effect if there is an easy observable for that.

There are no existing focused tests for `JigsawPanel` or `JigsawBoard` themselves. If direct `JigsawBoard` testing is awkward because of canvas/artifact setup, test through `JigsawStrangersApp.test.tsx` or extract a tiny `JigsawBackgroundToggle` component for isolated state/ARIA coverage.

Likely validation commands:

```sh
cd examples/react-crdt
npm exec vitest -- src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx
npm run build
```

## Risks

- A button inside `.jigsawViewport` can accidentally trigger panning unless pointer events are stopped.
- A dark background can reduce contrast for dark piece edges or shadows. A quick visual pass on plane, torus, Mobius, and sub-board-open states is worthwhile.
- The minimap and social/presence overlays also live inside the viewport. The new control should not overlap the minimap, sub-board dock, or overlays at small widths.
- The term `backgroundColor` already exists on jigsaw artifacts for piece rendering, so new UI code should avoid that exact state name by itself.

## Open Questions

- Should the toggle be local per viewer, or shared/persisted with the puzzle?
    - local
- Should "background color" affect only the outer viewport area, or also the torus/Mobius surface and sub-board surfaces?
    - all surfaces
- Should the dark/light choice survive a page reload via local storage, or reset to light with each panel mount?
    - reset is fine
- Should the button be visible in read-only mode? Since it is visual-only, the recommended answer is yes.
    - yes
- Should the button use icon-only styling, text, or a small swatch? The accessible name should be explicit either way.
    - sun/moon icon
