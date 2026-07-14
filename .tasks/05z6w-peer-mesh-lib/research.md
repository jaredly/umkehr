# Research: Peer Mesh Lobby as a Library

## Request

Make `examples/peer-mesh-lobby` usable as both a library and an executable. The library should not rely on Bun if possible; one likely shape is a config object plus an injected SQLite interactor.

## Current State

Relevant local files:

- `examples/peer-mesh-lobby/package.json`
- `examples/peer-mesh-lobby/src/index.ts`
- `examples/peer-mesh-lobby/src/cli.ts`
- `examples/peer-mesh-lobby/src/index.worker.ts`
- `examples/peer-mesh-lobby/src/protocol.ts`
- `examples/peer-mesh-lobby/src/store.ts`
- `examples/peer-mesh-lobby/src/store.bun.ts`
- `examples/peer-mesh-lobby/src/store.cloudflare.ts`
- `examples/peer-mesh-lobby/src/schema.ts`
- `examples/peer-mesh-lobby/src/config.ts`
- `examples/peer-mesh-lobby/src/admission.bun.ts`
- `examples/peer-mesh-lobby/src/admission.cloudflare.ts`
- `examples/react-crdt/tests/helpers/lobby.ts`

The code is already split into a mostly portable HTTP layer and runtime-specific entry/storage layers.

Portable pieces:

- `protocol.ts` exports `handleLobbyRequest(request, store, options)` and only depends on standard `Request`, `Response`, `URL`, JSON, `TextDecoder`, and the `PublicLobbyStore` interface.
- `store.ts` defines the public store interface, domain types, constants, and `LobbyStoreError`.
- `config.ts` parses and validates a plain `LobbyConfig` object. It does not depend on Bun.
- `schema.ts` exports the SQLite schema string and is runtime-neutral.

Runtime-specific pieces:

- `index.ts` is the Bun executable entrypoint. It reads `process.env`, loads config with `Bun.file`, constructs `SqlitePublicLobbyStore`, calls `Bun.serve`, and logs the listening URL.
- `cli.ts` only imports `./index`, so it is also Bun-specific by transitive import.
- `store.bun.ts` imports `bun:sqlite` and Bun/Node crypto helpers.
- `admission.bun.ts` imports `node:crypto`.
- `index.worker.ts`, `store.cloudflare.ts`, and `admission.cloudflare.ts` target Cloudflare Workers and Durable Objects.
- `examples/react-crdt/tests/helpers/lobby.ts` starts the lobby by spawning Bun against `src/index.ts`.

Package shape today:

- The package is named `@umkehr/example-peer-mesh-lobby`, is `private: true`, and has no `main`, `types`, `exports`, `files`, or build script.
- The root `pnpm-workspace.yaml` already includes `examples/*`, so the package can participate in workspace linking.
- Current scripts are executable/runtime oriented: Bun for local server and Bun tests, Wrangler/Vitest for the Worker target.

## Feasibility

Yes. The most important boundary already exists: `handleLobbyRequest` takes a `PublicLobbyStore`. A Bun-free library can export the portable pieces immediately as long as the package root does not import `src/index.ts`, `store.bun.ts`, or `admission.bun.ts`.

The larger opportunity is to deduplicate the two SQLite store implementations. `store.bun.ts` and `store.cloudflare.ts` contain nearly identical lobby lifecycle logic. Their meaningful differences are:

- SQL adapter API: `bun:sqlite` `Database` versus Durable Object `SqlStorage`.
- Transaction wrapper: `db.transaction(...)()` versus `storage.transactionSync(...)`.
- Token helpers: Node crypto is sync; Web Crypto digest is async.
- Runtime storage initialization: Bun owns a database path; Cloudflare owns `DurableObjectStorage`.

Those differences are small enough to isolate behind injected adapters.

## Recommended Library Surface

Make `src/index.ts` the Bun-free library root and move the current executable code elsewhere, for example `src/bin.bun.ts` or `src/server.bun.ts`.

Recommended root exports:

```ts
export * from './config';
export * from './protocol';
export * from './schema';
export * from './store';
export * from './sqlite-store';
```

Optional ergonomic helper:

```ts
export type PeerMeshLobbyHandlerOptions = LobbyProtocolOptions & {
    store: PublicLobbyStore;
};

export function createPeerMeshLobbyHandler(options: PeerMeshLobbyHandlerOptions) {
    return (request: Request) => handleLobbyRequest(request, options.store, options);
}
```

This is thin, but useful for consumers embedding the lobby in another HTTP server:

```ts
const store = new SqlitePublicLobbyStore({
    sqlite,
    config,
    tokens,
});

const handleRequest = createPeerMeshLobbyHandler({
    store,
    allowedOrigins: ['https://app.example'],
    rateLimiter: createMemoryLobbyRateLimiter(),
});
```

`handleLobbyRequest` should remain public. It is the lowest-level API and is already the cleanest integration point.

## SQLite Interactor Shape

Add a runtime-neutral SQLite store that implements `PublicLobbyStore` over an injected synchronous SQLite interactor.

Suggested types:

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

Why synchronous SQL:

- Both current SQL targets are synchronous inside transactions.
- Cloudflare `transactionSync()` cannot await inside the callback.
- Bun SQLite and common Node adapters like `better-sqlite3` are naturally synchronous.
- Token hashing can stay async by computing hashes before entering sync transactions, as `store.cloudflare.ts` already does for resume/upsert/completion.

