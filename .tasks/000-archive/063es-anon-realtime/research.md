# Anonymous branch snapshot research

Date: 2026-07-17

## Decisions

The follow-up resolves the main product choices:

- Anonymous clients do not get realtime updates.
- Document listing is not public. Public access is by a known document and branch ID only.
- Public responses contain a materialized snapshot for one branch, not branches or event logs.
- Ten minutes of freshness is acceptable.

## Recommendation

Stop admitting anonymous clients to `/sync`. Keep the existing WebSocket path for authenticated
readers, writers, and admins. Serve anonymous readers from this dedicated endpoint:

```text
GET /api/public/documents/{docId}/branches/{branchId}/snapshot
```

The endpoint should return a stored, authoritative materialized snapshot for exactly that branch.
It must not return the document's branch list, events, grants, or any other documents. It should
return `404` with `Cache-Control: no-store` when the document is private, the document does not
exist, or the branch does not exist.

Successful responses should initially use:

```http
Cache-Control: public, max-age=0, must-revalidate
Cloudflare-CDN-Cache-Control: public, max-age=600, must-revalidate
Cache-Tag: public-document-{cache-safe-document-key}
Content-Type: application/json
ETag: "{snapshot-revision}"
```

`Cloudflare-CDN-Cache-Control` lets the Cloudflare edge keep a response fresh for ten minutes while
the browser recontacts the edge on each application refresh. `must-revalidate` prevents the edge
from deliberately serving an expired object. Do not add `stale-while-revalidate` if ten minutes is
the intended maximum cache staleness; that directive creates an additional stale window. The
client can poll the edge about once per minute with jitter and refresh when a hidden tab becomes
visible, but it should not expect the edge to expose ordinary writes before the TTL expires.

Add a Cloudflare Cache Rule that makes only the public branch-snapshot path eligible for caching
and respects the origin TTL. Cloudflare does not cache JSON by default, so the response headers
alone are not a complete deployment configuration. Do not make `/api/*`, document metadata, or
the authenticated document list eligible for shared caching.

This removes an anonymous WebSocket, broadcast recipient, and repeated access lookup per public
reader. Popular reads of one branch collapse to roughly one origin request per Cloudflare edge
location per ten-minute window.

## What exists now

### Anonymous users currently get the complete public-document path

- The anonymous page is selected by `?doc=<id>` (`src/client/App.tsx:20-30`). It calls
  `GET /api/documents`, downloads all visible public document summaries, and finds the requested
  document in the browser (`App.tsx:613-629`).
- `GET /api/documents` resolves an optional session. Without a session, its SQL returns every
  public document (`src/server/documentApi.ts:23-26`, `src/server/documents.ts:28-60`). This is the
  public discovery behavior that should be removed.
- `NoteEditor` always opens `/sync`, including for anonymous/read-only users
  (`src/client/NoteEditor.tsx:34-58`). It subscribes to `main` from event index zero and rebuilds
  this example's note from returned events (`NoteEditor.tsx:67-72`).
- `/sync` permits a missing session when `effectiveAccess(null, docId)` finds a public document
  (`src/server/index.ts:83-102`). `hello` and `branchSubscribe` require only read access
  (`src/server/sync.ts:96-110`).
- Every event and branch update is broadcast to every readable socket, including anonymous ones
  (`sync.ts:371-385`, `sync.ts:459-468`). Anonymous sockets cannot write or use presence, but they
  still consume server connection and broadcast work.

### Materialization support exists outside this example's server

The codebase has a suitable snapshot model:

- `CrdtDocument<T>` contains materialized `state`, CRDT `meta`, pending updates, and schema context
  (`packages/crdt/src/types.ts`).
- `cloneSerializableCrdtDocument` strips runtime plugin implementations while preserving a
  serializable document (`packages/crdt-app/src/document.ts`).
- Peer and local-first protocols already transmit and validate serialized `CrdtDocument`
  snapshots (`packages/peerjs/src/crdtProtocol.ts`,
  `packages/react-crdt-architecture-local-first/src/protocol.ts`).
- `materializeServerBranch` resolves update and merge events for a particular branch into a
  `CrdtLocalHistory`; its `doc` is the current materialized branch document
  (`packages/react-crdt-architecture-server/src/materialize.ts`).

