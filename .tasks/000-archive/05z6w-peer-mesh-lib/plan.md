# Plan: Publishable Peer Mesh Lobby Library

## Goal

Move the reusable peer mesh lobby implementation into a publishable `@umkehr/peer-mesh-lobby` package while keeping a Bun executable and Cloudflare Worker/Durable Object support as explicit secondary entry points.

Decisions from research:

- The reusable code should live in `packages/peer-mesh-lobby`.
- The package should be publishable.
- The root entry point should be Bun-free and expose reusable functions/types only.
- Bun and Cloudflare support should live behind secondary imports.
- Cloudflare support should be public through `@umkehr/peer-mesh-lobby/cloudflare`.
- The package should ship Bun and Cloudflare adapters, but not a concrete generic Node SQLite adapter.
- The library should accept typed config objects; config file loading should stay in the Bun executable/starter.
- Existing `SqlitePublicLobbyStore` import paths do not need to be preserved outside repo-local updates.

## Phase 1: Create the Package Skeleton

Create `packages/peer-mesh-lobby` with the same basic structure as the other publishable workspace packages.

Files to add:

- `packages/peer-mesh-lobby/package.json`
- `packages/peer-mesh-lobby/tsconfig.json`
- `packages/peer-mesh-lobby/tsconfig.worker.json` if the Worker target needs a separate typecheck config
- `packages/peer-mesh-lobby/vitest.worker.config.ts`
- `packages/peer-mesh-lobby/src/`

Package manifest shape:

- `name`: `@umkehr/peer-mesh-lobby`
- `version`: align with the repo, currently `0.2.0`
- `type`: `module`
- `main`: `./dist/index.js`
- `types`: `./dist/index.d.ts`
- `publishConfig.access`: `public`
- `files`: `["dist", "README.md"]`
- `exports`:
  - `.` -> Bun-free library root
  - `./bun` -> Bun SQLite adapter and server starter
  - `./cloudflare` -> Cloudflare Worker/Durable Object exports
  - `./package.json`
- `bin`:
  - `peer-mesh-lobby` -> Bun executable build output, probably `./dist/bin.bun.js`
- scripts:
  - `clean`
  - `build`
  - `typecheck`
  - `test`
  - `test:worker`
  - `typecheck:worker`
  - `test:live`
  - `pack:check`

Development dependencies should include only what the package needs to build and test:

- `typescript`
- `vitest`
- `@cloudflare/vitest-pool-workers`
- `@cloudflare/workers-types`
- `wrangler`
- `@types/bun` or an internal Bun shim if that remains cleaner for emitted types

## Phase 2: Move Portable Code

Move runtime-neutral files from `examples/peer-mesh-lobby/src` to `packages/peer-mesh-lobby/src`.

Move these as reusable root-package files:

- `config.ts`
- `protocol.ts`
- `store.ts`
- `schema.ts`

Create `packages/peer-mesh-lobby/src/index.ts` as the Bun-free root.

Root exports should include:

```ts
export * from './config';
export * from './protocol';
export * from './schema';
export * from './store';
export * from './sqlite-store';
export * from './handler';
```

Add a small optional helper in `handler.ts`:

```ts
export type PeerMeshLobbyHandlerOptions = LobbyProtocolOptions & {
    store: PublicLobbyStore;
};

export function createPeerMeshLobbyHandler(options: PeerMeshLobbyHandlerOptions) {
    return (request: Request) => handleLobbyRequest(request, options.store, options);
}
```

Keep the root entry free of imports from:

- `bun:sqlite`
- `node:crypto`
- `cloudflare:workers`
- Worker/Durable Object types
- `process`
- `Bun`

## Phase 3: Extract a Runtime-Neutral SQLite Store

Create `packages/peer-mesh-lobby/src/sqlite-store.ts`.

Define injected adapter types:

```ts
export type SqlValue = string | number | null | ArrayBuffer;

export type SqliteRunResult = {
    changes: number;
};

export type SyncSqliteInteractor = {
    exec(sql: string): void;
    transaction<T>(fn: () => T): T;
    get<T>(sql: string, params?: readonly SqlValue[]): T | null;
    all<T>(sql: string, params?: readonly SqlValue[]): T[];
    run(sql: string, params?: readonly SqlValue[]): SqliteRunResult;
};

export type AdmissionTokenProvider = {
    randomToken(): string;
    hashToken(token: string): string | Promise<string>;
};

export type SqlitePublicLobbyStoreOptions = {
    sqlite: SyncSqliteInteractor;
    config?: LobbyConfig | (() => LobbyConfig);
    tokens: AdmissionTokenProvider;
    initializeSchema?: boolean;
};
```

