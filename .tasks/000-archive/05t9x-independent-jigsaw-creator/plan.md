# Plan: Independent Jigsaw Board Creator

## Decisions

- A standalone page inside `examples/react-crdt` is enough for this task.
- Do not move default board-option helpers into `src/jigsaw`; keep them example-local.
- Do not add image upload to the standalone creator page.
- The standalone page should let users edit image dimensions when using stock colors.
- The SVG download filename should include only the piece count.
- The preview download button should remain enabled even when form controls are disabled by embedding flows.

## Non-Goals

- Do not extract `JigsawBoardCreator` into a package-public reusable component.
- Do not add artifact persistence, CRDT document creation, PeerJS, local-first, server sync, or app-registry behavior to the standalone page.
- Do not change image-upload behavior in the existing jigsaw document-create flow unless required by shared component changes.
- Do not change generated board geometry or the `src/jigsaw` public API.

## Phase 1: Add Preview SVG Download

Update `examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.tsx`.

Concrete work:

- Keep the existing preview `useMemo` as the source of truth for the downloadable SVG.
- Add a `Download` button in the preview footer/metadata area.
- Render the button only when `preview` exists.
- Use `type="button"` so it does not submit the surrounding create forms.
- Do not tie the download button to the `disabled` prop; disabled should continue to apply to settings controls.
- Implement browser download using:
  - `new Blob([preview.svg], {type: 'image/svg+xml;charset=utf-8'})`
  - `URL.createObjectURL(...)`
  - a temporary anchor with `download`
  - cleanup with `URL.revokeObjectURL(...)`
- Name files as `jigsaw-board-${pieceCount}-pieces.svg`.
- Add a small helper for filename/download behavior if that keeps the component readable.

Expected result:

- Existing embedded creator flows show a working SVG download button.
- The button does not interfere with form submission in `JigsawApp` or `JigsawStrangersCreate`.

## Phase 2: Standalone Creator App

Add a minimal standalone React entry that renders only the board creator tool.

Concrete work:

- Add `examples/react-crdt/jigsaw-board-creator.html`.
- Add `examples/react-crdt/src/jigsaw-board-creator-main.tsx`.
- Import:
  - `createRoot`
  - `useState`
  - `JigsawBoardCreator`
  - `defaultVoronoiJigsawBoardOptions`
  - shared `./style.css`
- Initialize state with `defaultVoronoiJigsawBoardOptions()`.
- Render a simple page/tool wrapper with the creator as the primary interface.
- Use the creator's `imageControl` slot for standalone stock image controls:
  - image source set to `Stock colors`
  - numeric width input
  - numeric height input
- Clamp or validate dimensions before writing them into `value.imageSize`; use positive finite integers.
- When dimensions change, update `value.imageSize` while preserving the rest of the current board options.
- Keep this wrapper free of document-init, app-registry, artifact persistence, and sync code.

Expected result:

- Opening `/jigsaw-board-creator.html` shows a usable board generator with stock-color dimensions and the existing board controls.
- The same generated preview can be downloaded as SVG.

## Phase 3: Vite Config And Scripts

Follow existing standalone entry patterns in `examples/react-crdt`.

Concrete work:

- Add `examples/react-crdt/vite.jigsaw-board-creator.config.ts`.
- Use the existing config pattern:
  - `UnpluginTypia()`
  - `resolve.dedupe = ['react', 'react-dom']`
  - `build.outDir = 'dist-jigsaw-board-creator'`
  - Rollup input pointing at `./jigsaw-board-creator.html`
- Update `examples/react-crdt/package.json` scripts:
  - `dev:jigsaw-board-creator`: `vite --config vite.jigsaw-board-creator.config.ts`
  - `build:jigsaw-board-creator`: `tsc -p tsconfig.json --noEmit && vite build --configLoader runner --config vite.jigsaw-board-creator.config.ts`
- Optionally update `examples/react-crdt/README.md` with a short standalone creator build note, matching the Wordsearch section style.

Expected result:

- The standalone creator can run through Vite dev server.
- The standalone creator builds into `examples/react-crdt/dist-jigsaw-board-creator`.

## Phase 4: Styling

Keep changes localized and compatible with existing embedded usage.

Concrete work:

- Reuse existing `.documentJigsaw*` and `.documentCreateField*` styles where possible.
- Add a compact preview footer class if needed for piece count plus `Download`.
- Add standalone wrapper styles only if the page looks unfinished with the shared styles alone.
- Ensure the creator remains responsive with the existing mobile grid behavior.
- Check that button text and metadata do not overlap in the preview panel.

Expected result:

- The preview footer is clean in both modal/form contexts and the standalone page.
- No visual regression in Jigsaw Strangers create form layout.

## Phase 5: Tests

Add focused coverage for the component behavior and preserve existing consumer behavior.

Concrete work:

- Add or extend a React component test for `JigsawBoardCreator`.
- Assert that a valid preview renders:
  - an SVG
  - piece-count metadata
  - a `Download` button
- Test the download path by stubbing:
  - `URL.createObjectURL`
  - `URL.revokeObjectURL`
  - anchor `click`
- Verify the blob type is SVG and the filename matches `jigsaw-board-${pieceCount}-pieces.svg`.
- Ensure the button remains enabled when `disabled={true}`.
- Run existing Jigsaw Strangers create-flow tests because they embed `JigsawBoardCreator`.

Expected result:

- Preview download behavior has direct regression coverage.
- Existing create forms still work.

## Phase 6: Verification

Run focused checks first, then the standalone build.

Commands:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx
cd examples/react-crdt
pnpm build:jigsaw-board-creator
```

Manual verification:

```sh
cd examples/react-crdt
pnpm dev:jigsaw-board-creator
```

Then open `/jigsaw-board-creator.html` and verify:

- default board preview renders
- board settings update the preview
- stock width/height controls update the preview aspect ratio
- download writes an SVG with a piece-count-only filename
- the downloaded SVG opens independently
