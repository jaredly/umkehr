# Research: Jigsaw Strangers UI Consolidation

## Goal

Simplify the jigsaw-with-strangers setup and discovery UI into two user-facing screens:

- Home: show active public games, show saved local games with `Resume`, de-duplicate public games that are also saved locally, and expose `Create public` / `Create private` actions.
- Create game: one creator form with a public/private toggle. If the user has uploaded a custom image and switches to public, show a confirmation dialog explaining that custom images are only supported for private games.

Transient states such as joining, resuming, playing, and errors still need route states. The "two screens" goal is about the setup/discovery UI, not removing the board or connection states.

## Relevant Files

- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersHome.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersCreate.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicLobby.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersSavedGames.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersResuming.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersError.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/types.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGamePersistence.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGame.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyTypes.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/jigsawStrangers.css`
- `examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.tsx`
- `examples/react-crdt/src/apps/jigsaw/JigsawPresetImagePicker.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx`
- `examples/react-crdt/tests/helpers/jigsawStrangers.ts`
- `examples/react-crdt/tests/peerjs/jigsaw-strangers-invite.spec.ts`
- `examples/react-crdt/tests/peerjs/jigsaw-strangers-public-smoke.spec.ts`
- `examples/react-crdt/tests/static/jigsaw-strangers-static.spec.ts`

## Current Code Shape

`JigsawStrangersRoute` currently includes these setup/discovery routes:

- `home`
- `create`
- `create-private`
- `public-lobby`
- `saved-games`

It also includes non-discovery states that should remain:

- `resuming`
- `joining`
- `joining-public`
- `playing`
- `error`

`JigsawStrangersApp` currently redirects from `home` to `saved-games` on first load if any saved games exist:

```ts
if (!cancelled && games.length > 0) setRoute({kind: 'saved-games'});
```

That conflicts with the new home screen. The consolidated home should load and render saved games directly instead of routing away.

`JigsawStrangersHome` is only a landing/action panel today. It does not load lobby or saved-game data.

`JigsawStrangersPublicLobby` already has most public-list behavior:

- calls `publicLobbyClient().listGames({kind: PUBLIC_JIGSAW_KIND})`
- renders loading, empty, error, and ready states
- renders active public games without image metadata
- joins by routing to `{kind: 'joining-public', gameId}`
- has a `Refresh` action

`JigsawStrangersSavedGames` already has most local-save behavior:

- calls `listSavedJigsawGames()`
- renders loading, empty, error, and ready states
- resumes by loading the session and routing to `playing`
- deletes saved games

`SavedJigsawGameSummary` and `PublicGameLobbyEntry` both expose `gameId`, so de-duplication can use `gameId` without extra persistence or server changes.

## Home Implementation Notes

The simplest path is to make `JigsawStrangersHome` own both data loads and either inline or reuse the row renderers from the current `PublicLobby` and `SavedGames` components.

Recommended home data state:

- one independent state for public lobby games
- one independent state for saved local games
- one `busyGameId` for saved resume/delete actions
- no automatic redirect from home to saved games

Keep the sections independently resilient. If the lobby is offline, saved games should still render. If IndexedDB fails, public games should still render.

De-duplication can be simple:

```ts
const savedByGameId = new Map(savedGames.map((game) => [game.gameId, game]));
const publicOnlyGames = publicGames.filter((game) => !savedByGameId.has(game.gameId));
```

Then render:

- public-only games in the public section with `Join`
- all saved games in the saved section with `Resume`

This means an active public game that is also saved appears only in saved games. That matches the task's "only render it once" requirement and preserves the local resume path.

If the design should show one mixed list instead of two sections, the same data model can feed a unified row type:

```ts
type HomeGameRow =
    | {kind: 'public'; publicGame: PublicGameLobbyEntry}
    | {kind: 'saved'; savedGame: SavedJigsawGameSummary; publicGame?: PublicGameLobbyEntry};
