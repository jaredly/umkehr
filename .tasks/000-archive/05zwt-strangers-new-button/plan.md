# Plan: Strangers New Game Button

## Decisions

- Replace the two home buttons with one `Create new game` button.
- The new primary flow is a simplified modal on the home screen.
- Keep the existing full-screen `JigsawStrangersCreate` route as the advanced board-creation flow.
- Add an `Advanced board creation` action in the simplified modal that routes to the existing advanced create screen.
- Preset image `Random` is resolved at submit time. The simplified modal does not show image dimensions, board preview, or piece count.
- Both `square` and `irregular` tile shapes keep tabs enabled.
- Puzzle size is not a blind `shapesAcross` preset. At submit time, choose the board settings that get closest to the target piece count using the actual selected image dimensions.

## Non-Goals

- Do not remove the advanced board creator.
- Do not add preview SVG, raw board controls, seed controls, surface controls, or piece-count readouts to the simplified modal.
- Do not change public lobby persistence or join/resume behavior beyond creation entry points.
- Do not change core jigsaw geometry generation.

## Phase 1: Extract Simplified Creation Helpers

Add small helpers, likely near `JigsawStrangersCreate.tsx` or in a new local module such as `jigsawStrangersCreateSettings.ts`.

Concrete work:

- Define simplified form types:
  - `JigsawStrangersImageSource = 'preset' | 'stock' | 'custom'`
  - `JigsawStrangersPuzzleSize = 'small' | 'medium' | 'large' | 'huge'`
  - `JigsawStrangersTileShape = 'square' | 'irregular'`
- Define target piece counts:
  - `small: 30`
  - `medium: 80`
  - `large: 200`
  - `huge: 500`
- Add `closestJigsawBoardOptionsForTarget(options, targetPieceCount)`:
  - scan candidate `shapesAcross` values from `sqrt(targetPieceCount) * 0.7` to `sqrt(targetPieceCount) * 1.5`, clamped to the supported core range, preferably in `0.25` steps
  - use `generateJigsawBoard({...options, shapesAcross})` for each candidate
  - choose the candidate with smallest absolute distance to the target count
  - tie-break toward the lower piece count, then lower `shapesAcross`, to avoid unexpectedly heavier boards
- Add `simplifiedBaseBoardOptions({imageSize, size, tileShape})`:
  - start from `defaultVoronoiJigsawBoardOptions(imageSize)`
  - force `type: 'voronoi'`
  - force `surface: 'plane'`
  - force `mobiusOrientation: null`
  - force `fundamentalShape: 'square'`
  - force `dropAreaRatio: 0`
  - force `tabs: true`
  - set `jitterRatio` to `0` for `square`, `0.5` for `irregular`
  - pick `shapesAcross` through the closest-piece-count helper
- Add image-size resolution helpers for submit:
  - stock: use the default stock image size
  - selected preset: use catalog image dimensions/aspect ratio from `PuzzleCatalogImage`
  - random preset: choose the random catalog image first, then use its dimensions
  - custom upload: decode the selected file dimensions before choosing board options

Expected result:

- The simplified modal can build final `JigsawBoardOptions` from the selected image and target size without hard-coded size presets.
- The helper is directly testable without rendering the modal.

## Phase 2: Build The Home-Screen Modal

Create a simplified creation component, likely `JigsawStrangersNewGameModal.tsx`.

Concrete work:

- Add `createOpen` state to `JigsawStrangersHome`.
- Replace the current two home buttons with one button:
  - label: `Create new game`
  - click: open the modal
- Render the modal from `JigsawStrangersHome` when open.
- Modal props:
  - `onClose()`
  - `setRoute(route: JigsawStrangersRoute): void`
- Use `role="dialog"`, `aria-modal="true"`, and a labelled heading such as `Create New Game`.
- Support close behavior:
  - close button
  - backdrop click
  - Escape key
- Add `Advanced board creation` button:
  - route to `{kind: 'create', visibility}`
  - use current simplified visibility, with private forced if custom image is selected
  - close/unmount the modal through route change
- Keep the existing `create` route and `JigsawStrangersCreate` component for advanced creation.

Expected result:

- Home has one creation entry point.
- Advanced users can still reach the full board creator from the modal.

## Phase 3: Implement Simplified Form Behavior

Inside the modal, implement the requested controls without embedding `JigsawBoardCreator`.

Concrete work:

- Image source radio-style group:
  - `Preset image`
  - `Swirling colors`
  - `Custom image`
- Preset image row:
  - visible when image source is `preset`
  - defaults to empty/random
  - allow opening the existing preset chooser
  - show a `Random preset` empty state instead of silently selecting the first preset
  - if a preset is selected, show its existing thumbnail/title treatment
- Custom image row:
  - visible when image source is `custom`
  - use an `input type="file" accept="image/*"`
  - enforce `maxJigsawUploadBytes`
  - show a thumbnail when a file is populated
  - show processing/validation errors using existing `errorMessage` patterns
- Visibility radio-style group:
  - `Public`
  - `Private`
  - when custom image is selected:
    - force private
    - disable the visibility choices
    - show an info icon with a tooltip explaining custom images are only available for private games
