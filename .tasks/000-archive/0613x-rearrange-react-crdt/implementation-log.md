# Implementation Log

## Phase 0: Baseline

- Started on branch `zustand` with unrelated dirty changes under `packages/block-editor` and other
  task directories. These are out of scope and will not be reverted or reformatted.
- Re-ran `dosido workspace graph` for `src/apps/*` and `src/lib/*`.
  - All seven app folders remain blocked by imports into the source package remainder.
  - `src/lib/artifacts` remains the only immediately extractable library folder.
- The earlier jigsaw/PeerJS/performance edits observed during research are not in the current
  worktree, so there is no overlapping source change to preserve at the start of implementation.
- Existing workspace globs already include direct `packages/*` and `examples/*` children; no
  workspace layout change is required.
- Baseline `pnpm --filter @umkehr/example-react-crdt build` passes.
- Baseline app/lib unit run has two failures:
  - `src/apps/jigsaw/catalogImages.test.ts`
  - `src/apps/jigsaw-strangers/catalogImages.test.ts`
  Both hard-code 98 catalog entries while the generated catalog currently contains 139. Catalog
  validation and all other assertions pass. This is treated as a stale-test baseline issue and will
  be corrected when the catalog tests move with shared jigsaw code.

### Issues and workarounds

- The active branch name and unrelated dirty files do not match this task. Workaround: keep all
  edits scoped to the planned packages/example and task log, and inspect status before each broad
  `dosido` operation.
- The catalog-count failures are data drift, not a package-boundary regression. Workaround: keep
  the generated catalog intact, record the exact baseline, and update the brittle counts in the
  jigsaw extraction phase.

## Phase 1: Contract separation

- Used `dosido extract` to move document definition/history helpers from `src/lib/crdtApp.ts` into
  `src/lib/crdt-app/document.ts`; importers were rewritten automatically.
- Used `dosido move` to relocate artifacts and schema fingerprinting into the data-only directory,
  and split `ExternalStore`/`createExternalStore` from the React `useStore` hook.
- Moved the remaining editor/runtime contracts into `src/lib/react-crdt-app/runtime.ts` and
  consolidated `RegisteredApp` there. Server and local-first schema bindings remain private to the
  super-app registry.
- Split the data-only document initializer from `DocumentInitRenderer`; the jigsaw app now exposes
  its JSX renderer separately and mode shells pass both concerns to the document manager.
- Moved route-id fallback into the React registration layer and added focused registration and
  data-only document initialization tests.
- The data-only directory contains no React/JSX references. Focused tests pass (7 tests), and the
  example typechecks after the contract changes.

### Issues and workarounds

- A second `dosido extract` that appended private helper dependencies into the existing target
  generated a self-import (`./document`) and duplicate imports in the target file. This is invalid
  TypeScript and appears to be a dosido append-to-existing-target bug. Workaround: use dosido for
  the remaining ownership move of React types, then manually normalize only the malformed generated
  imports/definitions and immediately typecheck before continuing.
- A first generic signature for `resolveRegisteredApp` inferred the first tuple member too narrowly
  for the heterogeneous registry. Workaround: parameterize the complete readonly tuple and return
  `Entries[number]`, preserving each app registration's specific type.
- `dosido barrel` emitted duplicate type and value exports for type-only symbols such as
  `ExternalStore` and `AppDefinition`. Workaround: retain dosido's external import rewrites, then
  replace the generated barrels with explicit curated type/value exports using `.js` specifiers.

## Phase 2: Foundation packages

- Extracted `@umkehr/crdt-app` and `@umkehr/react-crdt-app` with `dosido workspace extract`.
- Normalized both as public-ready `dist` packages with declarations, explicit export maps,
  `files: ["dist"]`, build/typecheck/test/pack scripts, and `.js` internal specifiers.
- Kept React exclusively as a peer of `@umkehr/react-crdt-app`. `@umkehr/crdt-app` source,
  manifest, and emitted declarations contain no React references.
- Both packages build, pass their focused tests, pass dry-run pack checks, and report no issues
  from `dosido workspace audit`. The composed example also builds successfully.

### Issues and workarounds

- The first non-interactive workspace install used pnpm's CI frozen-lockfile default and rejected
  the newly extracted package manifests. Workaround: rerun the approved install with
  `CI=true pnpm install --no-frozen-lockfile`; it reused the local store and refreshed workspace
  links/lockfile without downloads.
