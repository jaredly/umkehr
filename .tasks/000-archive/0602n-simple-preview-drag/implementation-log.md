Implementation log

- Identified the live positioned-block drag path in `packages/block-editor/src/BlockRichTextEditor.tsx`.
- Fixed the in-drag transform so it uses logical slide coordinates and applies to the positioned wrapper. The containing slide layer already applies the scale transform, so multiplying by `geometry.scale` made overview-mode previews move by the wrong visible distance.
- Added a regression test in `examples/block-rich-text/src/App.test.tsx` that drags a positioned callout slide child while the overview slide is scaled, asserting the transform is applied to `.slidePositionedBlock` instead of `.blockRow`.
- Follow-up issue fixed: applying the live transform to `.blockRow` left grouped block styling, such as callout background and border on `.calloutGroup`, visually behind during drag. The preview now targets the nearest `.slidePositionedBlock` or `.positionedBlock`.
- Issue encountered: my first viewport stub used `960x540`, which produces `0.6` scale for the fixture deck. Adjusted the test stub to `800x450` so it exercises a clear `0.5` scale case.
- Issue encountered: the example imports `@umkehr/block-editor` from local `dist`, so the focused test initially exercised stale generated output. Ran `pnpm --filter @umkehr/block-editor build` to refresh ignored local build artifacts for verification.
- Issue encountered: the existing positioned callout fixture content lives in `simple-everything-slide-deck`, not `slide-deck`; updated the regression to load the fixture that contains the pre-positioned callout.
- Verified with `pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx -t "previews positioned slide child drags"` and `pnpm --filter @umkehr/block-editor test`.
- No workaround used.
