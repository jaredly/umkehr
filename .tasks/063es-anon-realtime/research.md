# Anonymous document delivery research

Date: 2026-07-17

## Recommendation

Stop admitting anonymous clients to `/sync`. Serve anonymous readers from a dedicated, cacheable
HTTP snapshot endpoint and have the public document view poll that endpoint at a modest interval.
Keep authenticated readers, writers, and admins on the existing WebSocket path.

A concrete first version should be:

1. Add `GET /api/public/documents/:docId/snapshot`. It must not resolve a session or vary its body
   by cookies. It returns a document only when `document_metadata.public = 1` at the time the
   origin handles the request.
2. Return one self-contained protocol-versioned envelope containing public metadata, schema
   identity, branches, artifacts, and all events needed to hydrate the document. Build it from a
   consistent SQLite read rather than composing unconstrained queries that can observe different
   revisions.
3. Give successful responses an `ETag` and separate browser and CDN policy, initially along these
   lines:

   ```http
   Cache-Control: public, max-age=0, must-revalidate
   Cloudflare-CDN-Cache-Control: public, max-age=30, stale-while-revalidate=30
   Content-Type: application/json
   ```

   This makes a polling browser contact the CDN rather than reuse its own old response, while an
   edge may serve a snapshot for about 30 seconds and serve it stale for up to another 30 seconds
   while it refreshes asynchronously. The exact intervals are a product decision.
4. Add a narrowly matched Cloudflare Cache Rule making only the public snapshot path eligible for
   caching and respecting the origin TTL. Cloudflare does not cache JSON by default, so headers
   alone should not be the deployment plan. Do not make all of `/api/*` cacheable.
5. Poll approximately every 30 seconds with jitter, immediately refresh when the page becomes
   visible again, and stop polling while it is hidden. Use `credentials: "omit"`. Treat `304` as
   unchanged and retain the rendered document. The public UI should say when the snapshot was last
   refreshed rather than claim it is realtime or “connected.”
6. Make anonymous WebSocket upgrades fail even for public documents. Resolve the session first and
   return `401` when it is absent; then apply the existing effective-access check. This keeps the
   requested distinction precise: authenticated users with effective read access can retain
   realtime updates.
7. Return `Cache-Control: no-store` for private/missing documents and all errors. Never cache a
   `404`, `403`, or redirect from this endpoint.

This removes one long-lived server connection and one broadcast recipient per anonymous reader.
Popular public reads collapse to roughly one origin request per edge location per freshness
window, while sites without Cloudflare still get correct polling and conditional HTTP behavior.

## What exists now

### Anonymous reads are realtime WebSocket reads

- The public page is selected by `?doc=<id>` only when there is no authenticated session
  (`src/client/App.tsx:20-30`). It first fetches the complete visible-document list and finds the
  requested ID in the browser (`App.tsx:613-629`). There is no single-document public read API.
- `NoteEditor` always opens `/sync`, including for anonymous/read-only users
  (`src/client/NoteEditor.tsx:34-58`). It subscribes from event index zero and reconstructs this
  example's note from the returned events (`NoteEditor.tsx:67-72`).
- `/sync` resolves a session, but passes a missing user through as anonymous whenever
  `effectiveAccess(null, docId)` finds that the document is public
  (`src/server/index.ts:83-102`).
- `hello` and `branchSubscribe` require only read access (`src/server/sync.ts:96-110`). A branch
  subscription reads every event after the supplied index (`sync.ts:361-368`).
- Every appended event and branch change is broadcast to every currently readable client,
  including anonymous clients (`sync.ts:371-385`, `sync.ts:459-468`). Public clients cannot write
  or use presence, but they still consume a socket, appear in the runtime client set, receive
  broadcasts, and cause an access lookup during broadcasts/revalidation.
- Making a document private closes connected anonymous sockets promptly
  (`sync.ts:481-499`). HTTP/CDN delivery cannot preserve that exact revocation behavior without
  cache invalidation.

### The current HTTP list cannot safely become the cached endpoint