Implement `SqlitePublicLobbyStore` in this neutral file by extracting the duplicated lifecycle logic from `store.bun.ts` and `store.cloudflare.ts`.

Key implementation requirements:

- The store implements `PublicLobbyStore`.
- It initializes `schemaSql` and schema migrations when `initializeSchema !== false`.
- It uses the injected `SyncSqliteInteractor` for all SQL.
- It computes admission token hashes before entering sync transactions, so async Web Crypto hashing works for Cloudflare.
- It preserves all current behavior:
  - public game creation limits
  - active game cap
  - join/resume/admission semantics
  - recent peer filtering
  - full/stale/expired/archive cleanup
  - completion reporting and completion percent
  - metadata parsing and validation assumptions
- Shared row conversion helpers and lifecycle helpers should live in this file, not in runtime adapters.

After this phase, Bun and Cloudflare store files should mostly be adapter code, not duplicate lobby behavior.

## Phase 4: Add Bun Secondary Entry Point

Create `packages/peer-mesh-lobby/src/bun.ts`.

It should export Bun-specific utilities:

- `createBunSqliteInteractor(database: Database): SyncSqliteInteractor`
- `createBunAdmissionTokenProvider(): AdmissionTokenProvider`
- `BunSqlitePublicLobbyStore` or `SqlitePublicLobbyStore` wrapper that opens a Bun SQLite database from a path
- `servePeerMeshLobbyWithBun(...)` or similar server starter
- any Bun-specific env/config helpers needed by the executable

Create `packages/peer-mesh-lobby/src/bin.bun.ts` as the executable entry.

Move the current `examples/peer-mesh-lobby/src/index.ts` behavior into the Bun secondary entry:

- parse `HOST` / `PEER_MESH_LOBBY_HOST`
- parse `PORT` / `PEER_MESH_LOBBY_PORT`
- parse `PEER_MESH_LOBBY_DB`
- load `PEER_MESH_LOBBY_CONFIG` from a file path using Bun APIs
- parse allowed origins
- apply `PEER_MESH_LOBBY_DEV_CORS`
- apply `PEER_MESH_LOBBY_TRUST_PROXY`
- construct the Bun SQLite store
- install the memory rate limiter
- call `Bun.serve`

The reusable library should still accept only typed config objects or parsed JSON through existing `config.ts` helpers. File loading is Bun-starter-only.

## Phase 5: Add Cloudflare Secondary Entry Point

Create `packages/peer-mesh-lobby/src/cloudflare.ts`.

It should export:

- `initializeDurableObjectLobbyStorage`
- `DurableObjectPublicLobbyStore`
- `PeerMeshLobbyDurableObject`
- default Worker `fetch` handler if useful for Wrangler
- Cloudflare `Env` type

Refactor current Cloudflare implementation to use the neutral SQLite store:

- Wrap `DurableObjectStorage.sql` as `SyncSqliteInteractor`.
- Wrap `storage.transactionSync()` as the interactor transaction method.
- Keep schema initialization in `blockConcurrencyWhile`.
- Keep Worker config parsing from `PEER_MESH_LOBBY_CONFIG` as JSON object/string env value.
- Keep client IP extraction from `CF-Connecting-IP`.
- Keep protocol `rateLimiter: false` for the Worker target.
- Keep Cloudflare token generation and async Web Crypto hashing in the Cloudflare secondary entry.

The `./cloudflare` subpath may import `cloudflare:workers`; the root entry must not.

## Phase 6: Move Tests to the Package

Move package-level tests from `examples/peer-mesh-lobby/src` to `packages/peer-mesh-lobby/src`.

Move or recreate:

- `config.bun.test.ts`
- `protocol.bun.test.ts`
- `store.bun.test.ts`
- `protocol.live.bun.test.ts`
- `index.worker.vitest.ts`

