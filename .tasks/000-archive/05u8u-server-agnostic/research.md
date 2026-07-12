# Research: Server-Agnostic Peer Mesh Lobby

## Goal

Make `examples/jigsaw-strangers-lobby` generic enough to coordinate PeerJS-mesh games beyond jigsaw puzzles.

The desired server role is narrow: accept public game records, enforce kind-specific admission/lifecycle limits, return recent PeerJS bootstrap peers, and avoid storing game documents, CRDT history, artifacts, images, or game-specific state.

## Relevant Files

- `examples/jigsaw-strangers-lobby/src/index.ts`
- `examples/jigsaw-strangers-lobby/src/protocol.ts`
- `examples/jigsaw-strangers-lobby/src/store.ts`
- `examples/jigsaw-strangers-lobby/src/store.bun.ts`
- `examples/jigsaw-strangers-lobby/src/store.bun.test.ts`
- `examples/jigsaw-strangers-lobby/src/protocol.bun.test.ts`
- `examples/jigsaw-strangers-lobby/README.md`
- `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyTypes.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/publicLobbyClient.ts`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicLobby.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPlaying.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/JigsawStrangersPublicJoining.tsx`
- `examples/react-crdt/src/apps/jigsaw-strangers/privateGame.ts`
- `examples/react-crdt/src/lib/peerjs/usePeerJsMeshSync.ts`
- `examples/react-crdt/src/lib/peerjs/meshProtocol.ts`

## Current State

The lobby is currently a PeerJS mesh coordinator, but the public API and storage schema are still jigsaw-specific.

Server routes:

- `GET /health`
- `GET /api/games`
- `POST /api/games`
- `POST /api/games/:gameId/join`
- `POST /api/games/:gameId/resume`
- `POST /api/games/:gameId/peers`

The current working tree also contains hardening-oriented edits for admission tokens, rate limiting, automatic stale cleanup, and `/archive` removal. Those changes are useful foundations, but the generic server work should still treat the public contract as jigsaw-shaped until the React client/types/tests are updated.

Current jigsaw coupling:

- `store.ts` defines `JigsawBoardType`, `JigsawSurface`, and `PublicGameLobbyEntry` fields such as `boardType`, `surface`, `tabs`, and `pieceCount`.
- `protocol.ts` validates jigsaw-specific fields and cross-field rules.
- `store.bun.ts` persists jigsaw fields as first-class columns in `public_games`.
- The React `PublicLobbyClient` rejects responses without jigsaw fields.
- `JigsawStrangersPublicLobby` renders title/facts directly from jigsaw fields.
- `JigsawStrangersPlaying` creates public lobby records by spreading `session.publicLobby` into the request body.
- `JigsawStrangersPublicJoining` persists returned jigsaw lobby metadata onto the saved game session.

The underlying PeerJS mesh layer is already generic. `usePeerJsMeshSync<TState>` only needs `actor`, `docId`, a protocol config, and bootstrap peer ids. The lobby does not need to know the CRDT schema or game rules.

## Target Model

Rename the conceptual server from "jigsaw strangers lobby" to a generic peer mesh lobby, even if the directory rename is deferred.

The generic public game record should be:

```ts
type LobbyGameEntry = {
    gameId: string;
    kind: string;
    createdAt: string;
    expiresAt: string;
    activePeerCount: number;
    maxPlayers: number;
    metadata: Record<string, unknown>;
};
```

The server should understand and enforce:

- The configured game `kind`.
- The lifecycle limits for that kind.
- Peer/admission records.
- Small validated public metadata for listing/filtering/display.

The server should not understand or store:

- Game documents.
- CRDT updates or snapshots.
- PeerJS mesh messages.
- Image artifacts, image URLs, attribution, or previews.
- Game-specific private settings that are not needed for public discovery.

## Configuration

Add a config file loaded at server startup, probably through an env var such as `PEER_MESH_LOBBY_CONFIG`, with a sensible local default.

Suggested shape:

```json
{
  "kinds": {
    "jigsaw": {
      "maxPlayers": 10,
      "joinWindowMs": 1200000,
      "peerHeartbeatTtlMs": 60000,
      "emptyArchiveMs": 120000,
      "retentionMs": 1800000,
      "maxPublicMetadataBytes": 2048,
      "publicMetadataSchema": {
        "type": "object",
        "additionalProperties": false,
        "required": ["boardType", "surface", "tabs", "pieceCount"],
        "properties": {
          "boardType": {"enum": ["voronoi", "monotile"]},
          "surface": {"enum": ["plane", "torus", "mobius"]},
          "tabs": {"type": "boolean"},
          "pieceCount": {"type": "integer", "minimum": 1, "maximum": 1000}
        }
      }
    }
  },
  "defaults": {
    "peerHeartbeatTtlMs": 60000,
    "emptyArchiveMs": 120000,
    "retentionMs": 1800000
  }
}
```

Implementation notes:

- Start with a small local validator for the subset of JSON Schema we need, or add a real JSON Schema dependency if config flexibility is more important than keeping the Bun server dependency-free.
- Config validation should fail fast at startup with clear errors.
- Store the resolved per-kind limits on each game row at creation time. That keeps existing games stable if config changes while the server is running or after restart.
- Keep global abuse controls, such as total active game cap and IP rate limits, outside per-kind config unless there is a concrete need for kind-specific rate limits.

## API Changes

Recommended generic API shape:

- `GET /api/kinds`: return configured public kinds and safe display metadata, if needed.
- `GET /api/games?kind=jigsaw`: list active games, optionally filtered by kind.
- `POST /api/games`: create a game with `kind`, `gameId`, `creatorPeerId`, optional `actor`, and `metadata`.
- `POST /api/games/:gameId/join`: return bootstrap peers and admission token.
- `POST /api/games/:gameId/resume`: require admission token, heartbeat peer, return bootstrap peers.
- `POST /api/games/:gameId/peers`: require admission token and heartbeat peer.

Suggested create request:

```json
{
  "kind": "jigsaw",
  "gameId": "local-crdt-doc-id",
  "creatorPeerId": "peer-id",
  "actor": "actor-id",
  "metadata": {
    "boardType": "voronoi",
    "surface": "plane",
    "tabs": false,
    "pieceCount": 60
  }
}
```

Suggested response:

```json
{
  "game": {
    "kind": "jigsaw",
    "gameId": "local-crdt-doc-id",
    "createdAt": "2026-07-09T12:00:00.000Z",
    "expiresAt": "2026-07-09T12:20:00.000Z",
    "activePeerCount": 1,
    "maxPlayers": 10,
    "metadata": {
      "boardType": "voronoi",
      "surface": "plane",
      "tabs": false,
      "pieceCount": 60
    }
  },
  "admissionToken": "opaque-token"
}
```

Compatibility options:

- Break the jigsaw client and update all callers in one pass. This is simpler.
- Or temporarily accept the old jigsaw create body, translate it into `{kind: "jigsaw", metadata: ...}`, and return both old flattened fields and new `metadata`. This lowers migration risk but keeps the API messy longer.

I would choose the clean break unless published clients already depend on the current API.

## Storage Changes

Replace jigsaw-specific columns in `public_games`:

- Remove or stop adding `board_type`, `surface`, `tabs`, and `piece_count`.
- Add `kind text not null`.
- Add `metadata_json text not null`.
- Add resolved lifecycle columns, for example:
  - `max_players integer not null`
  - `expires_at text not null`
  - `peer_heartbeat_ttl_ms integer not null`
  - `empty_archive_ms integer not null`
  - `retention_ms integer not null`

Keep existing peer/admission tables conceptually:

- `game_peers(game_id, peer_id, actor, first_seen_at, last_seen_at)`
- `game_admissions(game_id, token_hash, peer_id, created_at, last_used_at)`

Update indexes:

- `public_games(kind, archived_at, expires_at, created_at)` for filtered listing.
- Keep creator/rate indexes if the durable IP create backstop remains in SQLite.
- Keep peer freshness and admission indexes from the hardening work.

Migration can be simple because this is an example server. If preserving local dev SQLite data matters, create a one-time migration that maps existing rows to `kind = 'jigsaw'` and moves jigsaw columns into `metadata_json`.

## Client Changes

Create generic lobby types in a shared location rather than under `apps/jigsaw-strangers`.

Possible path:

- `examples/react-crdt/src/lib/peerjs/lobbyTypes.ts`
- `examples/react-crdt/src/lib/peerjs/lobbyClient.ts`

The generic client should expose typed metadata through generics:

```ts
type LobbyGameEntry<TMetadata = Record<string, unknown>> = {
    gameId: string;
    kind: string;
    createdAt: string;
    expiresAt: string;
    activePeerCount: number;
    maxPlayers: number;
    metadata: TMetadata;
};
```

Jigsaw-specific code should own:

- The `JigsawPublicLobbyMetadata` type.
- Mapping jigsaw settings to public metadata.
- Rendering jigsaw lobby list labels/facts.
- Validating/casting `metadata` from the generic client.

Update jigsaw call sites:

- `privateGame.ts`: return jigsaw metadata only, not server-shaped lobby fields.
- `JigsawStrangersPlaying.tsx`: create public game with `kind: 'jigsaw'` and `metadata`.
- `JigsawStrangersPublicJoining.tsx`: read jigsaw metadata from `admission.game.metadata`.
- `JigsawStrangersPublicLobby.tsx`: filter/list `kind === 'jigsaw'` and render via jigsaw metadata.
- `privateGamePersistence.ts`: persist generic public lobby credentials separately from jigsaw display metadata if admission tokens are part of the final hardening contract.

## Current Consistency Issues To Resolve

These are not the genericization itself, but they are close enough that the generic migration should not copy them forward:

- The current server/store types include admission tokens, but the React `PublicLobbyClient` request/response types do not. Heartbeats and resume calls currently omit `admissionToken`.
- The README still documents older jigsaw values such as `rectangular`, `hat`, and `hex`, while current protocol code accepts `voronoi` and `monotile`.
- `joinCount` is historically named, but current behavior effectively reports recent active peer count. A generic API should prefer `activePeerCount` and omit `joinCount` unless there is a real monotonic admission counter to expose.
- The old `/archive` client method still exists in React types/tests, while the hardening plan removes the public destructive endpoint.

## Suggested Implementation Sequence

1. Add config loading and startup validation.
2. Introduce generic server types: `LobbyGameKind`, `LobbyGameEntry`, `CreateLobbyGameInput`, and `LobbyGameMetadata`.
3. Change protocol create/list validation to use `kind` and `metadata`.
4. Change SQLite schema to store `kind`, `metadata_json`, and resolved lifecycle limits.
5. Keep admission-token and stale-cleanup hardening aligned with the generic types.
6. Extract a generic React lobby client and type jigsaw metadata as an app-level concern.
7. Update jigsaw public create/list/join/resume flows to use `kind: 'jigsaw'`.
8. Update tests and README.
9. Optionally rename the package/directory once behavior is generic.

## Test Coverage Needed

Server tests:

- Config accepts a valid `jigsaw` kind and rejects invalid/duplicate/missing kind definitions.
- Create rejects unknown `kind`.
- Create validates `metadata` against the configured kind schema.
- List can return all active games or filter by kind.
- Game rows use the kind's `maxPlayers`, `joinWindowMs`, heartbeat TTL, stale archive time, and retention time.
- Different kinds can have different max player counts and expiration windows.
- Bootstrap peer, resume, heartbeat, full-game archive, stale archive, and retention cleanup still work across kinds.
- Image/large-data forbidden-key checks still apply recursively inside `metadata`.

React tests:

- Generic lobby client accepts `metadata`.
- Jigsaw create sends `{kind: 'jigsaw', metadata: ...}`.
- Jigsaw lobby list renders from `game.metadata`.
- Public join persists/restores jigsaw metadata from `game.metadata`.
- Saved public resume still works with admission tokens once token support is wired through the client.

End-to-end tests:

- Existing jigsaw public create/join/refresh/resume smoke should still pass.
- Add a small fake second kind at protocol/store level to prove the server is not jigsaw-only. A full non-jigsaw browser app is not required for the first pass.

## Open Questions

1. Should the API make `kind` globally unique by config key only, or should kinds also have a human-readable title/icon/color returned by `GET /api/kinds` for generic UIs?
    - yeah let's store a human readable title and a URL pattern for joining a game by ID, like `https://jigsaws.com/join?game={id}`
