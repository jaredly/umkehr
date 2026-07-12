# Plan: Jigsaw Strangers UI Consolidation

## Decisions From Research

- Collapse setup/discovery to two main screens: `Home` and `Create game`.
- Remove `public-lobby`, `saved-games`, and `create-private` routes rather than keeping hidden compatibility screens.
- Home should group games by activity:
  - Active games: games in the public lobby, or otherwise known to have at least one active peer.
  - Inactive games: saved local games not known to have active peers.
- A public lobby game that is also saved locally should render once in the active section, with `Resume` as the primary action.
- A saved active game should use `Clear local data` instead of `Delete`, because it does not end the game for other players.
- Inactive saved games can keep `Delete`.
- Public games may allow stock-color images, but stock-color should not be the default.
- Toggling public -> private in the create screen should not change the selected image source.
- Invite/join/resume error paths should return to `home`.

## Phase 1: Route And Shared Client Cleanup

1. Update `examples/react-crdt/src/apps/jigsaw-strangers/types.ts`.
   - Remove route variants:
     - `create-private`
     - `public-lobby`
     - `saved-games`
   - Remove `recoverTo: 'saved-games'` from the error route type.
   - Keep route variants for transient states:
     - `home`
     - `create`
     - `resuming`
     - `joining`
     - `joining-public`
     - `playing`
     - `error`

2. Update `JigsawStrangersApp.tsx`.
   - Remove the startup effect that redirects from `home` to `saved-games`.
   - Remove imports and switch cases for `JigsawStrangersPublicLobby`, `JigsawStrangersSavedGames`, and `create-private`.
   - Keep route rendering for `home`, `create`, joining/resuming/playing/error states.

3. Move public lobby client test hook out of the deleted UI screen.
   - Create a small non-UI module, for example `publicLobbyClientForApp.ts`.
   - Move these exports there:
     - `setPublicLobbyClientForTests`
     - `publicLobbyClient`
   - Update imports in:
     - `JigsawStrangersPlaying.tsx`
     - `JigsawStrangersPublicJoining.tsx`
     - `JigsawStrangersApp.test.tsx`
     - `JigsawStrangersPlaying.test.tsx`

4. Delete or orphan-proof old screen files.
   - Prefer deleting `JigsawStrangersPublicLobby.tsx` and `JigsawStrangersSavedGames.tsx` after their useful row/load logic is moved into home or shared helpers.
   - If extracting shared row components is cleaner, create them before deleting the old screens.

## Phase 2: Consolidated Home Screen

1. Replace `JigsawStrangersHome` landing-only UI with data-backed home UI.
   - Load public games with `publicLobbyClient().listGames({kind: PUBLIC_JIGSAW_KIND})`.
   - Load local saves with `listSavedJigsawGames()`.
   - Keep public and saved loading/error states independent.
   - Keep a manual `Refresh` button for public games.
   - Keep `Create public` and `Create private` actions.

2. Build a merged home data model.
   - Index saved games by `gameId`.
   - Treat every public lobby row as active.
   - If a public game has a matching saved game, render one active row containing both public and saved data.
   - Render public-only rows as active rows.
   - Render saved games without a matching public row as inactive rows.

3. Define row actions.
   - Active public-only row:
     - Primary: `Join`
     - Route to `{kind: 'joining-public', gameId}`
   - Active saved row:
     - Primary: `Resume`
     - Load local session and route to `playing`
     - Secondary: `Clear local data`
     - Delete local save only; keep the public game visible if it remains in the lobby after refresh/state update.
   - Inactive saved row:
     - Primary: `Resume`
     - Secondary: `Delete`

4. Preserve public lobby privacy.
   - Active public rows must not show image title, thumbnail, image URL, catalog id, data URL, or attribution.
   - Reuse the existing public metadata facts:
     - game id
     - active peer count
     - slots
     - surface
     - tabs
     - time remaining

5. Information design and labels.
   - Home heading remains `Puzzles With Strangers`.
   - Suggested sections:
     - `Active games`
     - `Inactive saved games`
   - Empty states:
     - Active: `No active games are open.`
     - Inactive: `No inactive saved games yet.`
   - For active saved rows, include a compact fact such as `Saved locally`.
   - For public-only rows, include a compact fact such as `Public lobby`.

6. CSS adjustments.
   - Reuse existing list/row/facts/action classes where possible.
   - Widen the home panel if both sections feel cramped.
   - Keep mobile rows single-column and ensure buttons do not wrap awkwardly.
   - Add any new section/header classes in `jigsawStrangers.css`.

## Phase 3: Create Screen Toggle

1. Change `JigsawStrangersCreate` from fixed visibility to stateful visibility.
   - Accept the route's `visibility` as an initial value.
   - Store current visibility with `useState<JigsawGameVisibility>`.
   - Keep existing home actions routing to:
     - `{kind: 'create', visibility: 'private'}`
     - `{kind: 'create', visibility: 'public'}`

2. Add a public/private toggle control.
   - Use an explicit segmented control or equivalent accessible radio-style control.
   - Update title, status text, and submit text based on current visibility.

3. Support public stock-color games.
   - For public mode, allow these image source options:
     - `Stock colors`
     - `Preset image`
     - `Random preset`
   - Keep public default as `random-catalog`.
   - Continue hiding `Upload` in public mode.