- Running the core clean/build concurrently with dependent React/example typechecks temporarily
  removed `@umkehr/crdt-app/dist`, producing false module-not-found errors. Workaround: verify
  package builds in dependency order. Sequential verification passes.
- `dosido cleanup-manifest` treats compiler-only development dependencies as unused. Workaround:
  retain `typescript` and React type declarations explicitly with `--keep`; both cleanups then
  report no unused manifest dependencies.
- The full source unit run still has exactly the two baseline catalog-count failures (expected 98,
  generated 139); no new unit failures were introduced in the foundation split.

## Phase 3: Persistence architectures

- Made archive payloads generic over architecture-owned replica formats and extracted the archive
  contract plus document-manager UI as `@umkehr/react-crdt-document`.

### Issues and workarounds

- The original plan placed archive primitives/UI inside the two foundation packages, but dosido
  cannot append a source folder to an already extracted workspace package while preserving bare
  package imports/manifests. Workaround: use a small dedicated public-ready document package. This
  keeps the same dependency direction and avoids architecture types leaking into either foundation.
- Extracted shared presence/status payloads as `@umkehr/react-crdt-presence` and topology-neutral
  PeerJS configuration/self-test code as `@umkehr/peerjs` to remove cross-architecture imports.
- `@umkehr/peerjs` compiles outside Vite, so its package declares the narrow `ImportMeta.env` shape
  used by configuration rather than depending on Vite solely for ambient types.
- Added `@umkehr/peer-mesh-lobby/client` and moved the browser-safe lobby DTOs there with dosido.
  The lobby store now aliases those same request/response shapes, and the client declaration graph
  contains no Bun, Cloudflare, SQLite, handler, or store types.
- Extracted and normalized six independently buildable architecture packages:
  - `@umkehr/react-crdt-architecture-peerjs`
  - `@umkehr/react-crdt-architecture-peerjs-mesh`
  - `@umkehr/react-crdt-architecture-local-first`
  - `@umkehr/react-crdt-architecture-server`
  - `@umkehr/react-crdt-architecture-solo`
  - `@umkehr/react-crdt-architecture-local`
- All six emit declarations to `dist`, use React as a peer, exclude source tests from published
  output, and expose build/typecheck/test/pack-check scripts. Their moved unit suites pass (68 tests
  total), and both PeerJS packages pass dry-run pack checks.
- Moved topology-neutral CRDT wire validation and artifact chunking to
  `@umkehr/peerjs/crdt-protocol`. Ordinary PeerJS re-exports its prior API for compatibility, while
  mesh imports the common subpath directly and has no dependency on the ordinary architecture.

### Issues and workarounds

- The first post-extraction mesh graph exposed a dependency on the ordinary PeerJS package through
  shared protocol constants, snapshot validation, and artifact chunking. Workaround: use dosido to
  extract the complete helper chain into the common PeerJS package before extracting mesh, then
  verify the graph contains only the common dependency.
- Independent mesh and server builds no longer inherit Vite's `ImportMeta.env` declaration.
  Workaround: add the same narrow string-valued ambient shape used by `@umkehr/peerjs`; this avoids
  pulling Vite into public library packages.
- Dosido emits extensionless internal imports in new package source. Workaround: apply a mechanical
  `.js` specifier normalization after each workspace extraction and verify no extensionless relative
  imports remain before building.

## Phase 4: Shared jigsaw package

- Used `dosido workspace extract` to create `@umkehr/react-jigsaw-app` from the shared jigsaw
  implementation. The package owns board/domain logic, React board and creator UI, artifacts,
  catalog data, image processing, performance helpers, and 176 focused tests.
- Curated the root barrel so both jigsaw deployables consume supported APIs without importing
  package-private files. `JigsawBoardCreator` is part of that public surface; the normal app
  registration and mesh-specific schema remain outside the shared package.
- Configured Typia transforms in Vite and Vitest and built the public package through Vite after
  declaration emission. The published JavaScript is transformed and contains no unexpanded Typia
  macro calls.
- Moved the catalog generator, difficulty reviewer, and packing benchmark from the super-app into
  `packages/react-jigsaw-app/scripts` with `dosido move`. Their generated catalog path now resolves
  to `src/catalogImages.generated.ts`, and the package owns the corresponding commands.
- Updated the stale catalog-size assertions from 98 to the current generated count of 139. Catalog
  validation still verifies every entry rather than only the count.