The neutral store should own all lifecycle logic currently duplicated between `store.bun.ts` and `store.cloudflare.ts`. Runtime adapters then become small wrappers:

- Bun adapter opens `new Database(path)`, applies pragmas, and maps `query().get/all/run` to `SyncSqliteInteractor`.
- Cloudflare adapter wraps `storage.sql.exec(...)` and `storage.transactionSync(...)`.
- Node consumers can provide their own adapter without the package taking a dependency on `better-sqlite3`, `node:sqlite`, or any native module.

The Bun-specific `SqlitePublicLobbyStore` class name could either:

- stay as a compatibility wrapper around the new neutral store, or
- move to a clearer name like `BunSqlitePublicLobbyStore`.

Keeping the current name in `store.bun.ts` is lower churn for existing tests and scripts.

## Executable Shape

Keep the Bun executable, but prevent it from being the package root.

Recommended changes:

- Move current `src/index.ts` executable code to `src/server.bun.ts` or `src/bin.bun.ts`.
- Change `src/cli.ts` to import that Bun entrypoint.
- Update package scripts from `bun run src/index.ts` to `bun run src/cli.ts` or `bun run src/bin.bun.ts`.
- Preserve all current environment variable behavior in the Bun executable.
- Keep Worker code in `src/index.worker.ts`; it can either keep using a Cloudflare-specific store wrapper or wrap the new neutral SQLite store.

This lets library imports avoid Bun while existing local development remains simple.

## Package Export Options

If this is only an internal workspace library, package exports can be added with minimal ceremony, but consumers running under plain Node still need built JavaScript. If this is meant to be a real reusable package, add a build.

Recommended published-style exports after adding a `tsc` build:

```json
{
  "name": "@umkehr/peer-mesh-lobby",
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    },
    "./bun": {
      "types": "./dist/bun.d.ts",
      "import": "./dist/bun.js"
    },
    "./cloudflare": {
      "types": "./dist/cloudflare.d.ts",
      "import": "./dist/cloudflare.js"
    }
  },
  "bin": {
    "peer-mesh-lobby": "./dist/bin.bun.js"
  }
}
```

Important constraint: the root export must not import Bun or Cloudflare-only modules. Runtime-specific exports can exist, but consumers should opt into them explicitly.

There is a naming/location decision:

- Keep the package in `examples/peer-mesh-lobby` and make it library-capable but private.
- Move or copy the reusable part to `packages/peer-mesh-lobby` and leave `examples/peer-mesh-lobby` as an executable/demo wrapper.

The second option matches the current monorepo layout better if the library is intended to be published or depended on by other packages.

## Testing Strategy

Minimum tests for the library split:

- Add an import smoke test for the root library entry that runs without Bun globals and does not load `bun:sqlite`.
- Keep existing Bun protocol/store tests passing through the compatibility Bun wrapper.
- Keep Worker tests passing, ideally after switching the Worker store to the shared neutral SQLite store.
- Add a focused neutral SQLite store test using a tiny fake/interactor or the existing Bun adapter through the new interface.
- Update React E2E helpers only if the executable path changes; they can continue spawning Bun for local integration tests.

Useful verification commands once implemented:

```bash
cd examples/peer-mesh-lobby
bun run test
bun run typecheck
pnpm run test:worker
pnpm run typecheck:worker
```

If a package build is added:

```bash
pnpm --filter @umkehr/peer-mesh-lobby build
pnpm --filter @umkehr/peer-mesh-lobby pack:check
```

## Risks

- The largest risk is behavior drift while deduplicating `store.bun.ts` and `store.cloudflare.ts`. The SQL is duplicated today, so extraction should be mechanical and backed by both Bun and Worker tests.
- Async token hashing must stay outside synchronous transactions. This is already true in the Cloudflare implementation and should be preserved in the neutral store design.
- A package root that accidentally imports the Bun executable will make the "library does not rely on Bun" goal fail even if the lower-level protocol/store code is portable.
- A source-only package may work under Bun/Vite but not under plain Node. Decide whether "library" means source-level workspace import or built npm-style package.

## Open Questions

1. Should this become a publishable package, likely `@umkehr/peer-mesh-lobby`, or just a private workspace package with cleaner exports?
    - yes, publishable
2. Should reusable code stay under `examples/peer-mesh-lobby`, or should it move to `packages/peer-mesh-lobby` with the example executable depending on it?
    - put it in packages
3. Should the package ship any concrete Node SQLite adapter, or only the generic `SyncSqliteInteractor` interface plus Bun/Cloudflare adapters?
    - just bun and cloudflare
4. Should Cloudflare Durable Object support be part of the public library API, or remain an example/runtime target?
    - yes, as an optional dependency (imported via `@umkehr/peer-mesh-lobby/cloudflare`)
5. Should the public library expose only request handlers and stores, or should it also expose server starters for specific runtimes?
    - so the main entry point should just be the reusable functions, but the secondary entry points can have the server starters
6. Should config loading from files remain Bun-executable-only, with the library accepting only parsed objects/JSON strings?
    - yes, library should just accept typed config objects
7. Is preserving the existing `SqlitePublicLobbyStore` import path important for downstream or test compatibility?
    - I don't think it's imported anywhere
