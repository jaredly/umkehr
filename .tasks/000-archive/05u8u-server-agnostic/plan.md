# Plan: Server-Agnostic Peer Mesh Lobby

## Decisions

- This work runs after the lobby hardening task, so admission tokens, rate limiting, stale cleanup, retention cleanup, origin/content-type checks, and public `/archive` removal are treated as existing behavior to preserve.
- Rename the package/directory from `examples/jigsaw-strangers-lobby` to a generic peer mesh lobby name, likely `examples/peer-mesh-lobby`.
- Keep `gameId` globally unique across all kinds.
- Each app filters by its own `kind`; the API may still return all kinds when no filter is supplied.
- Configured kinds include:
  - a stable key, for example `jigsaw`
  - a human-readable title
  - a join URL pattern containing `{id}`, for example `https://jigsaws.com/join?game={id}`
  - lifecycle/admission limits such as max players and retention windows
- Public metadata is display-only, non-authoritative, and intentionally simple:
  - object with at most 10 keys
  - keys are short strings
  - values are strings only
  - no nested metadata and no JSON Schema needed
- Active games use the latest runtime config after restart or config reload; lifecycle limits do not need to be snapshotted into each game row.
- Existing SQLite data does not need compatibility migration.

## Phase 1: Rename And Package Boundaries

Goal: make the server's identity match its generic role before changing the public contract.

Tasks:

1. Rename `examples/jigsaw-strangers-lobby` to `examples/peer-mesh-lobby`.
2. Update package metadata and scripts that reference the old name.
   - `package.json` script references in the renamed package.
   - Root/example scripts that start or test the lobby.
   - Playwright/helper paths that launch the lobby.
   - README and task references where they are part of active docs/tests.
3. Rename environment variables where practical.
   - Prefer `PEER_MESH_LOBBY_*`.
   - Keep old `JIGSAW_LOBBY_*` aliases temporarily if the React app/tests still rely on them during migration.
4. Preserve the hardened protocol behavior during the rename.
   - Run existing lobby unit tests before deeper generic edits if the rename is done in its own commit.

## Phase 2: Config Model

Goal: initialize the server from a kind config instead of hard-coded jigsaw constants.

Tasks:

1. Add a config module, for example `src/config.ts`.
2. Define resolved config types:

```ts
type LobbyKindConfig = {
    kind: string;
    title: string;
    joinUrlPattern: string;
    maxPlayers: number;
    joinWindowMs: number;
    peerHeartbeatTtlMs: number;
    emptyArchiveMs: number;
    retentionMs: number;
};
```

3. Load config from an env var such as `PEER_MESH_LOBBY_CONFIG`.
   - Support a JSON file path.
   - Provide a built-in default containing the current `jigsaw` behavior.
4. Validate config at startup.
   - `kind` keys use the same conservative id rules as game ids.
   - `title` is a short non-empty string.
   - `joinUrlPattern` is a valid URL-ish string and contains `{id}` exactly once.
   - Numeric limits are positive and bounded.
   - Duplicate kind keys are impossible in JSON object form, but invalid or missing entries should fail clearly.
5. Pass the resolved config into protocol/store construction instead of importing jigsaw constants.
6. Add tests for valid default config and invalid custom config.

## Phase 3: Generic Server Types And Protocol

Goal: replace jigsaw-shaped request/response types with generic kind-plus-display-metadata types.

Tasks:

1. Replace jigsaw-specific exported types in `src/store.ts`.
   - Remove `JigsawBoardType` and `JigsawSurface`.
   - Replace flattened fields with `kind`, `kindTitle`, `joinUrl`, and `metadata`.
   - Keep hardened fields such as `admissionToken` on create/join/resume responses.
2. Use a response shape like:

```ts
type PublicGameLobbyEntry = {
    gameId: string;
    kind: string;
    kindTitle: string;
    joinUrl: string;
    createdAt: string;
    expiresAt: string;
    activePeerCount: number;
    maxPlayers: number;
    metadata: Record<string, string>;
};
```

3. Change `POST /api/games` validation.
   - Require `kind`.
   - Require `metadata` as an object.
   - Enforce at most 10 metadata keys.
   - Enforce short printable string keys and string values.
   - Continue recursively rejecting image/attribution/data-url fields, including inside metadata keys.
   - Reject unknown top-level fields.
