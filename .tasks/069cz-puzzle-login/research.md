# Research: Puzzle Login Modal

## Request Summary

On the Puzzles With Strangers home screen, remove the always-visible login form and put the login UI in a modal opened from a cog icon button beside `Create new game`.

The relevant app is `examples/app-jigsaw-with-strangers`.

## Current UI and Authentication Flow

- The home-page heading and action area are owned by `JigsawStrangersHome.tsx:242`.
  - `Create new game` is the only current header action (`JigsawStrangersHome.tsx:255`).
  - The new-game dialog is controlled by local `createOpen` state and rendered at the end of the home screen.
- `JigsawStrangersPersistedDirectory` is rendered immediately below the connectivity notice (`JigsawStrangersHome.tsx:264`).
- `JigsawStrangersPersistedDirectory.tsx` currently owns the entire persisted-account lifecycle:
  - constructs the `PersistedGameClient`
  - checks `/api/auth/session` on mount
  - stores the anonymous/authenticated/error directory state
  - loads persisted games after authentication
  - logs in and logs out
  - reports authenticated state to the home component through `onOwnerChange`
- While anonymous, the directory renders `PersistedLogin` as a normal home-page section (`JigsawStrangersPersistedDirectory.tsx:161`).
- `PersistedLogin` owns the username, password, busy, and login-error state. Its form is the three-column `.jigsawStrangersInlineLogin` layout (`JigsawStrangersPersistedDirectory.tsx:291`, `jigsawStrangers.css:1000`).
- While authenticated, that same component renders the persisted-games directory and an inline `Log out` button. Authentication also drives `canPersist` in `JigsawStrangersHome`, which exposes the `Persist game` checkbox in the new-game modal.
- `PersistedGameClient` already has all required API operations. Login is cookie based because every request uses `credentials: 'include'` (`persistedGameClient.ts:176`). Moving the UI does not require an API, protocol, route, or persistence change.

## Important Ownership Constraint

The cog trigger belongs in `JigsawStrangersHome`, but the authentication state and login operation currently belong to its child `JigsawStrangersPersistedDirectory`. A modal cannot be cleanly implemented as a visual CSS move alone.

The smallest change that preserves the current data ownership is:

- Add `accountOpen` state beside `createOpen` in `JigsawStrangersHome`.
- Add the cog button next to `Create new game`.
- Pass `accountOpen` and `onAccountClose` into `JigsawStrangersPersistedDirectory`.
- Have the directory render the fixed-position account/login modal when requested.
- Return no persisted-account section at all for the anonymous state when the modal is closed.
- Continue rendering the persisted-games directory in place when authenticated.

This lets the directory remain the single owner of the `PersistedGameClient`, session refresh, login/logout, game list, and errors. It also avoids duplicating the authenticated state: `canPersist` remains a derived boolean callback used only by the new-game modal.

A larger alternative is to extract a `usePersistedOwnerDirectory` hook or context and lift its state to `JigsawStrangersHome`. That would make the modal and directory independent siblings, but the current app has only one consumer and does not yet justify the extra abstraction.

## Recommended UI Shape

### Header action

- Keep the two controls in `.jigsawStrangersHomeActions`; its flex layout already places actions together and wraps on narrow widths.
- Make the cog a square icon-only button with a stable width and height.
- Give it an accessible name such as `Account settings` and a tooltip/title with the same meaning. The visual cog should be `aria-hidden`.
- No icon library is installed in this package. Existing app controls use small inline SVG components, so a local cog SVG is consistent with the current code and avoids adding a dependency solely for one icon.
- Keep DOM order as `Create new game`, then the cog, matching "next to Create new game."

### Modal

- Reuse `.jigsawStrangersModalOverlay`, the `role="dialog"`/`aria-modal="true"` structure, sticky header, outside-click close, and Escape handling from `JigsawStrangersNewGameModal`.
- Use a distinct modal body class instead of reusing the new-game form class. The existing `.jigsawStrangersInlineLogin` field styling can be retained, but the modal can use a single-column layout at all sizes for a compact account form.
- Title the anonymous dialog `Log in` or `Account`. Associate the title with `aria-labelledby`.
- Preserve the current `autocomplete="username"` and `autocomplete="current-password"` attributes and submit-on-Enter behavior.
- Disable closing only while the login request is in flight, or allow closing while preserving a mounted request safely. The new-game modal establishes the former convention.
- Focus the username field on open, return focus to the cog on close, and contain keyboard focus within the modal. The existing new-game modal does not currently implement focus trapping or focus restoration, so copying it exactly would retain accessibility gaps.
- Keep login errors inside the dialog with `role="alert"`. The current generic server-unavailable state should also be visible in the dialog, rather than leaving an unexplained cog action.

### Anonymous versus authenticated content

For anonymous users, the modal should contain the existing username/password form. The anonymous `Persisted games` section should disappear from the home-page document flow, which is the main requested UI change.

For authenticated users, the persisted-games section should remain visible because it is useful content rather than login UI. The cog still needs defined behavior after login. The most coherent default is an account modal showing the username and a `Log out` action, and to remove the duplicate inline `Log out` button from the persisted-games header. This makes the cog a stable account/settings entry point in both states.

