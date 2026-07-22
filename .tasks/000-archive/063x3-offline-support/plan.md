# Plan: Offline-First `notes-with-auth`

## Goal

Make `examples/notes-with-auth` usable when the backend API/sync server is unavailable:

- locally persisted documents can be listed, opened, and edited;
- documents can be created without an account;
- local changes survive reloads and synchronize after reconnection;
- anonymous documents can be explicitly adopted after login and created on the server;
- remote documents can be downloaded for offline use without opening them; and
- each document can be exported and imported as a manual backup.

The static frontend is assumed to remain available. Service-worker/app-shell caching is not part of
this work.

## Product Decisions

- Keep the existing string LWW CRDT. Offline support must respect its whole-document conflict
  semantics rather than introduce a text CRDT.
- Anonymous documents are not uploaded automatically. After login, offer an explicit adoption
  choice per document (with a multi-select/bulk confirmation if useful).
- A different account may adopt anonymous documents only after explicit confirmation.
- Explicit sign-out deletes locally cached server-backed documents for that account. Device-local
  anonymous documents remain.
- A document whose access is revoked remains as a local copy, clearly marked with synchronization
  disabled.
- Server-backed titles are not editable offline. Local-only documents receive a title at creation;
  title synchronization remains server metadata.
- Remote documents are cached only when opened or when the user invokes a Download action from the
  document list.
- Export/import is per document and lives in the document overflow menu.
- CRDT actors are durable sessions associated with users. An anonymous session is associated with
  the account when its document is adopted; its existing HLC actor identity is not rewritten.

## Non-Goals

- Loading the HTML/JS/CSS while the static origin itself is offline.
- Automatically mirroring every remote document.
- Character-level merging of concurrent note edits.
- Offline access-management, invitations, account settings, public visibility changes, or remote
  title changes.
- Remotely deleting bytes already stored on an offline device after access revocation.

## Target Architecture

The browser document repository is the source of truth for the workspace. Authentication and the
backend add remote discovery, provisioning, and synchronization.

```text
React workspace
    |
    +-- IndexedDB document repository
    |     document metadata and ownership scope
    |     CRDT branch history/materialized state
    |     server cursors
    |     durable pending-event outbox
    |     durable CRDT session/clock identity
    |
    +-- Better Auth session (optional)
    |     remote list and account actions
    |
    +-- authenticated provisioning HTTP API
    |     local-only -> server-backed + admin grant
    |
    +-- authenticated protocol-v4 WebSocket
          catch-up, pending-event flush, live updates
```

Prefer sharing the existing persistence/materialization/sync logic in
`@umkehr/react-crdt-architecture-server`. Extract configurable, UI-independent pieces where
necessary instead of implementing a second queue in `NoteEditor`. The reusable sync engine should
accept protocol URLs, authentication/connection state, actor credentials, and document metadata
as inputs; neither package should depend on Better Auth directly.

## Persisted Client Model

Introduce a versioned IndexedDB schema for the authenticated example or evolve the shared server
replica database with explicit scopes.

Persist a browser-level CRDT session:

```ts
type LocalCrdtSession = {
    sessionId: string; // opaque UUID and HLC node/actor id
    userId?: string;   // set after the server associates it
    createdAt: string;
    updatedAt: string;
};
```

Persist each document as a complete local replica plus product metadata:

```ts
type LocalDocumentRecord = {
    docId: string;
    appId: string;
    title: string;
    scope: {kind: 'anonymous'} | {kind: 'account'; userId: string};
    remoteState: 'local-only' | 'provisioning' | 'synced' | 'sync-error' | 'revoked';
    accessLevel?: 'read' | 'write' | 'admin';
    public?: boolean;
    downloaded: boolean;
    lastAuthorizedAt?: string;
    createdAt: string;
    updatedAt: string;
    replica: PersistedServerReplica<string>;
};
```

The exact storage shape may normalize summaries and replicas into separate stores, but these
invariants must hold:

- a local edit and its pending event are committed before it is reported as saved locally;
- HLC/session state survives reloads so event IDs are never reused;
- pending events retain stable HLC timestamps across retries;
- corrupt records are isolated per document;
- account scope is queryable/deletable transactionally on sign-out; and
- IndexedDB migrations never clear valid replicas as a routine upgrade strategy.

## Phase 1: Durable Actor Sessions and Protocol v4 Identity

