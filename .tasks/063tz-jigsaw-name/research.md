# Research: Jigsaw Player Name Prompt

## Request Summary

When someone enters a game in `examples/app-jigsaw-with-strangers`, show a modal asking for their name unless they have supplied one before. Persist the chosen name in local storage and use it as the player's social presence name, including chat and remote cursor labels.

## Current Identity Flow

- The app already has a browser-wide social profile persistence layer in `examples/app-jigsaw-with-strangers/src/socialPersistence.ts`.
  - The storage key is `umkehr:jigsaw-strangers:social-profile:v1`.
  - Saved data contains `name`, `color`, and `updatedAt`; the actor is deliberately replaced with the current mesh actor when the profile is loaded.
  - Nothing writes the generated default profile merely by entering a game. At present, the key is written only through `updateLocalName`, so an existing valid key is a useful signal that the player has explicitly supplied a name before.
- `useJigsawStrangersSocialLayer` in `JigsawStrangersSocial.tsx` loads that profile when the shared playing UI mounts. Without saved data, it generates `Player ####` from the actor id through `defaultSocialProfile` in `socialProtocol.ts`.
- Once mesh social messaging is enabled, the social hook publishes the local profile and presence. Editing the existing `Your name` input also sanitizes, saves, and publishes the new profile.
- Names are already wired through all requested social surfaces:
  - `JigsawStrangersChat` resolves a message actor to `state.actors[actor].profile.name`.
  - `JigsawStrangersCursors` resolves each remote cursor actor to the same profile name.
  - `JigsawStrangersPresence` lists player names and contains the existing rename input.
- Names are limited to 24 characters. `sanitizeSocialName` collapses whitespace, trims, truncates, and converts an empty result to `Player`.

## Entry Paths

There are several routes into the shared game UI:

- Private invite joins are orchestrated by `JigsawStrangersJoining.tsx` and render `JigsawStrangersGame` with source `joined` after the remote snapshot and artifacts are available.
- Public lobby joins are orchestrated by `JigsawStrangersPublicJoining.tsx` and render the same component with source `joined-public`.
- Locally created and resumed games ultimately render `JigsawStrangersGame` from `JigsawStrangersPlaying.tsx` with a created or resumed source.

`JigsawStrangersGame` is therefore the narrowest common point that has the local actor, social UI, and all private/public entry variants. Putting the name gate separately in the two joining components would duplicate behavior and could drift between invite and public joins.

## Recommended Implementation Shape

Add an explicit persisted-profile result instead of inferring prompt state from the generated fallback name:

- Extend `socialPersistence.ts` with a loader that distinguishes `saved profile` from `no valid saved profile`, for example `loadSavedLocalSocialProfile(actor): JigsawSocialProfile | null`.
- Keep `loadLocalSocialProfile(actor)` as the fallback-producing helper if useful to existing callers, but implement it in terms of the nullable loader plus `defaultSocialProfile(actor)`.
- Treat malformed/unreadable local-storage data as no supplied name so the prompt can repair it. Keep storage failures non-fatal.
- Do not compare the name with `Player ####` to decide whether to prompt. A player may intentionally choose a similar name, and actor ids can change independently of the saved browser profile.

Gate the social layer at `JigsawStrangersGame`:

- Split the current component into a small wrapper and an inner game component, or add equivalent state at its top level.
- Initialize from the persisted-profile result for the current `localActor`.
- If no saved profile exists, render a blocking, accessible name modal with local draft state.
- On form submit, sanitize and persist one complete profile, then mount/enable the inner social game using that profile.
- If a valid saved profile exists, enter the game without showing the modal.
- Preserve `JigsawStrangersPresence` and its `Your name` input as the later rename path.

Prefer completing the name gate before mounting/enabling `useJigsawStrangersSocialLayer`. The hook currently publishes its initial profile as soon as mesh state is `joining` or `ready`; mounting it behind the gate prevents peers from briefly seeing `Player ####` before the submitted name replaces it. The mesh connection itself can continue establishing in the parent while the modal is open.

The social hook should accept the already-resolved initial profile, or the wrapper should persist before mounting it so its existing loader finds the saved value. Passing the profile explicitly is less dependent on a local-storage reread and makes unit tests clearer.

## Modal Behavior

