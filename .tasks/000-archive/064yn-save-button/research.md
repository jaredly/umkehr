# Research: Save Button in `notes-with-auth`

Date: 2026-07-18

## Conclusion

The Save button is not a CRDT requirement and does not follow the established
`react-crdt-architecture-server` editing model. It exists because `notes-with-auth` was built with
an example-owned React/WebSocket client instead of the reusable React server architecture. The
original editor kept the textarea value only in React state and did not create a CRDT update until
Save was clicked. The current in-progress offline work moves that checkpoint from "send to the
server" to "commit to IndexedDB and the outbox," but it still leaves the user responsible for
committing edits.

The expected convention is automatic local commit: an accepted editor mutation should immediately
update the local CRDT history, enter the durable outbox, persist in IndexedDB, and synchronize in
the background. Connectivity should affect only whether the outbox is acknowledged, not whether
the edit can be saved. The Save button and the `Unsaved` state should therefore be removed.

There are real reasons that `ServerApp` cannot simply be dropped into this example unchanged, but
they do not justify the manual-save behavior or a second long-term replica/sync implementation. The
right architectural direction is to extract or parameterize the headless client machinery from
`@umkehr/react-crdt-architecture-server` so both authenticated and unauthenticated shells use it.

## What the Save Button Does

### Committed baseline (`HEAD`)

The committed editor is an online-only handwritten protocol client
(`examples/notes-with-auth/src/client/NoteEditor.tsx` in `HEAD`):

- The textarea is initialized to an empty React state value.
- Typing only sets `text`, `dirty`, and `saved` in memory.
- Save is disabled unless the WebSocket is open.
- Clicking Save constructs a root-string `{op: 'set'}` update and sends it directly as
  `clientUpdate`.
- Only a server `ack` changes the UI back to saved.
- There is no browser replica or durable outbox in the committed client.

In that implementation, Save is both the CRDT-update boundary and the network-send boundary. An
edit can be lost by navigation, reload, or failure before the button is clicked. This is ordinary
form behavior layered over a CRDT protocol, rather than the repository's local-first CRDT
convention.

### Current in-progress offline implementation

The working tree for `.tasks/063x3-offline-support` improves the durability model but deliberately
retains the button as an "editor checkpoint":

- `NoteEditor.updateText` still changes only React state and marks it unsaved
  (`examples/notes-with-auth/src/client/NoteEditor.tsx:54-58`).
- Clicking Save calls `saveLocalText`, then asks the sync controller to flush
  (`NoteEditor.tsx:60-67`).
- `saveLocalText` advances the HLC, creates a whole-string root-set update, applies it to local CRDT
  history, appends it to `pendingUpdates`, and writes the document to IndexedDB
  (`src/client/localDocuments.ts:149-163`).
- `noteSync` sends the first pending update when connected and removes it only after `ack`
  (`src/client/noteSync.ts:142-171`).

This is a material improvement over the committed baseline: Save no longer requires the backend,
and a saved update survives reload. It still has the product behavior in the task: text entered
since the last click is an in-memory draft and is lost on reload or navigation. The tests explicitly
encode clicking Save as required for offline persistence and synchronization.

## Established Server-Architecture Convention

`@umkehr/react-crdt-architecture-server` has no document Save action. Its normal mutation path is:

1. The React CRDT editor applies the local command and updates its current history.
2. The provider calls its `save` callback for the new history.
3. The transport publishes the generated CRDT updates.
4. `useServerSync` appends each update as an unrecorded branch event.
5. It persists the replica to IndexedDB and then flushes pending events when connected.
6. A server acknowledgement marks the event recorded.

The relevant implementation is
`packages/react-crdt/src/react-crdt.tsx:600-622`,
`packages/react-crdt-architecture-server/src/useServerSync.ts:800-841`, and
`packages/react-crdt-architecture-server/src/useServerSync.ts:1250-1254`. The package README states
the same flow explicitly under Synchronization and Offline Behavior
(`packages/react-crdt-architecture-server/README.md:41-92`).

The important distinction is between **local durability** and **remote acknowledgement**. Editing
is immediate in both online and offline modes. UI status may report local persistence, pending
sync, offline state, or acknowledgement, but the user never decides when a normal edit becomes a
CRDT update.

## Why the Example Diverged

The current `NoteEditor` path was added when the authenticated example was extracted into its
current package layout on 2026-07-17 (commit `68c27d9a`). The example currently depends on
`@umkehr/crdt-app` and the server-only `@umkehr/crdt-server-with-auth`; it does not depend on
`@umkehr/react-crdt`, `@umkehr/react-crdt-app`, or
`@umkehr/react-crdt-architecture-server` (`examples/notes-with-auth/package.json:26-37`). Its README
also says that the reusable authenticated package contains no client and the example owns the UI
(`examples/notes-with-auth/README.md:1-6`).

The repository does contain genuine integration mismatches:

- The reusable browser architecture speaks protocol v3; the authenticated runtime speaks v4.
- `ServerApp` owns a demo nickname-login flow, document manager, app shell, and its own browser
  session identity. The authenticated app must instead use Better Auth sessions, document grants,
  anonymous local documents, sign-out deletion, and account-scoped caches.
- The authenticated document list adds authorization metadata (`read`/`write`/`admin`, public
  visibility, revocation) that the generic browser replica does not currently model.
- The current `authenticatedNotesApp` is only a data-side `CrdtAppDefinition<string>`, not a full
  React app/runtime registration suitable for `ServerApp`.
