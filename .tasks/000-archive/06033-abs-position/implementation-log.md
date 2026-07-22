# Implementation Log

## Phase 1: Positioned Block Visual Treatment

- Started by confirming the worktree has no existing source diffs in the files this task touches.
- Adding wrapper-level CSS so positioned blocks get the requested default white background and subtle shadow without changing persisted block style.
- Updated `.positionedBlock` and `.slidePositionedBlock` with white background, small radius, and a subtle shadow.
- No data-model changes were needed for this phase.

## Phase 2: Portal/Popover Plumbing

- Beginning the `BlockOptions` refactor from native `<details>` to a controlled trigger plus portaled dialog.
- Added `react-dom` to `@umkehr/block-editor` as an optional peer and local dev dependency because `BlockRichTextEditor` now imports `createPortal`.
- Refactored `BlockOptions` to keep the trigger in the block row while rendering the controls into `document.body`.
- Added Popover API enhancement with a fixed-position portal fallback for jsdom/older browsers.
- Added Escape, outside-pointer, scroll, resize, and native `toggle` close paths.
- Issue encountered: `pnpm install --offline` tried registry supply-chain verification under restricted network and removed/recreated `node_modules`. Reran with network approval so pnpm could complete verification and restore the workspace install.
- Verified `packages/block-editor` typecheck passes. The command printed `Error connecting to agent: Operation not permitted` before the npm output, but exited 0 after `tsc`.

## Phase 3: CSS And Tests

- Updating CSS selectors and tests that assumed `BlockOptions` used native `<details>`.
- Replaced `[open]`-based CSS with `.blockOptionsOpen` state styling.
- Kept `.blockOptionsMenu` visually compact but changed it to fixed, viewport-clamped portal positioning with a very high fallback z-index.
- Updated the test helpers to open block options through the trigger button and resolve the portaled panel via `aria-controls`.
- Updated existing option-menu tests that assumed the panel was contained inside the block row.
- Added root-positioned block coverage asserting the options panel is rendered under `document.body` and outside `.positionedBlockLayer`, `.positionedBlock`, and `.blockRow`.
- Added slide-positioned block coverage asserting the panel is rendered outside `.slideViewport`, `.slidePositionedLayer`, `.slidePositionedBlock`, and `.blockRow`.
- Issue encountered: the example tests import the package build output, so they initially saw stale `dist` exports until `packages/block-editor` was rebuilt.

## Phase 4: Verification

- `packages/block-editor`: `npm run typecheck` passed.
- `packages/block-editor`: `npm run build` passed.
- `examples/block-rich-text`: `npm exec vitest -- run src/App.test.tsx` passed with 258 passed and 1 skipped.
- `examples/block-rich-text`: `npm run build` passed after rerunning sequentially.
- `git diff --check` passed.

## Issues, Workarounds, And Notes

- The package typecheck/build commands printed `Error connecting to agent: Operation not permitted` before normal npm output, but both exited 0.
- Running the package build and example build in parallel caused false missing-export errors because the package build cleans `dist`; rerunning the builds sequentially resolved it.
- `pnpm install --offline` needed network approval for pnpm supply-chain verification after `node_modules` was recreated.
- No manual browser verification was performed in this pass.

## Follow-Up: Resize Handle Icon

- Replaced the positioned-block resize handle's visible `Size` text with an aria-hidden inline SVG resize icon.
- Kept the button's accessible name as `Resize block`.
- Tightened the resize handle CSS to render as a square icon button.
- Added test coverage asserting the resize button contains an icon and no longer renders `Size` text.
- Verified `packages/block-editor` typecheck and build still pass.
- Verified the focused `examples/block-rich-text` positioned-block resize-handle test passes.

## Follow-Up: Resize Preview Wrapper

- Fixed resize drag preview so it updates the positioned wrapper's inline width/height as well as the inner row.
- This keeps the wrapper-level white background and box shadow aligned with the live resize preview instead of updating only after pointer-up.
- Cancel restores the original wrapper and row inline sizes.
- Added regression coverage that asserts the positioned wrapper is resized during the drag preview before pointer-up.
- Verified `packages/block-editor` typecheck and build still pass.
- Verified the focused `examples/block-rich-text` resize-preview wrapper test passes.
- Verified the full `examples/block-rich-text/src/App.test.tsx` suite passes with 259 passed and 1 skipped.

## Follow-Up: Clamped Drag And Callout Height

- Fixed the first-drag jump after viewport clamping by measuring the visible positioned wrapper at drag start and using that visible left/top as the preview origin.
- Added regression coverage for a block whose stored left/width would be clamped after resize; the first pointer move now keeps the wrapper at `translate(0px, 0px)` instead of jumping.
- Updated positioned callout CSS so the callout background fills an explicit positioned height, including removing positioned-only vertical group margins.
- Verified the callout CSS rule is present in the package build output.
- Verified `packages/block-editor` typecheck and build still pass.
- Verified the focused clamped-drag regression test passes.
- Verified the full `examples/block-rich-text/src/App.test.tsx` suite passes with 260 passed and 1 skipped.
- Verified `examples/block-rich-text` build passes.

## Follow-Up: Resize Handle Explicit Height

- Added a `positionedBlockWithHeight` class to root and slide positioned wrappers when layout dims include an explicit height.
- Stretched direct positioned render branches/groups and their direct block rows to that explicit height so the resize handle sits at the bottom of the floating block, not at the bottom of the text.
- Narrowed the positioned callout margin override to explicit-height positioned wrappers.
- Added regression coverage that a resized positioned root block receives the explicit-height class.
- Verified `packages/block-editor` typecheck and build still pass.
- Verified the focused resize-preview test still passes.
- Verified the full `examples/block-rich-text/src/App.test.tsx` suite passes with 260 passed and 1 skipped.
- Verified `examples/block-rich-text` build passes.