- `GET /api/documents` resolves the caller's session and returns public documents plus private
  documents granted to that caller (`src/server/documentApi.ts:23-26`,
  `src/server/documents.ts:28-60`). Caching it under a shared key could expose one user's private
  document list to another user.
- The response contains a list, counts every event, and includes full artifact data. Fetching all
  public documents to open one public link creates unrelated database and response work.
- API responses pass through credentialed, origin-reflecting CORS handling
  (`src/server/index.ts:58-81`). A public cache object should instead be identical for every
  requester. It should avoid session cookies and unnecessary `Vary: Origin` cache fragmentation.
- The store already has the raw pieces needed for a snapshot: `getDocument`, `listBranches`, and
  ordered `listEventsAfter`/`listEventsThrough` (`src/server/store.ts:249-266`, `557-566`,
  `701-726`). There is not currently a public snapshot repository method or a durable whole-
  document content revision.

## Proposed HTTP contract

Suggested route:

```text
GET /api/public/documents/{percent-encoded-doc-id}/snapshot
```

Suggested successful payload shape:

```ts
type PublicDocumentSnapshot = {
    version: 1;                 // HTTP snapshot envelope version
    serverProtocolVersion: 4;  // interpretation of branches/events
    revision: string;           // opaque, changes for any public payload change
    generatedAt: string;
    document: {
        docId: string;
        title: string;
        appId: string;
        schemaVersion: number;
        schemaFingerprint: string;
        schemaFingerprintHash: string;
        branches: ServerBranch[];
        events: ServerBranchEvent[];
        artifacts?: SerializedArtifact[];
    };
};
```

The envelope should be a transport contract shared by the generic client hydration logic, not a
note-specific `{text}` response. A note-only projection would be cheap today but would make this
example's public delivery incompatible with other CRDT schemas and branch/merge semantics.

The initial implementation can serialize the existing event representation. That preserves
behavior and avoids inventing server-side materialization for arbitrary CRDT schemas. It does not
solve unbounded event-log payload growth. If large public documents are a real target, a later
compaction/checkpoint design should let a client load a materialized CRDT state plus events after
the checkpoint. CDN caching reduces origin request count, but it does not reduce payload bytes sent
to each reader.

### Consistency and revisions

The snapshot must describe one database revision. Reading branches, then independently reading
events through each branch's current tip can race with a write and produce mismatched branch tips
and events. Use a SQLite read transaction and either:

- capture each branch tip and query `listEventsThrough` to exactly that tip; or
- add one repository query/export operation that reads the complete envelope under the same
  transaction.

For the first implementation, hashing the final serialized bytes produces a correct strong
`ETag`, but it pays serialization and hashing cost on every origin revalidation. A durable
`contentRevision` incremented in the same transaction as every event append, merge, branch
mutation, import/migration, artifact change, title change, and public-visibility change is the
better long-term cache validator. A revision based only on the main branch's tip is insufficient:
branch rename/create, other branches, artifacts, migrations, and metadata also alter the payload.

`generatedAt` must be the stable creation time of that content revision, not the current time on
every request. Otherwise an unchanged document produces different bytes and a different `ETag` on
every origin revalidation. Alternatively, omit it and expose a stable `contentUpdatedAt`.

Use the exact serialized response bytes for both `GET` and validator generation so equivalent
requests cannot receive an `ETag` that describes a different body. Support `HEAD` with the same
headers; Cloudflare may turn an uncached cacheable `HEAD` into an origin `GET`.

### Cache safety requirements

- The route is public-only and fail-closed. It must use a direct `getPublicSnapshot(docId)` query,
  not `getVisible(userId, docId)` and not a session-derived authorization result.
- Its response must be byte-for-byte independent of `Cookie`, `Authorization`, user agent,
  geography, and caller origin. The browser request should omit credentials.
- Only successful `200` snapshots are cacheable. Return the same `404` shape for private and
  missing documents so the endpoint does not disclose private IDs. Explicitly mark that response,
  malformed requests, and server errors `no-store`; Cloudflare otherwise has default negative
  caching for some statuses.
