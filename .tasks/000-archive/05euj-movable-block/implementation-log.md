# Implementation Log: Positioned Block Style

## Progress

- Started implementation from `.tasks/05euj-movable-block/plan.md`.
- Audited current style, command, rendering, and option-control paths. The relevant implementation has moved into `packages/block-editor`, with document import/export still in `examples/block-rich-text`.
- Added layout style schema support for `dims` and `zIndex` in `packages/block-editor/src/blockStyle.ts`.
- Added layout command helpers: `setBlockLayoutDims`, `patchBlockLayoutDims`, and `setBlockZIndex`.
- Updated document JSON parsing/export and rich clipboard payload parsing to accept `dims` and `zIndex`.
- Verified `pnpm --filter @umkehr/block-editor typecheck` passes.
- Rebuilt `@umkehr/block-editor` because the example typecheck reads generated `dist/*.d.ts`.
- Verified `pnpm --filter @umkehr/example-block-rich-text build` passes after refreshing package declarations.
- Added shared positioned child partitioning and CSS style helpers.
- Updated root rendering to place direct root children with valid `dims` in `.positionedBlockLayer`.
- Updated slide rendering to place direct slide children with valid `dims` in `.slidePositionedLayer`.
- Added root and slide overlay CSS with pointer-events pass-through.
- Verified `pnpm --filter @umkehr/block-editor typecheck` passes after render partitioning.
- Added contextual layout controls for eligible direct root/direct slide child blocks.
- Enable-positioning derives initial `left`/`top` from the current DOM rect relative to `.blockList` or `.slideSurface`; slide values are adjusted by `data-slide-scale`.
- Verified `pnpm --filter @umkehr/block-editor typecheck` passes after adding layout controls.
- Added separate layout move/resize handles on eligible block rows. Existing reorder handles still call the block reorder path.
- Layout drag/resize previews update DOM styles during pointer movement and commit a single `style.dims` update on pointer release.
- Verified `pnpm --filter @umkehr/block-editor build` and `pnpm --filter @umkehr/example-block-rich-text build` pass after interaction wiring.
- Added focused tests for layout commands, document import/export, history replay, root positioned rendering, and slide child positioned rendering.
- Verified focused example tests pass: `pnpm --filter @umkehr/example-block-rich-text exec vitest run src/blockCommands.test.ts src/documentFormat.test.ts src/history.test.ts src/App.test.tsx`.
- Verified package tests pass: `pnpm --filter @umkehr/block-editor test`.
- Verified final example build passes: `pnpm --filter @umkehr/example-block-rich-text build`.
- Added `positioned-root-blocks` fixture with mixed normal-flow root blocks, positioned root blocks, and an ineligible nested block carrying persisted layout style.
- Added a `Positioned slide layout` slide to `simple-everything-slide-deck` with both normal-flow and positioned slide children.
- Verified fixture coverage: `pnpm --filter @umkehr/example-block-rich-text exec vitest run src/documentFixtures.test.ts`.
- Re-verified example build after fixture updates: `pnpm --filter @umkehr/example-block-rich-text build`.

## Issues / Workarounds / Bugs

- The example build consumes `packages/block-editor/dist` declarations, so source-only package edits initially appeared missing to the example typechecker. Workaround: run the package build before checking the example.
- Drag/resize currently uses a DOM preview plus commit-on-pointerup to avoid flooding history with pointermove style operations.
- History replay clock expectations needed updating in tests because `dims` and `zIndex` add two more timestamped style entries.