The authenticated example server cannot call that function as-is. Its database stores `appId`,
schema version/fingerprint strings, branch topology, and events, but the server process has no app
definition containing the initial state, Typia schema, tag key, and leaf plugins. Correct generic
materialization needs that app definition. The existing note UI works around this by recognizing
only root `set` events and taking the latest string; that shortcut should not become the public
snapshot contract.

## Public API contract

Suggested payload:

```ts
type PublicBranchSnapshot<TState = unknown> = {
    version: 1;
    revision: string;
    generatedAt: string;
    document: {
        docId: string;
        title: string;
        appId: string;
        schemaVersion: number;
        schemaFingerprintHash: string;
    };
    branch: {
        branchId: string;
        name: string;
        throughEventIndex: number;
    };
    snapshot: SerializableCrdtDocument<TState>;
    artifacts?: SerializedArtifact[];
};
```

The response contains only the requested branch. It does not reveal `sourceBranchId`, other branch
names or IDs, the raw event history, event actors, grants, or user records. `throughEventIndex`
identifies which branch tip was materialized; `revision` changes whenever any response byte with
semantic meaning changes.

Including the serializable CRDT document rather than only `state` is preferable because it reuses
an existing repository format, retains leaf-CRDT metadata, and allows the normal client hydration
path to reconstruct plugin-backed values. The anonymous UI remains read-only and must never upload
that document or use it as proof of current server state.

Artifacts are currently document-scoped rather than branch-scoped. Include them only if public
branch rendering needs them. If included, an artifact change must update every affected public
branch snapshot revision. Large binary artifacts should remain separately cacheable resources;
duplicating them inline in every branch snapshot undermines the per-branch cache design.

### URL and disclosure behavior

- The browser-facing public link must carry both IDs, for example
  `/?doc=<docId>&branch=<branchId>`. There is no default branch lookup for anonymous callers.
- `GET /api/documents` should require a session. The signed-in document workspace can keep using it
  with private/no-store semantics.
- Do not add a public document metadata endpoint or public branch-list endpoint. The snapshot
  carries only the metadata needed to render the requested branch.
- Return the same `404` body for a private document, missing document, and missing branch. This
  avoids confirming whether a guessed document/branch pair exists.
- A known ID pair is an address, not authorization. The origin must check `public = 1` before
  returning a cacheable response.

## Producing authoritative snapshots

### Recommended: server-side app registry and stored branch snapshots

Register the supported `CrdtAppDefinition` implementations with the server by `appId`. On document
creation/import and schema migration, require the stored schema identity to match the registered
app. Use that definition plus existing branch/event data to materialize each affected branch.

Persist results in a table conceptually like:

```text
public_branch_snapshot
  docId
  branchId
  throughEventIndex
  schemaVersion
  schemaFingerprintHash
  revision
  generatedAt
  snapshotJson
  primary key (docId, branchId)
```

The stored row is a performance representation, not the source of truth for access or events.
Document visibility remains in `document_metadata`; branch topology and events remain authoritative
for editable state.

Update the stored snapshot after each accepted mutation that changes that branch's materialized
result. At minimum this includes updates, merges, import/replace, and migration. A merge can affect
the target branch without adding source events to its direct update list, so snapshot maintenance
must use the existing branch materializer rather than fold only direct update events.

The current server is a single Bun process with SQLite, so snapshot maintenance can run in that
process. Prefer incremental materialization from the previous stored `CrdtDocument` where the
operation permits it; use full `materializeServerBranch` replay for topology-changing operations
and as a correctness fallback. Write the snapshot atomically with, or immediately after under a
dirty marker from, the accepted content mutation.

The CDN's 600-second TTL should be the whole normal staleness budget. Do not independently refresh
stored snapshots every ten minutes and then cache each result for another ten minutes; that can
make readers almost twenty minutes behind. The origin snapshot should already represent the
current accepted branch tip whenever Cloudflare revalidates it.

If synchronous materialization makes writes too expensive, use a durable dirty row and a worker,
but define an operational lag target significantly below ten minutes and subtract that lag from
the CDN TTL. An in-memory debounce alone is unsafe because a process exit can leave a snapshot
permanently stale.

