# Notes-with-auth sync reconnection plan

Date: 2026-07-17

## Scope and decisions

Fix the false document-sync failure caused by React Strict Mode and add automatic reconnection for
real WebSocket failures. A successful recovery clears the error notice. Keep `StrictMode`, add
focused client unit coverage, and do not make all browser console output fail the Playwright suite.

The implementation should preserve the current `/sync` URL, Vite proxy, Bun upgrade path, wire
messages, authentication rules, and document UI. Server changes are not expected.

## Phase 1: Add client test support

Update `examples/notes-with-auth/package.json` and `pnpm-lock.yaml` so the example can run React
component tests using the workspace's existing conventions:

- add `vitest`, `@testing-library/react`, and `@umkehr/integration-tests` as development
  dependencies;
- add separate `test:server` and `test:client` scripts;
- keep `test` as the complete package test entry point by running the current Bun server tests and
  the new Vitest client tests in sequence; and
- continue using the existing `test:e2e` script independently.

Client tests should import `@umkehr/integration-tests/test-dom`, matching the other React examples,
rather than introducing another JSDOM setup or Vitest configuration unless execution proves one is
required.

## Phase 2: Make the WebSocket lifecycle Strict Mode safe

Refactor the connection effect in
`examples/notes-with-auth/src/client/NoteEditor.tsx` without changing the protocol handlers' public
behavior.

### Initial connection

- Schedule initial WebSocket creation with a zero-delay timer rather than constructing it directly
  during effect setup.
- Cancel that timer during cleanup. React Strict Mode's first setup/cleanup probe will therefore
  create no socket, while the live setup creates exactly one.
- Keep an effect-local disposed flag and use socket identity checks such as
  `socket.current === candidate` in every asynchronous handler. An old socket must never mutate
  `connected`, `saved`, `text`, or `error` after it has been replaced or disposed.

### Cleanup

- Clear both the initial-connect/reconnect timer and any online listener.
- Invalidate callbacks before closing the active socket so an intentional unmount cannot report a
  connection failure or schedule another attempt.
- Clear `socket.current` only if it still points to the socket owned by that effect instance.
- Close an active socket with a normal close code/reason. No socket should remain open after the
  editor unmounts or switches documents.

This phase removes the aborted `CONNECTING` socket that currently causes Chrome's
`closed before the connection is established` diagnostic; suppressing only its React state update
would not be sufficient.

## Phase 3: Add reconnect and recovery behavior

Build retry scheduling into the same effect so there is one owner for the socket, timer, and retry
counter.

- Treat `error` as a status signal for the current attempt. A current socket error should show
  `Unable to connect to document sync.` and mark the editor disconnected.
- Schedule retries from `close`, not from both `error` and `close`, so one failed socket creates one
  retry timer.
- Use capped exponential backoff with jitter, following the existing persisted-game sync pattern:
  begin around 500 ms, double after each failed attempt, and cap the base delay at 30 seconds with
  a small random addition. Keep retrying while the editor remains mounted.
- Reset the retry counter when a socket opens successfully.
- Clear `error` when the current socket opens, so recovery removes the stale notice and returns the
  toolbar to its connected `Saved` or `Unsaved` state.
- Listen for the browser `online` event. When connectivity returns, cancel a pending delayed retry
  and reconnect immediately. Do not repeatedly construct sockets while `navigator.onLine` is
  false.
- Do not retry policy close code `1008`; it represents terminal session/access revocation in this
  server. Preserve the server's close reason or the existing access-revoked fallback for that
  state. Retry other closes, including abnormal network/proxy failures and orderly server restarts,
  unless the effect is being disposed.
- Ensure at most one socket or scheduled retry exists at any time.

Keep the hello, branch subscription, presence, save, and message parsing payloads unchanged.

### Preserve unsaved work

Reconnection causes the server to resend branch history. The current `branchEvents` handler always
replaces the textarea with the latest stored value. Once automatic reconnect exists, that would
overwrite edits made while offline or a save that disconnected before its acknowledgement.

- Track whether the local draft is dirty in a ref available to socket callbacks.
- Apply the server's latest root-set value on initial load or when there is no dirty local draft.
- Do not replace a dirty draft during a reconnect subscription.
- Leave it marked `Unsaved`; after reconnection the existing Save button becomes enabled and the
  user can submit the preserved draft.
- Continue marking the draft saved only after the current socket receives an acknowledgement.

This does not add a durable offline outbox or automatic save. It only prevents the new reconnect
behavior from destroying the editor's existing in-memory work.

## Phase 4: Add deterministic component tests

Create `examples/notes-with-auth/src/client/NoteEditor.test.tsx`. Use Testing Library, fake timers,
and a controllable WebSocket fake that records instances and can emit `open`, `message`, `error`,
and `close` events. Stub retry jitter so timing assertions are deterministic.

Cover these behaviors:

1. Rendering `NoteEditor` inside `StrictMode`, then advancing the initial timer, constructs one
   WebSocket rather than an aborted probe socket.
2. Opening the live socket sends the expected hello, reports `Saved`, and shows no error notice.
3. A current socket failure shows the error, marks the editor offline, and creates one backoff
   retry; repeated failures increase the delay up to the cap.
4. Opening a replacement resets backoff and removes the error notice.
5. Late events from a replaced/disposed socket do not change state or create another retry.
6. Close code `1008` shows the access/session reason and does not retry.
7. An offline close waits for `online`, and the `online` event reconnects immediately without
   creating duplicate sockets.
8. A dirty textarea value survives the replacement socket's branch-history response and remains
   saveable after recovery.
9. Unmount before the zero-delay setup constructs no socket; unmount after connection closes the
   live socket and cancels pending retry work.

Use `cleanup`, restore real timers/globals after each test, and verify that tests leave no scheduled
timers or fake sockets that could leak into another case.

## Phase 5: Extend end-to-end regression coverage

Update `examples/notes-with-auth/tests/e2e/account-documents.spec.ts` around the authenticated editor
flow:

- start counting `/sync` WebSockets before opening the newly created document;
- after the editor connects and saves, assert that the `Unable to connect to document sync.` notice
  is absent;
- assert the initial editor mount created only the expected live sync connection before the test's
  intentional page reload; and
- retain the existing save/reload assertion to verify the connection still reaches the real Bun
  server through Vite.

Do not install a global console-error failure hook. The focused UI and connection-count assertions
cover this regression without requiring unrelated third-party warning filters.

## Phase 6: Verify the complete change

Run from the repository root unless a command requires the package directory:

```sh
pnpm --filter @umkehr/example-notes-with-auth test:client
pnpm --filter @umkehr/example-notes-with-auth test:server
pnpm --filter @umkehr/example-notes-with-auth typecheck
pnpm --filter @umkehr/example-notes-with-auth build
pnpm --filter @umkehr/example-notes-with-auth test:e2e
```

Also manually run the development app under `StrictMode`, open a document, and confirm:

- no aborted `/sync` connection appears when the editor first mounts;
- stopping/restarting the Bun server moves the editor from Offline/error back to connected and
  clears the notice without a page reload;
- retry attempts back off instead of looping rapidly; and
- text entered while disconnected remains present and can be saved after reconnection.

## Completion criteria

- Opening a document in development produces one live initial `/sync` connection and no false
  error notice.
- Real retryable failures reconnect with capped exponential backoff and clear the error on recovery.
- Access/session revocation remains terminal and does not loop.
- Stale sockets and unmounted effects cannot mutate UI state or schedule work.
- Unsaved in-memory text survives reconnection.
- Client unit tests, server tests, typecheck, build, and the Playwright suite pass.
