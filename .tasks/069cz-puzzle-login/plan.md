# Plan: Puzzle Login Modal

## Decisions

- Put a square cog icon button immediately after `Create new game` on the Puzzles With Strangers home screen.
- Use `Account` as the button's stable accessible name and tooltip in every authentication state.
- Keep authentication and persisted-directory state owned by `JigsawStrangersPersistedDirectory`; do not add app-wide context or lift the full directory controller into `JigsawStrangersHome`.
- Remove the anonymous inline `Persisted games` login section from the home page.
- Keep the authenticated persisted-games directory inline on the home page.
- When anonymous, the account modal shows the username/password login form.
- When authenticated, the account modal shows the current username and `Log out`. Remove the duplicate inline logout button from the persisted-games directory.
- While the initial session check is running, allow the modal to open and show `Checking account...`.
- If the persisted service is unavailable, show the error and a `Retry` action instead of a login form.
- On modal close, retain the username but clear the password and transient login error.
- Include initial focus, focus trapping, and focus restoration in scope.
- Use a local inline cog SVG rather than adding an icon dependency.

## Non-Goals

- Do not move the authenticated persisted-games directory into the modal.
- Do not change `PersistedGameClient`, server auth endpoints, cookie behavior, Worker configuration, route types, game persistence, or synchronization protocols.
- Do not add registration, password reset, account editing, multiple-account selection, or persisted-service configuration UI.
- Do not refactor all existing app dialogs into a shared modal framework as part of this task.
- Do not alter new-game behavior beyond preserving the existing `canPersist` authentication signal.

## Phase 1: Add Account Modal Control To The Home Header

Update `examples/app-jigsaw-with-strangers/src/JigsawStrangersHome.tsx`.

Concrete work:

- Add `accountOpen` state beside the existing `createOpen` state.
- Add a ref for the account trigger so focus can be restored after any close path.
- Add an `Account` icon button immediately after `Create new game` inside `.jigsawStrangersHomeActions`.
- Give the trigger:
  - `type="button"`
  - `aria-label="Account"`
  - `title="Account"`
  - a dedicated icon-button class
  - a local cog SVG marked `aria-hidden="true"` and `focusable="false"`
- Keep a stable square hit target so the icon cannot resize the header action row.
- Add an account close callback that:
  - closes the modal
  - restores focus to the trigger after the dialog unmounts
- Pass `accountOpen` and the close callback into `JigsawStrangersPersistedDirectory`.
- Keep `onOwnerChange={setCanPersist}` unchanged so authenticated state continues to control the new-game modal's `Persist game` option.

Expected result:

- The home header shows `Create new game` and a compact cog button in that order.
- Clicking the cog asks the existing directory controller to render the account modal.
- Closing the modal returns keyboard focus to the cog.

## Phase 2: Restructure Persisted Directory Rendering

Update `examples/app-jigsaw-with-strangers/src/JigsawStrangersPersistedDirectory.tsx`.

Concrete work:

- Extend the component props with:
  - `accountOpen: boolean`
  - `onAccountClose(): void`
- Preserve the current `PersistedGameClient`, `DirectoryState`, `load()`, persisted-game actions, invite management, and `onOwnerChange` behavior.
- Replace the current early-return structure with two independently derived surfaces:
  - an inline directory surface
  - an account modal surface
- Inline directory behavior:
  - render nothing while loading
  - render nothing while anonymous
  - render nothing for an unauthenticated service error
  - render the current persisted-games directory for authenticated ready/error states
- Remove the inline `Log out` button from the authenticated directory header.
- Keep the authenticated owner/remaining-slot summary and all open, invite, revoke, and delete controls unchanged.
- Render the account modal only when `accountOpen` is true, choosing its contents from `DirectoryState`.

Expected result:

- Anonymous users no longer see a login form or empty persisted section in the normal home-page flow.
- Authenticated users still see and manage persisted games inline.
- The directory remains the single source of truth for owner state and server-backed games.

## Phase 3: Implement The Account Modal States

Replace or adapt the current private `PersistedLogin` component into a focused account modal within `JigsawStrangersPersistedDirectory.tsx`.