- The generic client currently chooses its server URL from
  `VITE_UMKEHR_SERVER_HTTP_URL`; notes-with-auth uses same-origin `/sync` through Vite and relies on
  the authenticated cookie during upgrade.

Those constraints explain why direct reuse of the full `ServerApp` shell was not a small change.
They do not explain the manual Save decision: the example could still have followed the same
immediate-local-update convention.

The protocol split is also smaller than the version number suggests. A direct diff of
`examples/react-crdt-server/src/protocol.ts` and
`packages/crdt-server-with-auth/src/protocol.ts` shows the same message union with version literals
changed from 3 to 4. The other protocol-file difference removes the v3 `<user>:<session>` actor
parsing rule in favor of accepting a nonempty opaque actor; authenticated ownership is enforced by
the upgrade/runtime and actor-session records. This is strong evidence that protocol/client
sharing is practical.

## Reinvented Machinery

The in-progress offline work reproduces a narrower version of existing architecture behavior:

| Concern | Existing implementation | Authenticated example implementation |
| --- | --- | --- |
| IndexedDB replica | `react-crdt-architecture-server/src/persistence.ts` | `notes-with-auth/src/client/localDocuments.ts` |
| HLC and pending events | `useServerSync` branch events with `recorded: false` | `clock` plus `pendingUpdates` |
| Catch-up cursor | branch `lastSeenEventIndex` | document `lastSeenEventIndex` |
| Reconnect/flush/ack | `useServerSync` | `noteSync.ts` |
| CRDT materialization | shared CRDT history helpers | the same helpers called directly |
| Local/remote documents | `ServerApp` replica/document classification | `App.tsx` plus local record scopes |

The authenticated version adds useful product-specific behavior that the generic client does not
have: account scopes, explicit anonymous adoption, access revocation, remote-only downloads,
account cache deletion, and backup policy. Those should be adapters/policies around shared replica
and sync machinery, not reasons to duplicate HLC, outbox, catch-up, acknowledgement, migration,
and protocol parsing.

The current example implementation is also intentionally much narrower: it only handles `main`
branch update events and whole-string state. It does not carry the generic client's branch,
migration, stale-work review, artifact, presence, or complete protocol behavior. Maintaining both
clients will make their semantics drift further.

## Recommended Direction

### User-visible behavior

Remove Save and commit each accepted text change automatically:

- Apply the root-string CRDT update immediately.
- Append it to the durable local outbox and persist the updated history without requiring a socket.
- Let the sync controller flush automatically after persistence and on reconnect.
- Derive status from actual state, for example `Saving locally`, `Pending sync`, `Synced`,
  `Saved locally`, or `Sync disabled`. Do not expose `Unsaved` as a normal document state.
- Preserve the existing whole-string LWW CRDT semantics. This task does not need a text-CRDT
  redesign.

A naive `void saveLocalText(...)` call from every `onChange` is unsafe because concurrent
read-modify-write operations can read the same IndexedDB record and complete out of order. The
editor/repository needs one serialized mutation pipeline (or the shared synchronous in-memory
replica plus ordered persistence used by the architecture transport). Remote flushing can remain
asynchronous, but local update ordering and the HLC must not race.

### Architecture

Use a two-stage change if scope needs to stay controlled:

1. Fix the behavior in the current example by replacing the button checkpoint with a serialized
   automatic local mutation path. This closes the data-loss/product gap immediately.
2. Extract a headless server-replica client from `react-crdt-architecture-server` and migrate the
   example-local repository/sync code onto it.

The shared client should accept policy/configuration rather than own a whole app shell:

- WebSocket URL/factory and protocol version;
- authenticated session identity and durable CRDT actor/session identity;
- document-list metadata and access capability callbacks;
- local document scoping and sign-out deletion policy;
- unknown-document provisioning/import callback;
- authorization/revocation errors; and
- optional presence, branches, migrations, and stale-work review UI.

`ServerApp` can remain the unauthenticated demo shell over that core. `notes-with-auth` can keep its
Better Auth and access-management UI while using the same replica, transport, persistence, and
protocol implementation. The wire message definitions should likewise have one source of truth;
authentication should be an authorization policy around the transport rather than a copied
protocol schema.

## Open Questions

1. Should the next implementation be limited to removing Save safely, or should it include the
   headless client extraction? Recommendation: fix the behavior first if needed, but explicitly
   track the example-local client as temporary rather than normalizing it as a second architecture.
2. Should every textarea `input` event become a durable CRDT event, matching the current server
   architecture, or may rapid root-string updates be coalesced before persistence? Coalescing lowers
   write/event volume but creates a short data-loss window and changes event-history granularity.
3. Is the goal to reuse the full React CRDT Provider/editor path, or only the headless
   replica/transport layer? Recommendation: share the headless layer; forcing the authenticated UI
   into `ServerApp` would couple unrelated login and document-management concerns.
4. Should protocol v4 remain a distinct wire version if its message schema is otherwise identical
   to v3? If the version represents stronger authenticated actor semantics, can the message types
   still be shared with the enforcement selected server-side?
5. Where should account scope, access level, visibility, and revocation live: in a generic replica
   metadata extension or in a notes-with-auth adapter keyed by `docId`? A typed metadata extension
   is likely more reusable, but its persistence and account-isolation rules need definition.
6. What is the desired status immediately after a keystroke while the IndexedDB write is still in
   flight? `Saving locally` is accurate; showing `Saved locally` before the transaction completes is
   not.
7. Should pending whole-string root updates all be retained in history, or can unacknowledged
   consecutive updates from the same actor be compacted? Any compaction must preserve HLC,
   acknowledgement idempotency, and the intended observable history semantics.