- Do not emit `Set-Cookie`. Cloudflare normally bypasses caching when an origin response contains
  it under Origin Cache Control.
- Do not reuse the endpoint later for authenticated/private reads. Those require a different URL
  and `private, no-store` semantics.
- Consider whether `origin`, `actor`, timestamps, and other event fields are acceptable public
  data. Anonymous WebSockets expose the raw events today, so this is not a new exposure, but a CDN
  makes the data easier to retain and distribute.

## Cloudflare behavior and deployment

Cloudflare's current documentation says its CDN does not cache JSON by default, while a response
explicitly marked `public` with a positive freshness lifetime is cacheable. The robust setup is a
Cache Rule scoped to the exact snapshot pathname, with “eligible for cache” enabled and origin
cache control respected. See [Default Cache Behavior](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/)
and [Cache Rules](https://developers.cloudflare.com/cache/how-to/cache-rules/).

Use `Cloudflare-CDN-Cache-Control` to separate edge freshness from browser behavior. Cloudflare
gives this header precedence for its own cache and does not forward it downstream; normal
`Cache-Control` can therefore force browser revalidation on each application poll. See
[CDN-Cache-Control](https://developers.cloudflare.com/cache/concepts/cdn-cache-control/).

Do not combine `s-maxage` with `stale-while-revalidate` for this design. Cloudflare documents that
`s-maxage` implies proxy revalidation and prevents serving stale during asynchronous refresh.
Likewise, an Edge Cache TTL rule overrides origin freshness/revalidation directives. See
[Origin Cache Control](https://developers.cloudflare.com/cache/concepts/cache-control/) and
[Revalidation](https://developers.cloudflare.com/cache/concepts/revalidation/).

Validate production behavior with `CF-Cache-Status` (`MISS`, then `HIT`, then `UPDATING` or
`REVALIDATED`) and `Age`. Test with and without cookies to prove the same object is served. The
application remains correct behind another CDN or no CDN because these are standard GET/ETag
semantics and the Cloudflare-specific header is only an optimization.

## Public-to-private invalidation

This is the main product/security tradeoff. A cached public response can remain retrievable after
an admin turns the document private. With the illustrative headers above, the worst normal window
is about 60 seconds: 30 seconds fresh plus up to 30 seconds stale during refresh. A disconnected
browser may also retain already received content indefinitely; no server design can revoke bytes
already delivered.

There are three viable policies:

1. **Bounded stale exposure:** document that privacy changes take effect within the configured
   maximum, use short TTLs, and do not depend on Cloudflare credentials. This is simplest and most
   portable.
2. **Short TTL plus purge (recommended when deployed on Cloudflare):** after the database
   transaction makes a document private, purge its snapshot URL. Cloudflare supports single-file
   purge on all plans and recommends it for targeted invalidation. Treat purge failure as an
   operational alert and retain the short TTL as the security backstop. See
   [Purge cache](https://developers.cloudflare.com/cache/how-to/purge-cache/) and the
   [purge API](https://developers.cloudflare.com/api/resources/cache/methods/purge/).
3. **Immediate origin authorization:** use `no-store`/always-revalidate. This preserves immediate
   privacy checks but largely gives up the requested CDN origin-load reduction.

Purging on every document update would restore near-realtime public reads but would reintroduce
origin churn and couple every write to an external API. It conflicts with the stated goal.
Purge on public-to-private transition; let ordinary content changes age out on the polling TTL.

A versioned immutable snapshot URL plus a short-lived “latest revision” pointer can improve cache
hit rates for large bodies, but it does not eliminate the privacy issue: old immutable URLs remain
publicly retrievable after visibility is disabled. It is extra complexity and should follow only
if measurements show repeated snapshot body transfer from edge to origin is material.

## Client behavior

Split read-only snapshot rendering from realtime editing rather than teaching `NoteEditor` to
pretend HTTP polling is a WebSocket. Both paths should feed the same document-state reducer:

- authenticated path: existing hello/branch event messages and realtime updates;
- anonymous path: initial snapshot, then replacement snapshots when `revision` changes.

On each anonymous poll, send `If-None-Match` from the last successful response. Do not clear the
rendered document during refresh. Use exponential backoff after network/5xx failures, but handle a
non-cacheable `404` as “document is no longer public” and stop polling. Add small random
jitter so many tabs opened from the same link do not synchronize exactly at TTL boundaries.

The current public flow first downloads every public document summary. The snapshot response
should include the requested title/access metadata so this list fetch can be removed. Public links
then cost one cacheable request rather than one uncacheable list query plus a WebSocket handshake
and complete branch subscription.

## Implementation outline

1. Add a public snapshot type and repository/store operation with a transactionally consistent
   read and public-visibility predicate.
2. Add the dedicated handler before session-varying `/api` handlers, plus `GET`, `HEAD`, ETag,
   cache, and fail-closed error headers.
3. Require an authenticated session for `/sync`; retain the existing effective-access check after
   authentication.
4. Add a public snapshot reader/editor view and shared event-to-state hydration logic. Poll with
   validators, visibility awareness, jitter, and backoff.
5. Add optional Cloudflare purge configuration only if purge-on-private is selected. Visibility
   mutation should commit locally first; purge is an external follow-up with observable failure.
6. Document the exact Cloudflare Cache Rule and verify it against a proxied staging hostname.

## Verification

Server tests should cover:

- anonymous `/sync` rejection for public and private documents;
- authenticated public/read-granted users retaining appropriate WebSocket access;
- snapshot `200`, body, cache headers, ETag, conditional `304`, and `HEAD` parity;
- private and unknown snapshots returning indistinguishable, `no-store` failures;
- requests with different/no cookies producing the same public response;
- a write during snapshot generation never producing tips inconsistent with included events;
- title, branches, events, artifacts, migrations/imports, and visibility changing the revision;
- public-to-private transition behavior, including purge success/failure if enabled.

Browser tests should prove an anonymous public page opens without a WebSocket, updates after a
poll, retains content on `304`/transient failure, stops while hidden, and becomes unavailable after
visibility is removed. Authenticated editing should continue using realtime sync.

Deployment verification should issue repeated requests through Cloudflare and inspect
`CF-Cache-Status`/`Age`, repeat with a session cookie, wait through expiry/revalidation, and test a
public-to-private purge. Local tests cannot prove CDN configuration.

## Open questions

1. What staleness is acceptable for normal public updates: 15 seconds, 30 seconds, one minute, or
   longer? Is the bound freshness only, or freshness plus a stale-while-revalidate window?
2. When an admin makes a document private, must new requests fail immediately, or is a documented
   bounded delay acceptable? Should Cloudflare purge be required, optional, or out of scope?
3. Should authenticated users who only receive access through `public = true` get realtime sync,
   or should realtime require an explicit user grant? The recommendation preserves realtime for
   any authenticated effective reader because the task specifically calls out anonymous access.
4. Is Cloudflare the supported production deployment, and which plan/configuration constraints
   must the example target? Should the repository include Terraform/API rule configuration, or
   only deployment documentation?
5. Should public snapshots expose raw CRDT events, including actor/origin identifiers and timing
   metadata, exactly as the anonymous WebSocket does today? If not, which fields can be redacted
   without breaking CRDT/merge replay?
6. Are public documents expected to have large or long-lived event histories? If so, should this
   task include materialized checkpoints/compaction, payload limits, and compression metrics, or
   only replace realtime transport with cached full snapshots?
7. Does “periodically updated caching” mean client polling while a page is open, periodic server-
   side snapshot materialization, or both? The recommendation polls a CDN-cached origin snapshot
   first and defers stored materialization until measurements justify it.
8. Should the public snapshot include every branch and artifact, matching today's read permission,
   or only the main branch required by the current note UI?
9. Is a public document intended to be discoverable in the anonymous `/api/documents` listing, or
   only accessible to someone with its link? Removing the list fetch from the public-link path does
   not by itself change the existing discoverability behavior.
10. Should ordinary writes be visible after TTL expiry only, or should important actions have a
    manual “publish now” operation that purges/rebuilds the public snapshot?