4. Change `GET /api/games`.
   - Return all active games when no query is supplied.
   - Support `?kind=jigsaw` filtering for app-specific lobby screens.
   - Reject unknown kind filters with a structured error or return an empty list; prefer empty list if the endpoint is meant for public discovery.
5. Add `GET /api/kinds` if useful for generic clients.
   - Return only safe configured fields: `kind`, `title`, and `joinUrlPattern`.
   - Do not return internal rate-limit or retention values unless there is a client need.
6. Generate `joinUrl` in responses by replacing `{id}` with `encodeURIComponent(gameId)`.
7. Remove `joinCount` from the generic contract unless a true monotonic admission count is restored.
   - Existing UI slot displays should use `activePeerCount / maxPlayers`.
8. Preserve hardened route behavior.
   - Admission tokens remain required for `/resume` and `/peers`.
   - Rate limiting still keys by IP/route/game as before.
   - `Content-Type`, origin, body-size, and id validation still run before store calls.

## Phase 4: Generic SQLite Store

Goal: store generic lobby records without jigsaw-specific columns.

Tasks:

1. Replace `public_games` jigsaw columns:
   - remove `board_type`, `surface`, `tabs`, `piece_count`
   - add `kind text not null`
   - add `metadata_json text not null`
2. Keep only state that must be durable:
   - `game_id`
   - `kind`
   - `metadata_json`
   - `created_at`
   - `expires_at`
   - `archived_at`
   - creator peer/IP fields needed by hardened rate limiting
   - peer/admission rows
3. Do not snapshot lifecycle limits onto rows.
   - On each operation, look up the current kind config.
   - Expiration and retention calculations use current config.
   - If a kind is removed from config, decide behavior explicitly: recommend hiding and rejecting new joins/resumes for that kind while allowing cleanup to delete old rows.
4. Update store methods.
   - `createGame` resolves kind config, computes `expiresAt`, inserts generic metadata, and returns `kindTitle`/`joinUrl`.
   - `listGames` can filter by kind and maps rows through current config.
   - `joinGame`, `resumeGame`, and `upsertPeer` enforce current `maxPlayers`, heartbeat TTL, and stale archive rules for that row's kind.
5. Update indexes.
   - `public_games(kind, archived_at, expires_at, created_at)`.
   - Keep hardened indexes for creator IP, peer freshness, and admissions.
6. Because data compatibility is not required, keep schema migration simple.
   - For dev/test databases, document that old SQLite files should be deleted.
   - Avoid complex ALTER/migration code unless the existing store already has a schema version mechanism.

## Phase 5: Generic React Lobby Client

Goal: make the browser-side lobby client reusable by non-jigsaw apps.

Tasks:

1. Move or recreate public lobby types under a generic peerjs location:
   - `examples/react-crdt/src/lib/peerjs/lobbyTypes.ts`
   - `examples/react-crdt/src/lib/peerjs/lobbyClient.ts`
2. Define generic metadata-aware types:

```ts
type PublicLobbyGame<TMetadata = Record<string, string>> = {
    gameId: string;
    kind: string;
    kindTitle: string;
    joinUrl: string;
    createdAt: string;
    expiresAt: string;
    activePeerCount: number;
    maxPlayers: number;
    metadata: TMetadata;
};
```

3. Update client validation.
   - Accept metadata objects with string values.
   - Keep recursive image/attribution/data-url rejection.
   - Include `admissionToken` in create/join/resume responses and in resume/heartbeat requests.
   - Remove `archiveGame` from the client if hardening has removed the route.
4. Let callers pass a `kind` filter to `listGames`.
5. Keep `baseUrl` behavior compatible with the existing Vite environment variable during migration.
   - Prefer a new generic env var.
   - Continue reading the old jigsaw-specific variable as fallback if needed for tests.

## Phase 6: Migrate Jigsaw To The Generic Client

Goal: preserve the current public jigsaw flow while making jigsaw-specific metadata an app concern.

Tasks:

1. Add jigsaw display metadata helpers.
   - Convert settings to string display metadata, for example:
     - `pieces: "60"`
     - `board: "Voronoi"`
     - `surface: "Plane"`
     - `tabs: "Off"`
   - Keep this metadata non-authoritative.
2. Update public create flow in `JigsawStrangersPlaying.tsx`.
   - Send `kind: 'jigsaw'`.
   - Send `metadata` from the jigsaw helper.
   - Persist returned admission token using the hardened token persistence path.
