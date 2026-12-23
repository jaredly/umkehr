# Implementation Log: Offline-First `notes-with-auth`

## 2026-07-18

### Baseline

- Confirmed the task starts from commit `f0edfd39` on branch `server-with-auth`.
- Existing unrelated change: `.tasks/063wx-sync-not-connecting/implementation-log.md`; left untouched.
- Baseline `@umkehr/crdt-server-with-auth` tests pass: 10 files, 33 tests.
- Baseline `@umkehr/example-notes-with-auth` typecheck passes after rebuilding the server package.

### Phase 1: Actor identity and provisioning

- Added migrations for durable opaque `crdt_session` actors and idempotent document provisioning.
- Added `CrdtSessionService`; actor claims are one-way and cross-user claims are rejected.
- Protocol v4 now binds an opaque actor supplied during WebSocket upgrade to the authenticated
  socket. HLC timestamps still require that actor as their node.
- Added authenticated `POST /api/documents/import`. It validates app/schema/import structure,
  claims event actors, preserves the local title, imports history, grants creator `admin`, audits,
  and returns an idempotent result.
- Issue found: the old socket tests intentionally used message actors different from socket actors.
  Updated fixtures to test the stricter binding and added direct claim/cross-user tests.

### Phases 2-3: Local repository and editor checkpoint

- Added the versioned IndexedDB repository for complete CRDT history, durable HLC clock, pending
  updates, server cursors/events, ownership scope, and remote lifecycle state.
- Added per-document backup serialization/import and account-scope deletion operations.
- Replaced the editor's socket-owned React string with persisted CRDT history. Save commits locally
  while offline and the protocol-v4 controller catches up/flushes in the background.
- Refactored startup so signed-out/auth-pending users see the local workspace. The last confirmed
  account can open its cache while the backend is unreachable; explicit sign-out clears that
  marker and deletes account-scoped caches.
- Added explicit anonymous-document adoption, remote-document Download, and import/export actions
  to the document list.
- Issue found: one browser-wide anonymous actor would bind every unselected document when only one
  was adopted. Workaround/fix: anonymous documents receive separate durable actors; downloaded
  account documents use a per-account actor.
- Issue encountered: adding the direct CRDT workspace dependency caused pnpm to rebuild
  `node_modules`; offline install lacked the `dosido` tarball. Restored dependencies with an
  approved online `pnpm install --no-frozen-lockfile` and updated the lockfile.
- Deviation: reused shared CRDT history/materialization concepts but kept the protocol-v4 storage
  controller example-local because `react-crdt-architecture-server` is currently coupled to
  protocol v3 and its demo UI. This avoids copying its full `ServerApp` shell.
- Checkpoint verification: server tests (11 files/36 tests), client tests (2 tests), and example
  typecheck pass.
- Browser bug found: React StrictMode disposed the first sync controller while it awaited IndexedDB,
  but the async connect path did not recheck disposal afterward and opened a duplicate socket.
  Added a post-load lifecycle check; the Playwright connection-count assertion covers it.

### Phase 4: Provisioning and adoption

- Completed explicit per-document adoption after login. Local records remain anonymous until the
  idempotent server import succeeds; success preserves the document ID, title, history, actor IDs,
  grants the user `admin`, and changes the local record to account scope.
- Provisioning failures remain retryable and do not discard or rewrite the local copy.
- Server integration coverage verifies idempotent replay, title/history preservation, admin access,
  and atomic rejection when another user already owns an actor.

### Phase 5: Sync and deliberate download

- Added the protocol-v4 example sync controller with persisted cursors, catch-up, stable pending
  updates, acknowledgement, reconnect backoff, online wake-up, and terminal revocation handling.
- Remote-only rows can be downloaded without navigation; opening a remote-only row uses the same
  download path. A downloaded record is not reported complete until branch events are persisted.
- Added an explicit repository convergence test for the existing whole-string LWW behavior.
- Bug found by the revocation browser flow: an initial catch-up callback could replace dirty editor
  text before Save, causing the late server value to be persisted. Fixed by keeping dirty text
  authoritative until the IndexedDB commit completes; added a component regression test.

### Phase 6: Sign-out, revocation, and account boundaries

- Explicit sign-out now completes remote sign-out before deleting data. Account documents and the
  account actor setting are deleted in one IndexedDB transaction; anonymous documents remain.
- Subsequent anonymous documents generate fresh per-document actor UUIDs, so no claimed account
  actor can be reused after sign-out.
- Pending account edits open an accessible confirmation with Cancel and per-document Export actions.
  A failed remote sign-out preserves the cache and account marker.
- A live `1008` or authoritative successful document-list omission marks a cached record revoked,
  stops retries, retains local editing, and removes server-only controls.
- Added a two-account Playwright flow that downloads a shared note, observes live revocation, edits
  and reloads the retained local copy, and exports it.

### Phases 7-8: Backup and UI states

- Added versioned, validated per-document JSON export/import with explicit replacement confirmation
  on local ID collision. Server-backed imports retain their account scope and cannot be offered for
  provisioning under another account.
- Moved Export into a Lucide overflow menu and added document-list Import. Statuses now distinguish
  local save, pending sync, synced, backend unavailable, and revoked/sync-disabled states.
- Issue found in the first backup implementation: server-backed archives were converted to
  anonymous scope on import. Fixed to retain the originating account boundary and require a matching
  authorized account before sync resumes.
- Test-environment issue: dispatching the global `Event` object failed under JSDOM because it did
  not belong to the window. The repository now dispatches `new window.Event(...)`.

### Verification and tooling notes

- Final server package: 12 test files / 37 tests pass; typecheck passes.
- Final example package: server tests plus 2 client files / 8 client tests pass; typecheck and
  production build pass.
- Shared `react-crdt-architecture-server`: 6 files / 24 tests pass; typecheck passes.
- Playwright: 4 flows pass, covering authenticated sync, remote download without navigation,
  offline anonymous reload, explicit adoption, account-cache deletion, public/mobile rendering,
  overflow Export, and live revocation with retained local edits.
- Tooling issue: the in-app browser connector failed to initialize with `Cannot redefine property:
  process`; Playwright screenshots and assertions were used for visual/browser verification.
- Tooling issue: a sandboxed focused Playwright invocation reported misleading `EADDRINUSE` errors
  for ephemeral ports. The approved package `test:e2e` command was used for authoritative runs.
- Dev-script issue: forwarding Vite `--host` through the parallel Bun `dev` script was interpreted as
  extra task names. Started the server/client scripts independently on alternate ports instead.

### Follow-up: Login-time adoption prompt

- User feedback showed that the inline local-document section was too easy to miss and did not read
  as a prompt to synchronize after login, even though explicit provisioning worked.
- Replaced it with a focused login-time dialog that identifies browser-only documents and offers a
  per-document **Sync to account** action plus **Not now**. Upload remains explicitly opt-in.
- Follow-up feedback also identified that browser-only records were visually mixed into the account
  list after authentication. Split the workspace into explicit **Local documents** and **Account
  documents** sections and retained a per-row Sync action after the dialog is dismissed.
- Passkey issue found: the alternate manual dev URL used `127.0.0.1:5175` while WebAuthn was
  configured for the `localhost` RP and a different exact origin. Browsers report RP/origin failure
  through the same `NotAllowedError` path as cancellation, which Better Auth surfaced as "auth
  cancelled." Reconfigured the manual server for `http://localhost:5175`, added a diagnostic for
  the default unsupported `127.0.0.1` origin, and made genuine cancellation/no-credential errors
  actionable.
