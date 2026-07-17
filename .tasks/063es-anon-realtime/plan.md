# Plan: Cached Anonymous Branch Snapshots

## Goal

Replace anonymous realtime document access in `examples/react-crdt-server-with-auth` with
non-discoverable, cacheable HTTP reads of one materialized branch at a time.

At completion:

- anonymous callers cannot list documents or connect to `/sync`;
- authenticated callers retain the existing document list and realtime access;
- a public link identifies both a document and a branch;
- `GET /api/public/documents/:docId/branches/:branchId/snapshot` returns one serialized,
  materialized `CrdtDocument` and no event log or other branches;
- every branch of a public document is readable when its IDs are known;
- artifact manifests are present in snapshots, while artifact payloads use separately cacheable
  public URLs;
- successful public responses are shared-cache-safe and fresh at Cloudflare for 600 seconds;
- private, missing-document, missing-branch, and missing-artifact responses are indistinguishable
  non-cacheable `404`s;
- snapshot rows are authoritative for the accepted branch tip when the origin serves them; and
- turning a document private does not call Cloudflare purge. The accepted cache TTL is the privacy
  transition's stale window.

## Scope Decisions

- Keep public visibility document-wide. Do not add per-branch ACLs.
- Keep public access unlisted. Do not add an anonymous document list, branch list, or metadata
  endpoint.
- Use a serialized `CrdtDocument`, not application state alone and not events.
- Add a server-side registry of data-only `CrdtAppDefinition`s. Do not trust writer-uploaded
  snapshots as the primary representation.
- Materialize and store snapshots for private documents too. Public visibility is checked at read
  time; prebuilding private snapshots makes a later public toggle immediately ready at the origin.
- Use synchronous/transactional snapshot maintenance for the first implementation. Do not add a
  background queue until measurements show it is needed.
- Use a ten-minute CDN TTL as a policy, not a hard end-to-end freshness guarantee. Do not add
  stale-serving directives.
- Do not add Cloudflare API credentials, purge calls, Workers, or Terraform in this task.
- Keep full artifact payloads in the existing authoritative `documents.artifactsJson` storage for
  now. The change is to public delivery, not necessarily normalized artifact persistence.

## Proposed Contracts

### Public branch snapshot

