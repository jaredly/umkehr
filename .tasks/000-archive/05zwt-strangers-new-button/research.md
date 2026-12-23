# Research: Strangers New Game Button

## Request Summary

In `examples/react-crdt`, the Puzzles With Strangers home screen currently has separate `Create private game` and `Create public game` buttons that both enter the same creation flow with different initial visibility. Replace them with one `Create new game` button and present a simplified new-game modal.

Requested modal controls:

- Image source: `preset image | swirling colors | custom image`
- Preset image selection: a chooser that defaults to empty/random
- Custom image selection: file input plus thumbnail after an image is populated
- Visibility: `public | private`; custom images force private and disable visibility, with an info tooltip
- Puzzle size: `small | medium | large | huge`, approximately 30/80/200/500 pieces
- Tile shape: `square | irregular`, with small SVG representations for 0 jitter vs 0.5 jitter

## Current Flow

- Home buttons live in `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersHome.tsx:218`.
  - `Create private game` routes to `{kind: 'create', visibility: 'private'}`.
  - `Create public game` routes to `{kind: 'create', visibility: 'public'}`.
- The `create` route is part of `JigsawStrangersRoute` in `types.ts:52` and is rendered by `JigsawStrangersRouteView` in `JigsawStrangersApp.tsx:30`.
- `JigsawStrangersCreate.tsx` is a full-screen create panel, not a modal. It already owns most creation mechanics:
  - image upload processing and validation: `JigsawStrangersCreate.tsx:80`
  - image mode switching: `JigsawStrangersCreate.tsx:155`
  - public/private visibility switching: `JigsawStrangersCreate.tsx:207`
  - game/session creation and persistence: `JigsawStrangersCreate.tsx:244`
  - existing public-upload guard/confirmation: `JigsawStrangersCreate.tsx:207` and `JigsawStrangersCreate.tsx:221`
- The create UI currently embeds the full `JigsawBoardCreator` at `JigsawStrangersCreate.tsx:321`, which exposes board type, surface, raw shapes-across, jitter, drop-small-pieces, tabs, seed, margin, and preview/download. The requested form is intentionally much smaller.

## Existing Building Blocks

- Image source equivalents already exist:
  - requested `swirling colors` maps to current stock hue board, represented by no image artifact and `stock:hue`.
  - requested `preset image` maps to current catalog image flow using `processPuzzleCatalogImage`.
  - requested `custom image` maps to current upload flow using `processJigsawImageFile`.
- `JigsawPresetImagePicker` already provides catalog browsing in a modal-like chooser and thumbnail button (`JigsawPresetImagePicker.tsx:8`). It currently always resolves an empty/unknown value to the first preset (`JigsawPresetImagePicker.tsx:22`), so random-as-empty needs a small wrapper/state change.
- Existing preset modal CSS is reusable: `.jigsawPresetModalOverlay` and `.jigsawPresetModal` in `src/style.css:1380`.
- Strangers-specific button-group styling exists for visibility toggles in `jigsawStrangers.css:102`; the new radio groups can reuse or generalize this pattern.
- `createJigsawGameSession` already accepts both private and public visibility and metadata (`privateGame.ts:25`). Public lobby metadata derives from final generated settings (`privateGame.ts:102`).
- Catalog and upload image processing already select larger image targets based on generated piece count:
  - 120+ pieces use medium target, 400+ pieces use large target (`artifacts.ts:273`).
  - This matters for `large` and `huge`.

## Recommended Implementation Shape

Prefer making the creation experience a true home-screen modal instead of preserving the current full-screen create route:

- Replace the two buttons in `JigsawStrangersHome` with one `Create new game` button.
- Add local modal state in `JigsawStrangersHome`, e.g. `const [createOpen, setCreateOpen] = useState(false)`.
- Extract or replace `JigsawStrangersCreate` with a modal-oriented component that accepts:
  - `onClose()`
  - `setRoute(route)` for entering the playing route after save
- Consider removing the `create` route from `JigsawStrangersRoute` if nothing else needs deep-linkable creation. If keeping it, change it to `{kind: 'create'}` without initial visibility and render the same modal UI as a fallback screen.

Inside the simplified modal:

- Use a small local settings model:
  - `imageSource: 'preset' | 'stock' | 'custom'`
  - `catalogImageId: string` where `''` means random
  - `visibility: 'public' | 'private'`
  - `size: 'small' | 'medium' | 'large' | 'huge'`
  - `tileShape: 'square' | 'irregular'`
  - existing upload state: `imageFile`, `image`, `imageStatus`, `imageError`