The existing `JigsawStrangersNewGameModal` establishes the app's overlay/dialog conventions in `JigsawStrangersNewGameModal.tsx` and `.jigsawStrangersModalOverlay` in `jigsawStrangers.css`. Reuse those conventions rather than introducing a second modal system.

Expected mechanics:

- Use a form with a labelled text input, an accessible dialog title, `aria-modal="true"`, and a submit button.
- Start the first-time draft empty rather than displaying the generated `Player ####`, since the task asks the player to give their name.
- Apply `maxLength={24}` in the UI and the existing sanitizer at the persistence/protocol boundary.
- Disable submission for whitespace-only input. This avoids accepting the sanitizer's generic `Player` fallback as an accidental first-time choice.
- Focus the input when the modal opens and submit on Enter.
- Do not allow outside-click or Escape dismissal unless product explicitly wants a way to play anonymously; otherwise dismissal defeats the requirement.
- Keep the saved color generated from the current actor on first submission. Subsequent loads preserve the saved color while rebinding the profile to the current actor, matching current behavior.

## Persistence and Protocol Impact

- No wire-protocol change is needed. `JigsawSocialProfileMessage` already carries `name` and `color`, and chat/cursor rendering already consumes the actor profile.
- No game-session or IndexedDB schema change is needed. The profile is intentionally browser-level rather than game-level.
- The existing v1 local-storage shape can remain compatible. A valid v1 entry means the prompt has already been completed; no new migration marker is required unless the product wants to distinguish old in-game edits from the new onboarding prompt.
- Local storage is origin-scoped. The name will persist across games and actor ids in the same browser profile, but not across browsers, browser profiles, devices, private windows, or different deployed origins.
- `saveLocalSocialProfile` currently does not catch `localStorage.setItem` failures. Because the modal is a gate, the implementation should decide whether a quota/security failure allows the current session to proceed without persistence or keeps the player blocked. The pragmatic recommendation is to proceed for the current session and show the prompt again on a later visit.

## Test Impact

Focused unit/component coverage should include:

- `socialPersistence` returns `null` for missing or malformed storage and returns a sanitized saved profile with the current actor for valid storage.
- A first-time joined player sees the modal, cannot submit blank input, and publishes the submitted name rather than a generated fallback.
- Submitting stores the v1 profile and reveals/enables the game.
- A valid saved name skips the modal and is used in the first published profile.
- The existing `Your name` control still renames, persists, and republishes.
- Private invite and public lobby joins both pass through the same gate.
- Storage read/write exceptions do not crash the game.

`JigsawStrangersPlaying.test.tsx` currently tests editing the name through the Players panel but does not reset local storage in setup. New tests should explicitly clear/restore the social-profile key to avoid order-dependent prompt state.

The PeerJS Playwright helpers in `examples/react-crdt-e2e/tests/helpers/jigsawStrangers.ts` currently assume a join goes directly from `Join` or an invite URL to the board. Add a helper such as `completeJigsawPlayerName(page, name)` and call it from first-time join helpers. Browser contexts are isolated, so each newly created guest context will need to name itself once; reload/resume tests in the same context should verify the modal is skipped. Existing cursor-presence tests are a good end-to-end place to assert that the submitted guest name appears beside the remote cursor.

## Open Questions

- Does "upon joining a game" mean only guests entering through private invites/public lobby (`joined*` sources), or every first entry into the playing screen, including creators and users resuming a local save? The shared-component recommendation supports either policy, but the source predicate and tests need an explicit answer.
    - yeah everyone
- Is a name mandatory, or should the modal have a `Continue as Player ####`/close path? The recommendation above treats it as mandatory because otherwise the requested prompt can be bypassed.
    - mandatory
- Should an existing v1 profile written through the current Players-panel rename count as "given it before"? The recommendation is yes, preserving existing users' chosen names without prompting again.
    - sure
- Should the input be prefilled with the generated `Player ####` fallback or start empty? The recommendation is empty to require an intentional name, while keeping the generated fallback for protocol resilience.
    - start empty
- If local-storage persistence fails, should the player still enter the current game? The recommendation is yes for availability, with in-memory use of the submitted name for that session.
    - sure
- Is the existing 24-character maximum acceptable for the modal, and is any additional content filtering required beyond whitespace normalization and truncation?
    - sure
- Should the modal allow changing the profile color, or remain name-only as requested? The recommendation is name-only and retain the existing actor-derived/persisted color behavior.
    - just name