Purpose: make pre-login CRDT actors retainable after adoption without rewriting timestamps.

### Server schema

- Add a `crdt_session` migration in `packages/crdt-server-with-auth/src/migrationData.ts`, with at
  least:
  - opaque `sessionId` primary key;
  - nullable `userId` foreign key;
  - `createdAt`, `updatedAt`, and optional `claimedAt`;
  - an index by `userId`.
- Treat an unassociated session as anonymous. Association is one-way: once claimed, it cannot be
  moved to another user.
- Add repository/service methods to register a session, associate an anonymous session with the
  authenticated user, and verify that a claimed actor belongs to the authenticated user.
- Reject an attempted claim when the session is already associated with another user.

### Protocol and runtime

- Change protocol v4 actor validation from the encoded `userId:sessionId` convention to an opaque
  stable session ID.
- Keep `userId` as a separately authenticated envelope field. Validate it against the Better Auth
  session and validate `actor` through `crdt_session` association.
- Continue requiring `hlcTimestamp.node === actor` for `clientUpdate`.
- Bind each WebSocket to the validated actor/session during upgrade or the initial hello. Do not
  accept an arbitrary actor change on an established socket.
- Keep connection IDs separate and ephemeral for presence/socket lifecycle; do not use them as
  CRDT/HLC actor IDs.
- Update presence messages and migration locks to carry the durable actor plus an independent
  connection/session identifier where needed.
- Update protocol parsers, sync runtime tests, session revalidation, duplicate-session behavior,
  and migration-lock tests for the new identity model.

### Client identity

- Generate and persist one opaque CRDT session UUID before the first anonymous edit.
- Use it as the HLC node for anonymous and later authenticated edits from that browser session.
- On login/adoption, associate it server-side; do not transform stored updates or timestamps.
- Decide session rotation explicitly: normal reloads reuse it; clearing site data creates a new
  one; explicit sign-out disassociates local account state but does not attempt to reassign a
  server-claimed session to another user. A new anonymous session should be created for subsequent
  signed-out work.

### Exit criteria

- An anonymous HLC update can be imported, its session can be claimed by a user, and later updates
  from the same actor are authorized for that user.
- A second user cannot claim or send events as that actor.
- Existing authenticated sync security tests still prove that message `userId` and actor identity
  cannot be spoofed.

## Phase 2: Shared Local Replica Repository

Purpose: establish durable local state without changing the UI yet.

- Expose or extract the useful non-UI pieces currently private to
  `react-crdt-architecture-server`:
  - blank replica creation;
  - replica hydration/validation and schema migration;
  - IndexedDB load/list/save/delete operations;
  - event sorting/materialization;
  - pending-event append/ack logic;
  - local summary generation; and
  - import/export serialization.
- Parameterize the database name or add scoped stores so this example does not accidentally mix
  demo identities with authenticated account data.
- Add storage-version migration code and runtime validation for all persisted records.
- Add repository operations needed by the app:
  - `listVisibleLocalDocuments(sessionState)`;
  - `createAnonymousDocument(title)`;
  - `loadDocument(docId)`;
  - `saveReplicaAndMetadata(...)`;
  - `markProvisioning/synced/error/revoked(...)`;
  - `adoptAnonymousScope(docId, userId)` only after server success;
  - `deleteAccountDocuments(userId)` in one transaction; and
  - `importDocumentArchive(...)` / `exportDocumentArchive(...)`.
- Request persistent browser storage with `navigator.storage.persist()` as a best-effort operation;
  failure must not block editing because export/import is the recovery mechanism.
- Add focused IndexedDB tests using the repository's existing browser test setup or `fake-indexeddb`.

### Exit criteria

- A blank note replica and subsequent LWW updates survive repository close/reopen.
- Pending events and HLC state survive reload and retain their IDs.
- Anonymous and per-account queries/deletes cannot cross scopes.
- Invalid data in one record does not erase or prevent listing other documents.

## Phase 3: Local Workspace Independent of Authentication

Purpose: make listing, creating, opening, and editing work with no backend dependency.

### App shell

- Refactor `App.tsx` so local repository bootstrap and Better Auth session resolution are
  independent.
- Represent remote session state as `checking`, `authenticated`, `signed-out`, or `unreachable`.
  A network failure must not be treated as a confirmed sign-out.
- Render the document workspace after local storage loads, even while auth is checking or the API
  is unavailable.