- The package passes typecheck, all 176 tests, build, pack dry-run, and a quick packing benchmark.

### Issues and workarounds

- Dosido's generated barrel included ambiguous duplicate re-exports from model facade files.
  Workaround: keep the external import rewrites, then curate a single explicit root surface.
- Plain `tsc` output retained Typia macro calls, which would fail for consumers. Workaround: emit
  declarations with TypeScript and bundle JavaScript with the configured Typia Vite transform.
- Moving the tooling preserved its old URL-relative output path, which would have written under a
  nonexistent `src/apps/jigsaw` directory. Workaround: update the moved scripts to target the
  package-owned generated catalog and verify the non-network benchmark from the package command.
- The quick benchmark continues to show that hex board generation returns fewer pieces than the
  requested nominal count; its 120-piece ring-lane/no-tabs row also reports one outside violation.
  This is recorded as existing algorithm behavior and is not changed by the package refactor.

## Phase 5: Jigsaw deployables

- Created private, independently deployable `@umkehr/app-jigsaw-creator` and
  `@umkehr/app-jigsaw-with-strangers` packages.
- The creator root exports `JigsawBoardCreator` without importing its Vite bootstrap; its standalone
  entry retains the existing creator controls and builds at `/`.
- Jigsaw-with-strangers owns and exports `registeredJigsawApp`, including the existing solo-mode
  exclusion. Its standalone uses only the PeerJS mesh architecture and browser-safe lobby client
  contract.
- Moved the existing standalone entry/config and all strangers tests with dosido. Both deployables
  typecheck and build, and all 111 strangers tests pass.

### Issues and workarounds

- Dosido correctly rewrote TypeScript imports but cannot rewrite string module IDs passed to
  `vi.mock`. Thirteen strangers tests initially failed because those strings still named the old
  source directories. Workaround: replace them with partial mocks of the two new public packages;
  the complete suite then passed.
- The shared app definition exposed an extension tuple that the server shell had accidentally
  constrained to the empty tuple. Workaround: make the shell's internal generic signatures accept
  app-owned builder extensions. This also allows block and rich-note standalones to use the server
  architecture without weakening their definitions.

## Phase 6: Remaining deployable apps

- Used dosido workspace extraction to create private standalone/library packages for todos,
  whiteboard, rich notes, block notes, and wordsearch.
- Each root exports registration/library APIs only. Separate `main.tsx` entries compose todos,
  whiteboard, rich notes, and block notes with server persistence, and wordsearch with ordinary
  PeerJS persistence.
- Added one default Vite config and root `index.html` per app. All seven `examples/app-*` packages
  independently typecheck and build.
- Package unit suites pass: todos 20, whiteboard 14, rich notes 3, block notes 2, wordsearch 17,
  and jigsaw-with-strangers 111 tests.

### Issues and workarounds

- Standalone CSS initially still referenced the super-app stylesheet so builds could be validated
  before selector ownership changed. This is an intentional temporary dependency and will be
  removed in the CSS ownership phase below.

## Phase 7: Super-app composition

- Replaced concrete app imports in `appRegistry.ts` with registration exports from the private app
  packages. Super-app-specific server/local-first migration bindings remain at the composition
  layer.
- Removed all concrete app and persistence architecture implementation source from
  `examples/react-crdt/src`; only composition, routing, chrome, seed support, and integration
  fixtures remain.
- Removed obsolete standalone Vite/build/catalog commands from the super-app manifest. The
  recomposed super-app builds successfully through package exports.
- Kept chrome, URL selection, server/local-first registration bindings, integration fixtures, and
  the seed catalog in the super-app. A final dosido graph shows these are composition-owned; the
  seed catalog intentionally binds multiple app versions and architecture fixtures.
- Updated the super-app README with the package dependency diagram and composition responsibilities.

### Issues and workarounds

- The seed generator executes its bundle from `/private/tmp`; after extraction, externalized React
  could no longer resolve from that location. Workaround: set the seed Vite build's
  `ssr.noExternal` to `true`. The bundle is larger, but remains a development-only generator and
  now produces all 19 documents and 4 users correctly.

## Phase 8: CSS and asset ownership

- Moved the former super-app stylesheet to the public `@umkehr/react-crdt-app/styles.css` export.
  Every standalone and the super-app imports that package export; no app imports super-app source.
