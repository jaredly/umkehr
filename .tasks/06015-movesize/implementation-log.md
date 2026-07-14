# Implementation Log

- Removed the standalone positioned-layout `Move` button from block rows.
- Routed the existing block drag/drop affordance through positioned-layout dragging when a block is layout-eligible and already has `dims`; non-positioned blocks keep the normal reorder path.
- Left the `Resize block` / `Size` handle gated on active layout dims, so it only appears for positioned blocks.
- Added App regression coverage for:
  - no `Position block` button after enabling positioning;
  - no resize handle before positioning is enabled;
  - moving a positioned root block from the normal `Move block` handle.

## Issues / Workarounds

- The example tests load `@umkehr/block-editor` from the package `dist` output, so I rebuilt `packages/block-editor` before running the example tests.
- jsdom does not preserve the CSS `clamp(...)` values from `positionedBlockStyle` in `element.style.left/top`; the drag regression asserts persisted `Block left` / `Block top` option values instead.

## Verification

- `pnpm --filter @umkehr/block-editor build`
- `pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx -t "positioned root|eligible root"`
- `pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx`
