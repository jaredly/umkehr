# Plan: Authenticated React CRDT Server Example

## Goal

Add a separate, production-shaped React CRDT example with passkey and magic-link authentication,
email-bound signup invitations, document access control, public reads, and authenticated WebSocket
sync.

The new example should demonstrate the complete browser and server workflow. Keep
`examples/react-crdt-server` unchanged as the smaller unauthenticated reference server.

Suggested package name: `examples/react-crdt-server-with-auth`.

## Agreed Decisions

- Use Better Auth with its magic-link and passkey plugins. Do not implement passwords.
- Use email as the unique login identifier. Drop the proposed username field.
- Store a user ID, unique email, mutable display name, verified-email state, and archive state.
- Initial account creation happens through a verified magic link. Passkeys are enrolled after the
  account exists.
- Self-signup is deployment-configurable. In invite-only mode, either an email-bound account invite
  or an email-bound document invite authorizes account creation.
- Account invites are email-bound rather than transferable signup links.
- Redeeming a magic link verifies the email address.
- Email changes require verification before the new address becomes active.
- Sensitive operations require authentication within the previous ten minutes. Either a passkey
  sign-in or magic-link sign-in satisfies this requirement.
- Account recovery is an operator action exposed through a server CLI, not a global site-admin role.
- Users are archived rather than hard-deleted. Archiving removes all document grants and active
  invitations and revokes sessions/passkeys.
- A verified login using an archived user's email unarchives the same user ID. It does not restore
  any prior document access; the user must be invited again.
- Any active authenticated user may create a document and becomes its first admin atomically.
- Access levels are ordered `read < write < admin`.
- Writers can sync updates, manage branches, use presence, and run schema migrations.
- Admin is additionally required to replace-import a document, change public visibility, and
  manage grants/invitations.
- An admin may remove or demote themselves only when another admin already exists.
- Document invitations may grant `read`, `write`, or `admin`. Acceptance rechecks that the inviter
  is still an admin.
- Public documents are readable without login. Public read includes document summaries, app/schema
  metadata, artifacts, branch names, and events.
- Presence is available only to writers. Anonymous and explicit read-only users cannot publish or
  receive presence.
- Runtime origins, WebAuthn RP settings, signup mode, session settings, and SMTP delivery are
  deployment configuration. Mailgun SMTP is an expected deployment, not a hard dependency.
- Auth and CRDT data share one SQLite database. The supported deployment is one server process.
- Existing nickname-only users and documents do not migrate. The authenticated example starts with
  its own database and schema.

## Non-Goals

- Do not change the behavior, protocol, database, or routes of `examples/react-crdt-server`.
- Do not add password authentication, OAuth, social login, or a global application-admin role.
- Do not make Better Auth's organization model the document authorization model.
- Do not restore a user's grants when an archived account is reactivated.
- Do not support multiple server processes, distributed WebSocket fanout, or a non-SQLite database
  in the first version.
- Do not publish a general authentication library. Better Auth remains the authentication library.
- Do not promise a stable public document-access package API until the example's model has proven
  useful.

## Proposed Layout

Keep the example in one workspace package so its browser, auth configuration, SQLite schema, and
server protocol are tested together:

```text
examples/react-crdt-server-with-auth/
  package.json
  README.md
  .env.example
  vite.config.ts
  src/
    client/
      main.tsx
      App.tsx
      authClient.ts
      auth/
      documents/
      access/
      sync/
    server/
      index.ts
      config.ts
      auth.ts
      email.ts
      database.ts
      migrations/
      access.ts
      invites.ts
      documents.ts
      protocol.ts
      websocket.ts
      cli.ts
    shared/
      types.ts
      protocol.ts
  tests/
```

Reuse `@umkehr/crdt`, app definitions, materialization/migration utilities, and presentation
components where their public APIs fit. Do not import private source files from the existing server
or duplicate Better Auth internals. Small CRDT server primitives may be extracted into a shared
package only when doing so leaves the existing example behavior-neutral and removes meaningful
duplication.

## Phase 1: Scaffold and Better Auth Compatibility Spike

Purpose: prove the chosen dependencies and runtime shape before building domain behavior.

Tasks:

1. Create `examples/react-crdt-server-with-auth` as a workspace package with separate client,
   server, test, typecheck, and build scripts.
2. Add Better Auth, `@better-auth/passkey`, the Better Auth browser client, and the SMTP dependency.
   Keep exact versions in the workspace lockfile.
