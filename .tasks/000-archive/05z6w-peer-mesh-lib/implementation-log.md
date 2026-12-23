# Implementation Log: Peer Mesh Lobby Library

## Phase 1: Package Skeleton

- Started extracting `examples/peer-mesh-lobby` into a publishable `packages/peer-mesh-lobby` package.
- Created the package directory structure.

## Phase 2: Portable Code Move

- Copied the runtime-neutral config, protocol, store interface, and schema files into `packages/peer-mesh-lobby/src`.
- Copied the existing package-level Bun and Worker tests into the new package so they can be updated against the new entry points.
- Added a Bun-free root entry, `src/index.ts`, and a small `createPeerMeshLobbyHandler` helper.

## Phase 3: Shared SQLite Store

- Added `src/sqlite-store.ts`, a runtime-neutral `SqlitePublicLobbyStore` backed by an injected synchronous SQLite interactor and injected admission token provider.
- Extracted schema initialization and migration into `initializeSqliteLobbySchema`.
- Preserved async token hashing by computing token hashes before entering synchronous transactions.
- Workaround: during the mechanical extraction, some SQL call sites remained variadic while new adapters pass arrays. The shared store normalizes both forms internally to keep the behavior move low-risk.

## Phase 4: Bun Entry

- Added `src/bun.ts` with the Bun SQLite interactor, Bun token provider, Bun store wrapper, env parsing, and `servePeerMeshLobbyWithBun` / `startPeerMeshLobbyFromBunEnv`.
- Added `src/bin.bun.ts` as the package executable entry.

## Phase 5: Cloudflare Entry

- Added `src/cloudflare.ts` with the Durable Object SQL interactor, Web Crypto token provider, storage initializer, store wrapper, Durable Object class, and Worker default export.
- Updated the migrated Bun and Worker tests to import from `./bun` and `./cloudflare`.

## Phase 7: Thin Example Wrapper

- Updated `examples/peer-mesh-lobby` to depend on `@umkehr/peer-mesh-lobby`.
- Replaced the example Bun entry with a call to `startPeerMeshLobbyFromBunEnv` from `@umkehr/peer-mesh-lobby/bun`.
- Replaced the example Worker entry with re-exports from `@umkehr/peer-mesh-lobby/cloudflare`.
- Removed the duplicated example implementation and tests so the example no longer carries a stale second copy of the lobby logic.
- Workaround: because local workspace imports resolve package exports to `dist`, example scripts now build `@umkehr/peer-mesh-lobby` before starting Bun or Wrangler.
- Updated the React E2E lobby helper to run a cached `pnpm --filter @umkehr/peer-mesh-lobby build` before it directly spawns `bun run src/index.ts`.
- Removed the example's old Worker test config and test-only dev dependencies after moving those tests into the package.
- Reran `pnpm --filter @umkehr/example-peer-mesh-lobby typecheck` and `typecheck:worker` after the cleanup; both passed.

## Workspace Install

- Ran `CI=true pnpm install --no-frozen-lockfile` successfully to add the new workspace package to the lockfile and create dependency links.
- Issue: pnpm warned that it could not create the `peer-mesh-lobby` bin link because `packages/peer-mesh-lobby/dist/bin.bun.js` does not exist before build. This is non-fatal and comes from pointing the publishable package bin at `dist`; the example scripts build the package before use.
- Reran `CI=true pnpm install --no-frozen-lockfile` after trimming unused example test dependencies; it completed without lockfile issues.

## Verification Notes

- `pnpm --filter @umkehr/peer-mesh-lobby typecheck:worker` passed on the first run.
- Issue: initial main typecheck failed because `tsconfig.json` referenced `bun-types` directly. In this workspace, `@types/bun` is exposed through the `bun` type directive, so `tsconfig.json` was updated to use `"bun"`.
- Issue: main typecheck then caught that the shared `SqlValue` includes `ArrayBuffer` for Cloudflare, while Bun SQLite bindings do not. The Bun adapter now casts at the adapter boundary; the current lobby schema only binds strings, numbers, and nulls.
- `pnpm --filter @umkehr/peer-mesh-lobby typecheck` passed after the fixes.
- `pnpm --filter @umkehr/peer-mesh-lobby build` passed.
- `pnpm --filter @umkehr/peer-mesh-lobby test` passed: 38 Bun tests.
- Issue: `pnpm --filter @umkehr/peer-mesh-lobby test:worker` failed inside the sandbox with `listen EPERM: operation not permitted 127.0.0.1`. Reran the same command with local-bind approval, and it passed: 7 Worker tests.
- `pnpm --filter @umkehr/example-peer-mesh-lobby typecheck` passed.
- `pnpm --filter @umkehr/example-peer-mesh-lobby typecheck:worker` passed.
- Issue: running `pack:check` in parallel with example typechecks raced against their package build step, so the first dry-run tarball listed only `README.md` and `package.json`. Rerunning build and pack sequentially is needed to verify the publish payload.
- Sequential `pnpm --filter @umkehr/peer-mesh-lobby build` followed by `pnpm --filter @umkehr/peer-mesh-lobby pack:check` passed; the dry-run tarball included `dist`.
- Issue: a direct Node import of `dist/index.js` failed because emitted relative imports were extensionless. Updated package source imports/exports to use `.js` specifiers so the publishable ESM output can load in Node.
- Direct Node import of `packages/peer-mesh-lobby/dist/index.js` passed after the `.js` specifier fix and exposed only reusable root APIs.
- Reran `pnpm --filter @umkehr/peer-mesh-lobby test` after the ESM fix: passed, 38 Bun tests.
- Reran `pnpm --filter @umkehr/peer-mesh-lobby test:worker` after the ESM fix with local-bind approval: passed, 7 Worker tests.
- Final `pnpm --filter @umkehr/peer-mesh-lobby build` and `pnpm --filter @umkehr/peer-mesh-lobby pack:check` passed; the final dry-run tarball included `dist`.
- Reran `pnpm --filter @umkehr/peer-mesh-lobby test:worker` after restoring `packages/peer-mesh-lobby/wrangler.jsonc`: passed, 7 Worker tests.
- Replaced the copied example README in `packages/peer-mesh-lobby` with package-focused usage notes and reran `build` plus `pack:check`; the dry-run tarball included the concise README and `dist`.
- Removed the unnecessary `./package.json` export from `@umkehr/peer-mesh-lobby`; the package does not need to expose metadata as part of its public API.
