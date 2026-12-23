# Plan: Jigsaw Player Name Prompt

## Decisions

- Prompt every first-time player before entering the shared playing UI, including game creators, invite/public joiners, and users resuming a saved game.
- The name is mandatory. The modal has no close, backdrop-dismiss, Escape-dismiss, or anonymous-continue path.
- Start the first-time name input empty.
- A valid existing `umkehr:jigsaw-strangers:social-profile:v1` profile counts as a name previously supplied through the current Players panel and skips the prompt.
- Keep the existing 24-character limit and whitespace normalization. Do not add additional content filtering.
- Ask for a name only. Keep the existing generated/persisted profile color behavior.
- If local-storage persistence fails, use the submitted name for the current session and enter the game; a future page load may prompt again.

## Non-Goals

- Do not change the social wire protocol, chat message shape, cursor message shape, game-session schema, or IndexedDB persistence.
- Do not store a separate name per game or actor. The name remains a browser-wide, origin-scoped social profile.
- Do not remove the existing `Your name` field from the Players panel; it remains the rename path after entry.
- Do not add account synchronization, cross-device persistence, profile color selection, moderation, or a generated-name bypass.

## Phase 1: Make Saved-Profile State Explicit

Update `examples/app-jigsaw-with-strangers/src/socialPersistence.ts` so callers can distinguish a deliberately saved profile from the generated fallback.

Concrete work:

- Export the storage key if tests need targeted cleanup without clearing unrelated local state.
- Add a nullable loader such as `loadSavedLocalSocialProfile(actor): JigsawSocialProfile | null`.
  - Return `null` when the key is missing, JSON is malformed, the stored shape is invalid, or local storage cannot be read.
  - Sanitize a valid stored name with `sanitizeSocialName`.
  - Validate the color against `socialColorPalette`.
  - Rebind the loaded profile to the current actor while preserving the stored name and color.
- Keep `loadLocalSocialProfile(actor)` for fallback behavior, implemented as the saved loader plus `defaultSocialProfile(actor)`.
- Make `saveLocalSocialProfile(profile)` non-fatal when `localStorage.setItem` throws. The caller must still be able to retain the submitted profile in React state for the active session.
- Keep the existing v1 storage shape and key; no migration marker is needed.

Expected result:

- Missing/invalid storage reliably triggers onboarding.
- Existing users who renamed themselves through the Players panel skip onboarding.
- Storage security/quota errors cannot trap a player in the modal or crash later renames.

## Phase 2: Add The Mandatory Name Modal

Create a focused component such as `examples/app-jigsaw-with-strangers/src/JigsawStrangersNameModal.tsx`.

Concrete work:

- Accept the current actor and an `onSubmit(profile)` callback, or accept an existing generated profile and return the named profile.
- Initialize a local draft to `''` every time a first-time modal mounts.
- Render an accessible form dialog:
  - `role="dialog"`
  - `aria-modal="true"`
  - labelled heading such as `What should players call you?`
  - labelled text input such as `Your name`
  - `maxLength={24}`
  - `autoFocus`
  - submit action such as `Join game`
- Disable submission while `draft.trim()` is empty.
- On submit:
  - sanitize with `sanitizeSocialName`
  - combine the sanitized name with `defaultSocialProfile(actor)` so the existing actor-derived color is retained
  - attempt to save the profile
  - invoke `onSubmit` regardless of whether persistence succeeded
- Submit on Enter through normal form behavior.
- Do not add a close button or handlers for Escape/backdrop dismissal.
- Reuse `.jigsawStrangersModalOverlay` and the existing dialog/form visual language from `JigsawStrangersNewGameModal`; add only name-modal-specific layout classes where needed.

Expected result:

- The player must intentionally provide a nonblank name.
- The modal remains keyboard accessible and focused without offering a bypass.

## Phase 3: Gate The Shared Game Before Social Publication

Refactor `JigsawStrangersGame` in `examples/app-jigsaw-with-strangers/src/JigsawStrangersPlaying.tsx` into a small profile gate plus the existing ready-game implementation.

Concrete work:

- At the shared `JigsawStrangersGame` boundary, initialize named-profile state with `loadSavedLocalSocialProfile(localActor)`.
- If no saved profile exists, render the mandatory name modal instead of mounting the inner game/social layer.
- When the modal submits, retain the returned profile in state and mount the inner game immediately, even if storage failed.
- If a valid profile exists, mount the inner game immediately without showing the modal.
- Pass the resolved profile explicitly into the inner game and `useJigsawStrangersSocialLayer` as its initial local profile.
- Update `useJigsawStrangersSocialLayer` in `JigsawStrangersSocial.tsx` to initialize from the supplied profile rather than rereading local storage on first mount.
- Preserve actor-change handling defensively by rebinding/loading the profile if `localActor` changes, although actors are expected to remain stable for one game component lifetime.
- Preserve the current rename behavior:
  - sanitize the name
  - update in-memory profile/state
  - attempt local persistence
  - publish the updated profile
- Do not mount or enable the social hook before the name has been resolved. This prevents an initial `Player ####` profile message from reaching peers before the chosen name.

