# Research: Offline Support for `notes-with-auth`

Date: 2026-07-17

## Summary

This requires changing the browser from a thin authenticated server client into a durable local
replica. The document list, document contents, local changes, and upload status must live in
IndexedDB and render without waiting for authentication or the API. Authentication should add
remote discovery and synchronization to that already-working local workspace; it should not gate
the workspace itself.

The repository already has most of the generic client machinery in
`@umkehr/react-crdt-architecture-server`: persisted replicas and pending events, immediate local
edits, reconnect, event catch-up, idempotent retry, and import of a replica unknown to the server.
The preferred direction is to adapt/extract that implementation for the authenticated protocol v4
rather than build a second note-specific queue in `NoteEditor`.

There is one important server blocker. Protocol v4 can import an unknown document and grant its
authenticated importer `admin`, but `prepareSyncUpgrade` rejects a user with no existing grant
before the socket opens. Consequently that import path is currently unreachable for a locally
created document. The server needs a safe provisioning/import operation before ordinary sync can
begin.

## Why the Current App Is Online-Only

### Startup and navigation

- `App` calls Better Auth's `useSession` and shows only a loading screen while it is pending. A
  failed/unavailable session request cannot lead to the private workspace
  (`examples/notes-with-auth/src/client/App.tsx:31-48`).
- A definite signed-out state renders only `SignInScreen`; there is no anonymous workspace.
- Opening a `?doc=` URL first downloads `/api/documents` and searches the remote list. It never
  consults local storage (`App.tsx:235-244`).
- Account-only calls for passkeys and sessions begin whenever `AccountWorkspace` mounts. These do
  not need to block documents, but today account and document ownership are combined in the same
  component (`App.tsx:180-206`).

### Document list and creation

- `DocumentsPage` starts with an empty in-memory array and replaces it only from
  `GET /api/documents` (`App.tsx:466-479`).
- Creating a document is `POST /api/documents`, followed by another remote list request. No local
  record is created first (`App.tsx:481-498`).
- The remote response is the only source of title, access level, visibility, and list statistics.
  Nothing is retained for a later offline launch.

### Editing and synchronization

- `NoteEditor` starts with an empty string, immediately opens a WebSocket, and always subscribes
  from event index zero (`examples/notes-with-auth/src/client/NoteEditor.tsx:41-78`).
- Text lives only in React state. A reload, unmount, or failed initial socket loses the current
  local view and any unsent edit.
- Save is disabled unless the socket is open. It sends directly to the socket and has no durable
  outbox (`NoteEditor.tsx:98-119`, `:132-135`).
- The `Saved` boolean means an `ack` was observed during this mount; it is not derived from a
  durable pending-event set.
- There is no reconnect loop. A socket close changes the label to `Offline`, but does not make the
  editor meaningfully usable offline.

### Offline reload

There is no service worker, web app manifest, or app-shell cache in the repository. IndexedDB is
enough when the page is already loaded and only the API is unavailable. If "open offline" includes
a fresh navigation/reload with the origin unreachable, the built JS/CSS/HTML must also be cached by
a service worker (or served by a separately available static host). This is a distinct requirement
from document persistence.

## Existing Reusable Architecture

`packages/react-crdt-architecture-server` already models the desired local-first data flow:

- `persistence.ts` stores an identity and complete per-document replicas in IndexedDB. A replica
  includes branch histories, server cursors, events, unrecorded pending events, schema metadata,
  artifacts, title, and update time.
- `useServerSync.ts` applies local CRDT updates immediately, appends unrecorded events, persists
  before flushing, catches up from `lastSeenEventIndex`, and marks events recorded after an ack.
- Unknown server documents cause a complete `serverDocumentImport` upload.
- `ServerApp.tsx` combines local replica summaries with the remote document list and can create a
  blank local replica without contacting the server.
- Its README explicitly defines the local replica as durable and editable while the server is
  unavailable.

It cannot be used unchanged:

- The reusable client currently speaks protocol v3; `crdt-server-with-auth` speaks protocol v4.
- It owns a demo-local user/session identity, while this app must use a Better Auth session for
  every server operation and must also work before a user exists.
- Its IndexedDB currently has one browser-wide identity and keys replicas only by `docId`. The auth
  product needs an explicit policy for anonymous drafts, account-owned cached documents, and
  sign-out/account switching.
- The example's current editor is a handwritten whole-string protocol client, not a
  `ServerApp`/`useServerSync` consumer.
- The authenticated list shape adds `public` and `accessLevel`, which must be cached separately
  from CRDT state and reconciled with remote metadata.

The best long-term shape is one protocol/client implementation shared by authenticated and
unauthenticated server examples, with authentication supplied as connection/session callbacks.
A smaller first implementation can adapt the existing persistence and sync modules into
`notes-with-auth`, but duplicating them should be treated as temporary.

