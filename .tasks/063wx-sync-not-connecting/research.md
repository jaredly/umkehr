# Notes-with-auth sync connection research

Date: 2026-07-17

## Finding

The reported error is most likely a development-only React Strict Mode lifecycle bug in
`NoteEditor`, not a Vite proxy or Bun WebSocket connectivity failure.

`examples/notes-with-auth/src/client/main.tsx:9-13` mounts the app under `StrictMode`. On a new
development mount, React runs an effect setup, immediately runs its cleanup, and then runs setup
again. `NoteEditor` creates a WebSocket synchronously in its effect and unconditionally closes it
in cleanup (`src/client/NoteEditor.tsx:51-55` and `:88-91`). The first socket is normally still in
`CONNECTING` when that Strict Mode cleanup calls `close()`. Chrome then reports exactly:

```text
WebSocket is closed before the connection is established.
```

That aborted first socket also reaches the component's generic `error` listener, which sets
`Unable to connect to document sync.` (`NoteEditor.tsx:87`). Strict Mode then creates a second
socket. The second socket can open and set `connected` to true, but its `open` handler does not
clear the error left by the first socket (`NoteEditor.tsx:57-60`). The result can therefore show a
working/Saved socket and a persistent connection-error notice at the same time.

The sequence when a document is opened in development is:

1. The first effect creates WebSocket A.
2. Strict Mode's probe cleanup sets `socket.current` to `null` and closes A while it is connecting.
3. The second effect creates WebSocket B and stores it in `socket.current`.
4. A's asynchronous error handler still calls `setError(...)`; it does not check whether A is the
   current socket or whether its effect has already been disposed.
5. B opens and syncs normally, but only sets `connected`; the stale error remains rendered.

This also explains why it happens consistently when opening a document while the broader app and
HTTP APIs appear healthy.

## Why the proxy/server is not the primary cause

The intended development routing is internally consistent:

- The client constructs `/sync` on the browser-visible origin, so the reported
  `ws://localhost:5173/sync?...` URL is expected (`NoteEditor.tsx:51-55`).
- Vite proxies `/sync` to `http://127.0.0.1:${AUTH_SERVER_PORT}` with `ws: true`
  (`vite.config.ts:3-15`).
- Bun listens on that configured host/port, prepares the authenticated upgrade, and calls
  `server.upgrade` for `/sync` (`src/server/index.ts:34-50`).
- The runtime rejects an upgrade before WebSocket establishment only for an untrusted origin,
  missing document ID, missing session, or missing document access
  (`packages/crdt-server-with-auth/src/runtime.ts:123-150`). The default trusted origins include
  both `localhost:5173` and `127.0.0.1:5173`
  (`examples/notes-with-auth/src/server/exampleConfig.ts:32-39`).

As a verification, the existing authenticated document Playwright test passes. It creates a user
and document, opens the editor, saves through the socket, reloads, and observes the saved value
(`tests/e2e/account-documents.spec.ts:42-50`). I ran that test on 2026-07-17 and it passed. This is
strong evidence that the second WebSocket and the proxy/server path work.

The passing test does not disprove the report. It waits for `Saved` and persisted content, but it
does not assert that the error notice is absent, fail on browser console errors, or count the
authenticated editor's WebSocket attempts. Its only socket count applies later to the anonymous
public viewer (`account-documents.spec.ts:66-79`).

## Recommended change

Keep `StrictMode`; make the connection effect safe under its setup/cleanup probe.

The smallest complete approach is:

- defer WebSocket construction until the next task and cancel that deferred setup in cleanup;
  Strict Mode's first cleanup then occurs before WebSocket A exists, so only the second setup opens
  a connection;
- track whether an effect instance has been disposed and/or check `socket.current === ws` in every
  socket callback before mutating React state;
- clear the connection error when beginning a current connection attempt and when the current
  socket opens;
- in cleanup, clear the deferred setup, detach or invalidate callbacks, clear `socket.current` only
  when it still refers to that effect's socket, and close a socket that was actually created.

Simply ignoring errors after cleanup would remove the visible notice but retain Chrome's aborted
connection diagnostic. Simply clearing the error in B's `open` handler has an ordering race: A's
error can arrive after B opens and restore the stale notice. Simply removing `StrictMode` would hide
the lifecycle defect and discard its other development checks.

An alternative is a small connection manager outside the component that owns socket lifecycle and
deduplicates subscribers. That is unnecessary for this single editor unless reconnect/backoff or
cross-view socket reuse is also desired.

## Test coverage to add

Add a focused client test that renders `NoteEditor` inside `StrictMode` with a controllable
WebSocket fake. It should prove that:

- the Strict Mode probe does not leave an attempted socket that reports an error;
- only the live effect instance may change `connected`, `saved`, or `error` state;
- an error from a disposed socket is ignored even if it arrives after the replacement opens;
- a real current-socket failure still renders `Unable to connect to document sync.`; and
- unmount closes the live socket.

Extend the Playwright editor flow to collect page errors/console errors and assert that no
connection error notice is visible after the editor reports `Saved`. Counting `/sync` attempts for
the authenticated editor would make the Strict Mode regression especially explicit.

No existing client component-test harness was found under `examples/notes-with-auth`; adding one may
be more setup than the fix itself. If that is undesirable, the Playwright assertion is the minimum
regression coverage, though a unit-level lifecycle test would be more deterministic.

## Secondary observations

- `error` is never cleared anywhere in `NoteEditor`. A genuine transient failure would therefore
  remain visible even if a later connection mechanism were added and succeeded.
- There is currently no reconnect or retry behavior after an actual socket close/error. The editor
  remains offline until it is remounted or the page reloads.
- The `close` handler reports only policy close code `1008`; other server/proxy closures show
  `Offline` without a reason (`NoteEditor.tsx:83-87`). Browser WebSocket APIs also do not expose an
  HTTP rejection body, so server logging or a health diagnostic is needed to distinguish 401, 403,
  and proxy/backend failures during upgrade.

## Open questions

1. Should this task only remove the false Strict Mode error, or should it also add automatic
   reconnect/backoff for real development and production disconnects?
    - let's do reconnect/backoff
2. When a real connection fails and later recovers, should the error notice disappear
   automatically, or should the UI retain a history/status indication?
    - yes on recovery the error should disappear
3. Is a new client unit-test setup acceptable for this example, or should regression coverage stay
   in the existing Playwright suite?
    - unit test is probably fine
4. Should browser console errors fail the notes-with-auth E2E suite generally? Doing so would catch
   this class of issue, but third-party/authentication warnings may need explicit filtering.
    - no not right now