3. Add typed deployment configuration with startup validation for:
   - SQLite path;
   - HTTP host/port and public base URL;
   - trusted browser origins;
   - WebAuthn RP ID, RP name, and expected origin;
   - Better Auth secret;
   - signup mode (`open` or `invite-only`);
   - magic-link, account-invite, and document-invite TTLs;
   - ten-minute fresh-auth window;
   - SMTP host, port, security mode, username, password, sender address, and sender name.
4. Add `.env.example` with non-secret local defaults and explicit placeholders for required secrets.
5. Open one `bun:sqlite` database and pass the compatible connection to both Better Auth and the
   CRDT/document repositories.
6. Mount Better Auth's Fetch API handler under `/api/auth/*` in `Bun.serve`.
7. Configure only magic-link and passkey plugins. Set magic-link token storage to hashed and retain
   atomic one-time consumption.
8. Generate the Better Auth SQLite schema and commit it as a reviewed SQL migration. Do not run
   implicit schema mutation on normal server startup.
9. Add a captured local email transport for tests/development alongside configurable SMTP delivery.
10. Prove in an integration test that Bun can request a magic link, consume it, create a session,
    enroll a passkey credential, and resolve the session from request headers.

Exit criteria:

- A clean database can apply committed migrations and start the server.
- Better Auth uses the same SQLite database as the example's domain tables.
- Magic-link tokens are not stored in plaintext.
- The server can obtain an authenticated user from a cookie-bearing HTTP request under Bun.
- No existing example files require behavioral changes.

## Phase 2: Database Schema and Domain Services

Purpose: establish fail-closed persistence and transaction-level invariants before exposing APIs.

Tasks:

1. Extend the Better Auth user schema with:
   - `displayName` mapping or a deliberate use of Better Auth's `name` field;
   - `archivedAt`, nullable;
   - timestamps needed for operator auditing.
2. Keep email unique in Better Auth. An archived row retains its email so a verified future login
   resolves to the same user ID and can reactivate it.
3. Add document and metadata tables for the new example, including non-null
   `document_metadata.public default 0`. Ensure every document gets a metadata row in the same
   transaction as document creation.
4. Add `document_access` with:
   - composite primary key `(user_id, doc_id)`;
   - checked `read`, `write`, or `admin` access level;
   - creator and create/update timestamps;
   - user/document foreign keys and lookup indexes.
5. Add email-bound `user_invite` records with creator, normalized target email, unique token digest,
   expiry, consumption/cancellation state, and timestamps.
6. Add `document_access_invite` records with inviter, normalized target email, document, requested
   access level, unique token digest, expiry, and acceptance/cancellation state.
7. Store only invitation token digests. Return/send the bearer token once when creating the invite.
8. Enable `PRAGMA foreign_keys = ON` and choose SQLite transaction modes that serialize access and
   invite mutations correctly.
9. Implement an access-level comparison helper and a repository query that returns effective
   access from explicit grants plus public read.
10. Implement transactional services for:
    - creating a document and first admin grant together;
    - adding/updating/removing a grant;
    - changing public visibility;
    - creating/cancelling/accepting account invites;
    - creating/cancelling/accepting document invites;
    - archiving and reactivating a user.
11. Enforce service-level invariants:
    - only active users can receive or exercise new grants;
    - only an admin can mutate access/public state;
    - an admin can remove/demote themselves only if another admin already exists;
    - a document can never be left without an admin by ordinary grant mutation;
    - invite acceptance matches the authenticated user's verified normalized email;
    - document invite acceptance rechecks the inviter's current admin access;
    - invite acceptance is single-use and safe under concurrent requests;
    - account or document invites authorize signup only for their target email;
    - archiving revokes all document grants and cancels outstanding invites involving that user;
    - reactivation never recreates deleted grants.
12. Add deterministic clocks/token generators as injectable test dependencies.

Exit criteria:

- Store/service tests cover all access ordering, last-admin, invite, archive, and reactivation
  invariants without relying on HTTP or UI.
- Failed multi-row operations roll back completely.
- Missing metadata and missing grants fail closed.

## Phase 3: Account Lifecycle and Authentication UI

Purpose: replace asserted browser identity with a complete verified account lifecycle.

Tasks:

1. Add a browser Better Auth client configured for credentialed requests to the deployment's auth
   origin.