### Alternative: writer-uploaded snapshots

An authenticated writer could upload a materialized document with its update. This avoids loading
app definitions on the server, but it is weaker:

- the server cannot fully validate the snapshot without the app schema/plugins;
- a writer may upload a snapshot that omits concurrent events;
- every mutation path, including merge/import/migration, must provide one; and
- accepting a snapshot for a stale `throughEventIndex` needs careful compare-and-swap behavior.

Writers already have permission to alter document content, but a malformed snapshot could still
break all anonymous reads. Use writer uploads only if making the server app-aware is intentionally
out of scope, and validate schema identity, branch tip, serialized shape, and payload limits.

## Consistency and revisioning

Snapshot content, `throughEventIndex`, revision, and serialized bytes must describe the same
database state. Materialize under a consistent SQLite read, then install the row only if the
branch tip/schema generation still matches what was read. Retry when a concurrent mutation wins.

Use a stable content-derived hash or a monotonically increasing snapshot generation as the quoted
`ETag`. A durable revision is cheaper than hashing and serializing on every HTTP request because
the stored row can contain both the response bytes and its validator.

`generatedAt` must be stable for a revision. Do not set it to the current time on every GET; doing
so changes the body and defeats conditional requests. Branch rename, document title change,
schema migration, artifact change, and snapshot content change must produce a new revision even
when `throughEventIndex` is unchanged.

## Cloudflare caching

