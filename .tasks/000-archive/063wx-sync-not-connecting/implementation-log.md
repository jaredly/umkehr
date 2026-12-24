# Notes-with-auth sync implementation log

Date: 2026-07-17

## Phase 1: Client test support

Status: complete

- Started adding the workspace-standard Vitest, Testing Library, and shared DOM test setup
  dependencies.
- Split the existing server test command from the new client test command while retaining one
  combined package `test` script.
- Updated `pnpm-lock.yaml` with a filtered workspace install.

Issues/workarounds:

- The first install attempt could not resolve the npm registry inside the sandbox and was stopped
  during pnpm's retry delay. Re-running the same filtered install with approved network access
  completed successfully.

## Phases 2-3: Socket lifecycle and reconnect behavior

Status: complete

- Deferred initial connection creation so the Strict Mode probe can cancel it before a WebSocket is
  constructed.
- Added current-socket/disposal guards, retry scheduling, online recovery, terminal `1008`
  handling, and successful-recovery error clearing.
- Preserved dirty in-memory text when a reconnect subscription returns stored branch events.

Issues: none found in the product implementation.

## Phase 4: Deterministic component tests

Status: complete

- Added a controllable WebSocket fake and fake-timer coverage for Strict Mode setup, the hello
  handshake, exponential backoff and its cap, recovery, stale events, terminal policy closes,
  browser offline/online behavior, dirty-draft preservation, and unmount cleanup.

Issues/workarounds: see the dependency and JSDOM event notes above.

## Phase 5: End-to-end regression coverage

Status: complete

- Added an authenticated-editor assertion that the initial mount creates one `/sync` WebSocket and
  does not render the false connection-error notice before saving.

Verification: the focused Playwright test passed with the new assertions.

Issues: none.

## Phase 6: Verification

Status: complete

Review issue/fix:

- A terminal `1008` close correctly skipped its immediate retry, but the first implementation left
  the browser `online` listener able to reconnect later. Added a terminal state guard to connection
  setup, retry scheduling, and online recovery, plus a regression assertion for that path.

Testing issue/workaround:

- The first client test run failed before collecting tests because the shared
  `@umkehr/integration-tests/test-dom` export imports `jsdom`, while that package declares `jsdom`
  only as its own development dependency. Workspace development dependencies are not transitive,
  so `notes-with-auth` must declare `jsdom` directly as a development dependency.
- The first collected test run exposed that Node's global `Event` is not accepted by JSDOM's
  `window.dispatchEvent`. The online-event test now constructs `window.Event` explicitly.

Runtime issue/workaround:

- Starting Vite inside the filesystem sandbox failed with `listen EPERM` on `127.0.0.1:5173`.
  Re-running the development command with approved localhost-listen access started both Vite and
  Bun successfully.

Final results:

- `pnpm test`: passed, including 3 Bun server tests and 8 Vitest client tests.
- `pnpm typecheck`: passed.
- `pnpm build`: passed.
- `pnpm test:e2e`: passed, 1 Playwright test.
- `git diff --check`: passed before the final log update.
- Development runtime: Vite returned HTTP 200 at `http://127.0.0.1:5173/`; the proxied `/health`
  endpoint returned HTTP 200 with `{"ok":true}`; Bun listened on `127.0.0.1:8790`.

The live authenticated stop/restart flow was not manually driven through the UI. Reconnect,
backoff, online recovery, stale-socket rejection, terminal close handling, and dirty-draft
preservation are covered deterministically by the new client tests; the existing real-server
Playwright flow covers initial connection and persistence.
