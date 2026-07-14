# Plan: Absolute Positioned Block Polish

## Decisions

- Apply the default white background and subtle shadow to both root-positioned blocks and slide-positioned blocks.
- The clipped dropdown is the per-block options menu rendered by `BlockOptions`.
- The shadow should apply even when the block has an explicit background color.
- Open block options menus may close on scroll or resize.
- Use dialog semantics for the portaled options panel, not ARIA menu semantics.
- Keep default background/shadow as rendering CSS only. Do not write default background into CRDT block style.

## Non-Goals

- Do not change `style.dims` / `style.zIndex` data shape or import/export semantics.
- Do not change slash command, link, code, annotation, or slide-deck popovers except where shared CSS stacking requires a small adjustment.
- Do not change positioning eligibility rules.
- Do not make positioned blocks expand the containing canvas; they should remain clipped to their root or slide positioning surface.

## Phase 1: Positioned Block Visual Treatment

Update shared editor styles for root-positioned and slide-positioned wrappers.

- In `packages/block-editor/src/style.css`, add default visual treatment to `.positionedBlock`.
- In `packages/block-editor/src/plugins/slides.css`, add the same treatment to `.slidePositionedBlock`.
- Use a white wrapper background, small radius, and subtle shadow.
- Keep explicit block background behavior intact: existing inline `.blockRow` background styles should still visually override the white wrapper where the row paints.
- Check plugin-rendered positioned blocks, especially callouts/images/polls, so the wrapper does not create awkward double padding or clipping.

Expected result:

- Positioned blocks read as floating white surfaces even when no `background-color` style is stored.
- Explicitly colored positioned blocks still have the floating shadow.

## Phase 2: Portal/Popover Plumbing

Move `BlockOptions` from native `<details>` to controlled React state plus a portaled panel.

- Add `react-dom` support to `packages/block-editor`:
  - import `createPortal` from `react-dom`,
  - add `react-dom` as a peer dependency matching the existing `react` peer pattern,
  - add `@types/react-dom` as a dev dependency for package typecheck if needed.
- Replace the `<details className="blockOptions">` wrapper in `packages/block-editor/src/BlockRichTextEditor.tsx` with:
  - a trigger button kept inside `.blockRow`,
  - local open/closed state,
  - a portaled `.blockOptionsMenu` rendered into the trigger's `ownerDocument.body`.
- Use unique ids, likely via `useId`, for `aria-controls`.
- Put `aria-expanded`, `aria-controls`, and the existing accessible label on the trigger.
- Render the panel with `role="dialog"` and `aria-label={label}`.
- Preserve `contentEditable={false}` on trigger/menu surfaces.
- Preserve `stopEditorControlEvent` for pointer, mouse, and click events on both trigger and panel so editor selection does not change while using controls.

Expected result:

- The menu is no longer a DOM descendant of `.blockRow`, `.positionedBlock`, `.positionedBlockLayer`, `.slidePositionedBlock`, `.slidePositionedLayer`, or `.slideViewport`.

## Phase 3: Positioning And Top-Layer Behavior

Implement menu positioning and Popover API enhancement.

- Measure the trigger with `getBoundingClientRect()`.
- Position the portaled menu with `position: fixed`, initially aligned below/right of the trigger like the current menu.
- Clamp the menu into the viewport after measuring its rendered size.
- Close the menu on:
  - Escape,
  - scroll,
  - resize,
  - browser popover light-dismiss when supported,
  - selecting/clicking outside when Popover API fallback needs manual dismissal.
- Feature-detect Popover API:
  - if `showPopover` exists, render the portaled panel with `popover="auto"` and call `showPopover({source: trigger})`,
  - listen for `toggle` so React state follows native light-dismiss,
  - call `hidePopover()` on controlled close when available.
- Keep a portal-only fallback for jsdom and older browsers.
- Add a high fallback z-index class for non-Popover browsers, but treat it as best-effort only because block `zIndex` is user-controlled.

Expected result:

- In browsers with Popover API, the block options panel is in the top layer and cannot be clipped or covered by positioned blocks.
- In test/fallback environments, it still renders outside the positioning parents and stacks above ordinary editor content.

## Phase 4: CSS Cleanup

Adjust block options CSS to match the new controlled/portaled structure.

- Replace selectors depending on `details[open]` with state classes such as `.blockOptionsOpen`.
- Keep the options button hidden until row hover/focus or open state.
- Move menu layout styles to work when `.blockOptionsMenu` is portaled.
- Add a portal-specific class if useful, such as `.blockOptionsMenuPortal`.
- Keep the current compact control layout, borders, radius, and shadow.
- Ensure the menu remains usable on narrow viewports by preserving min/max width and viewport clamping.

Expected result:

- Existing visual behavior is preserved for normal-flow blocks.
- Positioned block menus look the same but are no longer clipped.

## Phase 5: Test Updates

Update `examples/block-rich-text/src/App.test.tsx` for the new menu location and behavior.

- Update `openBlockOptions(...)`:
  - click the button inside the target panel,
  - find the opened dialog/menu from the render root or `document.body`,
  - avoid assuming the menu is inside the same `<details>` or same panel.
- Update `openCodeBlockOptions(...)` and any tests that inspect `closest('details')`.
- Ensure tests with two editors do not accidentally grab the other editor's open menu. Prefer using the trigger id/`aria-controls` relationship where practical.
- Add root-positioned coverage:
  - enable positioning,
  - assert `.positionedBlock` has the visual wrapper class/style path,
  - open options from the positioned block,
  - assert the open panel is not contained by `.positionedBlockLayer`, `.positionedBlock`, or `.blockRow`.
- Add slide-positioned coverage:
  - load a fixture with positioned slide children,
  - open options for a positioned slide child,
  - assert the panel is not contained by `.slideViewport`, `.slidePositionedLayer`, `.slidePositionedBlock`, or `.blockRow`.
- Add fallback coverage by ensuring the tests pass without defining `showPopover`.
- If practical, add a small mocked Popover API test for `toggle`-driven close behavior.
- Keep existing positioning tests for enable, drag, resize, split, and fixture loading passing.

Expected result:

- The test suite locks in that the menu is portaled and no longer nested under clipped positioned surfaces.

## Phase 6: Verification

Run targeted checks first.

- `npm exec vitest -- src/App.test.tsx` from `examples/block-rich-text`, or the repo's equivalent targeted Vitest command for that file.
- `npm run build` from `examples/block-rich-text`.
- If package-level changes add `react-dom` peer/dev dependency, run `npm run typecheck` or `npm run build` in `packages/block-editor`.

Manual browser verification:

- Enable positioning on a root block near the bottom/right of the editor and confirm its menu is not clipped.
- Repeat for a positioned slide child.
- Give another positioned block a very high z-index and confirm the options panel still appears above it in a browser with Popover API.
- Scroll while a menu is open and confirm it closes cleanly.
- Confirm normal-flow block option menus still open, close, and apply style/layout changes.

## Implementation Order

1. Add positioned wrapper CSS.
2. Add `react-dom` portal dependency plumbing if needed.
3. Refactor `BlockOptions` to controlled trigger plus portaled dialog.
4. Add Popover API enhancement and close-on-scroll/resize.
5. Update CSS selectors for open state and portal menu positioning.
6. Update existing test helpers and affected tests.
7. Add new root and slide positioned portal/style tests.
8. Run targeted tests/builds and perform browser checks.