2. Build the signed-out flow:
   - email input;
   - request-magic-link action;
   - neutral response that does not disclose whether an account exists;
   - passkey sign-in when the browser supports it;
   - expired/invalid-link handling.
3. Gate first-account creation before sending a usable magic link:
   - allow directly in `open` mode;
   - require a valid email-bound account or document invite in `invite-only` mode;
   - do not consume the invite until an authenticated matching user accepts it.
4. On first verified magic-link sign-in, collect a display name before entering the document UI.
   Keep display names mutable and do not expose email as presence identity.
5. Add account settings for:
   - display-name update;
   - verified email change;
   - list/add/name/remove passkeys;
   - sign out current session;
   - list/revoke other sessions;
   - archive account.
6. Require a fresh session for passkey removal, email change, and account archival.
7. Implement fresh reauthentication through either passkey or magic link. After successful
   reauthentication, retry the pending sensitive operation rather than making the user reconstruct
   it.
8. Handle archived-email reuse:
   - a verified magic-link login resolves the archived Better Auth user;
   - reactivate the existing identity even when new-account signup is invite-only;
   - clear `archivedAt` and require/allow a fresh display name;
   - leave all document grants absent;
   - treat the resulting session as fresh.
9. Ensure archive immediately revokes all sessions and registered passkeys after the archive
   transaction commits.
10. Remove all client reliance on persisted `{userId, nickname}` identity. Derive identity from the
    current server session and retain only non-authoritative UI/session hints locally.

Exit criteria:

- Open and invite-only signup modes work end to end.
- An account can sign in by magic link, enroll multiple passkeys, sign out, and sign in by passkey.
- Sensitive operations reject stale sessions and succeed after either supported reauthentication.
- Archived email reuse restores the same user ID with zero grants.

## Phase 4: Authenticated Document HTTP APIs

Purpose: expose document discovery and administration without leaking private records.

Tasks:

1. Add session helpers that return active authenticated users and reject archived users.
2. Replace the public user directory with:
   - current-user/session data;
   - exact, authenticated invite-target lookup only if the sharing UI needs it;
   - no endpoint that lists all user emails.
3. Implement document listing as a SQL-filtered query:
   - anonymous callers see public documents only;
   - authenticated callers see public documents plus documents with explicit grants;
   - each result includes the caller's effective access level when applicable.
4. Include public document title, app ID, schema metadata, artifact manifest, and branch/event
   summary fields in anonymous responses.
5. Implement authenticated document creation. Create document, metadata, main branch, and creator
   admin grant in one transaction.
6. Implement admin APIs for:
   - public/private toggle;
   - grant list;
   - direct grant add/update/remove;
   - document invite create/list/cancel;
   - account invite create/list/cancel where the UI exposes it.
7. Require a fresh session when granting admin, changing public visibility, or removing the last
   remaining other admin.
8. Return stable JSON error codes for unauthenticated, archived, forbidden, stale session, invite
   mismatch, invite expired, invite consumed, and last-admin violations.
9. Apply explicit trusted-origin CORS, credential support, CSRF/origin checks, body limits, and
   rate limits to auth/invite endpoints.
10. Ensure `/debug`, if retained, is disabled by default or restricted to local/operator access and
    never leaks private emails/tokens.

Exit criteria:

- Private documents cannot be discovered by users without grants.
- Public documents can be discovered without a session.
- Creation always produces exactly one initial admin.
- Every access-management path uses the same domain service and invariants as direct tests.

## Phase 5: Authenticated WebSocket Protocol

Purpose: secure every read, write, migration, and broadcast path in the CRDT transport.

Tasks:

1. Define a new protocol version for the authenticated example. Do not change protocol version 3
   in the existing server example.
2. Stop treating message `userId`, nickname, or actor prefixes as proof of identity:
   - authenticated socket identity comes from the Better Auth session at upgrade;
   - server-generated session/connection IDs form actor IDs;
   - display name comes from the active user record;
   - anonymous sockets receive a server-generated ephemeral connection identity and never a durable
     user ID.
3. Validate the WebSocket `Origin` and authenticate the upgrade before accepting it.
4. Bind each socket to one document after hello. Reject messages naming a different document.
5. Authorize every operation at execution time using this matrix:

   | Operation | Required access |
   | --- | --- |
   | hello, branch metadata, event subscription | public or explicit `read` |
   | presence snapshot/send/receive | `write` |
   | append update | `write` |
   | create, rename, merge branch | `write` |
   | request/upload schema migration | `write` |
   | create a new document through import | active authenticated user; assign `admin` atomically |
   | replace-import existing document | `admin` plus fresh session |

