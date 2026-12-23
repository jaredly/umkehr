# Implementation Log: Puzzle Login Modal

## Phase 1: Baseline

- Reviewed `task.md`, `research.md`, and `plan.md`.
- Confirmed the implementation is scoped to `examples/app-jigsaw-with-strangers`.
- Ran the focused app test file with the package-local Vitest binary.
  - Plan command `npm exec vitest -- run ...` did not work because Vitest is not linked at the workspace root.
  - Workaround: use `pnpm --filter @umkehr/app-jigsaw-with-strangers exec vitest run ...`.
  - Baseline result: 39 passed, 1 failed.
  - Pre-existing failure: `saves local board edits back to the private game` cannot find the `Clue` button after jsdom reports unimplemented canvas APIs and the board atlas remains unready.
- Noted and left untouched the unrelated existing modification in `packages/react-jigsaw-app/src/tessellationPresets.ts`.

## Phases 1-2: Header Trigger And Directory Structure

- Added `accountOpen` state and an `Account` cog button immediately after `Create new game` in `JigsawStrangersHome`.
- Added a stable trigger ref and close path that restores focus after the modal unmounts.
- Kept `JigsawStrangersPersistedDirectory` as the owner of its client, session, and game-directory state.
- Split persisted UI rendering into:
  - an authenticated inline game directory
  - an independently controlled account modal
- Removed the anonymous inline login section and the authenticated inline logout button.
- Preserved `onOwnerChange` so login/logout still controls availability of persisted game creation.

## Phases 3-4: Account States And Accessibility

- Replaced the private inline login component with a persistent-state account modal.
- Implemented modal modes for:
  - initial session loading
  - anonymous login
  - authenticated username/logout
  - unavailable service with Retry
- Preserved username across modal closes while clearing password and transient errors.
- Login and logout close only after the server operation and session/directory refresh succeed.
- Failed mutations remain in the modal and announce their concrete API error.
- Disabled close, Escape, overlay dismissal, and repeat actions while a mutation/retry is busy.
- Added initial focus by mode, Tab/Shift+Tab containment, Escape handling, and trigger focus restoration.

## Phase 5: Styling

- Added a local inline cog SVG; no icon dependency was introduced.
- Added a fixed 38px square account button and explicit SVG sizing.
- Added a compact responsive account dialog and single-column credential form.
- Removed obsolete `.jigsawStrangersInlineLogin` desktop/mobile rules.
- TypeScript passed after the component and CSS work.

## Phase 6: Tests

- Added focused app tests covering:
  - hidden anonymous credentials before opening the modal
  - accessible `Account` trigger
  - initial focus, focus trapping, Escape dismissal, and focus restoration
  - username retention and password reset
  - successful login/logout and the `canPersist` new-game integration
  - failed login error handling/reset
  - unavailable service state and retry to anonymous login
- Used endpoint-aware `fetch` mocks scoped to each test; no production client injection hook was needed.
- Issue: this test setup does not provide the jest-dom `toHaveTextContent` matcher.
  - Workaround: assert directly against element `textContent`.
- Issue: opening the existing new-game modal reports React warnings for kebab-case SVG properties already present in its tile icons.
  - These warnings predate this task and do not fail the tests; no unrelated icon cleanup was included.
- Focused new account tests: 4 passed.
- Full `JigsawStrangersApp.test.tsx`: 43 passed, 1 pre-existing canvas/`Clue` failure.

## Phase 7: Verification

- `pnpm --filter @umkehr/app-jigsaw-with-strangers typecheck`: passed.
- `pnpm --filter @umkehr/app-jigsaw-with-strangers build`: passed.
  - Vite retained its existing warning about a JavaScript chunk larger than 500 kB.
- `pnpm --filter @umkehr/app-jigsaw-with-strangers test`: 119 passed, 1 failed.
  - The sole failure is the same pre-existing canvas/`Clue` test observed before implementation.
- Static Playwright suite:
  - The first two runs navigated to a manually running dev server on the helper's default port `5174`, while the suite's own preview server was on `5193`. They reached `Setting Up Public Game` but failed because that dev server was not configured for the suite's lobby.
  - Workaround: stop the manual server and set `UMKEHR_E2E_JIGSAW_APP_URL=http://127.0.0.1:5193`.
  - The corrected sandboxed run could not bind `5193` (`listen EPERM`), so the same command was rerun with permission to bind the local test ports.
  - Corrected result: 1 Chromium test passed; the built app created and entered a public game.
  - The preview server still logged that the optional persisted auth backend at `127.0.0.1:8788` was unavailable, but the account error state remained non-blocking and the public-game test passed.
- Browser inspection issue:
  - The in-app browser controller could not initialize and returned `Cannot redefine property: process`, including after a clean reconnect.
  - Workaround: use the repository Playwright suite for browser-level coverage.
  - Result: the desktop Chromium flow passed, but direct screenshot-based desktop/mobile inspection could not be completed through the unavailable controller.
- Removed generated Playwright `.last-run.json` changes from the task diff.
- `git diff --check`: passed.

## Final Scope

- Changed:
  - `JigsawStrangersHome.tsx`
  - `JigsawStrangersPersistedDirectory.tsx`
  - `JigsawStrangersApp.test.tsx`
  - `jigsawStrangers.css`
  - task research, plan, and implementation log
- Not changed:
  - auth API/client protocol
  - routing
  - persisted synchronization
  - unrelated existing tessellation work