4. Implement private -> public guard for uploaded custom images.
   - If current private source is upload and an image file/artifact is selected or processing, open a confirmation dialog.
   - Dialog should explain that custom uploaded images are only supported for private games and switching to public will discard the uploaded image for this setup.
   - Confirm:
     - switch to public
     - if current source is upload, switch image source to `random-catalog`
     - clear `imageFile`, `image`, `imageStatus`, `imageError`
     - clear upload-derived `settings.imageName`
     - reset upload-derived `settings.imageSize` to a safe default for the current board type
   - Cancel:
     - remain private
     - preserve upload state

5. Implement public -> private behavior.
   - Switch immediately.
   - Do not change the current image source.
   - If source is `random-catalog`, `catalog`, or `stock`, keep it.
   - User can choose `Upload` manually after switching private.

6. Keep creation behavior intact.
   - Public games still attach public lobby metadata.
   - Private games still allow upload, stock, preset, and random preset.
   - Public save source remains `created-public`.
   - Private save source remains current private behavior.

## Phase 4: Navigation And Error State Cleanup

1. Update `JigsawStrangersPublicJoining`.
   - Cancel should route to `{kind: 'home'}`.

2. Update `JigsawStrangersJoining`.
   - Error actions should route to home only.
   - Remove `Saved games` button.

3. Update `JigsawStrangersResuming`.
   - Missing or failed saved-game load should offer `Home`.
   - Remove the `Saved games` action.

4. Update `JigsawStrangersError`.
   - Remove saved-games recovery logic.
   - `Continue` should route home.

5. Update any tests or helpers that referenced removed routes.
   - No code should still call `setRoute({kind: 'public-lobby'})`.
   - No code should still call `setRoute({kind: 'saved-games'})`.
   - No code should still call `setRoute({kind: 'create-private'})`.

## Phase 5: Component Tests

1. Update `JigsawStrangersApp.test.tsx` around home behavior.
   - Home renders active and inactive sections.
   - No startup redirect to saved games occurs.
   - Empty public and saved states render on home.
   - Public lobby errors do not hide local saved games.
   - Saved-game errors do not hide public games.

2. Add active/inactive merge coverage.
   - Public-only game appears once in active games with `Join`.
   - Saved-only game appears in inactive saved games with `Resume` and `Delete`.
   - Public + saved duplicate appears once in active games with `Resume` and `Clear local data`.
   - Clearing local data from an active duplicate leaves the public game row available as public-only, or reloads to that state.

3. Preserve privacy coverage.
   - Active public rows must not expose catalog title, image URL, data URL, thumbnail, or attribution.
   - Duplicate public+saved active row should still avoid public image metadata unless it is intentionally showing local saved details. Prefer not showing image details in the active section.

4. Update create tests.
   - `Create private` opens create screen in private mode.
   - `Create public` opens create screen in public mode.
   - Public image source options include stock, preset, and random preset, but not upload.
   - Public default remains random preset.
   - Public -> private does not change selected source.
   - Private upload -> public opens confirmation dialog.
   - Confirming clears upload state and switches to public-safe source.
   - Canceling preserves private upload state.

5. Update route cleanup tests.
   - Error and join failure states route back to home.
   - Remove assertions for `Saved Games` and `Public Lobby` screens as standalone screens.

## Phase 6: Playwright And Smoke Test Updates

1. Update `examples/react-crdt/tests/helpers/jigsawStrangers.ts`.
   - `createPublicJigsawGame()` can continue clicking `Create public game`.
   - `joinFirstPublicJigsawGame()` should read active public rows directly from home instead of clicking `Public lobby`.
   - Keep `publicJigsawGameHeading()` scoped to `aria-label="Active public games"` if home preserves that list label.

2. Update peerjs tests.
   - Replace direct `Public lobby` navigation with home active-list assertions.
   - Replace direct `Saved games` navigation with home inactive/active saved-list assertions.
   - Keep public create/list/join/resume coverage intact.

3. Update static build smoke.
   - The initial page still shows `Puzzles With Strangers`.
   - Public creation still works from the home screen.

## Phase 7: Validation

Run focused component tests:

```sh
cd examples/react-crdt
npm exec vitest -- src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx
```

Run the focused build:

```sh
cd examples/react-crdt
npm run build:jigsaw-strangers
```

Run public flow E2E tests:

```sh
cd examples/react-crdt
npm run test:e2e:peerjs -- tests/peerjs/jigsaw-strangers-invite.spec.ts tests/peerjs/jigsaw-strangers-public-smoke.spec.ts
```

If time permits, run the static packaged app smoke:

```sh
cd examples/react-crdt
npm run test:e2e:jigsaw-strangers-static
```

## Acceptance Criteria

- The setup/discovery UI has only Home and Create game screens.
- Home displays active games and inactive saved games.
- Public lobby games and saved games with the same `gameId` render once.
- Active saved games use `Resume` and `Clear local data`.
- Inactive saved games use `Resume` and `Delete`.
- Public-only active games use `Join`.
- Public games still do not expose image metadata before joining.
- Create game has a public/private toggle.
- Public create supports stock colors, preset image, and random preset; random preset remains the default.
- Upload remains private-only.
- Switching from private upload to public requires confirmation and clears upload-derived state on confirm.
- Switching from public to private preserves the selected image source.
- Removed routes cannot be reached from normal navigation.
- Invite/join/resume error paths return to home.