This one gate covers all existing call sites without duplicating policy:

- locally created private/public games
- resumed private/public games
- private invite joins
- public lobby joins

Expected result:

- Every first entry path has identical onboarding behavior.
- The first social profile visible to peers contains the submitted or previously saved name.
- Chat, presence, and cursor labels continue to consume the existing actor profile with no protocol changes.

## Phase 4: Styling And Interaction Checks

Update `examples/app-jigsaw-with-strangers/src/jigsawStrangers.css` only as needed for the focused dialog.

Concrete work:

- Reuse the existing full-screen modal overlay and restrained dialog styling.
- Give the name form stable responsive dimensions and spacing without nesting cards.
- Ensure the input and submit action fit narrow mobile viewports.
- Provide visible focus treatment and maintain the existing app color balance.
- Confirm the overlay blocks pointer interaction with any joining/game UI underneath.
- Confirm long names do not overflow chat entries, presence rows, or cursor labels; retain existing truncation at the data boundary.

Expected result:

- The prompt feels native to the existing Strangers UI and works at desktop and mobile widths.

## Phase 5: Persistence And Component Tests

Add focused persistence tests, likely in a new `examples/app-jigsaw-with-strangers/src/socialPersistence.test.ts`, and update `JigsawStrangersPlaying.test.tsx`.

Persistence coverage:

- Missing storage returns `null` from the saved-profile loader.
- Malformed JSON and invalid name/color shapes return `null`.
- A valid saved profile is sanitized, preserves its color, and is rebound to the requested actor.
- `loadLocalSocialProfile` still returns `Player ####` when no saved profile exists.
- Read and write exceptions are non-fatal.

Modal/game coverage:

- A first-time player sees the name dialog for a created game.
- The input starts empty and blank/whitespace-only input cannot submit.
- Submitting a name stores it, closes the gate, and reveals the game.
- The first published social profile contains the submitted name and never publishes the generated fallback.
- A valid saved profile skips the dialog and is the first profile published.
- A simulated persistence-write failure still opens the current game with the submitted in-memory name.
- Opening Players and changing `Your name` still persists and republishes the new name.
- Add coverage for representative non-created sources, at minimum one joined source and one resumed source, to lock in the `everyone` decision.

Test isolation:

- Clear or restore only the social-profile storage key in `beforeEach`/`afterEach`.
- Seed a valid saved profile in existing game tests that are unrelated to onboarding so they continue testing their original behavior without repeatedly handling the modal.
- Explicitly remove the seeded profile in first-time onboarding tests.

Expected result:

- The gate, persistence fallback, first publication, and existing rename flow are covered without making unrelated game tests brittle.

## Phase 6: Playwright Helper And Flow Updates

Update `examples/react-crdt-e2e/tests/helpers/jigsawStrangers.ts` and direct PeerJS/static tests that assume the board appears immediately.

Concrete work:

- Add a reusable helper such as `completeJigsawPlayerName(page, name)` that waits for the dialog, fills `Your name`, submits, and waits for the dialog to disappear.
- Update creation helpers so first-time hosts complete the name prompt after creating a game and before waiting for the board/lobby status.
- Update private-invite and public-lobby join helpers so first-time guests complete the prompt before `expectJigsawStrangersReady` waits for the board.
- Update direct test flows that click `Start private game`, `Start public game`, `Create game`, `Join`, or `Resume` and then immediately query the viewport.
- Use distinct deterministic names for host/guest contexts where social labels are asserted.
- Add or extend one real PeerJS test to verify:
  - the guest-submitted name appears in the host's Players list or remote cursor label
  - reloading/resuming in the same browser context skips the modal
  - the persisted name remains the social name after reconnect
- Keep fresh browser contexts isolated so they each exercise first-time naming once.

Expected result:

- Existing multiplayer tests account for the required gate.
- At least one browser test proves the chosen name crosses the social protocol into a remote cursor/presence surface.

## Phase 7: Verification

Run focused checks from the repository root:

```sh
npm exec vitest -- run examples/app-jigsaw-with-strangers/src/socialPersistence.test.ts
npm exec vitest -- run examples/app-jigsaw-with-strangers/src/JigsawStrangersPlaying.test.tsx
npm exec vitest -- run examples/app-jigsaw-with-strangers/src/JigsawStrangersApp.test.tsx
```

Run the app package build/typecheck:

```sh
pnpm --filter @umkehr/app-jigsaw-with-strangers build
```

Run the relevant browser suites after focused tests pass:

```sh
pnpm --filter @umkehr/example-react-crdt-e2e test:jigsaw-static
pnpm --filter @umkehr/example-react-crdt-e2e test:peerjs
```

Manual verification:

- A fresh browser profile is prompted after creating, joining, or resuming any game.
- The modal starts empty, cannot be dismissed, and rejects blank input.
- The submitted name appears in Players, chat, and on a remote cursor.
- A second game and a reload in the same browser profile skip the prompt and retain the name.
- Renaming through Players updates later chat/cursor labels and persists for another game.
- Blocking local-storage reads/writes does not crash the app; a submitted name works for the current session.
- The modal remains usable at a narrow mobile viewport.