If product instead wants the cog to be strictly a login trigger, it should either be hidden/disabled after login or have a changed accessible label; opening a login dialog for an already-authenticated owner would be incorrect.

## State Transitions and Error Handling

- Initial session check:
  - The directory starts in `loading` and calls `client.session()`.
  - The cog can remain enabled and show `Checking account...` in the modal, or remain disabled until the check completes. Showing a loading dialog is preferable because the control remains responsive and session checks should normally be brief.
- Successful login:
  - `client.login()` sets the server session cookie.
  - The existing `load()` call then fetches the owner and persisted directory and updates `canPersist`.
  - Recommended behavior is to close the modal after `load()` succeeds. The persisted-games section appears and a subsequently opened new-game modal offers persistence.
- Failed login:
  - Keep the modal open, retain the username, clear or retain the password according to current behavior, and announce the API error.
  - The current implementation retains the password on failure and clears it on success.
- Logout:
  - Call `client.logout()`, then `load()` as today.
  - Close the account modal after the anonymous state is confirmed.
  - `onOwnerChange(false)` removes the persisted creation option the next time the new-game modal is opened.
- Session/directory failure:
  - Preserve the distinction between "not logged in" and "the persisted service is unavailable." Currently both render the login section, with a muted availability message for the latter.
  - Do not convert a network/session error into an authenticated or anonymous assumption solely to simplify modal rendering.
- Modal reopen:
  - Prefer resetting stale password and login error when the dialog closes or opens. Keeping a previously entered password in component state after dismissal is unnecessary.

## File-Level Change Map

- `JigsawStrangersHome.tsx`
  - add account-modal open state
  - add the cog trigger beside `Create new game`
  - pass modal control props to `JigsawStrangersPersistedDirectory`
- `JigsawStrangersPersistedDirectory.tsx`
  - replace the anonymous inline section with modal rendering
  - adapt `PersistedLogin` into an account/login dialog component
  - define authenticated account/logout modal behavior
  - close the modal after successful login/logout
  - preserve the authenticated persisted-game directory
- `jigsawStrangers.css`
  - add stable icon-button dimensions and SVG sizing
  - add the compact account-modal width/body/form rules
  - remove or repurpose the anonymous inline-login responsive rule
- `JigsawStrangersApp.test.tsx` or a new focused persisted-directory test
  - mock the persisted API and cover the trigger/modal/session transitions

No changes should be needed in `PersistedGameClient`, route types, the Worker auth API, new-game creation, or persisted synchronization.

## Test Impact

The current `JigsawStrangersApp.test.tsx` verifies the `Create new game` control but has no coverage for the newly added persisted login/directory UI. Add component coverage for:

- the cog button is adjacent to the create button and has an accessible name
- anonymous users do not see username/password fields until clicking the cog
- clicking the cog opens an accessible login dialog
- Escape, close button, and overlay click dismiss it when idle
- username receives initial focus and focus returns to the cog
- blank credentials keep submit disabled
- a failed login keeps the dialog open and announces the error
- a successful login closes the dialog, renders the persisted directory, and enables persisted creation
- reopening the cog while authenticated shows the owner/account state
- logout returns to anonymous state and removes persisted creation
- narrow viewport styling keeps the create button and square cog usable without overlap

The client does not currently expose a test injection hook, so tests can either mock `fetch` for `/api/auth/session`, `/api/auth/login`, `/api/auth/logout`, and `/api/persisted-games`, or introduce a narrow optional client prop on `JigsawStrangersPersistedDirectory`. A client prop is likely cleaner for focused component tests and does not affect production behavior.

End-to-end coverage is optional for this layout-only refactor, but one Playwright smoke path that logs in and then opens the new-game modal would validate the cookie-backed integration and the `Persist game` option.

## Open Questions

- What should the cog open when the user is already logged in?
  - Recommendation: an account modal showing the username and `Log out`, with the inline directory logout removed.
- Should the authenticated persisted-games directory remain inline on the home page?
  - Recommendation: yes. The request targets the login UI; moving the full game directory into the modal would make routine game management less discoverable and substantially expand the scope.
- Should the cog be labelled `Account settings`, `Account`, or `Log in` for screen readers and its tooltip?
  - Recommendation: use the stable label `Account`; the modal content can say `Log in` or show the current username according to state.
- During the initial session check, should clicking the cog open a loading account modal or should the cog be temporarily disabled?
  - Recommendation: allow opening it and show `Checking account...`.
- Should clicking the cog while the persisted service is unavailable show the login form plus an availability warning, or an error-only modal with Retry?
  - Recommendation: show the warning and a Retry action; accepting credentials when the session endpoint itself is unavailable is unlikely to succeed.
- Should login-modal credentials and errors reset on close?
  - Recommendation: clear the password and transient error; retaining the username is reasonable.
- Is full modal focus trapping in scope? Existing app modals handle Escape and outside clicks but do not trap or restore focus.
  - Recommendation: include focus placement/restoration and trapping because this is a small credential dialog operated from an icon-only trigger.
- Is a locally implemented cog SVG acceptable, or should the app add a shared icon dependency?
  - Recommendation: use a local inline SVG for this isolated control; no icon library is currently installed in the package.