Cloudflare's current documentation says JSON is not cached by default. Configure a narrowly scoped
Cache Rule for the branch snapshot route with “eligible for cache” enabled and origin cache control
respected. See [Default Cache Behavior](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/)
and [Cache Rules](https://developers.cloudflare.com/cache/how-to/cache-rules/).

Use `Cloudflare-CDN-Cache-Control: public, max-age=600, must-revalidate` for edge freshness and
ordinary `Cache-Control: public, max-age=0, must-revalidate` downstream. Cloudflare gives its
specific header precedence and does not forward it to browsers. See
[CDN-Cache-Control](https://developers.cloudflare.com/cache/concepts/cdn-cache-control/).

Avoid an Edge Cache TTL override: it supersedes origin cache directives. Also omit
`stale-while-revalidate` and `stale-if-error` unless product explicitly accepts content older than
ten minutes. See [Origin Cache Control](https://developers.cloudflare.com/cache/concepts/cache-control/).

The response must be independent of cookies, authorization headers, origin, user agent, and
geography. The browser should fetch with `credentials: "omit"`; the route must not resolve a
session or emit `Set-Cookie`/credentialed CORS headers. Cache only `GET`/`HEAD` `200` responses.
Every error response must explicitly use `no-store`.

Validate staging with `CF-Cache-Status` and `Age`: the first request should be `MISS`, subsequent
requests `HIT`, and the first request after 600 seconds should revalidate/fetch the current stored
snapshot. Repeat with cookies present to prove the body and cache key do not vary by identity.

## Public-to-private invalidation

A ten-minute cache means an edge can otherwise return a formerly public branch for up to ten
minutes after an admin makes the document private. Purge the document's cached branch snapshots
on the public-to-private transition.

Because there is deliberately no public branch list, invalidation should not depend on enumerating
public URLs in the client. Tag every branch response with one cache-safe, non-secret document tag
and purge that tag, or purge the document snapshot path prefix. Cloudflare supports tag and prefix
purging on all current plans. Keep the ten-minute TTL as a backstop if the purge call fails, expose
purge failure operationally, and never roll back the local privacy transaction because the remote
purge failed. See [Purge cache](https://developers.cloudflare.com/cache/how-to/purge-cache/) and
the [purge API](https://developers.cloudflare.com/api/resources/cache/methods/purge/).

Do not purge on ordinary writes; that would defeat the ten-minute caching decision. Purge is also
appropriate if a branch is deleted or access policy changes so only some branches are public.
Already delivered bytes cannot be revoked from a reader's browser regardless of cache policy.

## Client behavior

Create a read-only snapshot view rather than opening `NoteEditor`'s WebSocket for anonymous users.
It should:

- require both `doc` and `branch` in the public link;
- fetch only the branch snapshot route with `credentials: "omit"`;
- validate the envelope, app ID, and schema fingerprint before hydrating the serializable CRDT
  document with the registered client app definition;
- render the requested branch without exposing branch navigation;
- retain the rendered state during conditional refreshes and transient failures;
- poll the edge around once per minute with jitter, refresh on visibility regain when due, and back
  off on network/5xx failures; and
- stop polling and show “unavailable” after the non-cacheable `404` response.

The public UI should display snapshot freshness, not a connected/realtime status. Authenticated
users continue through the normal document list and WebSocket editor. Anonymous page load no
longer calls `GET /api/documents` at all.

## Implementation outline

1. Require a session for `GET /api/documents` and `/sync`.
2. Add a server app-definition registry and reuse the existing serializable `CrdtDocument` and
   `materializeServerBranch` machinery.
3. Add stored per-branch snapshot rows, revisioning, dirty/retry behavior, and maintenance hooks
   for updates, merges, imports, migrations, metadata, and artifacts.
4. Add the exact public branch snapshot `GET`/`HEAD` endpoint with fail-closed visibility checks,
   ETag support, ten-minute Cloudflare headers, cache tags, payload limits, and `no-store` errors.
5. Add the anonymous branch snapshot client and remove its public list/WebSocket path.
6. Add Cloudflare purge integration for privacy/branch removal and document the exact Cache Rule.

## Verification

Server tests should cover:

- anonymous document listing and `/sync` rejection;
- authenticated list and WebSocket behavior remaining intact;
- exact document-and-branch routing with no default or public branch enumeration;
- public snapshot `200`, `HEAD`, ETag/conditional request, and 600-second cache headers;
- indistinguishable `no-store` `404`s for private/missing document/missing branch;
- response independence from cookies and sessions;
- snapshots containing a materialized `CrdtDocument` and no raw events/other branches;
- correct materialization for direct updates, forks, merges, imports, and migrations;
- compare-and-swap/retry behavior when a write races snapshot generation;
- snapshot revision changes for content, schema, title, branch name, and artifact changes;
- public-to-private and branch-removal cache purge success/failure behavior; and
- restart recovery for any dirty asynchronous snapshot work.

Browser tests should prove a link with both IDs opens without listing documents or opening a
WebSocket, hydrates the materialized snapshot, refreshes after the ten-minute policy, retains state
on `304`/transient failure, and becomes unavailable after visibility is removed. Authenticated
editing should remain realtime.

Deployment verification must run through a proxied staging hostname and inspect
`CF-Cache-Status`/`Age`, the ten-minute expiry, cookie-independent cache hits, and tag/prefix purge.
Local tests cannot prove the Cloudflare rule.

## Open questions

1. Does `public = true` expose every branch to someone who knows its ID, or should public access be
   configurable per branch? The requested URL is branch-specific, but the current access model is
   document-wide.
    - every branch is public
2. Should public-to-private transition require Cloudflare purge, or is the full ten-minute stale
   window acceptable for privacy changes too? The recommendation purges because visibility is a
   security action rather than an ordinary content update.
    - stale window is acceptable
3. Should artifacts be inline in each branch snapshot, referenced as separately cacheable public
   objects, or omitted from the first implementation?
    - separately cacheable public objects
4. Is adding a server-side app-definition registry acceptable, or should the example deliberately
   use writer-uploaded snapshots despite the validation and concurrency limitations?
    - yeah server-side registry is ok
5. Is the serialized `CrdtDocument` the intended meaning of “materialized snapshot,” or should the
   public contract expose only validated application state? The existing serializable document
   format is recommended because it supports schema/plugin-aware client hydration without events.
    - crdtdocument is good
6. Should ten minutes be a hard end-to-end maximum or the CDN freshness TTL? With a 600-second
   edge TTL and one-minute browser checks, an already-open page can observe a change roughly eleven
   minutes later in the worst alignment. For a hard ten-minute bound, use a shorter edge TTL (for
   example 540 seconds), keep stale serving disabled, and budget snapshot-generation lag too.
    - we don't have a hard freshness requirement. Honesty 30 minutes stale would be fine too.