## Required Client Model

Use IndexedDB rather than `localStorage`: replicas and event logs can grow, writes should be
transactional, and the existing architecture already uses the `idb` package.

At minimum persist:

- `docId`, locally chosen title, app/schema fingerprints, creation/update timestamps;
- local lifecycle: `local-only`, `provisioning`, `synced`, `sync-error`, or `access-revoked`;
- cached remote metadata: last known access level, public flag, and last successful authorization;
- the complete materializable main-branch CRDT history (or snapshot plus event log);
- last seen server event index;
- a durable, ordered, idempotent outbox of local updates;
- enough identity/clock state to produce unique HLC timestamps across reloads;
- an ownership/scope field so account switching cannot accidentally expose another account's
  cached remote list.

The UI should load this repository first and render immediately. A remote list request, when an
authenticated connection is available, then reconciles in the background:

1. Upsert remote metadata.
2. Preserve locally cached documents absent from the response, but distinguish local-only,
   offline-unverified, and revoked/removed states instead of silently deleting them.
3. Start synchronization for opened documents (and optionally pending local documents in the
   background).
4. Never make remote listing a prerequisite for opening a known local `docId`.

Creating a document should generate a UUID, initialize and persist the local replica, add it to the
local list, and open it immediately. This exact path should be used signed in or signed out. Being
signed in only determines whether provisioning can begin immediately.

## Authentication State

The root needs to separate `local workspace state` from `remote account state`:

- Load the local repository independently of `useSession`.
- Render local documents and allow local creation even when the session is pending, absent, or
  unreachable.
- Treat session resolution as `checking`, `authenticated`, `signed-out`, or `unreachable`; network
  failure is not equivalent to a confirmed sign-out.
- Show account settings and remote-only actions only while authenticated.
- On login, claim/provision eligible anonymous local documents, then refresh remote discovery.
- On logout, stop sockets and account API calls, but follow an explicit product policy for cached
  document visibility; do not infer that policy accidentally from Better Auth state.

A stable browser/device ID should identify pre-login local activity. After login, new protocol
envelopes must use the authenticated user/session actor expected by
`validateMessageIdentity`. Pre-login events may retain their original CRDT/HLC origins inside an
imported log; the server should record the authenticated user as importer/creator for audit and
access control.

## Server Provisioning Change

Today `prepareSyncUpgrade` requires existing access
(`packages/crdt-server-with-auth/src/runtime.ts:123-150`). Yet `serverDocumentImport` explicitly
allows an authenticated user to import a missing document and grants that user access
(`sync.ts:261-280`). The upgrade check prevents reaching `unknownDocument` and the import handler.

Recommended fix: add a dedicated authenticated HTTP import/provision endpoint rather than weaken
the general WebSocket access gate. For example, `POST /api/documents/import` should:

- require an active authenticated user and trusted origin;
- validate the app id and schema against the server app registry;
- accept title plus the complete validated replica/import payload;
- enforce explicit request/event/artifact size limits;
- in one transaction create document metadata, branches/events/artifacts, and the creator's
  `admin` grant;
- reject a `docId` already owned by someone else with `409`, never replace it;
- be safely retryable after a lost response. A retry by the same creator must either return the
  already-created result or transition to normal merge/sync, not invoke replace-import;
- return the canonical document metadata so the client can mark provisioning complete and open
  the ordinary authorized WebSocket.

The current import type has no title, and `ServerStore.importDocument` uses `docId` as the title
and `imported` as the size label (`packages/crdt-server-with-auth/src/store.ts:399-465`). The import
contract must carry local metadata or the provisioning endpoint must create metadata separately.

An alternative is to let an authenticated socket upgrade when the document does not exist, then
permit only `hello` and one create-import operation until access exists. That can work, but it adds
a provisional socket authorization state and race handling to every message path. The HTTP
transaction is simpler to secure and test.

## Reconnect and Reconciliation

For a cached server document:

1. Materialize and edit the local history immediately.
2. Connect with the cached `lastSeenEventIndex` when authenticated.
3. Download later server events and merge/apply them locally.
4. Persist the merged result.
5. Flush pending local events using stable HLC timestamps; retries must be idempotent.
6. Mark each event recorded only after its server ack is durably reflected locally.

Do not overwrite the editor with the "latest server string" when reconnecting. The current
`branchEvents` handler does exactly that, which would discard offline work. Reconciliation needs to
run through the CRDT history/materialization logic used by the reusable server architecture.

If access was revoked while the client was offline, offline editing necessarily remains possible
until reconnect. The server must reject further reads/writes, and the client should stop retrying,
mark the cache revoked, and explain that local changes were not uploaded. Revocation cannot erase
bytes already stored on an offline device; that is an inherent limitation, not something the sync
protocol can guarantee.