Update imports to package-local files and new secondary entries.

Add at least one import-boundary smoke test:

- Import the root package entry without Bun globals.
- Assert the root entry exposes portable APIs.
- Assert this test does not import `bun:sqlite` or Cloudflare-only modules.

Good options:

- A Vitest test that imports `src/index.ts`.
- A post-build Node smoke command that imports `dist/index.js`.

Keep existing behavior tests passing:

- Bun store/protocol tests should exercise the Bun wrapper plus the neutral SQLite store.
- Worker tests should exercise the Cloudflare wrapper plus the neutral SQLite store.

## Phase 7: Convert `examples/peer-mesh-lobby` to a Thin Example

Leave `examples/peer-mesh-lobby` as the executable/demo location, but make it depend on `@umkehr/peer-mesh-lobby`.

Update `examples/peer-mesh-lobby/package.json`:

- add dependency: `"@umkehr/peer-mesh-lobby": "workspace:*"`
- keep or simplify scripts:
  - `dev`
  - `start`
  - `dev:worker`
  - `deploy:wrangler`
  - `local-peerjs`
- point Bun dev/start at an example-local wrapper or the package bin
- point Worker dev at a Worker entry that imports from `@umkehr/peer-mesh-lobby/cloudflare`

Possible example source shape:

- `examples/peer-mesh-lobby/src/index.ts`
  - imports the Bun starter from `@umkehr/peer-mesh-lobby/bun`
  - starts the server so the default SQLite path remains relative to the example cwd
- `examples/peer-mesh-lobby/src/index.worker.ts`
  - re-exports the package Cloudflare default and Durable Object class if Wrangler needs a local main

Update:

- `examples/peer-mesh-lobby/README.md`
- `examples/peer-mesh-lobby/wrangler.jsonc.example`
- `examples/react-crdt/tests/helpers/lobby.ts` only if the Bun executable path changes

The example should still work with the same documented environment variables.

## Phase 8: Workspace and Compatibility Updates

Update references across the repo.

Likely changes:

- `pnpm-lock.yaml` after dependency/package changes
- any imports that referenced files under `examples/peer-mesh-lobby/src`
- task/docs references that mention test commands, if they are active docs rather than archive notes
- root recursive scripts should pick up the new package automatically through `packages/*`

Decide whether `examples/peer-mesh-lobby` remains a workspace package with tests or becomes a docs/demo-only package. Prefer keeping it as a workspace package if it still owns executable scripts.

## Phase 9: Verification

Run package checks:

```bash
pnpm --filter @umkehr/peer-mesh-lobby build
pnpm --filter @umkehr/peer-mesh-lobby typecheck
pnpm --filter @umkehr/peer-mesh-lobby test
pnpm --filter @umkehr/peer-mesh-lobby typecheck:worker
pnpm --filter @umkehr/peer-mesh-lobby test:worker
pnpm --filter @umkehr/peer-mesh-lobby pack:check
```

Run import-boundary checks:

```bash
node -e "import('./packages/peer-mesh-lobby/dist/index.js').then(m => console.log(Object.keys(m).sort().join('\\n')))"
```

Run example checks:

```bash
pnpm --filter @umkehr/example-peer-mesh-lobby typecheck
```

If scripts still exist on the example package:

```bash
pnpm --filter @umkehr/example-peer-mesh-lobby dev
pnpm --filter @umkehr/example-peer-mesh-lobby dev:worker
```

For live protocol smoke tests:

```bash
PEER_MESH_LOBBY_TEST_URL=http://127.0.0.1:8788 pnpm --filter @umkehr/peer-mesh-lobby test:live
```

For React integration risk, run the targeted tests that start the lobby:

```bash
pnpm --filter @umkehr/example-react-crdt test:e2e:jigsaw-strangers-static
```

Adjust the final command to the exact script name in `examples/react-crdt/package.json` if needed.

## Notes for Implementation

- Use mechanical moves where possible to preserve behavior and reviewability.
- Extract the neutral SQLite store before trying to polish package exports; behavior parity is the hard part.
- Keep the package root boring and strictly runtime-neutral.
- Do not add a generic Node SQLite dependency unless a later consumer asks for it.
- Treat Cloudflare as an optional subpath by import discipline, not by making the root package depend on Worker globals.