### Shared dialog behavior

- Reuse `.jigsawStrangersModalOverlay` and the existing app dialog structure.
- Render:
  - `role="dialog"`
  - `aria-modal="true"`
  - a generated title id referenced by `aria-labelledby`
  - a visible close button
- Close on:
  - the close button
  - Escape
  - pointer press on the overlay outside the dialog
- Do not close while a login, logout, or retry request is active.
- Stop overlay events from the dialog surface.
- Reset transient modal state on close:
  - retain username
  - clear password
  - clear login error
- Avoid state updates from an obsolete async action after unmount/close, either by keeping the modal component mounted under the directory controller or by guarding completion.

### Loading state

- Title the dialog `Account`.
- Show `Checking account...` with `role="status"`.
- Keep the close button available because no mutation is in progress.

### Anonymous login state

- Title the dialog `Log in`.
- Move the current username/password form into the modal.
- Preserve:
  - controlled username and password values
  - `autocomplete="username"`
  - `autocomplete="current-password"`
  - normal form submit on Enter
  - disabled submit until both values are nonempty
- Set initial focus to the username field whenever the anonymous modal opens.
- On submit:
  - set the busy state
  - clear the previous login error
  - call `client.login(username, password)`
  - call the existing `load()` to resolve the authenticated owner and directory
  - clear the password
  - close the modal only after both operations succeed
- On failure:
  - keep the modal open
  - retain the username
  - retain the password until close or another successful attempt
  - show the concrete API error with `role="alert"`

### Authenticated account state

- Title the dialog `Account`.
- Show the authenticated username.
- Provide a clear `Log out` command.
- On logout:
  - mark the modal busy
  - call `client.logout()`
  - call `load()` so `onOwnerChange(false)` and the anonymous state update together
  - clear credentials and close the modal after success
- If logout fails, keep the modal open and announce the error without discarding the authenticated directory.

### Service error state

- Title the dialog `Account`.
- Show `Persisted games are currently unavailable.` and the available error detail.
- Provide a `Retry` action that reruns `load()`.
- Do not show credential inputs when the session endpoint or persisted directory cannot be reached.
- If the error state still carries an authenticated owner, also preserve that owner's identity and allow logout if the existing state can do so safely.

Expected result:

- One stable account trigger presents the correct loading, anonymous, authenticated, or unavailable state.
- Login and logout update both the modal and the existing persisted-creation capability.
- Credentials are no longer displayed on the home page.

## Phase 4: Complete Keyboard And Focus Behavior

Implement the dialog keyboard behavior in the account modal without broad modal-system refactoring.

Concrete work:

- Keep refs for the dialog and the preferred initial-focus element.
- On open:
  - focus username in the anonymous state
  - otherwise focus the first meaningful action, normally Close, Retry, or Log out
- Trap Tab and Shift+Tab within enabled, visible modal controls.
- Handle state changes while the modal is open:
  - when loading resolves to anonymous, move focus to username
  - when loading resolves to authenticated, move focus to a valid account action
  - do not move focus on every render or overwrite active typing
- Handle Escape through the same guarded close path used by the close and overlay actions.
- Restore focus in `JigsawStrangersHome` after close, including successful login/logout and error dismissal.

Expected result:

- Keyboard users cannot tab into the obscured home page.
- Focus always starts somewhere useful and returns to the invoking cog.
- Async state changes do not strand focus on removed elements.

## Phase 5: Style The Header Control And Account Modal

Update `examples/app-jigsaw-with-strangers/src/jigsawStrangers.css`.

Concrete work:

- Add an account icon-button class with:
  - equal width and height
  - centered SVG
  - no text-dependent sizing
  - visible hover, disabled, and focus-visible states consistent with existing buttons
- Size the cog SVG explicitly.
- Add a compact account-modal class using the existing overlay/header visual language.
- Add an account-modal body with restrained spacing and a width suitable for a short credential form.
- Convert or replace `.jigsawStrangersInlineLogin` rules with modal-specific form rules:
  - single-column labels and fields
  - full-width text inputs
  - a stable action row
  - no dependency on the existing `max-width: 560px` collapse
