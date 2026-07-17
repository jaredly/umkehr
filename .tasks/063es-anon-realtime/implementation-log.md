# Implementation log

Date: 2026-07-17

## Phase 1: Shared app and snapshot primitives

- Started: added data-only CRDT document clone/hydration/validation helpers and a generic branch
  materializer to `@umkehr/crdt-app`.
- Added a single authenticated-notes `CrdtAppDefinition` with a static schema safe for both Vite
  and Bun; this avoids requiring a Typia transform in the browser build.
- Added a schema-version/fingerprint-aware server app registry.
- Final-audit fix: serialized snapshot validation originally accepted any array of required leaf
  plugin descriptors. It now requires an exact match with the app schema context and rejects
  serialized plugin implementations, with invalid meta/pending/schema cases covered by tests.
- Workaround: the first pnpm run attempted an automatic dependency refresh and failed without a
  TTY. An approved offline install then found `dosido` missing from the local store, so the
  workspace install was completed with network access. No dependency versions were intentionally
  changed beyond the new workspace edges.

## Phase 2: Snapshot persistence

- Added migration `003_branch_snapshots.sql`, a server snapshot service, startup reconciliation,
  and mutation hooks for creation, updates, forks, renames, merges, imports, and migrations.
- Snapshot payloads contain a serialized materialized CRDT document plus artifact manifests; raw
  events and artifact data are excluded.
- Snapshot generation runs inside the existing SQLite event/import/migration transactions. A
  focused test verifies that snapshot failure rolls an event append back.
- Bug found: document creation already creates `main` in `AccessService`, so branch existence could
  not be used as a proxy for snapshot existence. Added an explicit snapshot-row check to backfill
  the initial row without rematerializing on every later schema validation.

## Phase 3: Public HTTP and authentication boundaries

- Made document listing and all sync protocol messages authentication-required. Authenticated
  users still receive effective public or explicit access through the existing access service.
- Added exact public branch snapshot and fingerprinted artifact routes with GET/HEAD, ETags, 304s,
  ten-minute Cloudflare freshness, browser revalidation, and uniform `no-store` failures.
- Public responses bypass credentialed CORS/session handling and are invariant to caller cookies.

## Phase 4: Anonymous snapshot client

- Replaced the anonymous document-list/WebSocket flow with an exact document+branch snapshot
  loader using `credentials: omit`.
- Added serialized CRDT validation/hydration, separately fetched artifact validation, minute-scale
  jittered polling, visibility pause/resume, conditional ETags, and bounded retry backoff.
- Added a dedicated read-only viewer with snapshot freshness language and updated desktop/mobile
  E2E links to include `branch=main`.
- Bug found: the first retry implementation closed over the initial React snapshot state and could
  replace a valid view after a later transient failure. Replaced it with effect-local successful
  load tracking so the last valid snapshot remains visible.
- Scope note: the existing architecture-server materializer returns full local history and supports
  undo checkpoints. The new data-only helper returns a materialized document, so the existing API
  was retained instead of forcing it through a behaviorally narrower compatibility wrapper.

## Phase 5: Cloudflare and operator documentation

- Updated the access model to distinguish unlisted anonymous snapshots from authenticated realtime
  reads and documented exact document+branch links and separately cached artifacts.
- Added narrowly scoped Cloudflare Cache Rule guidance, staging checks, and the accepted ten-minute
  public-to-private edge-staleness window. Cloudflare configuration cannot be verified locally.

## Final verification

- Issue found: Playwright reused a fixed SQLite path containing a pre-registry document whose old
  schema fingerprint is intentionally unsupported. Startup reconciliation failed closed as
  designed. Changed the E2E harness to use a per-run temporary database path so tests are isolated
  without weakening the production compatibility check.
- Workaround: sandboxed Bun listener creation reports `EADDRINUSE` even on confirmed-free ports.
  The browser suite must run with its approved unsandboxed command. The Vite proxy now honors
  `AUTH_SERVER_PORT`, and Playwright uses a per-run high port; normal development still defaults to
  `8790`.
- Bug found in the first E2E assertion: the prior authenticated page could include its sign-out
  socket lifecycle, and a fresh Vite page always has an HMR WebSocket. The public checks now use a
  fresh browser context and assert specifically that no application `/sync` socket opens.
- Passed: `@umkehr/crdt-app` (4 tests + typecheck), architecture server (24 tests + typecheck),
  authenticated server (34 tests + typecheck), production Vite build, Playwright E2E (1 test), and
  `git diff --check`. Payload inspection found no public event arrays, grants, sessions, user IDs,
  or inline artifact data.