3. Update public lobby list.
   - Call `listGames({kind: 'jigsaw'})`.
   - Render title/facts from `game.metadata`, `activePeerCount`, `maxPlayers`, and `expiresAt`.
   - Stop requiring typed server fields such as `boardType`, `surface`, `tabs`, and `pieceCount`.
4. Update public join flow.
   - Read display metadata from `admission.game.metadata` only for labels/status.
   - Continue waiting for the real puzzle snapshot over PeerJS.
   - Persist admission token for future resume.
5. Update saved public resume flow.
   - Include admission token on `/resume`.
   - If a saved public game lacks a token, keep the hardened fallback: open local saved peers/private behavior without blocking play.
6. Update persistence types.
   - Replace `publicLobby` typed jigsaw server fields with generic display metadata and public lobby credentials.
   - Keep local jigsaw settings/artifacts/document state separate from public listing metadata.

## Phase 7: Tests

Goal: prove the server is no longer jigsaw-specific while preserving public jigsaw behavior.

Server tests:

1. Config:
   - default config exposes `jigsaw`
   - invalid title, missing `{id}`, bad limits, and invalid kind fail startup validation
2. Protocol:
   - create rejects unknown kind
   - create rejects non-string metadata values
   - create rejects more than 10 metadata keys
   - create rejects forbidden image/attribution keys in metadata
   - list returns all kinds by default
   - list filters by `kind`
   - response includes `kindTitle` and generated `joinUrl`
3. Store:
   - different configured kinds enforce different `maxPlayers`
   - latest config is used after reopening/reconstructing the store
   - removed kind behavior is covered
   - admission token, stale archive, full archive, retention cleanup, and peer freshness still work
4. Schema:
   - no jigsaw-specific columns are required in fresh SQLite schema

React unit/component tests:

1. Generic lobby client:
   - builds URLs with optional kind filter
   - validates generic metadata responses
   - sends admission tokens for resume/heartbeat
2. Jigsaw app:
   - create sends `kind: 'jigsaw'` and string metadata
   - public lobby renders jigsaw metadata from generic `metadata`
   - join persists token and does not rely on metadata for document setup
   - resume includes token and falls back when token is absent

End-to-end tests:

1. Existing public jigsaw create/join smoke still passes.
2. Public refresh/resume smoke still passes with admission tokens.
3. A lightweight server-only fake kind test proves non-jigsaw kinds can be created/listed/joined without a browser app.

## Phase 8: Documentation

Goal: make docs describe the generic coordinator, not a jigsaw-only server.

Tasks:

1. Replace the lobby README with generic peer mesh lobby language.
2. Document responsibilities:
   - peer discovery
   - admission tokens
   - kind-specific lifecycle limits
   - display metadata only
   - no game documents, CRDT updates, artifacts, images, URLs, previews, or attribution
3. Document config file shape.
   - include the default `jigsaw` config
   - explain `title` and `joinUrlPattern`
   - explain metadata limits
4. Document API routes and response shapes.
   - `GET /api/kinds`
   - `GET /api/games`
   - `GET /api/games?kind=jigsaw`
   - create/join/resume/peers with admission tokens
5. Document deployment env vars.
   - generic `PEER_MESH_LOBBY_*` names
   - any temporary legacy jigsaw aliases
6. Document that old SQLite files are disposable and may need deletion after the schema change.

## Phase 9: Verification

Run focused verification after implementation:

```bash
bun test
bun run typecheck
```

from the renamed lobby package.

Then run the React tests touched by the migration:

```bash
npm exec vitest -- run src/apps/jigsaw-strangers/publicLobbyClient.test.ts
npm exec vitest -- run src/apps/jigsaw-strangers/JigsawStrangersApp.test.tsx
npm exec vitest -- run src/apps/jigsaw-strangers/JigsawStrangersPlaying.test.tsx
```

Run the relevant public lobby Playwright smoke once unit tests pass.

## Risks

- Directory rename will touch scripts, test helpers, and docs. Keep it separate from behavioral changes where possible.
- The hardening branch already changes response/request shapes for admission tokens. Genericization should start from that finished state to avoid resolving the same conflicts twice.
- Using latest config for active games means a config mistake can immediately affect existing lobby records. Startup validation and conservative deployment are important.
- Display-only metadata means clients must not depend on it for game initialization. Jigsaw join should continue treating the PeerJS snapshot as the source of truth.