- Puzzle size radio-style group:
  - `Small`
  - `Medium`
  - `Large`
  - `Huge`
- Tile shape radio-style group:
  - `Square`
  - `Irregular`
  - include compact SVG tile icons for 0 jitter and 0.5 jitter
- Submit button:
  - use a neutral label like `Create game`
  - disable while saving or while a custom image is invalid

Expected result:

- The default modal path is simpler than advanced creation and exposes only the requested choices.

## Phase 4: Submit And Image Processing

Move the existing creation mechanics into the new simplified submit path.

Concrete work:

- On submit, resolve the image source first:
  - `stock`: no image artifact
  - `preset`: selected catalog image, or `randomPuzzleCatalogImage()` if none selected
  - `custom`: selected uploaded file
- Resolve actual image dimensions for the chosen source.
- Build board options with the helper from Phase 1.
- For catalog images:
  - call `boardOptionsForCatalogImage(selectedImage, boardOptions)` after the closest-piece-count settings are chosen
  - call `processPuzzleCatalogImage(selectedImage, finalBoardOptions)`
- For custom uploads:
  - call `processJigsawImageFile(imageFile, finalBoardOptions)`
  - build final game settings with the resulting image artifact
- For stock colors:
  - use final board options directly
- Create and save the session through existing code:
  - `createJigsawGameSession(gameSettings, {visibility, ...publicLobby})`
  - include `publicLobbyMetadataForJigsawSettings(gameSettings)` only for public games
  - `saveJigsawGameSession(session)`
  - route to `{kind: 'playing', session, source: isPublic ? 'created-public' : 'created'}`
- Reuse existing save/error status text behavior where possible.

Expected result:

- Public and private games created through the simplified modal use the same persistence/session path as advanced creation.
- Puzzle sizes are selected against the final image aspect ratio, not fixed defaults.

## Phase 5: Styling

Update `examples/react-crdt/src/apps/jigsaw-strangers/jigsawStrangers.css` and reuse shared preset modal CSS from `src/style.css` where appropriate.

Concrete work:

- Add modal-specific classes for:
  - overlay/dialog sizing if the preset modal classes are too broad
  - compact form rows
  - radio-style segmented groups
  - selected/disabled states
  - custom image thumbnail
  - visibility info icon and tooltip
  - tile-shape SVG icons
- Keep cards/borders restrained and consistent with existing Strangers UI.
- Ensure the modal fits mobile viewports and scrolls internally when needed.
- Ensure button text and labels do not overflow on narrow screens.

Expected result:

- The modal feels native to Puzzles With Strangers and remains usable on mobile.

## Phase 6: Component Tests

Update `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx` and add helper tests if the size algorithm is extracted.

Concrete work:

- Home render:
  - expect `Create new game`
  - assert old `Create private game` and `Create public game` buttons are gone
- Modal open/close:
  - opens from home
  - closes via Close/Escape/backdrop
- Advanced creation:
  - clicking `Advanced board creation` routes to the existing advanced create screen
- Simplified private stock creation:
  - choose `Swirling colors`
  - choose size/tile shape
  - submit
  - verify the game opens and is saved
- Simplified public preset creation:
  - leave preset empty/random
  - choose public
  - submit
  - verify public setup path and lobby metadata
- Custom image behavior:
  - selecting custom image forces private
  - visibility controls are disabled
  - info tooltip/icon is present
  - thumbnail appears after file selection
  - oversized image shows validation error
- Size helper coverage:
  - for default 720x540 stock image, targets choose counts close to 30/80/200/500
  - for at least one non-4:3 image, the chosen settings change based on aspect ratio
- Tile shape coverage:
  - square creates `jitterRatio: 0`
  - irregular creates `jitterRatio: 0.5`
  - both keep `tabs: true`

Expected result:

- The new modal behavior is covered directly, and advanced creation remains reachable.

## Phase 7: Playwright And Smoke Updates

Update browser helpers and any e2e tests that create public games.

Concrete work:

- Update `examples/react-crdt/tests/helpers/jigsawStrangers.ts`.
  - `createPublicJigsawGame()` should click `Create new game`.
  - Select `Preset image`.
  - Choose public visibility.
  - Pick a size label instead of setting raw `Shapes across`.
  - Use the preset chooser only when a specific preset is requested; otherwise allow random.
- Update any direct test references to old home buttons.
- Keep public join/resume tests otherwise unchanged.

Expected result:

- Existing public/private PeerJS flows keep using the new creation entry point.

## Phase 8: Verification

Run focused tests first:

```sh
npm exec vitest -- run examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx
```

Then run focused e2e/static coverage if the component tests pass:

```sh
cd examples/react-crdt
pnpm test:e2e:jigsaw-strangers-static
pnpm test:e2e:peerjs
```

Manual verification:

- Home shows only `Create new game`.
- Simplified modal opens and closes cleanly.
- Random preset public game can be created.
- Swirling-colors public game can be created.
- Custom image private game can be created and shows a thumbnail.
- Custom image disables visibility with an info tooltip.
- `Advanced board creation` opens the existing full creator.