- Keep the public `?doc=&branch=` viewer route separate; anonymous local workspace routes should
  not be mistaken for public links.
- Move profile/passkey/session calls behind the authenticated Account view so they never block the
  document workspace.

### Local document list

- Replace `DocumentsPage`'s server-owned array with repository-backed state.
- Merge remote summaries into the local view when `GET /api/documents` succeeds, while preserving
  local-only and downloaded records.
- Display useful state per document: local-only, available remotely, downloaded, pending changes,
  syncing, sync disabled/revoked, and read-only.
- Open a cached `?doc=` directly from IndexedDB without first fetching `/api/documents`.
- For a remote-only summary, opening may download then open; if offline, explain that the document
  was not downloaded rather than showing an empty editor.

### Local create/edit

- Make Create generate a UUID, initialize/persist a main-branch replica, add it to the list, and
  open it immediately regardless of auth state.
- Replace the editor's React-only string and direct Save socket send with the local CRDT runtime.
- Apply string LWW updates immediately, persist them as pending events, then update the textarea.
- Treat `saved locally` and `synced` as distinct states. An offline edit can be saved locally while
  still pending upload.
- Preserve manual Save if desired by the existing UX, but Save must commit to IndexedDB while
  offline; it must not be disabled solely because the WebSocket is closed.
- Do not allow offline title edits for server-backed documents.

### Exit criteria

- With the backend stopped and the static Vite server running, a signed-out user can create, edit,
  close, reload, list, and reopen a note.
- A cached document opens by URL without document-list or sync requests succeeding.
- No unsaved edit is replaced by a late server/session response.

## Phase 4: Authenticated Provisioning and Explicit Adoption

Purpose: safely turn selected local-only documents into server documents.

### Provisioning endpoint

- Add `POST /api/documents/import` (or equivalently named endpoint) to
  `crdt-server-with-auth`.
- Require a trusted origin and active Better Auth session.
- Accept a versioned payload containing:
  - local `docId` and title;
  - app/schema metadata;
  - branches, events, and artifacts;
  - the local CRDT session IDs referenced by the replica; and
  - an idempotency/provisioning ID.
- Validate the app/schema through `ServerAppRegistry`, validate the complete import with structured
  protocol/schema validators, and enforce body/event/artifact limits.
- In one immediate SQLite transaction:
  - associate eligible anonymous CRDT sessions with the authenticated user;
  - insert the document and title metadata;
  - import branches/events/artifacts;
  - grant the creator `admin`; and
  - write an audit record and idempotency result.
- If `docId` already exists for another owner, return `409` and never replace it.
- A repeated request with the same provisioning ID and user must return the original success.
- Keep fresh-auth replace-import behavior separate; provisioning must never become an accidental
  replace operation.
- Return the canonical `DocumentSummary` so the client can switch to ordinary authorized sync.

### Adoption UX

- After a successful login/session refresh, query anonymous local documents and show a non-blocking
  adoption prompt.
- List title, local update time, and pending/local status with checkboxes. Default to no implicit
  upload; the user must confirm the selected documents.
- Provision selected documents independently so one failure does not block the rest.
- Show per-document progress and retryable errors. Preserve the anonymous record until server
  success is durably recorded locally.
- After success, change its scope to the authenticated account, store the returned access metadata,
  mark it synced, and start normal WebSocket sync.
- When a newly logged-in account differs from the previous account, use the same explicit offer;
  never silently adopt anonymous documents.

### Exit criteria

- A selected anonymous document is created once on the server with its title/content, original
  actor IDs, and an `admin` grant.
- Unselected anonymous documents remain local-only.
- Reload/retry after a lost success response does not duplicate or replace the server document.
- Actor collisions and document ID collisions fail without losing the local copy.

## Phase 5: Protocol-v4 Offline Sync and Download

Purpose: synchronize cached documents and make remote documents deliberately available offline.

### Shared sync engine

- Port/share `useServerSync` behavior against authenticated protocol v4:
  - reconnect with bounded exponential backoff and online-event wakeup;
  - hello with schema validation;
  - subscribe from each branch's persisted `lastSeenEventIndex`;
  - merge/materialize received events before displaying them;
  - persist before flushing pending work;
  - retry stable HLC events idempotently;
  - persist acknowledgements before reporting fully synced; and
  - stop on terminal authentication/access/schema errors.
- Separate the sync controller from React editor rendering so it can support document download and
  background adoption. A hook may wrap the controller, but the controller owns protocol state.
