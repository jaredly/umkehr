# Research: Independent Jigsaw Board Creator

## Goal

Make `JigsawBoardCreator` useful outside the full React CRDT document app.

Requested outcomes:

- the SVG preview has a `download` button
- `examples/react-crdt` has a `jigsaw-board-creator.html` entry point
- the standalone entry builds through its own Vite config into its own dist directory

## Relevant Files

- `examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
- `examples/react-crdt/src/apps/jigsaw/model.ts`
- `examples/react-crdt/src/style.css`
- `examples/react-crdt/index.html`
- `examples/react-crdt/jigsaw-strangers.html`
- `examples/react-crdt/wordsearch-peerjs.html`
- `examples/react-crdt/vite.config.ts`
- `examples/react-crdt/vite.jigsaw-strangers.config.ts`
- `examples/react-crdt/vite.wordsearch-peerjs.config.ts`
- `examples/react-crdt/package.json`
- `src/jigsaw/index.ts`
- `src/jigsaw/svg.ts`
- `src/jigsaw/types.ts`

## Current State

`JigsawBoardCreator` is already mostly isolated as a React component. It accepts:

- `value: JigsawBoardOptions`
- `onChange(value)`
- optional `imageControl`
- optional `disabled`

It is used in two places:

- `JigsawApp.tsx`, inside the document initializer
- `JigsawStrangersCreate.tsx`, inside a game-creation form

The component generates its preview in a `useMemo` by calling `generateJigsawBoard(value)` and `jigsawBoardToSvg(...)`, then renders the SVG with `dangerouslySetInnerHTML`.

The SVG serialization helper is already reusable:

```ts
jigsawBoardToSvg(board, {
    stroke,
    strokeWidth,
    showBounds,
    title,
});
```

The preview currently shows only the SVG and piece count. There is no export/download UI.

## Important Coupling

`JigsawBoardCreator.tsx` currently imports defaults, generation, and types from `./model`.

That works inside the app, but `model.ts` also creates React CRDT/history contexts by importing `umkehr/react` and `umkehr/react-crdt`. A standalone board-creator page should not need those CRDT app dependencies just to render a form and SVG preview.

There are two reasonable ways to thin this:

1. Smallest change: import board defaults, generator wrapper, and types from `./artifacts` instead of `./model`. This avoids the CRDT context layer, but still pulls in artifact-store helpers that the standalone page does not need.
2. Cleaner change: move default option helpers into a small non-CRDT module, such as `examples/react-crdt/src/apps/jigsaw/boardOptions.ts`, or into `src/jigsaw` if they should become part of the public jigsaw API. Then `JigsawBoardCreator`, `JigsawApp`, and `JigsawStrangersCreate` can share defaults without importing app runtime state.

The cleaner option is better if "independently usable" means the component should be reusable as a tool surface, not merely reachable through another HTML file.

## Download Button

The preview already has the exact SVG string needed for download. The implementation can reuse the memoized `preview.svg` and follow existing download patterns in the repo:

- create a `Blob` with type `image/svg+xml;charset=utf-8`
- create an object URL
- create a temporary `<a>`
- set `href` and `download`
- click it
- remove the link and revoke the URL

Existing examples:

- `examples/react-crdt/src/apps/jigsaw/JigsawBoard.tsx` downloads JSON state snapshots this way.
- `examples/react-crdt/src/lib/documentArchive/index.tsx` downloads document archives this way.

The button should be `type="button"` because `JigsawBoardCreator` is embedded inside forms in both the normal jigsaw create flow and Jigsaw Strangers.

Suggested behavior:

- show the button only when `preview` exists
- keep it available even when the creator controls are disabled, unless disabled is meant to block all actions during async work
- use a deterministic filename such as `jigsaw-board-${pieceCount}-pieces.svg`, optionally including board type/surface
- place it next to the piece-count metadata in `.documentJigsawPreviewMeta` or a new preview footer class

## Standalone Entry

The repo already has standalone Vite entry precedents:

- `wordsearch-peerjs.html` plus `vite.wordsearch-peerjs.config.ts`, outputting `dist-wordsearch-peerjs`
- `jigsaw-strangers.html` plus `vite.jigsaw-strangers.config.ts`, outputting `dist-jigsaw-strangers`

The board creator can follow the same pattern:

- add `examples/react-crdt/jigsaw-board-creator.html`
- add `examples/react-crdt/src/jigsaw-board-creator-main.tsx`
- add `examples/react-crdt/vite.jigsaw-board-creator.config.ts`
- add package scripts:
  - `dev:jigsaw-board-creator`
  - `build:jigsaw-board-creator`

Likely config shape:

```ts
import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';
import UnpluginTypia from '@typia/unplugin/vite';

export default defineConfig({
    plugins: [UnpluginTypia()],
    resolve: {
        dedupe: ['react', 'react-dom'],
    },
    build: {
        outDir: 'dist-jigsaw-board-creator',
        rollupOptions: {
            input: fileURLToPath(new URL('./jigsaw-board-creator.html', import.meta.url)),
        },
    },
});
```

The standalone main can be very small:

- import `createRoot`
- import `useState`
- import `JigsawBoardCreator`
- import the shared CSS
- initialize state from `defaultVoronoiJigsawBoardOptions()`
- render a lightweight tool shell around the creator

If the goal is "the creator itself, no app shell", the shell should stay minimal and avoid CRDT document initialization, app registry, PeerJS, local-first sync, server sync, and artifact persistence.

## Styling

The creator already relies on shared styles in `examples/react-crdt/src/style.css`:

- `.documentJigsawCreate`
- `.documentJigsawControls`
- `.documentJigsawPreview`
- `.documentJigsawPreviewMeta`
- `.documentCreateField`
- `.documentCreateSlider`

The standalone page should import `./style.css` and add only a small wrapper if needed. The preview download button may need one new class for a compact footer layout.

Because `JigsawBoardCreator` is also used in `JigsawStrangersCreate`, any CSS change should preserve the current embedded form layout.

## Testing And Verification

Focused checks:

- render `JigsawBoardCreator` and assert the preview contains an SVG, piece count, and a `Download` button
- clicking `Download` uses an SVG blob and an `.svg` filename
- existing `JigsawStrangersCreate` tests still pass, since this component is used there inside a form
- build the standalone page:

```sh
cd examples/react-crdt
pnpm build:jigsaw-board-creator
```

Useful broader checks:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx
cd examples/react-crdt && pnpm build:jigsaw-board-creator
```

For manual verification:

```sh
cd examples/react-crdt
pnpm dev:jigsaw-board-creator
```

Then open `/jigsaw-board-creator.html`, adjust board settings, confirm the preview updates, and download/open the SVG.

## Open Questions

1. Does "independently usable" mean only a standalone HTML page inside `examples/react-crdt`, or should `JigsawBoardCreator` stop importing all app/artifact runtime code and become a cleaner reusable component boundary?
    - standalone page is fine
2. Should the standalone page include image upload or image dimension controls? Without `imageControl`, the creator uses the default stock image size, so the standalone SVG tool cannot directly change aspect ratio from an image.
    - no image upload
    - let's make it so you can control the dimensions directly if you choose the 'stock colors' option
3. Should default board option helpers move into `src/jigsaw` as part of the public `umkehr/jigsaw` API, or stay example-local?
    - stay example-local
4. What should the downloaded SVG filename include: just piece count, or also type/surface/seed?
    - just piece count
5. Should downloading remain enabled while form controls are disabled during Jigsaw Strangers image processing/save states?
    - sure