## Text Conflict Semantics

`AuthenticatedNoteState` is a string and every save sends `{op: 'set', path: [], value: text}`.
Thus two clients editing while disconnected do not merge text: one whole-string LWW value wins by
timestamp. Durable offline editing can be implemented without changing this, but it will not
provide credible collaborative note semantics when offline edits diverge.

Before calling the feature complete, decide whether this example only demonstrates last-writer
wins notes or should adopt a character/block text CRDT. If it remains LWW, the UI and tests should
make the conflict behavior explicit. If it should preserve both users' concurrent text edits,
changing the note state/editor operations is part of this work, not a persistence detail.

## Suggested Implementation Sequence

1. Introduce a tested IndexedDB document repository and local document summary model. Render its
   contents independently from auth and merge remote summaries in the background.
2. Make create/open/edit local-first. Persist every accepted local edit and derive saved/pending
   status from the durable outbox.
3. Port or share the protocol-v4 form of `useServerSync`, including reconnect, catch-up,
   idempotent flush, and schema validation.
4. Add the authenticated import/provision endpoint and login-time upload of local-only documents.
5. Add ownership/account-switching and revoked-access behavior.
6. Add an app-shell service worker if hard reload with the web origin offline is in scope.
7. Update UX and automated tests for offline, pending, syncing, synced, provisioning failure, and
   revoked states.

## Test Coverage Needed

- Signed out and online: create, edit, close, reload, and reopen a local-only document without any
  document/auth API dependency after the app shell loads.
- Server unavailable with a previously cached authenticated document: load the local list, open,
  edit, reload, and retain pending work.
- Reconnect: receive remote events, preserve local offline edits, upload pending events once, and
  converge across two browser contexts.
- Login adoption: create multiple anonymous documents, log in, provision each on the server with
  the original title/content, obtain `admin`, and avoid duplicates across retries/reloads.
- Remote discovery: remote-only documents appear online; cached/local documents remain visible
  when listing fails.
- Direct `?doc=` navigation opens a cached document without `/api/documents`.
- Account switch/sign-out behavior matches the chosen storage policy and never lists another
  account's cache unintentionally.
- Revocation while offline: edits remain local, reconnect is denied, retries stop, and the local
  state is not silently discarded.
- Collision/race: importing an existing inaccessible `docId` cannot overwrite it.
- Storage failure/quota and corrupt-record handling fail per document without blanking the entire
  workspace.
- If hard-offline reload is required, a Playwright service-worker test loads once, takes the
  origin/API offline, reloads, and edits the cached document.
- Concurrent offline text edits assert the explicitly chosen LWW or text-CRDT behavior.

## Open Questions

1. Does "open offline" require a full browser reload/navigation with the web server unreachable,
   or only continued use of an already-loaded tab while the API/WebSocket is down? The former
   requires app-shell/service-worker work.
    - for now I mean if the backend (sync) server is offline, not the frontend (static) server
2. After explicit sign-out, should cached server documents remain visible/editable on that device,
   be hidden until the same account signs in, or be deleted? This is a product/security decision.
    - delete
3. When a different account signs in on the same browser, should anonymous documents be offered
   for adoption automatically, require confirmation, or remain device-local?
    - offered
4. Should all anonymous local documents upload automatically on login, or should users choose
   which ones become server-backed? The task wording suggests automatic upload, but failure and
   quota behavior still need UX.
    - explicit choice
5. Is whole-document LWW acceptable, or must concurrent offline text edits merge at character or
   block granularity?
    - the notes crdt currently has a single string lww. respect the crdt.
6. Which server-backed documents should be mirrored proactively for offline use: only documents
   that have been opened, every document in the remote list, or a user-controlled subset? A list
   response alone does not contain document content.
    - have a button on the docs list for 'downloading a doc' without having to open it
7. How should local edits be handled after server access is revoked: retain/export a private local
   copy, offer "duplicate as local document", or hide/delete it after warning?
    - retain local copy with notes that sync has been disabled
8. Are local titles editable offline, and if so, what is their conflict rule? The current title is
   server metadata rather than CRDT state.
    - not editable offline
9. What storage limits and eviction behavior are acceptable? Browser storage is not guaranteed
   permanent; important offline data may warrant `navigator.storage.persist()` and visible backup
   or export support.
    - let's have an export/import button for manual backup of a single document (probably in a dropdown menu)
10. Should an uploaded anonymous document's audit/history preserve the anonymous device actor, or
    should imported events be attributed to the newly authenticated account in user-facing
    history while retaining original CRDT actor IDs internally?
    - so ideally we'd have 'sessions' (the CRDT actor ID, HLC actor) that are associated with 'users'. So the anonymous session could get associated with the newly logged-in user.
