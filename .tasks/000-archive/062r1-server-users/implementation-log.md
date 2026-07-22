# Implementation Log: Authenticated React CRDT Server Example

## 2026-07-16 - Started

- Began implementation from `plan.md` using phase checkpoints.
- The repository already had unrelated modified and untracked files. They will be left unchanged.
- Phase 1 is in progress: scaffold, dependency/runtime compatibility, explicit migrations, and a
  minimal Better Auth flow under Bun.

Issues/workarounds:

- Better Auth generates its core `account` table even when password authentication is disabled.
  The generated table is retained because auth-owned schema should not be manually pruned.
- Bun SQLite returns `PRAGMA foreign_keys` under the literal `foreign_keys` column name. The first
  migration test assumed a camel-cased result and failed; the test now checks the actual result
  shape. Runtime foreign-key enforcement was enabled correctly.
- The first CORS helper return type inferred an empty object as optional header keys whose values
  could be `undefined`, which `Response` rejects at type level. The helper now explicitly returns
  `Record<string, string>`; no runtime workaround was needed.
- A fresh-session failure initially escaped a Better Auth sub-route as a server error. The passkey
  deletion wrapper now returns the same stable `fresh-auth-required` JSON contract as custom APIs.

## 2026-07-16 - Phases 1-2 Complete

- Added the standalone `examples/react-crdt-server-with-auth` workspace package without changing
  `examples/react-crdt-server`.
- Added explicit Better Auth and domain migrations, shared SQLite setup, captured/SMTP email, and
  tested magic-link/passkey compatibility under Bun.
- Implemented document access, public read, account/document invitations, last-admin protection,
  archival, same-ID reactivation, and audit events with transaction-level tests.

## 2026-07-16 - Phases 3-4 Complete

- Added magic-link/passkey sign-in, profile setup, passkey/session/email settings, fresh-auth retry,
  account archival, filtered document discovery, document creation, and admin HTTP APIs.
- Added trusted-origin credentialed CORS and stable API error responses.

## 2026-07-16 - Phase 5 Complete

- Integrated the CRDT store and protocol as authenticated protocol v4, with upgrade-time session
  binding, per-operation authorization, anonymous public reads, writer-only presence, fresh admin
  replace-import, and live socket revalidation.
- Added a synchronized note workspace and denial tests for impersonation, reader writes/presence,
  unknown-document creation, and revocation.

Issues/workarounds:

- The copied replace-import implementation deleted and reinserted the document, which cascaded away
  grants and public metadata. Replacement now updates the document in place; regression tests cover
  ACL and visibility preservation.
- The copied protocol was initially still v3. It was moved to v4 in only the authenticated example
  so clients cannot confuse asserted-identity and session-bound transports.
- The protocol schema still carries legacy `userId`/`actor` fields for CRDT client compatibility.
  They are validated against the upgrade session and never used as authoritative stored identity;
  the server supplies event attribution and migration-lock ownership.

## 2026-07-16 - Phases 6-7 Complete

- Added the access panel, grant/public controls, email invitations, automatic email-bound
  acceptance, pending-invite cancellation, captured/SMTP delivery, and immediate socket updates.
- Added non-interactive operator lookup, grant inspection, archival, session/passkey revocation,
  and recovery-invite commands. Destructive commands require `--confirm` and never print tokens.

Issues/workarounds:

- The operator argument helper initially inferred required values as possibly undefined. TypeScript
  overloads now preserve the runtime required/optional distinction.

## 2026-07-16 - Phase 8 In Progress

- Added local/deployment, access-model, SMTP/WebAuthn, recovery, CLI, and verification documentation.
- Added a loopback/capture-only development mailbox endpoint for exercising magic links without an
  external mail provider.

## 2026-07-16 - Phase 8 Complete

- Added Playwright coverage for captured-email signup, profile completion, virtual WebAuthn
  passkey enrollment/sign-in, document creation, WebSocket save/reload, public visibility,
  anonymous read, and desktop/mobile rendering.
- Added bounded WebSocket session revalidation and server-derived client IP forwarding so Better
  Auth rate limiting works under Bun.
- Verified clean migrations, the operator CLI, 29 Bun tests, TypeScript, the Vite production build,
  and the self-starting Playwright suite.

Issues/workarounds:

- Reloading the editor originally lost the selected document because selection was React-only
  state. Authenticated document selection is now URL-backed and reloadable.
- The public checkbox was controlled by post-request state and briefly reverted during its async
  mutation. It now updates optimistically and rolls back on failure.
- Better Auth could not infer a client IP from Bun's Fetch request and skipped its rate limiter.
  The Bun server now overwrites a private IP header from `requestIP()`, and Better Auth trusts only
  that header.
- Several existing local examples occupied `localhost:5173` and nearby ports. The E2E suite uses
  isolated `localhost:15173`; exact URL readiness checks prevent Playwright from reusing an
  unrelated listener.
- Chrome correctly rejects an IP address as a WebAuthn RP ID. E2E passkey coverage therefore uses
  `localhost` with matching test-only RP/origin configuration.
- The in-app browser bootstrap failed with `Cannot redefine property: process`. Visual and
  interaction QA used the repository Playwright dependency instead, with repeatable screenshots
  and desktop/mobile assertions.