6. Ensure read-only sockets never receive presence snapshots or presence broadcasts.
7. Recheck authorization before sending passive broadcasts. When a grant is removed/downgraded or
   a document becomes private:
   - close sockets that no longer have read access;
   - remove read-only users from presence if downgraded from write;
   - stop all further events before acknowledging the access mutation.
8. Revalidate session freshness/validity on a bounded interval or cap socket lifetime and reconnect.
   Close sockets promptly on sign-out, account archive, or operator session revocation.
9. Preserve migration-lock semantics while tying lock ownership to authenticated connection/user
   state rather than client claims.
10. Add machine-readable protocol errors for authentication, authorization, access revocation,
    stale sessions, schema mismatches, and migration locks.
11. Test unknown-document paths so a forged `clientUpdate` cannot bypass authenticated creation and
    first-admin assignment.

Exit criteria:

- No client-supplied identity can impersonate another user.
- Anonymous clients can read only public document data and cannot participate in presence.
- Explicit readers cannot write or observe presence.
- Writers can perform sync, branch operations, presence, and migrations.
- Only fresh admins can replace-import an existing document.
- Revocation takes effect for both active requests and passive broadcasts.

## Phase 6: Document Sharing and Invitation UI

Purpose: make the authorization model operable without manual database changes.

Tasks:

1. Add an admin-only access panel for a document showing:
   - current grants and access levels;
   - pending document invitations;
   - public/private state;
   - clear indication of the current user's own grant.
2. Use a menu/select for `read`, `write`, and `admin`, and icon buttons with tooltips for revoke and
   cancel actions.
3. Prevent invalid self-demotion/removal in the UI when the current user is the only admin, while
   keeping the server invariant authoritative.
4. Add an email invite form and allow all three access levels.
5. Send document invitation email through the configured email transport. The link should carry a
   one-time invite bearer token but not expose internal user/document details unnecessarily.
6. Build invite acceptance:
   - signed-out recipients authenticate by magic link first;
   - a document invite authorizes signup in invite-only mode;
   - the verified session email must match the invitation;
   - acceptance rechecks inviter admin status;
   - successful acceptance consumes the invite and opens the document;
   - archived users are reactivated with no old grants before the new invited grant is applied.
7. Add an account-invite flow for deployments that need signup permission without immediately
   granting document access.
8. Handle expired, cancelled, already-consumed, email-mismatch, and inviter-no-longer-admin states
   with actionable UI.
9. Notify/close affected WebSockets immediately after grant/public-state changes.

Exit criteria:

- An admin can invite a new or existing email at every access level.
- A document invite can bootstrap an account in invite-only mode.
- Invite replay and acceptance by another email fail.
- Self-demotion works only when another admin already exists.

## Phase 7: Operator Recovery and Archival Tooling

Purpose: support recovery and cleanup without adding a global application role.

Tasks:

1. Add non-interactive CLI commands against the configured SQLite database for:
   - find user by normalized email or ID;
   - archive user;
   - revoke all sessions;
   - remove all passkeys so email recovery can start cleanly;
   - send/create a fresh account recovery invitation;
   - inspect document grants without printing bearer tokens.
2. Require explicit confirmation flags for destructive archival/revocation commands and print a
   structured summary of affected rows.
3. Implement archive atomically:
   - set `archivedAt`;
   - remove every document grant;
   - cancel created/received pending invites;
   - revoke sessions;
   - delete passkeys;
   - preserve user ID, email, display name, and authored event attribution.
4. Define reactivation as a verified magic-link transition on the same row. This is existing-account
   sign-in, not new signup, so it remains available in invite-only mode. Do not provide a CLI path
   that silently restores old grants.
5. Add audit records or structured server logs for operator recovery, archival, reactivation, admin
   grants, visibility changes, and replace-imports. Never log raw magic-link or invitation tokens.

Exit criteria:

- Operators can recover or archive an account without direct SQL.
- Archive/reuse behavior preserves authored identity but restores no access.
- Recovery and archival never reveal or retain usable bearer tokens in logs.

## Phase 8: End-to-End Tests, Hardening, and Documentation

Purpose: verify the complete security boundary and make the example runnable by another developer.

Tasks:

1. Add database/service tests for:
   - normalized unique emails and verified email changes;
   - access-level ordering;
   - last-admin concurrency;
   - public fail-closed defaults;
   - invite expiry, cancellation, replay, concurrency, and inviter authority;
   - archive/reactivate with the same user ID and no restored grants.
2. Add auth integration tests for:
   - open and invite-only signup;
   - magic-link hash-at-rest, expiry, and atomic single use;
   - passkey registration, multiple credentials, counter updates, and removal;
   - session expiry/revocation and ten-minute freshness;
   - archive sign-out and email-based reactivation.
3. Add HTTP tests proving callers cannot enumerate private documents, users, or emails and cannot
   bypass fresh-session requirements.
4. Add WebSocket tests for every operation/access-level pair, document binding, anonymous public
   read, no read-only presence, revocation, and session invalidation.
5. Add Playwright flows using a virtual WebAuthn authenticator and captured email transport:
   - self-signup in open mode;
   - invite-only document signup;
   - magic-link login then passkey enrollment/login;
   - create document and become admin;
   - share as read/write/admin;
   - public anonymous read;
   - last-admin protection and valid self-demotion;
   - archive, reuse email, and verify all former documents remain inaccessible.
6. Add security-focused tests for trusted origins, credentialed CORS, CSRF, request limits, token
   redaction, and authorization error stability.
7. Run desktop/mobile visual QA for login, document picker, account settings, and access management.
   Verify text fit, loading/error states, passkey cancellation, and expired-link behavior.
8. Document in `README.md`:
   - local setup and migrations;
   - all environment variables;
   - captured email versus SMTP setup;
   - WebAuthn localhost and production RP/origin requirements;
   - open versus invite-only signup;
   - access matrix and public-read behavior;
   - operator recovery/archive commands;
   - test/build/dev commands;
   - single-process SQLite limitation;
   - explicit statement that the original unauthenticated example remains the simpler alternative.
9. Start the server and client development processes and verify the documented local URLs from a
   clean database.

Exit criteria:

- Unit, integration, WebSocket, and Playwright suites pass from a clean checkout/database.
- The built client and Bun server typecheck and start with documented configuration.
- Security-sensitive paths have denial tests, not only happy-path tests.
- The new example is usable end to end without changing the existing server example.

## Implementation Checkpoints

Each checkpoint should be independently reviewable:

1. **Auth foundation:** scaffold, config, migrations, Better Auth handler, captured email, and Bun
   compatibility test.
2. **Policy foundation:** document/access/invite schema and transaction-tested domain services.
3. **Account UX:** magic link, display name, passkeys, sessions, email change, and fresh auth.
4. **Protected documents:** filtered HTTP APIs, creation/ownership, and admin access APIs.
5. **Protected sync:** authenticated/anonymous WebSocket paths and operation matrix.
6. **Sharing:** access UI, invitation email/acceptance, and live revocation.
7. **Lifecycle:** operator recovery, archive/reactivation, audit logging.
8. **Release quality:** E2E/security tests, visual QA, and complete README.

Do not combine the auth spike and WebSocket rewrite into one checkpoint. The identity/session
boundary and document policy should be independently proven before they are threaded through the
long-lived sync protocol.

## Expected Verification Commands

Finalize exact script names during Phase 1, but the example should expose equivalents of:

```sh
pnpm --filter @umkehr/example-react-crdt-server-with-auth migrate
pnpm --filter @umkehr/example-react-crdt-server-with-auth test
pnpm --filter @umkehr/example-react-crdt-server-with-auth typecheck
pnpm --filter @umkehr/example-react-crdt-server-with-auth build
pnpm --filter @umkehr/example-react-crdt-server-with-auth test:e2e
pnpm --filter @umkehr/example-react-crdt-server-with-auth dev
```

## Completion Definition

The work is complete when a clean deployment can:

- create or invite a user according to configured signup policy;
- authenticate through magic link and passkey without passwords;
- require recent authentication for sensitive actions;
- create a private document with an atomic first admin;
- share it at read/write/admin levels and revoke access live;
- expose it publicly for anonymous read without exposing presence or write operations;
- protect every HTTP and WebSocket operation with server-derived identity;
- archive and later reactivate an email as the same user without restoring grants;
- recover accounts through operator tooling;
- send email through configurable SMTP; and
- pass the documented automated and visual verification while the existing unauthenticated server
  remains unchanged.