- Use the authenticated session only to enable remote operations. Local editing continues when
  authentication is unreachable or a retryable socket failure occurs.
- Preserve the existing string LWW result when local and remote offline edits conflict. Add a test
  that explicitly asserts convergence to the CRDT-selected value.

### Download action

- Add a Download icon action to remote-only rows. Use a familiar icon plus tooltip and stable
  accessible name.
- The action should open a short-lived authenticated sync controller, fetch branch metadata and
  every event/artifact needed for a complete local replica, validate/materialize it, commit it to
  IndexedDB, then close if the document is not open.
- Show progress and failure without navigating into the editor.
- Change the action to a downloaded indicator or refresh/remove-offline-copy menu as appropriate.
- Opening a remote-only document may call the same download operation before entering the editor.
- Do not consider a remote summary alone to be downloaded.

### Exit criteria

- A downloaded document opens and edits with the backend stopped after download completes.
- Reconnection catches up remote events and flushes local pending events exactly once.
- Two clients converge according to the string LWW CRDT after divergent offline edits.
- Downloading does not mount the editor or alter the current route.

## Phase 6: Sign-Out, Revocation, and Account Boundaries

Purpose: implement the decided local-data security behavior explicitly.

### Sign-out

- Before sign-out, detect pending account-scoped edits. Warn that signing out deletes cached
  server documents and offer Cancel and per-document Export before continuing.
- Stop account sync controllers and account API work.
- Complete Better Auth sign-out, then transactionally delete every local document scoped to that
  user and remove local account/session metadata.
- Preserve anonymous local documents.
- Rotate to a fresh anonymous CRDT session for future signed-out edits; never let another account
  reuse a server-associated actor.
- If remote sign-out fails because the backend is unreachable, do not silently delete or claim a
  confirmed signed-out state. Provide an explicit local-data removal action if product needs it.

### Revoked access

- Treat WebSocket `1008`/authorization failures and a successful remote list that omits a formerly
  accessible cached document as revocation candidates. Confirm via an authoritative document
  request before changing state when omission could be transient.
- Stop retries and mark the document `revoked` with synchronization disabled.
- Retain and allow editing the local copy. Label it as local and not uploading.
- Remove/disable sharing, public visibility, and other server-authorized controls.
- Offer Export from the document menu.
- Do not automatically reprovision the same `docId`; a user may import/export or deliberately
  create a separate local document later.

### Exit criteria

- Signing out deletes only that account's cached documents and preserves anonymous documents.
- A second account cannot see the first account's cached list or reuse its actor.
- Revoked documents remain readable/editable locally, never retry sync, and clearly report that
  changes are local only.

## Phase 7: Per-Document Export and Import

Purpose: provide manual recovery from browser eviction or local deletion.

- Add an overflow menu to each local/downloaded document row using Lucide icons and tooltips.
- Add Export to download a versioned JSON archive containing:
  - app/schema metadata;
  - title and timestamps;
  - complete validated replica, branches, events, pending state, and artifacts; and
  - origin metadata sufficient to explain whether it was local-only or server-backed.
- Do not export auth cookies, bearer tokens, email addresses, grants, invitation tokens, or other
  account secrets.
- Add Import at the document-list level using a file input/menu command.
- Validate archives with structured CRDT/app validators before writing anything.
- Preserve the archive `docId` when it does not conflict locally. On a local conflict, require an
  explicit Replace Local Copy confirmation; never overwrite automatically.
- Import an anonymous/local-only archive as anonymous. Import a server-backed archive as an
  offline local record that requires the matching authenticated account/access before sync; do not
  provision it as a new server document automatically.
- If schema migration is supported by the app registry, migrate before committing; otherwise show
  an actionable incompatible-schema error.
- Commit the entire imported document atomically and refresh the local list.

### Exit criteria

- Export, delete/local-clear, and import restore the same materialized note and pending-event state.
- Invalid, incompatible, oversized, and conflicting archives cannot partially overwrite storage.
- Exported files contain no authentication secrets.

## Phase 8: UI States and Accessibility

- Replace the binary Cloud/CloudOff and Saved/Unsaved labels with states grounded in durable data:
  - saved locally;
  - pending sync;
  - syncing;
  - synced;
  - backend unavailable;
  - provisioning failed; and
  - sync disabled/access revoked.
