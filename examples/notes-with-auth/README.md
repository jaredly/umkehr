# Notes with Authentication

This standalone notes application composes `@umkehr/crdt-server-with-auth` with a Bun/SQLite host
and a React client. It uses Better Auth for magic links and passkeys, SQLite for auth and CRDT data,
and protocol v4 for authenticated WebSocket sync. The reusable server package contains no client
or Bun concerns; this example owns the concrete runtime adapters, environment defaults, and UI.

## Local Setup

From the repository root:

```sh
cp examples/notes-with-auth/.env.example examples/notes-with-auth/.env
pnpm --filter @umkehr/example-notes-with-auth migrate
pnpm --filter @umkehr/example-notes-with-auth dev
```

Open `http://localhost:5173`. The Bun API/WebSocket server listens on `127.0.0.1:8790`, and Vite
proxies `/api` and `/sync` to it.

Local email defaults to the in-memory capture transport. After requesting a magic link, inspect
`http://localhost:5173/api/dev/emails` and open the most recent `url`. This endpoint exists only
when capture mail is enabled and the API binds to a loopback host.

## Client Persistence and Sync

The editor has no manual Save boundary. Each accepted input is immediately represented as a CRDT
update, applied in memory, and serialized through `@umkehr/crdt-server-sync` into the partitioned
`umkehr-notes-with-auth-replicas` IndexedDB database. The UI reports `Saving locally` until that
transaction commits, then distinguishes local durability from pending remote synchronization.

Anonymous records use the `anonymous` partition. Authenticated records use
`account:<userId>`, and sign-out deletes only that account partition. The active mirrored document
owns one WebSocket; downloaded inactive documents use `POST /api/documents/poll` at startup, after
returning online, and about every five minutes. Read-only and revoked capabilities are enforced in
the shared sync layer as well as the UI.

`legacyNotesPersistenceMigration.ts` is a restartable compatibility importer and backup codec for
the previous `umkehr-notes-with-auth` database. New editing, persistence, and sync use the shared
replica store/controller rather than that legacy implementation.

## Configuration

`.env.example` lists every supported setting:

- `AUTH_DATABASE_PATH`: shared Better Auth and document SQLite database.
- `AUTH_SECRET`: at least 32 characters; use a generated secret outside local development.
- `AUTH_SERVER_HOST`, `AUTH_SERVER_PORT`, `AUTH_SERVER_BASE_URL`: API bind and public browser origin.
- `AUTH_TRUSTED_ORIGINS`: comma-separated browser origins accepted by state-changing HTTP and
  WebSocket requests.
- `AUTH_SIGNUP_MODE`: `open` or `invite-only`.
- `AUTH_RP_ID`, `AUTH_RP_NAME`, `AUTH_RP_ORIGIN`: WebAuthn relying-party settings.
- `AUTH_MAGIC_LINK_TTL_SECONDS`, `AUTH_USER_INVITE_TTL_SECONDS`,
  `AUTH_DOCUMENT_INVITE_TTL_SECONDS`, `AUTH_FRESH_SESSION_SECONDS`: security windows.
- `AUTH_EMAIL_TRANSPORT`: `capture` locally or `smtp` in a deployed environment.
- `AUTH_EMAIL_FROM`, `AUTH_SMTP_HOST`, `AUTH_SMTP_PORT`, `AUTH_SMTP_SECURE`,
  `AUTH_SMTP_USERNAME`, `AUTH_SMTP_PASSWORD`: SMTP delivery. Mailgun and other standard SMTP
  providers work without provider-specific code.

Passkeys require a secure context. Browsers treat `localhost` as secure for development. In
production, serve HTTPS and set the RP ID to the site domain and the RP origin to the exact HTTPS
origin. RP settings and `AUTH_SERVER_BASE_URL` must match the browser-visible site.

## Signup and Recovery

`open` mode permits any verified email to create an account. `invite-only` mode sends a usable
first magic link only when its request includes an unexpired account or document invitation for
the same normalized email. Responses remain neutral to avoid account enumeration.