- Ensure API errors wrap rather than overflow.
- Verify the home header action group wraps cleanly at narrow widths without stretching the square cog.
- Remove obsolete anonymous inline-login CSS after all references are gone.

Expected result:

- The cog reads as a conventional tool control beside the create action.
- The account dialog fits desktop and mobile viewports without overlapping or overflowing content.

## Phase 6: Add Authentication And Interaction Tests

Add focused coverage in `examples/app-jigsaw-with-strangers/src/JigsawStrangersApp.test.tsx` or a new `JigsawStrangersPersistedDirectory.test.tsx`.

Use a deterministic `fetch` mock for the persisted endpoints; avoid changing the production client solely for test injection.

### Anonymous and trigger coverage

- An anonymous home render shows `Create new game` and the `Account` button.
- Username/password inputs are absent before the cog is clicked.
- Clicking `Account` opens a `Log in` dialog.
- The trigger follows `Create new game` in the header action DOM order.
- Submit stays disabled until both credentials are present.

### Dialog interaction coverage

- Username receives focus when the anonymous dialog opens.
- Tab and Shift+Tab remain within the dialog.
- Close, Escape, and overlay press dismiss the idle dialog.
- Closing clears password and errors but retains username on reopen.
- Focus returns to `Account` after every close path.
- Busy login/logout state prevents dismissal and duplicate submission.

### Authentication transition coverage

- Failed login keeps the dialog open and announces the server error.
- Successful login:
  - posts the supplied credentials
  - closes the dialog
  - renders the authenticated persisted directory
  - exposes `Persist game` for a private non-custom game
- Reopening `Account` while authenticated shows the username and `Log out`, not credential fields.
- Successful logout closes the dialog, removes the persisted directory, and removes persisted creation.
- Failed logout keeps the authenticated account state available and reports the error.

### Loading and service-error coverage

- Opening during the initial session request shows `Checking account...`.
- A session/directory request failure shows the unavailable state and Retry, not credential inputs.
- Retry can transition to either anonymous login or authenticated account state.

Expected result:

- The UI contract and its coupling to `canPersist` are covered without relying on a live Worker or real cookies.

## Phase 7: Verification

Run focused app tests:

```sh
npm exec vitest -- run examples/app-jigsaw-with-strangers/src/JigsawStrangersApp.test.tsx
```

If tests are split into a new file, run both focused files:

```sh
npm exec vitest -- run examples/app-jigsaw-with-strangers/src/JigsawStrangersPersistedDirectory.test.tsx
npm exec vitest -- run examples/app-jigsaw-with-strangers/src/JigsawStrangersApp.test.tsx
```

Run the package typecheck/build and full package tests:

```sh
pnpm --filter @umkehr/app-jigsaw-with-strangers build
pnpm --filter @umkehr/app-jigsaw-with-strangers test
```

Run the static browser suite to catch home/new-game regressions:

```sh
pnpm --filter @umkehr/example-react-crdt-e2e test:jigsaw-static
```

Manual browser verification at desktop and narrow mobile widths:

- The anonymous home page has no inline persisted-login section.
- The cog is directly beside `Create new game`, has an `Account` tooltip, and retains a square hit target.
- The modal behaves correctly while checking the session, while anonymous, while authenticated, and when the persisted service is unavailable.
- Login reveals the persisted-games directory and enables persisted creation.
- Logout removes the persisted directory and persisted creation.
- Login/logout errors remain actionable and do not close the dialog.
- Close, Escape, overlay press, Tab, Shift+Tab, and focus restoration work as specified.
- The header and modal do not overflow or overlap at narrow widths.

## Completion Criteria

- Login credentials never appear inline on the Puzzles With Strangers home page.
- The `Account` cog beside `Create new game` is the only login/logout entry point.
- Authenticated persisted games remain available inline.
- Login, logout, session loading, retry, and service-error states are represented in the modal.
- Authentication still controls the new-game modal's persisted option.
- Modal semantics, focus containment, and focus restoration work for keyboard users.
- Focused tests, package tests, build, and relevant browser checks pass.