- Keep editing controls enabled whenever the local record is writable, independent of connection
  status.
- Keep remote-only controls disabled or hidden while offline, with tooltips where the reason is not
  obvious.
- Use icon buttons for Download, overflow, export, retry, and sync actions; give every icon button
  an accessible name and tooltip.
- Ensure adoption and sign-out confirmations are keyboard accessible, focus-managed dialogs.
- Do not show an error notice merely because the backend is temporarily unavailable; offline is a
  normal operating state. Surface errors that require user action.
- Update responsive styling so status text, document actions, and adoption controls fit on mobile
  without overlap.

## Phase 9: Automated and Manual Verification

### Package/server tests

- Migration tests for `crdt_session` and provisioning idempotency tables.
- Actor registration, claim, same-user retry, cross-user rejection, and spoofed-envelope tests.
- Provisioning validation, limits, document collision, atomic rollback, title preservation, admin
  grant, audit, and idempotent response tests.
- Sync tests for stable actors, reconnect, catch-up, idempotent pending upload, revocation, and
  session expiry.
- IndexedDB repository tests for migration, scope isolation/deletion, corruption, atomic writes,
  and archive import/export.

### Client component tests

- Workspace renders from IndexedDB while auth is pending/unreachable.
- Anonymous create/edit/reload works and Save commits locally while offline.
- Direct cached-document routing does not depend on the remote list.
- Adoption defaults to explicit selection and handles partial success.
- Download persists without opening the editor.
- Sign-out warning/deletion and revoked-document UI follow the decisions above.
- Export/import menus and dialogs are accessible and validate failures.

### Playwright flows

Extend `examples/notes-with-auth/tests/e2e/account-documents.spec.ts` or split focused specs:

1. **Anonymous offline persistence**
   - load the static app;
   - stop/block the backend API and WebSocket;
   - create and edit a document;
   - reload through the still-running frontend;
   - reopen and verify the text.
2. **Adoption after login**
   - create two anonymous documents;
   - log in;
   - select only one in the adoption prompt;
   - verify only it exists remotely with the same title/content and admin access.
3. **Offline authenticated edit and reconnect**
   - download/open a server document;
   - disconnect the backend, edit, and reload;
   - restart/re-enable the backend;
   - verify pending work uploads and another browser receives the LWW result.
4. **Download without open**
   - create a remote document in one context;
   - list it in another authenticated context and invoke Download;
   - disconnect the backend and open it successfully.
5. **Sign-out boundaries**
   - retain an anonymous document alongside account caches;
   - sign out and verify account caches are gone while the anonymous document remains;
   - sign in as another account and verify no cross-account cache visibility.
6. **Revocation**
   - cache a shared writable document;
   - revoke access from the owner context while the other context is offline;
   - reconnect, verify sync disables, edit locally, and export the retained copy.
7. **Backup round trip**
   - export a document, remove its local record, import it, and verify materialized content and
   pending status.

### Commands

Run targeted checks during each phase, then the complete suite:

```sh
pnpm --filter @umkehr/crdt-server-with-auth test
pnpm --filter @umkehr/crdt-server-with-auth typecheck
pnpm --filter @umkehr/react-crdt-architecture-server test
pnpm --filter @umkehr/react-crdt-architecture-server typecheck
pnpm --filter @umkehr/example-notes-with-auth test
pnpm --filter @umkehr/example-notes-with-auth typecheck
pnpm --filter @umkehr/example-notes-with-auth build
pnpm --filter @umkehr/example-notes-with-auth test:e2e
```

Manual verification should additionally cover backend stop/restart, browser reload, mobile document
rows/menus, quota/storage-denial behavior, and sign-out with pending edits.

## Completion Criteria

- The workspace and cached documents do not wait on the backend or authentication to render.
- Signed-out users can create and durably edit local-only notes.
- Selected anonymous notes are provisioned exactly once after login with preserved actor identity,
  title, content, and creator admin access.
- Opened/downloaded server documents remain usable across backend outages and reloads.
- Pending events reconnect and converge according to the existing string LWW CRDT.
- Download, explicit adoption, sign-out deletion, revoked local copies, and backup import/export all
  match the decisions above.
- Actor/user association prevents cross-user actor spoofing without rewriting anonymous HLC data.
- Client storage and server import validation fail atomically and do not silently discard local
  work.
- Package tests, server tests, typecheck, build, and Playwright coverage pass.