```text
GET|HEAD /api/public/documents/{docId}/branches/{branchId}/snapshot
```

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
    artifacts: ArtifactManifestEntry[];
};
```

The serialized payload stored in SQLite should be the complete stable response body. This keeps
the payload, `generatedAt`, revision, metadata, branch name/tip, and artifact manifest on one
revision and makes HTTP serving a lookup rather than per-request materialization.

### Public artifact

```text
GET|HEAD /api/public/documents/{docId}/artifacts/{artifactId}/{fingerprintHash}
```

The fingerprint in the path prevents a changed artifact from overwriting the cache key referenced
by an older snapshot. Return one `SerializedArtifact` envelope. Verify that the requested ID and
fingerprint match the current stored artifact before returning a cacheable response.

### Cache headers

Successful snapshot and artifact responses:

```http
Cache-Control: public, max-age=0, must-revalidate
Cloudflare-CDN-Cache-Control: public, max-age=600, must-revalidate
Content-Type: application/json
ETag: "..."
```

All public endpoint failures:

```http
Cache-Control: no-store
```

No response may vary by session, cookie, authorization header, origin, user agent, or geography.
Do not emit `Set-Cookie` or credentialed CORS headers from these routes.

## Phase 1: Establish Shared App And Snapshot Primitives

### Define the authenticated-notes app once

1. Add a data-only shared module under the example, such as `src/app/authenticatedNotes.ts`.
2. Define the note state type, initial state, Typia schema/validator, schema version, tag key,
   schema fingerprint/hash, and `CrdtAppDefinition` in that module.
3. Replace the duplicated client literals (`authenticated-notes`, schema version, and fingerprint)
   with values from the shared definition.
4. Add the required workspace dependencies to the example package. Keep server imports data-only;
   the Bun server must not need to import a React component to register an app.
5. Add a small `ServerAppRegistry` keyed by app ID plus schema version/fingerprint identity, so a
   server can retain definitions needed to read an older document while a migration is pending.
   Reject duplicate identities and expose a typed lookup against a stored document. The registry
   may separately identify the current definition for new-document creation.
6. Register the authenticated-notes definition during server startup. Reject create/import/
   migration payloads for unregistered or schema-incompatible apps before they can create a
   snapshot the server cannot materialize.

### Reuse and harden repository snapshot helpers

1. Export a direct serializable-document clone helper from `@umkehr/crdt-app` instead of cloning a
   whole local history just to use `.doc`.
2. Add or expose a data-only validator/hydrator for an untrusted serialized `CrdtDocument` using a
   `CrdtAppDefinition`'s state validator, schema, tag key, and leaf plugins. Consolidate with the
   equivalent peer/local-first validation where practical rather than adding a third divergent
   validator.
3. Move or extract the generic CRDT branch materializer into a data-only package surface (prefer
   `@umkehr/crdt-app`) accepting `CrdtAppDefinition`. Keep a compatibility export from
   `@umkehr/react-crdt-architecture-server` for its existing consumers. The Bun server should not
   need a React architecture package to materialize data.
4. Add a helper on that data-only surface that accepts branch descriptors/events without requiring
   client persistence fields that the algorithm does not use.
5. Add an example adapter from the SQL server's branch descriptors and events to the generic branch
   materializer. It must preserve:
   - fork ancestry through `sourceBranchId`/`forkEventIndex`;
   - merge events and their `sourceThroughEventIndex`;
   - event IDs/HLC timestamps used for deduplication; and
   - deterministic event-index ordering.
6. Keep SQL record conversion in the example; only the topology/event materialization belongs in
   shared packages.

### Phase 1 tests

- The shared note app's calculated schema identity matches every create/hello/update payload.
- The registry rejects unknown, duplicate, and schema-mismatched apps.
- A serializable document round-trips through clone, JSON encoding, validation, and hydration.
- Invalid state, meta, pending updates, schema context, and required leaf plugins fail validation.
- SQL-shaped direct updates, forks, and merges materialize to the same document as the existing
  architecture fixtures.

### Phase 1 verification

- `@umkehr/crdt-app` and `@umkehr/react-crdt-architecture-server` tests/typechecks pass, including
  the compatibility export.
- The authenticated example typechecks with one source of truth for app/schema identity.
- No server source imports a React renderer or browser-only module.

## Phase 2: Persist And Maintain Branch Snapshots

### Add the migration

Create `003_branch_snapshots.sql` with a table equivalent to:

```sql
create table branch_snapshots (
    docId text not null,
    branchId text not null,
    throughEventIndex integer not null,
    schemaVersion integer not null,
    schemaFingerprintHash text not null,
    revision text not null,
    generatedAt text not null,
    payloadJson text not null,
    primary key (docId, branchId),
    foreign key (docId, branchId)
        references branches (docId, branchId) on delete cascade
);
```

Do not put `public` in this table. Visibility remains authoritative in `document_metadata`, and
the same row is maintained while a document is private.

### Add snapshot ownership

1. Add a focused `BranchSnapshotRepository` for row reads/upserts/deletes and a
   `BranchSnapshotService` for materialization and payload construction.
2. The service should load the registered app, document metadata/schema/artifact manifest, all
   branch topology required for fork/merge resolution, and the target branch's current tip under a
   consistent SQLite transaction.
3. Materialize the target branch, clone its current `CrdtDocument` into the serializable format,
   and construct the complete public response payload without artifact `data` fields.
4. Set `generatedAt`, canonically serialize the semantic payload without its `revision` field, and
   compute the revision with SHA-256 or an equivalently collision-resistant digest. Then insert
   that revision and store the final stable response bytes. This avoids hashing a field that
   contains its own hash while ensuring the ETag changes whenever the representation changes. Do
   not reuse the non-cryptographic FNV artifact helper as a response-body validator.
5. Store `generatedAt` once with the revision. If reconciliation finds an existing row with the
   same semantic payload, reuse its exact payload bytes, timestamp, and revision rather than
   rewriting it.
6. Install the snapshot only if branch tip and schema identity still match what was materialized.
   Retry on a concurrent mutation rather than storing a mismatched tip/body pair.

### Integrate every mutation path

Restructure store transactions as needed so a content mutation and its affected snapshot update
commit together. If snapshot generation fails, fail/roll back the mutation rather than leave an
untracked stale row.

Maintain snapshots for:

1. Document creation: create the initial `main` snapshot.
2. Client update: rebuild the target branch after the event is accepted.
3. Branch creation: create the new branch snapshot at its fork point.
4. Branch rename: rebuild that branch payload even though its tip is unchanged.
5. Merge: rebuild the target branch using merge-aware materialization.
6. Import/replace: replace snapshots for all imported branches and remove rows for branches no
   longer present.
7. Schema migration upload: rebuild every migrated branch with the newly registered schema.
8. Document title change, if/when supported: rebuild every branch because title is in each payload.
9. Artifact replacement/import: rebuild every branch manifest; artifact data stays outside the
   snapshot payload.
10. Document deletion/branch deletion: rely on foreign-key cascade and add an explicit test.

Changing only `public` does not rebuild snapshots because visibility is not in the payload. A
newly public document can immediately expose its already-maintained branch rows at the origin.

### Startup reconciliation

1. After migrations and registry setup but before accepting requests, reconcile existing
   documents.
2. For this example's first implementation, rebuild all registered documents/branches. This is
   simple, repairs rows after an interrupted old deployment, and is acceptable for the documented
   single-process example.
3. Fail startup with a clear operator error if an existing document refers to an unregistered or
   incompatible app. Do not silently serve an old snapshot.
4. If startup cost later becomes material, replace the full rebuild with persisted dirty/
   generation metadata in a separate change.

### Phase 2 tests

- Migration application remains idempotent and enables the new table/FKs.
- Creation produces a main-branch snapshot with initial materialized state.
- Direct updates update only the target branch row and tip.
- Fork snapshots contain their source state through the fork event index.
- Merge snapshots contain the selected source state without exposing merge/event records.
- Rename changes payload/revision without changing `throughEventIndex`.
- Import/replace and migration rebuild all branches and remove obsolete rows.
- Artifact changes update manifests/revisions but never inline artifact `data`.
- Private documents maintain snapshots.
- Snapshot failure rolls back the associated mutation.
- Startup reconciliation creates missing rows and rejects unknown app/schema identities.
- Repeated reads of an unchanged row preserve exact payload bytes and revision.

### Phase 2 verification

- Server store, migration, sync, import, and migration tests pass.
- Foreign-key checks report no violations.
- A database inspection shows one snapshot row per document branch and no raw event array in
  `payloadJson`.

## Phase 3: Enforce Auth Boundaries And Add Public HTTP Reads

### Remove anonymous discovery/realtime access

1. Change `GET /api/documents` from `sessionForRequest` to `requireSession` and return only the
   authenticated caller's existing visible list semantics.
2. Require a non-archived authenticated session before upgrading `/sync`. Return `401` without a
   session even when the document is public.
3. Keep the effective-access check after authentication so authenticated users with explicit or
   public read access retain realtime reads.
4. Update authorization tests that currently assert anonymous public WebSocket access.

### Add a dedicated public handler

1. Add `publicDocumentApi.ts` and dispatch its exact routes before the session-varying account and
   document APIs.
2. Parse and percent-decode document, branch, artifact, and fingerprint path segments safely.
   Reject empty, malformed, or excessive-length IDs with the same non-cacheable public `404`.
3. For branch snapshots, perform one origin visibility check and one stored snapshot lookup.
   Return the exact stored JSON bytes; do not rematerialize per GET.
4. Support `GET`, `HEAD`, and `If-None-Match`. A matching validator returns `304` with the same
   cache policy/ETag and no body. `HEAD` returns GET-equivalent status and headers without a body.
5. For artifacts, check public visibility, locate the exact current artifact by ID and
   fingerprint, return one `SerializedArtifact`, and derive a stable ETag from its serialized
   bytes/fingerprint.
6. Return the same small `404` payload with `Cache-Control: no-store` for private/missing document,
   branch, artifact, or fingerprint. Apply `no-store` to malformed requests and 5xx responses too.
7. Set the agreed 600-second Cloudflare header and browser revalidation header only on successful
   public objects and their `304`s.
8. Do not pass these responses through `withCors`; they are same-origin, credentialless objects
   and must not acquire `Access-Control-Allow-Credentials`, reflected origins, or `Vary: Origin`.

### Explicitly accept stale visibility changes

1. Do not call Cloudflare when `public` changes.
2. Do not add cache tags solely for invalidation. A cache tag may be omitted because no purge flow
   consumes it.
3. Document that an edge may continue returning a previously public snapshot/artifact until its
   ten-minute freshness expires, and that previously delivered bytes cannot be revoked.
4. Keep origin behavior immediate: once private, an origin miss/revalidation returns the
   non-cacheable `404`.

### Phase 3 tests

- Anonymous `GET /api/documents` and `/sync` fail with `401`.
- Authenticated list, public effective reads, explicit readers, writers, and admins retain the
  expected WebSocket behavior.
- A known public document/branch returns exactly one stored snapshot and no list/events/siblings.
- Every branch of a public document is readable by exact ID.
- Private/missing document and missing branch/artifact/fingerprint responses are indistinguishable
  `no-store` `404`s.
- Cookies and authorization headers do not change a public response body, ETag, or cache headers.
- GET/HEAD/conditional `304` behavior and headers match.
- Artifact payloads are absent from snapshots and available only through the fingerprinted public
  artifact URL.
- No public response has `Set-Cookie`, credentialed CORS, or `Vary: Origin`.
- Toggling private blocks an origin request immediately without invoking an external purge.

### Phase 3 verification

- All Bun server tests and typecheck pass.
- Manual `curl` requests show stable ETags and the agreed cache headers.
- `rg` finds no anonymous/session-optional path in `/api/documents` or `/sync`.

## Phase 4: Build The Anonymous Snapshot Client

### Add exact branch routing

1. Require both `doc` and `branch` query parameters before selecting the public view. A lone
   `doc` parameter must not trigger document listing or a default-main lookup.
2. Update generated/shared public links to include `branch=main` for the current note editor. Keep
   the route generic so future branch UI can link its active branch ID.
3. Preserve the normal sign-in screen when neither parameter is present; show a public-link error
   when only one is present.

### Add a read-only public viewer

1. Split anonymous display from the WebSocket-backed `NoteEditor`. Do not add an HTTP mode to the
   existing socket lifecycle.
2. Fetch only the exact public snapshot with `credentials: "omit"`.
3. Validate the response envelope, app ID/schema identity, and serialized `CrdtDocument` with the
   Phase 1 helpers before rendering.
4. Hydrate the document against the registered client app definition and render its materialized
   state read-only.
5. Fetch each artifact referenced by the manifest from its fingerprinted public URL, validate it,
   and load it into the app artifact store. The authenticated-notes app currently has no artifacts,
   so add focused unit coverage with an artifact-bearing fixture rather than inventing note UI.
6. Show document title, branch name, read-only status, and snapshot generation/refresh status. Do
   not show connected/saved/realtime language.

### Refresh behavior

1. Poll approximately once per minute with small random jitter. Most polls should be Cloudflare
   hits during the 600-second edge freshness window.
2. Send/reuse ETags for conditional refresh. On `304` or an unchanged revision, preserve all
   rendered state and artifact objects.
3. Pause timers while the document is hidden. On visibility regain, refresh if the normal poll is
   due.
4. Keep the last valid snapshot visible through transient network/5xx failures and retry with
   bounded exponential backoff.
5. On the public `404`, stop polling, discard public artifact fetches, and show that the branch is
   unavailable.
6. Guard every request against stale component effects so changing URL IDs or unmounting cannot
   install an older response.

### Phase 4 tests

- A valid `doc`+`branch` link makes one snapshot request, no document-list request, and no
  WebSocket connection.
- Missing one ID shows an error without guessing `main`.
- The serialized document hydrates and renders the expected read-only note.
- The viewer retains state on `304`, unchanged revisions, and transient failures.
- A changed revision replaces state and artifact references without layout reset beyond the
  affected content.
- Polling pauses/resumes with page visibility and backs off after failures.
- A `404` transitions to unavailable and stops further polling.
- Authenticated editing still opens `/sync`, saves, reloads, and receives realtime updates.
- Desktop and mobile public-link E2E cases include `branch=main` and remain visually usable.

### Phase 4 verification

- Playwright observes zero anonymous WebSockets and zero anonymous `/api/documents` requests.
- Existing authenticated account/document E2E behavior passes.
- Public desktop/mobile screenshots have no connected/saved wording and no overlapping content.

## Phase 5: Cloudflare And Operator Documentation

1. Update the example README's access table and deployment section:
   - public means unlisted read access by exact document+branch link;
   - anonymous reads are materialized snapshots, not realtime/event access;
   - all branches inherit document public visibility;
   - artifacts use separate fingerprinted objects; and
   - visibility changes may remain readable at an edge for the cache TTL.
2. Document a Cloudflare Cache Rule matching only:
   - `/api/public/documents/*/branches/*/snapshot`; and
   - `/api/public/documents/*/artifacts/*/*`.
3. Configure those paths as eligible for cache while respecting origin cache control. Explicitly
   warn against a catch-all `/api/*` rule or Edge Cache TTL override.
4. Document staging checks using `CF-Cache-Status`, `Age`, `ETag`, requests with/without cookies,
   expiry after 600 seconds, and public-to-private origin behavior.
5. Note that local tests cannot prove Cloudflare configuration and no purge integration exists.

### Phase 5 verification

- README commands and route examples match the implementation.
- A proxied staging run shows `MISS` then `HIT`, identity-independent cache objects, and
  revalidation after expiry.
- A public-to-private test documents the accepted edge-stale behavior and confirms the origin
  denies once contacted.

## Final Verification

Run from the repository root:

```sh
pnpm --filter @umkehr/crdt-app test
pnpm --filter @umkehr/crdt-app typecheck
pnpm --filter @umkehr/react-crdt-architecture-server test
pnpm --filter @umkehr/react-crdt-architecture-server typecheck
pnpm --filter @umkehr/example-react-crdt-server-with-auth test
pnpm --filter @umkehr/example-react-crdt-server-with-auth typecheck
pnpm --filter @umkehr/example-react-crdt-server-with-auth build
pnpm --filter @umkehr/example-react-crdt-server-with-auth test:e2e
```

Also run `git diff --check` and inspect the final public snapshot/artifact payloads to confirm they
contain no event arrays, sibling branch metadata, grants, sessions, user IDs, or inline artifact
data.

## Completion Criteria

The task is complete when an anonymous browser can open a known public document/branch, render its
validated materialized `CrdtDocument` and separately fetched artifacts through cacheable HTTP, and
refresh without ever listing documents or opening a WebSocket. Authenticated workflows must remain
realtime, every mutation path must maintain authoritative branch snapshots, all public failures
must fail closed without caching, and the Cloudflare configuration/staleness contract must be
documented and verified as far as the available environment permits.