2. Do we need a generic cross-game lobby UI, or will every app filter to its own kind and render its own metadata?
    - every app will filter by kind
3. How flexible should `publicMetadataSchema` be? A small built-in validator is enough for jigsaw, but arbitrary future games may want fuller JSON Schema support.
    - it's descriptive only, so values can all be strings, and limited to 10 keys
4. Should lifecycle limits be snapshotted onto each game row at creation, or should active games always use the latest config after restart?
    - use latest
5. Should the same `gameId` be globally unique across all kinds, or unique per kind? Global uniqueness is simpler because PeerJS mesh `docId` is already just `gameId`.
    - global unique is fine
6. Should `GET /api/games` default to all kinds, or require a `kind` filter to prevent unrelated games from sharing one public listing?
    - we can give all kinds
7. Should public metadata be limited to display-only fields, or may a game rely on it for initial setup? For jigsaw joiners, the real document still comes from peers, so metadata should remain non-authoritative.
    - display-only
8. Are admission tokens part of this task's scope, or should genericization be layered on top of the ongoing hardening work after token wiring is complete?
    - this will run after hardening
9. Is a directory/package rename desired now (`peer-mesh-lobby`) or should it wait until after the jigsaw client has migrated?
    - go ahead and rename
10. Do we need compatibility with any existing public lobby data, or can SQLite data be treated as disposable example/dev state?
    - no need