```

I would still keep public and saved sections unless product wants one chronological list. It is clearer because `Join` and `Resume` mean different things.

## Route Cleanup

After consolidation, these route states should likely go away or stop being reachable:

- `public-lobby`
- `saved-games`
- `create-private`

Secondary navigation needs updating:

- `JigsawStrangersPublicJoining` cancel currently routes back to `public-lobby`; it should route to `home`.
- `JigsawStrangersJoining` error actions include `Saved games`; that should become `Home` or a home-targeting action.
- `JigsawStrangersResuming` missing-save error offers `Saved games` and `Home`; with no saved-games screen, offer `Home`.
- `JigsawStrangersError` supports `recoverTo: 'saved-games'`; simplify to `home` unless a separate saved-games screen remains.

There is no URL-level route for `public-lobby` or `saved-games` today, so removing them is mostly internal test and component cleanup.

`publicLobbyClient()` and `setPublicLobbyClientForTests()` currently live in `JigsawStrangersPublicLobby.tsx` and are imported by `JigsawStrangersPlaying`, `JigsawStrangersPublicJoining`, and tests. If the public-lobby screen is deleted, move those exports to a small non-UI module such as `publicLobbyClientForApp.ts`.

## Create Screen Implementation Notes

`JigsawStrangersCreate` currently receives a fixed `visibility` prop. Public/private behavior is derived from that prop:

- `isPublic = visibility === 'public'`
- upload and stock options are hidden for public games
- public defaults to `imageMode === 'random-catalog'`
- private defaults to `imageMode === 'upload'`

For the new toggle, change the prop to an initial value and keep current visibility in component state:

```ts
const [visibility, setVisibility] = useState<JigsawGameVisibility>(initialVisibility);
```

The home actions can still route to the same create route with different initial visibility:

```ts
setRoute({kind: 'create', visibility: 'private'})
setRoute({kind: 'create', visibility: 'public'})
```

Recommended toggle behavior:

- Public -> private: switch immediately. Keep the current catalog/random setting unless product wants private to jump to upload.
- Private -> public with no uploaded custom image: switch immediately and force image mode to a public-safe value if needed.
- Private -> public with an uploaded custom image: open a confirmation dialog. On confirm, switch to public, clear upload-specific state, and use a public-safe image mode.
- Cancel leaves visibility and uploaded-image state unchanged.

Use the existing modal pattern from `JigsawPresetImagePicker`: overlay div, `role="dialog"`, `aria-modal="true"`, Escape to close, and explicit confirm/cancel buttons.

When confirming the switch to public, clear at least:

- `imageFile`
- `image`
- `imageStatus`
- `imageError`
- upload-derived `settings.imageName`

Also be careful about upload-derived `settings.imageSize`. Even though `initialJigsawArtifacts()` will eventually resolve board image size from a final `imageArtifact`, the create preview and lobby metadata can be computed before artifacts are fully resolved. Avoid letting a private upload's dimensions influence public preview/title/metadata after the user has discarded that upload.

## Information Design Notes

Current list rows are serviceable but the consolidated home needs clearer labels:

- Public row primary action: `Join`
- Saved row primary action: `Resume`
- Saved public game label: `Saved public game`
- Saved private game label: `Private game`
- Public section empty state: `No public games are open.`
- Saved section empty state: `No saved games yet.`

Avoid exposing public image identity in the home lobby section. Existing tests already assert no image title, URL, data URL, or attribution leaks through the public lobby.

The current `.jigsawStrangersSavedList`, `.jigsawStrangersSavedGame`, `.jigsawStrangersSavedFacts`, and `.jigsawStrangersSavedActions` CSS can be reused, but the home panel probably needs to be wider than the current 720px panel if it renders both sections at once. Keep mobile rows single-column.

## Testing Notes

Existing component tests in `JigsawStrangersApp.test.tsx` are tightly coupled to the old screen split. Expect to update or replace tests that click:

- `Public lobby`
- `Saved games`

Useful replacement coverage:

- Home loads with no saved games and no public games; shows both empty states and create buttons.
- Home lists public games without image metadata; `Join` routes to `Joining Public Game`.
- Home lists saved games on initial load instead of redirecting to `Saved Games`.
- Home de-duplicates a game that appears in both `listGames()` and `listSavedJigsawGames()`.
- Duplicate public+saved row uses the intended action, probably `Resume`.
- Saved game delete still works from home if delete is kept.
- Public lobby load error does not hide saved games.
- Saved-game load error does not hide public games.
- Create screen starts in private from `Create private game`.
- Create screen starts in public from `Create public game`.
- The create visibility toggle changes labels/options.
- Switching to public after selecting/uploading a custom image opens a confirmation dialog.
- Confirming the dialog clears upload controls and moves to public-safe image options.
- Canceling the dialog preserves the private upload state.

Playwright helpers also need updates:

- `createPublicJigsawGame()` can still click `Create public game`.
- `joinFirstPublicJigsawGame()` currently clicks `Public lobby`; update it to read public rows directly from home.
- `publicJigsawGameHeading()` currently scopes to `aria-label="Active public games"`; keep that label on the home public list if possible to minimize churn.

Likely focused validation commands:

```sh
cd examples/react-crdt
npm exec vitest -- src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx
npm run build:jigsaw-strangers
npm run test:e2e:peerjs -- tests/peerjs/jigsaw-strangers-invite.spec.ts tests/peerjs/jigsaw-strangers-public-smoke.spec.ts
```

The full public PeerJS tests start a local peer server and lobby and are slower, but they cover the browser-only public create/list/join/resume flow this task touches.

## Risks

- The automatic home-to-saved redirect must be removed, or saved-game users will never see the new combined home.
- If `public-lobby` and `saved-games` routes are only hidden but not removed, secondary buttons can keep resurrecting the old screens.
- A public game saved locally could accidentally render twice if de-duplication happens after rows are split by section.
- A duplicate public+saved game needs a clear action rule. Resuming local state and joining public lobby are not equivalent.
- Clearing uploaded images on private-to-public toggle must clear derived state, not just hide the file input.
- Public lobby privacy tests should remain in place; the combined home should not display catalog image title, source URL, thumbnail, data URL, or attribution for unjoined public games.
- Combining two async lists can make loading states noisy. Prefer section-level loading over blocking the whole home.

## Open Questions

1. For a public game that is also saved locally, should the single rendered row offer only `Resume`, only `Join`, or both?
   - Recommendation: show it in the saved section with `Resume` as the primary action. Optionally add a small `Live in public lobby` fact if useful.
   - Actually let's have the distinction be between 'active' games (that have at least 1 active peer, or are in the public lobby) and 'inactive' games (that don't have any active peers)

2. Should saved games still have a `Delete` action on the home screen?
   - Recommendation: keep `Delete` as a secondary action; otherwise there is no visible saved-game management path.
   - For 'active' games, the button should be called 'clear local data' to indicate that you're not going to end the game for others who are playing it.

3. Should the home public section auto-refresh, or keep the current manual `Refresh` button?
   - Recommendation: keep manual refresh for this task. Auto-refresh can be added later if the lobby feels stale.

4. Should public games allow `Stock colors`, or should public continue to require preset/random catalog images?
   - Current behavior: public only allows preset/random catalog images. The task only calls out custom image upload, so keep current behavior unless product wants stock-color public games.
    - Sure we can allow stock-color, but it shouldn't be the default

5. Should duplicate public+saved games be displayed in the public section or the saved section?
   - Recommendation: saved section. The user has local state, and `Resume` is less destructive than joining as a fresh public participant.
   - see question 1

6. Should the route union remove `public-lobby` and `saved-games`, or leave them as hidden compatibility states?
   - Recommendation: remove or stop using them internally. There are no deep links for those screens today, and keeping them makes it easier for old navigation to leak back in.
    - remove

7. What should invite/join error states link to now that there is no saved-games screen?
   - Recommendation: route to `home`, where both saved games and public games are visible.
    - home

8. When toggling public -> private, should the image source default back to `Upload`?
   - Recommendation: do not force it. Let the current catalog/random choice remain valid in private mode; the user can choose upload if desired.
   - don't change it