- Derive `JigsawBoardOptions` from the simplified state immediately before processing/creating, or with `useMemo`.
- Keep the existing async image handling and validation logic from `JigsawStrangersCreate`; do not reimplement image decoding.
- When `imageSource === 'custom'`, force `visibility = 'private'` and disable both visibility radio buttons. The previous confirm-before-public-switch behavior can go away because public is no longer selectable in that state.
- For custom thumbnails, use the processed artifact `image.dataUrl` after `imageStatus === 'ready'`; this avoids an additional object URL lifecycle. If a thumbnail is desired while processing, use `URL.createObjectURL(file)` with cleanup.
- For preset random, represent the empty chooser as `catalogImageId === ''`. At submit, call `randomPuzzleCatalogImage()` if still empty. If there is a preview or selected-image card, show an explicit "Random preset" state instead of silently selecting the first catalog item.

## Board Option Mapping

Use Voronoi plane boards for all simplified options unless product wants to keep the old advanced controls somewhere.

Base:

- `defaultVoronoiJigsawBoardOptions()`
- `type: 'voronoi'`
- `surface: 'plane'`
- `mobiusOrientation: null`
- `fundamentalShape: 'square'`
- `dropAreaRatio: 0`
- `tabs: true`
- `suppressTabsBelowEdgeLengthRatio: 0.3`
- `margin: {width: 0, color: '#000000'}`
- random seed on each modal open or each submit

Puzzle size mapping for the default 720x540 board:

| Size | `shapesAcross` | Expected pieces |
| --- | ---: | ---: |
| small | 6 | 30 |
| medium | 10 | 80 |
| large | 16 | 192 |
| huge | 26 | 520 |

Reasoning: square Voronoi cells use `edgeLength = imageWidth / shapesAcross` and rows from `ceil(imageHeight / edgeLength)` (`packages/jigsaw/src/generate.ts:397` and `packages/jigsaw/src/generate.ts:433`). With the default 4:3 image size, exact 200/500 are not available with integer `shapesAcross`; 192 and 520 are the closest simple options.

Tile shape mapping:

- `square`: `jitterRatio: 0`
- `irregular`: `jitterRatio: 0.5`

Keep `fundamentalShape: 'square'` for both. This makes "square" mean a rectangular grid of pieces and "irregular" mean Voronoi-jittered pieces, matching the task's 0 vs 0.5 jitter wording.

## Test Impact

Update `JigsawStrangersApp.test.tsx`:

- Home render test currently expects both old buttons (`JigsawStrangersApp.test.tsx:77`); change to only `Create new game`.
- Private creation tests currently click `Create private game` and then use full controls such as `Surface` and `Jitter` (`JigsawStrangersApp.test.tsx:104`). Rewrite around the modal controls.
- Public creation tests currently click `Create public game`, select `Image source`, and rely on random-catalog behavior (`JigsawStrangersApp.test.tsx:600`). Rewrite around `Create new game`, `preset image`, empty/random preset, and `public` visibility.
- Add focused coverage for:
  - custom image forces private and disables visibility
  - custom image thumbnail appears after processing
  - preset chooser can remain empty/random and can select a catalog item
  - size buttons produce expected piece counts/public lobby metadata
  - tile shape buttons set `jitterRatio` to 0 or 0.5

Update Playwright helpers:

- `examples/react-crdt/tests/helpers/jigsawStrangers.ts:59` currently clicks `Create public game`, adjusts raw `Shapes across`, selects `Image source`, and picks a preset. The helper should use the new modal controls and size labels.
- Existing e2e tests that create public games through the helper should keep working after the helper change.

## Open Questions

- Should the old full-screen create route be removed, or should `{kind: 'create'}` remain as a fallback/deep-linkable route that renders the new modal UI?
    - the modal should have a button that's like "advanced board creation" taking you to the other route
- For `preset image`, should empty/random choose the random image at submit time, or should the modal choose and remember a hidden random image when it opens so image dimensions and resulting piece count are stable while editing?
    - at submit time is fine. we don't show dimensions or piece count for this simplified modal
- Should the modal include any board preview/piece-count readout, or only the controls listed in the task?
    - no preview or piece count
- Should `square` still have jigsaw tabs enabled? The current default is `tabs: true`; the task only specifies jitter, not tabs.
    - yes both should have tabs
- Should `large` prefer 192 pieces or 221 pieces, and should `huge` prefer 475 pieces or 520 pieces? Recommended mappings above choose 192 and 520 as the nearest simple 4:3 settings.
    - don't use blind presets. at submit time, choose the settings that get closest to the desired piece count, based on the actual image dimensions.
