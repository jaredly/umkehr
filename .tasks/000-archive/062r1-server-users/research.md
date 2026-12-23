# Server users, authentication, and document access research

Date: 2026-07-16

## Recommendation

Use [Better Auth](https://better-auth.com/) for identity, passkeys, magic links, and
cookie-backed sessions. Keep document authorization in Umkehr-owned code and storage.

Specifically:

1. Mount Better Auth's standard `Request`/`Response` handler under `/api/auth/*` in the Bun
   server.
2. Use its core user, session, and verification models, plus the
   [`@better-auth/passkey`](https://better-auth.com/docs/plugins/passkey) and
   [magic-link](https://better-auth.com/docs/plugins/magic-link) plugins. Do not enable email and
   password authentication.
3. Add a normalized, unique `username` field to the Better Auth user model. Use the core `name`
   field as the display name. Better Auth's username plugin is aimed at password sign-in, so it is
   not by itself the onboarding solution for a passkey/magic-link-only application.
4. Implement document grants and document invitations as a small transaction-backed domain
   service. This logic is specific enough, and its invariants important enough, that it should not
   be forced into a generic organization/role model.
5. Add a non-null `public` boolean to document metadata, defaulting to false. Public means
   anonymously readable unless product requirements decide otherwise.

This avoids implementing WebAuthn, magic-link consumption, session rotation, and cookie security
ourselves while retaining a simple document-specific authorization model.

Better Auth is MIT licensed and actively maintained. Its current documentation explicitly
supports [Bun's built-in SQLite connection](https://better-auth.com/docs/adapters/sqlite), schema
generation/migration, standard Fetch API handlers, magic links, and passkeys. Its passkey plugin is
implemented on top of SimpleWebAuthn. The latter is also a reasonable low-level fallback, but its
[server documentation](https://simplewebauthn.dev/docs/packages/server/) makes clear that the
application still has to implement challenge persistence, credential lookup, counter updates,
sessions, and all email flows. That is unnecessary security-sensitive work here.

## What exists today

### Identity is asserted, not authenticated

- `POST /users/login` looks up or creates a user from a nickname alone
  (`examples/react-crdt-server/src/index.ts:36`, `store.ts:123`). Anyone can select any existing
  nickname.
- The browser stores `{userId, nickname}` in IndexedDB and constructs an actor as
  `<userId>:<sessionId>` (`packages/react-crdt-architecture-server/src/ServerApp.tsx:1093`).
- The WebSocket server parses the actor and checks that the actor's user ID matches the message's
  user ID, but both values came from the client. It then copies them into socket state
  (`examples/react-crdt-server/src/index.ts:73`). This is consistency checking, not authentication.
- `presenceHello` can create a claimed user ID (`index.ts:227`, `store.ts:155`).
- There are no sessions, credentials, email addresses, verification state, or logout/revocation
  semantics on the server.

### Documents have no authorization boundary

- `GET /documents` returns all document summaries and `GET /users` returns all identities
  (`index.ts:30`).
- `/sync` accepts every WebSocket upgrade without authenticating it (`index.ts:52`).
- Any valid protocol message can read events, append updates, create/rename/merge branches, import
  a document, or initiate/upload a schema migration.
- `clientUpdate` calls `ensureDocument`, so authorization must cover both existing-document writes
  and the unknown-document creation path (`index.ts:323`).
- The document summary query has no caller or access predicate (`store.ts:688`).
- CORS is currently permissive. Cookie authentication will require explicit trusted origins and
  credentialed requests instead of `Access-Control-Allow-Origin: *`.

### The requested change crosses package boundaries

The server-side types are duplicated in `examples/react-crdt-server` and
`packages/react-crdt-architecture-server`. The browser login screen, persisted identity, HTTP
fetches, WebSocket protocol, sync transport, seed format, server store, debug page, and E2E fixtures
all assume the current nickname-only user. This is not a store-only change.

## Library evaluation

### Better Auth: recommended

Relevant capabilities:

- The [core schema](https://better-auth.com/docs/concepts/database) provides `user`, `session`,
  `account`, and generic single-use `verification` records. Table and field names are configurable,
  and user records can have additional typed fields.
- [Session management](https://better-auth.com/docs/concepts/session-management) uses a traditional
  database-backed session cookie, supports expiry/refresh and revocation, and can derive the user
  from request headers on the server.
- The [magic-link plugin](https://better-auth.com/docs/plugins/magic-link) creates users when
  allowed, signs them in after link verification, defaults to a five-minute expiry, and consumes a
  link atomically on its first attempt. Configure `storeToken: "hashed"`; its documented default
  is plaintext storage.
- The [passkey plugin](https://better-auth.com/docs/plugins/passkey) provides registration,
  authentication, passkey management, conditional UI, and the full credential schema. It supports
  `localhost` during development and configurable production RP ID/origin values.
- The Fetch API handler can be mounted directly from `Bun.serve`, and the same `bun:sqlite`
  connection shape already used by `ServerStore` is officially supported.
- Better Auth's [plugin API](https://better-auth.com/docs/concepts/plugins) can define schemas,
  authenticated endpoints, middleware, and hooks. This is an option if the access layer later
  benefits from first-class Better Auth client methods, but is not required for the first version.

Caveats:

- Better Auth does not send email. The application must configure a transactional email provider
  and implement `sendMagicLink` (and invitation delivery).
- Its user model requires an email and display name, but a unique username is additional domain
  data. Account creation needs an onboarding decision for choosing/reserving that username.
- Its generated schema should be committed as an explicit migration. Runtime schema mutation would
  make production upgrades and rollback hard to audit.
- Better Auth owns authentication tables. Umkehr code should use its public APIs to manage those
  records rather than reaching into them with ad hoc SQL.

### Better Auth organization plugin: useful reference, wrong primary model

The [organization plugin](https://better-auth.com/docs/plugins/organization) has memberships,
roles, invitations, custom permissions, and lifecycle hooks. Modeling every document as an
organization would superficially cover much of the requested ACL shape, but introduces an
organization identity and active-organization session state that the product does not otherwise
have. Its default owner/admin/member semantics also do not exactly express:

- ordered `read < write < admin` document access;
- public anonymous reads;
- an admin may never remove or demote themselves, even when another admin exists;
- atomic ownership assignment when importing/creating a CRDT document; and
- authorization of document-specific WebSocket operations.

Use its invitation behavior as a reference, especially matching the accepting session's verified
email to the invite. Do not make each document an organization unless the product is expected to
grow a real workspace/team concept shortly.

### SimpleWebAuthn: fallback only

SimpleWebAuthn is a focused and mature WebAuthn implementation. It is preferable to implementing
WebAuthn primitives directly, but it intentionally does not provide users, sessions, magic links,
or access control. Better Auth already uses it, so adopting SimpleWebAuthn directly would exchange
control for substantially more security-critical application code without a current requirement
that needs that control.

### Rolling all authentication ourselves: not recommended

The task's proposed `user auth (user-id, auth-id, passkey public key)` table is not sufficient for a
correct passkey implementation. At minimum a credential also needs its globally unique credential
ID, signature counter, device type, backup state, transports, and usually creation/name metadata.
Challenge generation, challenge expiry and one-time consumption, expected origin/RP validation,
user verification, and counter updates also have to be correct. The Better Auth passkey schema
already accounts for these fields.

## Proposed data model

Names below are conceptual. Better Auth's generated names/types should be used for auth-owned
tables rather than maintaining a hand-transcribed copy.

### Better Auth-owned tables

`user`

- `id` primary key
- `username` normalized and unique (Umkehr additional field)
- `name` display name
- `email` normalized and unique
- `emailVerified`
- `createdAt`, `updatedAt`

`session`

- session ID, user ID, opaque token, expiry, timestamps
- optional IP address and user agent

`verification`

- identifier, stored token value/digest, expiry, timestamps
- shared by magic-link/email verification flows

`passkey`

- passkey ID and user ID
- credential ID (unique/indexed) and public key
- signature counter
- device type, backup state, transports
- optional friendly name, AAGUID, and creation time

The requested "email verification table" should not be interpreted as the durable truth for
verification. Pending/consumed tokens are transient `verification` records; `user.emailVerified`
is the durable state. A successfully redeemed magic link proves control of the email and should
result in verified email state.

### Umkehr-owned tables

`document_access`

| Column | Constraint |
| --- | --- |
| `user_id` | FK to user, not null |
| `doc_id` | FK to document, not null |
| `access_level` | check in `read`, `write`, `admin` |
| `created_at`, `updated_at` | not null |
| `created_by_user_id` | FK to user; useful for audit/debugging |

Primary key: `(user_id, doc_id)`. Add `(doc_id, access_level)` and `(user_id, doc_id)` lookup
indexes as needed; the primary key already serves the latter on SQLite.

`user_invite`

This is a site/account invite, distinct from permission to one document.

- ID
- creator user ID
- invited email (normalized)
- token digest, unique (never store the bearer token itself)
- expiry, consumed time, consumed-by user ID, created time

The task only lists creator/token/expiry, but without a target email the token is transferable and
does not establish who was invited. If transferable site invite links are intended, say so
explicitly and omit `invited_email` deliberately.

`document_access_invite`

- ID
- inviting user ID
- invited user ID nullable
- invited email nullable and normalized
- document ID
- access level (`read`, `write`, or `admin`)
- token digest, unique
- expiry, accepted/cancelled timestamps, created/updated timestamps

Exactly one of invited user ID or invited email should be set. Even when inviting an existing user,
use a one-time opaque token or an authenticated in-app accept/reject action; do not grant access
merely because an invitation row exists. On acceptance, verify that the authenticated user ID or
verified email matches the target and transactionally upsert `document_access` plus consume the
invite.

`document_metadata.public`

- SQLite integer/boolean, non-null, default `0`
- include it in seed/import/summary types and validation

Today metadata rows are optional. Authorization cannot safely treat a missing row as public.
Either make metadata creation mandatory whenever a document is created, or have the access query
use `coalesce(metadata.public, 0)`. Longer term, `public` is arguably core document security state
and would be safer in `documents`; the task explicitly requests it on metadata, so this should at
least be a non-null, fail-closed metadata field.

SQLite foreign keys must be enabled (`PRAGMA foreign_keys = ON`) before relying on the declared
constraints; defining FKs alone is not enough in SQLite.

## Authorization policy

Use one server-side function as the source of truth:

```ts
type AccessLevel = 'read' | 'write' | 'admin';

authorizeDocument({
    authenticatedUserId,
    docId,
    required: 'read' | 'write' | 'admin',
}): DocumentAuthorization
```

The effective ordering is `none < read < write < admin`. Public contributes `read` only and never
upgrades an authenticated user's grant to write.

Suggested operation matrix:

| Operation | Required access |
| --- | --- |
| List/fetch public document summary | anonymous read |
| List private document summary | explicit read |
| Hello, branch snapshot, event subscription | read |
| Presence view/send | read, subject to anonymous-presence decision |
| Append update, create/rename/merge branch | write |
| Import/create document | authenticated; creator receives admin atomically |
| Request/upload schema migration | admin |
| Change `public`, manage grants, create/cancel access invites | admin |

Schema migration can replace an entire document log, so treating it as ordinary write would make
`admin` materially weaker than expected. Import with `replace: true` should likewise require admin;
only creation of an actually unknown document follows the creator-becomes-admin path.

All decisions must use the authenticated session user from the server. A protocol `userId` may be
retained during migration for compatibility, but it must equal the session user; ultimately it is
redundant and should be removed. Presence display name and color should likewise derive from the
authenticated identity/preferences rather than establish identity.

The "admins cannot remove themselves or make themselves non-admins" invariant belongs inside the
transactional access service, not only an HTTP handler or UI. Any update/delete where actor ID equals
target user ID must fail. Apply it equally to direct methods, API endpoints, seed/admin tooling, and
future Better Auth plugin endpoints.

## HTTP and WebSocket integration

### HTTP

- Mount `auth.handler(request)` for `/api/auth/*`.
- Resolve sessions with Better Auth for every protected Umkehr endpoint.
- Replace `/users/login`; replace the public `/users` directory with a current-user endpoint and,
  if invitations need it, an authenticated exact username/email lookup that does not expose all
  users or emails.
- Filter `/documents` in SQL to `(metadata.public = 1 OR access.user_id = current user)`; do not
  fetch all summaries and filter in application memory.
- Use explicit allowed origins, `Access-Control-Allow-Credentials: true`, and
  `credentials: "include"` in browser fetches if client and server remain on different origins.
- Protect custom state-changing routes with origin/CSRF checks compatible with the session-cookie
  setup and rate-limit invite and magic-link generation.

### WebSocket

- Authenticate the HTTP upgrade request before calling `server.upgrade` and put the authenticated
  user ID in `ws.data`. Validate the `Origin` header.
- Decide whether an unauthenticated upgrade is allowed for public documents. If yes, bind it to one
  public document and read-only capabilities; do not accept a guest-supplied durable user ID.
- Bind a socket to one document after the initial hello, or re-authorize whenever a message changes
  `docId`. The current protocol permits every message to carry a document ID.
- Check required access for every message kind, not just at connection time. This ensures a grant
  revoked while a socket remains open takes effect on its next operation.
- When an access level changes, proactively close or notify affected sockets so revoked readers do
  not continue receiving broadcasts. Per-message checks alone do not stop passive broadcasts.
- Consider session expiry/revocation for long-lived connections. At minimum, revalidate on a timer
  or cap socket lifetime and reconnect through an authenticated upgrade.
- Return stable machine-readable authorization errors (`unauthenticated`, `forbidden`,
  `access-revoked`) rather than only free-form error strings.

## Package boundary

Do not publish a new general authentication implementation. Better Auth is that package.

The reusable Umkehr package should instead own document authorization semantics, for example
`@umkehr/react-crdt-server-access`:

- access-level types and comparison;
- storage/service interfaces for grants and invites;
- transaction-level invariants;
- authorization error types;
- operation-to-required-access mapping; and
- optional Better Auth session-user adapter.

Keep Bun/SQLite migrations and repository implementations in a Bun-compatible entry point so the
core policy can be tested without a database. Avoid putting email delivery or UI in the package.
Start with package-private APIs if needed, but structure the code and tests as a package from the
outset; publishing before the invitation and anonymous-read semantics settle would freeze the
wrong API.

An alternative is a custom Better Auth plugin defining the access/invite tables and endpoints.
That gives generated schema and typed client calls, but couples the domain package strongly to
Better Auth and its schema DSL may not express all SQLite checks/indexes. Prefer a normal domain
package initially; add a thin plugin adapter later if it removes real integration duplication.

## Migration and implementation sequence

1. Add Better Auth and passkey/magic-link client integration behind an auth abstraction. Commit its
   generated SQLite migration and verify Bun runtime compatibility in a small spike.
2. Replace nickname selection with magic-link sign-in, current-session loading, logout, passkey
   enrollment/removal, and passkey sign-in. Configure hashed magic-link tokens.
3. Add `public`, grants, and invite migrations plus the access service and transaction tests.
4. Assign admin atomically on new document import/creation. Add SQL-filtered document discovery.
5. Authenticate WebSocket upgrades and enforce the operation matrix. Derive identity from session.
6. Add grant/invite APIs and UI. Broadcast/close on revocation.
7. Update seed payloads, debug tooling, README, protocol version, browser persistence version, and
   E2E fixtures. Add passkey tests using a virtual authenticator and magic-link tests using a
   captured test email transport.
8. Remove compatibility fields/routes only after the browser/server transition works end to end.

Legacy users cannot be safely converted into authenticated accounts: they have neither verified
email nor credentials. For disposable example databases, resetting users/grants is the cleanest
path. If existing data must survive, preserve IDs as disabled/unclaimed accounts and require an
admin-issued, email-bound claim flow. Do not let knowing a nickname claim a legacy identity.

Existing documents also have no owner. The migration needs an explicit policy: make them public,
assign a bootstrap admin, or leave them private until claimed by an operator. Silently granting all
existing users access would preserve current behavior but defeat the purpose of the change.

## Test requirements

- Unique normalized usernames and emails, including case variants.
- Magic-link expiry, single use, hashed-at-rest token, unknown email, and account creation policy.
- Passkey registration/authentication, multiple passkeys, credential counter update, removal, and
  account recovery when the last passkey is unavailable.
- Access ordering and denial for every HTTP/WebSocket operation.
- Anonymous public read and denial of all anonymous writes.
- New document creator receives admin in the same transaction as creation.
- Admin cannot delete or demote themselves through any service method.
- Invite target matching, expiry, cancellation, replay, concurrent acceptance, and inviter losing
  admin before acceptance.
- Revoked sockets stop receiving data; downgraded sockets cannot write.
- Private documents do not appear in list responses, debug output available to ordinary users, or
  broadcasts.
- CORS/origin/CSRF behavior with the actual separate dev origins.
- Migration/seed behavior for legacy users and ownerless documents.

## Open questions

### Product and identity

1. Is the server open for self-signup by magic link, restricted to a site invite, or configurable?
    - configurable
2. What exactly is a `user_invite`: permission to create an account, a transferable signup link,
   or an invitation addressed to one email? Is it needed in addition to document access invites?
    - permission to create an account. a document access invite can also function as permission to create an account
3. When and how is a unique username chosen? Magic-link signup only naturally supplies email and
   display name. May usernames change, and should old names be reserved?
    - idk, maybe we stick with email and drop the username entirely
4. Is email unique per user, and must email changes reverify before the new address can receive or
   accept invitations?
    - unique per user, and let's reverify when email changes
5. Does redeeming a magic link always count as email verification? This research recommends yes.
    - yes
6. What is the recovery flow for a user who loses every passkey and cannot access their email?
    - appeal to the admins probably
7. Should sensitive actions such as adding an admin, making a document public, or deleting a
   passkey require a fresh session/re-authentication?
    - sure

### Public documents and permissions

8. Does "publicly readable" mean no login is required, or only that every authenticated user may
   read it?
    - no login is required
9. Can anonymous readers join presence and send ephemeral presence events, or are those restricted
   to authenticated readers?
    - presence is only for writers
10. Are document titles, app IDs, schema metadata, artifact manifests, branch names, and presence
    identities all part of public read access, or only materialized document content?
    - all part of public read
11. Can any authenticated user create a document? If not, what site-level role or invite grants
    that capability?
    - any can create a document
12. Should `write` permit branch management? Should schema migration and replace-import be admin
    only as recommended here?
    - replce-import is admin only. everything else is all writers
13. Can access invitations grant `admin`, and may an invite remain acceptable if its inviter is no
    longer an admin at acceptance time? This research recommends rechecking inviter authority.
    - recheck. access invitations can grant admin
14. The requirement says admins can never demote/remove themselves. Is an operator-only escape
    hatch needed for account deletion, document transfer, or orphan cleanup?
    - they can't remove/demote themselves unless there's already another admin
15. What happens to grants and authored event identity when a user is deleted? Hard deletion and FK
    cascade may damage auditability; soft deletion/anonymization may be preferable.
    - let's archive users

### Deployment and migration

16. What are the production application origin, auth origin, WebAuthn RP ID, and trusted development
    origins? Passkeys are scoped to these values and changing RP ID later can invalidate usability.
    - they need to be configurable based on deployment
17. Which transactional email provider and sender domain should magic links and invites use? What
    are the delivery retry and local-development capture mechanisms?
    - have that be configurable too. I'll probably use mailgun, but SMTP creds should be provided by .env
18. Should auth and CRDT data share one SQLite database/connection, or should auth tables live in a
    separate database? One database makes document creation plus owner assignment atomic.
    - one database
19. What is the migration policy for current nickname-only users and ownerless documents?
    - drop them, no backwards compat needed
20. Is SQLite still the intended production store, and will there be multiple server processes?
    This affects WebSocket revocation broadcasts, rate limiting, and transaction/concurrency design.
    - single process
21. Is the target package intended specifically for Umkehr's CRDT protocol, or as a generic
    document ACL package? Naming and public API should wait for that decision.
    - honestly we should probably be standing up a new example app for this whole thing, like `examples/crdt-server-with-auth` or something

## Sources

- [Better Auth database and core schema](https://better-auth.com/docs/concepts/database)
- [Better Auth Bun/SQLite adapter](https://better-auth.com/docs/adapters/sqlite)
- [Better Auth installation and Fetch API handler mounting](https://better-auth.com/docs/installation)
- [Better Auth session management](https://better-auth.com/docs/concepts/session-management)
- [Better Auth magic-link plugin](https://better-auth.com/docs/plugins/magic-link)
- [Better Auth passkey plugin and credential schema](https://better-auth.com/docs/plugins/passkey)
- [Better Auth organization plugin](https://better-auth.com/docs/plugins/organization)
- [Better Auth plugin API](https://better-auth.com/docs/concepts/plugins)
- [Better Auth GitHub repository and MIT license](https://github.com/better-auth/better-auth)
- [SimpleWebAuthn server responsibilities and credential model](https://simplewebauthn.dev/docs/packages/server/)