Magic-link sign-in verifies the email. Users can then enroll and use multiple passkeys. Sensitive
operations require a session created within `AUTH_FRESH_SESSION_SECONDS` and can be refreshed by
either supported sign-in method.

Archived accounts retain their user ID and email attribution. A verified magic-link login
unarchives the same user, but no prior document grants, sessions, invitations, or passkeys are
restored.

## Document Access

| Level | Capabilities |
| --- | --- |
| Public | Unlisted, read-only materialized snapshots for an exact document and branch link |
| Read | Authenticated realtime document, branch, artifact, and event reads |
| Write | Read plus CRDT updates, branches, presence, and migrations |
| Admin | Write plus grants, invitations, visibility, and fresh replace-import |

New documents are private and grant their creator `admin` atomically. An admin cannot remove or
demote the last active admin. Public visibility applies to every branch, but does not expose a
document or branch list. Anonymous links must include both identifiers, for example
`/?doc=DOCUMENT_ID&branch=main`. They load a stored materialized CRDT snapshot over HTTP and never
open a realtime socket or receive the event log. Artifact payloads are fetched as separate,
fingerprinted cache objects. Authenticated read-only sockets neither send nor receive presence.

Document invitation links are single-use, email-bound, and stored as SHA-256 digests. Acceptance
rechecks that the inviter is still an admin. Grant removal and public/private changes revalidate
active sockets before the API mutation is acknowledged.

## Cloudflare Public Snapshot Caching

The public object routes are:

```text
/api/public/documents/*/branches/*/snapshot
/api/public/documents/*/artifacts/*/*
```

Configure a Cloudflare Cache Rule that matches only those two path shapes, makes them eligible for
cache, and respects the origin cache-control headers. Do not apply a catch-all `/api/*` cache rule
and do not set an Edge Cache TTL override. Successful objects send browser revalidation headers
and `Cloudflare-CDN-Cache-Control: public, max-age=600, must-revalidate`; failures send
`Cache-Control: no-store`.

Turning a document private immediately makes an origin request return `404`, but there is no purge
integration. An edge may continue serving a previously cached snapshot or artifact until its
ten-minute freshness expires, and bytes already delivered cannot be revoked.

On a proxied staging deployment, verify:

1. The first exact object request reports `CF-Cache-Status: MISS` and a repeat reports `HIT` with
   an increasing `Age`.
2. `ETag` is stable and `If-None-Match` revalidates after expiry.
3. Requests with no cookies and arbitrary cookies return the same body, ETag, and cache policy.
4. After changing a document to private, a direct origin request returns a non-cacheable `404`;
   the proxied object may remain readable only for the accepted 600-second stale window.

Local tests cover the origin headers and identity-independent responses, but cannot prove the
deployed Cloudflare rule or edge behavior.

## Operator CLI

The CLI uses `AUTH_DATABASE_PATH` and prints structured JSON. Destructive commands require
`--confirm`.

```sh
pnpm --filter @umkehr/example-notes-with-auth operator -- find-user --email user@example.com
pnpm --filter @umkehr/example-notes-with-auth operator -- inspect-grants --id USER_ID
pnpm --filter @umkehr/example-notes-with-auth operator -- revoke-sessions --id USER_ID --confirm
pnpm --filter @umkehr/example-notes-with-auth operator -- remove-passkeys --id USER_ID --confirm
pnpm --filter @umkehr/example-notes-with-auth operator -- archive-user --id USER_ID --confirm
pnpm --filter @umkehr/example-notes-with-auth operator -- send-recovery-invite --email user@example.com --confirm
```

Archival normally refuses to orphan a document. `--allow-orphaned-documents` is an explicit
operator override for exceptional cleanup. No command prints bearer tokens.

## Verification

```sh
pnpm --filter @umkehr/example-notes-with-auth test
pnpm --filter @umkehr/example-notes-with-auth typecheck
pnpm --filter @umkehr/example-notes-with-auth build
pnpm --filter @umkehr/example-notes-with-auth test:e2e
```

The supported deployment is one Bun server process with one SQLite database. Multi-process socket
fanout and distributed SQLite writers are intentionally out of scope for this example.