- Added standalone top-bar styles and kept app-specific image/catalog assets with their owning app
  or `@umkehr/react-jigsaw-app` package.
- Verified all seven standalone builds and the super-app build after removing the temporary private
  stylesheet references.

### Issues and workarounds

- The runtime and E2E surface relies on a large stable set of global class names. Converting all
  feature CSS to modules in the same extraction would change that behavioral contract. Workaround:
  move the compatibility stylesheet to an explicit public owner now; CSS Modules remain future
  cleanup rather than risking selector regressions during package extraction.
- Dosido reports the creator's CSS-only `@umkehr/react-crdt-app` dependency as unused. Workaround:
  retain it explicitly with `--keep`; its stylesheet import is required by the standalone build.

## Phase 9: Dedicated E2E package

- Used dosido to move all Playwright configs, helpers, and 38 existing browser files into the
  private `@umkehr/example-react-crdt-e2e` package.
- Added standalone smoke coverage for jigsaw creator and wordsearch; both root deployments pass.
- Removed the obsolete `/jigsaw-strangers.html` route. Static and performance configurations now
  build/preview `app-jigsaw-with-strangers` at `/`.
- Added a PeerJS-specific config that starts both the super-app and standalone jigsaw app. This
  validates the same jigsaw library in the unified app and its independent mesh deployment.
- Browser verification passes:
  - standalone smoke: 2 tests
  - static relative-base jigsaw: 1 test
  - super-app smoke slice: 28 tests
  - server: 16 tests
  - PeerJS/mesh: 15 tests
  - local-first: 4 tests
  - Pixel 7a performance: 1 test, 5 samples per interaction

### Issues and workarounds

- Passing `--` through pnpm to Vite forwarded a literal delimiter, and an environment assignment in
  a chained static-build command applied only to typecheck. Workaround: remove the extra delimiter
  and apply the deployment environment to the actual Vite build command.
- The first PeerJS extraction run opened the super-app root for jigsaw standalone tests. Workaround:
  give jigsaw helpers an explicit standalone origin and run both Vite servers in the PeerJS config.
- Several moved tests encoded obsolete UI details: the jigsaw bar uses a Copy Invite button rather
  than the card's input/connection list, and a 120-piece creator lookup no longer maps to an exact
  shapes-across value. Workaround: assert the public compact controls and use a stable 12-piece board
  for the invite lifecycle test.
- The mobile benchmark used mouse drags despite touch emulation and repeatedly selected the same
  piece. Workaround: dispatch one-finger CDP touch gestures for all measured drags and select a fresh
  hit-testable piece per sample. The full five-sample benchmark then passed.

## Phase 10: Cleanup and full verification

- Added package READMEs for every public foundation/architecture package, all standalone apps, the
  super-app, and the E2E package.
- Removed obsolete multi-entry HTML/config files, generated deployment directories, old source
  folders, and empty test/script directories.
- Refreshed `pnpm-lock.yaml` and audited public/app manifests with dosido. All audits are clean except
  the documented CSS-only creator dependency false positive.
- Verified package boundaries:
  - `@umkehr/crdt-app` has no React source, declaration, manifest, or emitted dependency.
  - foundations/architectures do not depend on concrete `app-*` packages.
  - mesh does not depend on the ordinary PeerJS architecture.
  - no package imports another package's private `src` path.
- Final repository checks pass: `pnpm build`, `pnpm typecheck`, `pnpm typecheck:examples`,
  `pnpm test`, and `pnpm pack:check`.

### Bugs found and fixed during final verification

- Todo migration fixtures copied the pre-leaf-plugin fingerprint serializer, so browser migrations
  could acquire a lock but not resolve their target schema. Fixed the fixtures to use the canonical
  `@umkehr/migration` fingerprint helper and added a registry contract test for v1/v2/v3 hashes.
- Ordinary PeerJS reconnect flushed a queued client update and then replaced the client with a
  slightly older host snapshot. Fixed the sync hook to track locally published documents and merge
  reconnect snapshots with `mergeCrdtDocuments`; the sender and host now both converge.

### Remaining notes

- Production jigsaw builds still emit Vite's existing chunk-size warning for a chunk over 500 kB.
  This is non-blocking but is a candidate for later route-level code splitting.
- The quick packing benchmark retains the Phase 4 hex-count/outside-violation observations; this
  refactor did not change the generator algorithm.
- Unrelated pre-existing changes under `packages/block-editor` and other task directories remain
  untouched.
