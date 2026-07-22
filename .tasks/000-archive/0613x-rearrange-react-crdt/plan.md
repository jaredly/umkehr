# Plan: Split `examples/react-crdt` into packages

## Goal

Turn `examples/react-crdt` into a small composition app while extracting:

- Framework-independent app contracts into `@umkehr/crdt-app`.
- React app contracts into `@umkehr/react-crdt-app`.
- Persistence architectures into independent packages.
- Shared jigsaw React/domain code into `@umkehr/react-jigsaw-app`.
- Each user-facing app into a private, independently deployable `examples/app-*` package.
- Cross-package Playwright coverage into `examples/react-crdt-e2e`.

The completed super-app must consume every app through package exports and preserve the current
supported app/mode matrix. Do not add new mode restrictions; retain an existing restriction, such
as jigsaw's current solo exclusion, until that behavior is intentionally implemented separately.

## Decisions

- Use short package directories such as `examples/app-wordsearch`.
- Keep `app-*` packages private for now. Their package root is still a library entry consumed by
  the super-app; their Vite `main.tsx` is a separate standalone entry.
- Build `@umkehr/crdt-app`, `@umkehr/react-crdt-app`, architecture packages, and shared jigsaw code
  with the same `dist`/declaration/export-map conventions as existing public `packages/*`, so they
  are publishable later without another structural refactor.
- Keep `@umkehr/crdt-app` strictly framework-independent. It must not import or declare a peer on
  React, React DOM, `@umkehr/react`, or `@umkehr/react-crdt`.
- Keep `RegisteredApp`, editor hooks, providers, and JSX in `@umkehr/react-crdt-app`.
- Define and export the normal jigsaw registration from `app-jigsaw-with-strangers`; the standalone
  social experience uses that same normal jigsaw app internally. Keep shared board/domain/UI code
  in `@umkehr/react-jigsaw-app`.
- Add a shared `@umkehr/react-jigsaw-app` package rather than assigning common jigsaw code to either
  deployable.
- Use server persistence for the standalone todos, whiteboard, rich-notes, and block-notes apps.
- Keep wordsearch's standalone on ordinary PeerJS, jigsaw-with-strangers on PeerJS mesh, and the
  jigsaw creator as a local component tool.
- Do not preserve old multi-entry build scripts or paths such as `/jigsaw-strangers.html`.
- Move cross-package Playwright coverage immediately to a dedicated private E2E package.
- Move CSS with its owning package. Convert moved feature CSS to CSS Modules where practical, while
  retaining only a small intentional global reset/theme in each deployable shell.
- Put browser-safe lobby wire DTOs in an explicit `@umkehr/peer-mesh-lobby/client` export so the
  lobby service and mesh client share one protocol definition without importing server handlers or
  storage code.
- Keep todo v1/v3 definitions and pure migration recipes with `app-todos`. Keep super-app-specific
  local-first/server binding objects at the composition layer; the server standalone imports only
  the server binding it needs.

## Target packages

| Directory | Package | Role |
| --- | --- | --- |
| `packages/crdt-app` | `@umkehr/crdt-app` | Framework-independent app definitions, initialization, artifacts, fingerprints, and pure support |
| `packages/react-crdt-app` | `@umkehr/react-crdt-app` | React app definition, editor/runtime contracts, registration, document UI support |
| `packages/peerjs` | `@umkehr/peerjs` | Topology-neutral PeerJS options, identity, self-test, and browser client helpers |
| `packages/react-crdt-architecture-solo` | `@umkehr/react-crdt-architecture-solo` | Solo history persistence and React shell |
| `packages/react-crdt-architecture-local` | `@umkehr/react-crdt-architecture-local` | Two-replica local simulator and persistence |
| `packages/react-crdt-architecture-peerjs` | `@umkehr/react-crdt-architecture-peerjs` | Ordinary host/client PeerJS protocol, sync, persistence, and shell |
| `packages/react-crdt-architecture-peerjs-mesh` | `@umkehr/react-crdt-architecture-peerjs-mesh` | Mesh protocol, sync, reconciliation, presence probing, and lobby client |
| `packages/react-crdt-architecture-local-first` | `@umkehr/react-crdt-architecture-local-first` | Local-first protocol, migration, persistence, replay, and shell |
| `packages/react-crdt-architecture-server` | `@umkehr/react-crdt-architecture-server` | Server client protocol, migration, persistence, sync, and shell |
| `packages/react-jigsaw-app` | `@umkehr/react-jigsaw-app` | Shared jigsaw domain types, UI, creator, artifacts, catalog, and tooling |
| `examples/app-todos` | `@umkehr/app-todos` | Private server-backed standalone plus todo registrations |
| `examples/app-whiteboard` | `@umkehr/app-whiteboard` | Private server-backed standalone plus whiteboard registration |
| `examples/app-rich-notes` | `@umkehr/app-rich-notes` | Private server-backed standalone plus rich-notes registration |
| `examples/app-block-notes` | `@umkehr/app-block-notes` | Private server-backed standalone plus block-notes registration |
| `examples/app-wordsearch` | `@umkehr/app-wordsearch` | Private PeerJS standalone plus wordsearch registration |
| `examples/app-jigsaw-creator` | `@umkehr/app-jigsaw-creator` | Private creator deployable and `JigsawBoardCreator` re-export |
| `examples/app-jigsaw-with-strangers` | `@umkehr/app-jigsaw-with-strangers` | Private mesh deployable and owner/exporter of the normal jigsaw registration |
| `examples/react-crdt-e2e` | `@umkehr/example-react-crdt-e2e` | Private Playwright configs, helpers, and cross-package suites |

`examples/react-crdt` remains `@umkehr/example-react-crdt`, but loses concrete app source and all
standalone-specific Vite configurations.

## Migration rules

- Use `dosido` for TypeScript/JavaScript moves, extraction, barrels, and workspace package
  extraction. Run every non-trivial command with `--dry-run --json`, review it, then apply it.
- Make one package boundary buildable before extracting the next. Rerun `dosido workspace graph`
  after each package extraction.
- Curate public barrels. A symbol imported across today's private folders is not automatically a
  supported public export.
- Move unit tests with their source. Move tests that intentionally cross package boundaries to the
  E2E/integration package before extracting production code.
- Do not manually repair import graphs or package dependencies that `dosido` can rewrite.
- Work with the existing dirty jigsaw/PeerJS/performance changes. Do not revert or overwrite them
  while moving their files.

## Phase 0: Baseline and package skeleton decisions

1. Record the current worktree state and rerun the two workspace graphs from the research:

   ```sh
   dosido workspace graph examples/react-crdt --folders 'src/apps/*' --dry-run --json
   dosido workspace graph examples/react-crdt --folders 'src/lib/*' --dry-run --json
   ```

2. Run a baseline build/typecheck and the focused tests for currently edited jigsaw and mesh code.
   Record any pre-existing failures before structural changes.
3. Confirm that every new directory is a direct child of `packages/` or `examples/`; the existing
   workspace globs then require no change.
4. Establish common package metadata:
   - Public-ready `packages/*` compile with `tsc` to `dist`, emit declarations, expose only `dist`,
     and provide `build`, `typecheck`, `test`, and `pack:check` scripts.
   - Public-ready packages that own CSS copy it into `dist` during `build`, following
     `packages/block-editor`, and declare CSS side effects/exports explicitly.
   - React-facing packages use React as a peer dependency and React types as development
     dependencies.
   - Private `examples/app-*` packages use source export maps for workspace consumption and Vite
     for their deployable build.
   - Every private app package containing `typia.json.*` or `typia.create*` calls configures
     `@typia/unplugin` in both Vite and Vitest. Do not compile untransformed Typia macros into a
     public `dist` package.
5. Do not create all manifests by hand up front. Let `dosido workspace extract` create each package
   from an actual source boundary, then normalize it to these conventions and audit it.

### Phase 0 verification

- Baseline results are known.
- No dry run creates files.
- Package names and dependency direction match the target table.

## Phase 1: Separate framework-independent and React contracts in place

Do this inside `examples/react-crdt` first so behavior remains verifiable before a workspace move.

1. Split `src/lib/crdtApp.ts` into two internal directories:
   - `src/lib/crdt-app`: data-only definitions and helpers.
   - `src/lib/react-crdt-app`: React definitions, contexts, providers, hooks, and registration.
2. Define `CrdtAppDefinition` in the data-only layer with schema metadata, validation, initial
   state, leaf plugins, builder extensions, artifacts, and data-only document initialization.
3. Split `AppDocumentInitializer`:
   - Keep `required`, `defaultParams`, `validate`, `prepare`, `initialState`, and
     `initialArtifacts` in `CrdtDocumentInitializer`.
   - Move `renderFields` to `ReactAppDefinition` as a React-only document-init renderer.
4. Define `ReactAppDefinition` as the React extension of `CrdtAppDefinition`, including
   `renderPanel` and the optional document-init field renderer.
5. Consolidate the two current `RegisteredApp` types into the React layer. Include `routeId`,
   required CRDT/history runtimes, and current mode support metadata, but do not include server or
   local-first configuration types.
6. Update the document manager to accept the data initializer and React field renderer separately.
   Make its archive metadata/payload APIs generic so it does not import any architecture package.
7. Move pure helpers into the data-only layer:
   - Artifact types, serialization, validation, and canonical hashing.
   - Schema fingerprint and fingerprint hash.
   - Initial CRDT/history construction, hydration, cloning, and document-init preparation.
   - Pure presence/status payloads and formatting helpers that are currently server-named.
8. Split `src/lib/store.ts`:
   - `ExternalStore` and `createExternalStore` go into the data-only layer.
   - `useStore` stays in the React layer.
9. Keep React provider signatures, editor contexts, `withDisabledEphemeral`, panel props, and all
   JSX in the React layer.
10. Update all apps and modes to consume the new internal barrels. Temporary compatibility
    re-exports are acceptable within this phase, but remove them before package extraction.
11. Add focused tests for:
    - Data-only document initialization and artifact behavior.
    - React document-init rendering.
    - The consolidated registration helpers and route-id fallback.

### Phase 1 verification

- `rg` finds no React/JSX imports under the internal `crdt-app` directory.
- Existing unit tests and `examples/react-crdt` typecheck/build pass.
- The app registry still exposes the same app IDs, route IDs, and supported modes.

## Phase 2: Extract `crdt-app` and `react-crdt-app`

1. Generate/review barrels for the two internal directories with `dosido barrel --dry-run --json`.
2. Extract the data-only directory first:

   ```sh
   dosido workspace extract examples/react-crdt/src/lib/crdt-app packages/crdt-app \
     --from-package examples/react-crdt --name @umkehr/crdt-app --dry-run --json
   ```

3. Apply the reviewed extraction, normalize the package to the repository's public package
   metadata, then build and pack-check it.
4. Verify `packages/crdt-app/package.json` has no React dependency or peer dependency and verify its
   emitted declarations do not reference React packages.
5. Extract the React adapter second:

   ```sh
   dosido workspace extract examples/react-crdt/src/lib/react-crdt-app packages/react-crdt-app \
     --from-package examples/react-crdt --name @umkehr/react-crdt-app --dry-run --json
   ```

6. Add `@umkehr/crdt-app` as a workspace dependency and React as a peer. Build and pack-check the
   adapter.
7. Replace any temporary relative or compatibility imports in `examples/react-crdt` with package
   imports.
8. Run `dosido workspace cleanup-manifest` and `dosido workspace audit` on both packages.

### Phase 2 verification

- Both packages build, typecheck, test, and pack-check independently.
- `@umkehr/crdt-app` is usable from a TypeScript project without React installed.
- `@umkehr/react-crdt-app` exposes the only canonical `RegisteredApp` type.
- The original example still builds and renders all apps before any app folder is extracted.

## Phase 3: Extract common PeerJS and persistence architectures

### 3A. Remove super-app coupling from mode shells

Before extracting mode folders, refactor their top-level components so they no longer import
`DemoTopBar`, `appRegistry`, `useUrlSelection`, or hard-coded seed fixtures.

1. Add generic document/archive primitives to the app foundations:
   - Data-only archive envelope, metadata, serialization, and validation in `@umkehr/crdt-app`.
   - `DocumentManagerModal` and React document-create UI in `@umkehr/react-crdt-app`.
2. Define injected mode-shell services for browser navigation, optional seed catalogs/loaders, and
   optional header/status rendering. Keep these interfaces generic over app state and archive
   payload.
3. Refactor `SoloApp`, `LocalSimulatorApp`, `PeerJsApp`, `LocalFirstApp`, and `ServerApp` to receive
   those services rather than importing super-app chrome, routing, or seed modules.
4. Let the super-app provide `DemoTopBar` and seed services. Let standalone apps provide a simple
   app header and no seed service unless that app explicitly owns seeds.
5. Move app-specific tests currently under mode folders to integration tests:
   - PeerJS protocol tests using jigsaw.
   - Solo render tests using todos.
   - Seed/migration tests spanning todo, whiteboard, local-first, and server.

### 3B. Extract topology-neutral PeerJS support

1. Split `src/lib/peerjs` into common, ordinary host/client, and mesh directories with `dosido
   move`, starting with dry runs.
2. Put topology-neutral options, identity, cached self-test, and browser-safe utilities into the
   common directory. Do not put ordinary host/client protocol or mesh protocol there.
3. Extract the common directory as `@umkehr/peerjs` and give it public package metadata.
4. Move shared lobby request/response DTOs into `packages/peer-mesh-lobby/src/client.ts`, add a
   browser-safe `./client` export, and update both lobby server validation and mesh client parsing to
   use those types.
5. Confirm the `./client` declaration graph does not expose Bun, Cloudflare, SQLite, handlers, or
   store implementations.

### 3C. Extract architecture packages

Extract in dependency order, rerunning `dosido workspace graph` after each move:

1. Ordinary PeerJS protocol/sync/persistence/controls.
2. PeerJS mesh protocol/sync/reconciliation/presence/lobby client.
3. Local-first protocol/migration/persistence/replay/session/vector/shell.
4. Server client protocol/migration/persistence/presence/state/shell.
5. Solo history/persistence/shell.
6. Local simulator transport/persistence/shell.

For every package:

- Create a curated root barrel. Expose a `./core` subpath when pure protocol/state-machine APIs are
  useful without React, and keep hooks/components at the root or a `./react` subpath.
- Depend on `@umkehr/crdt-app` for pure app metadata and `@umkehr/react-crdt-app` only for React
  composition.
- Use `@umkehr/peerjs` from both PeerJS topology packages; mesh must not depend on the ordinary
  PeerJS architecture package.
- Move mode-owned IndexedDB persistence and CSS with the mode.
- Replace concrete app fixtures in unit tests with local minimal fixtures.
- Add `build`, `typecheck`, `test`, and `pack:check`, then run manifest cleanup/audit.

### Phase 3 verification

- No architecture production source imports a concrete `app-*` or `react-jigsaw-app` package.
- No architecture imports super-app chrome, registry, routing, or seeds.
- `@umkehr/react-crdt-architecture-peerjs-mesh` has no dependency on
  `@umkehr/react-crdt-architecture-peerjs`.
- All architecture unit tests pass independently.
- The still-monolithic super-app works through package imports for every current mode.

## Phase 4: Extract shared jigsaw code

1. Review all incoming imports to `src/apps/jigsaw` with `dosido incoming` and classify the public
   surface required by:
   - The normal registered jigsaw app owned by jigsaw-with-strangers.
   - Jigsaw-with-strangers.
   - Jigsaw board creator.
   - Catalog generation and packing scripts.
   - Unit/performance tests.
2. Split the current mixed jigsaw folder before extraction:
   - Keep domain types, artifacts, board logic/UI, creator UI, image/catalog logic, and tooling in
     the shared folder.
   - Move the Typia schema/validator, synced/history context creation, `JigsawApp` registration,
     and React document-init composition into the jigsaw-with-strangers source area.
   - Make the registration consume the public shared jigsaw APIs rather than private relative
     files.
3. Remove the remaining shared jigsaw dependencies on super-app-private modules. Import app
   contracts/artifacts from the new packages and keep all mesh imports in jigsaw-with-strangers.
4. Create a curated shared jigsaw barrel exporting board/model/artifact APIs, catalog APIs, and
   `JigsawBoardCreator`, but no Typia-generated schema or `RegisteredApp`.
5. Extract the resulting shared folder to `packages/react-jigsaw-app` with
   `dosido workspace extract`.
6. Move catalog generation, difficulty categorization, SVG/pack benchmark scripts, generated
   catalog ownership, and their tests into the shared package. Update script working directories
   and output paths.
7. Move jigsaw-owned styles into feature-area CSS Modules in the shared package. Keep only true
   page-shell styles for the two deployables outside it.
8. Configure React as a peer, compile to `dist`, copy/expose required CSS, and add public package
   scripts/metadata. The shared package must contain no Typia runtime macro calls.
9. Run unit tests, typecheck, build, pack-check, manifest cleanup, and audit.

### Phase 4 verification

- The shared jigsaw package imports no app deployable and no persistence architecture.
- It exports `JigsawBoardCreator` and all shared APIs needed to construct the normal registration.
- Its built JavaScript contains no untransformed Typia macros.
- Catalog/tooling commands still generate the same owned artifacts.
- Existing jigsaw unit tests pass from the new package.

## Phase 5: Create the two jigsaw deployables

### 5A. `app-jigsaw-creator`

1. Create/extract the private package at `examples/app-jigsaw-creator`.
2. Give it:
   - `src/index.ts` re-exporting `JigsawBoardCreator` and documented props/types from
     `@umkehr/react-jigsaw-app`.
   - `src/StandaloneApp.tsx` with the current creator page state and controls.
   - `src/main.tsx`, `index.html`, one default `vite.config.ts`, package-local global shell CSS, and
     `dev`, `build`, `typecheck`, and `test` scripts.
3. Ensure importing the package root never imports `main.tsx` or calls `createRoot`.

### 5B. `app-jigsaw-with-strangers`

1. Extract `src/apps/jigsaw-strangers` to `examples/app-jigsaw-with-strangers` after its graph is
   clean.
2. Replace all former `../jigsaw` imports with `@umkehr/react-jigsaw-app` public exports.
3. Replace former `lib/peerjs` imports with `@umkehr/peerjs` and
   `@umkehr/react-crdt-architecture-peerjs-mesh`.
4. Use `@umkehr/peer-mesh-lobby/client` for public lobby DTOs.
5. Move/finish the jigsaw Typia schema, React runtimes, document initializer, and normal
   `RegisteredApp` in this package, built from `@umkehr/react-jigsaw-app` APIs.
6. Give the package a root `src/index.ts` that exports that normal jigsaw registration without
   importing standalone bootstrap code.
7. Move the current social page into `StandaloneApp.tsx`; add `main.tsx`, `index.html`, one Vite
   config, a Vitest config, and package scripts. Configure `@typia/unplugin` in Vite and Vitest.
8. Move and modularize jigsaw-strangers-owned CSS. Preserve stable test selectors and responsive
   behavior.
9. Move its unit tests and static/performance test fixtures to the appropriate package/E2E
   locations.
10. Remove the old creator/strangers HTML, Vite configs, entrypoints, output scripts, and obsolete
   package scripts from `examples/react-crdt`. Do not add compatibility wrappers.

### Phase 5 verification

- Both packages build and run independently at `/`.
- The creator root export renders when imported by another Vite package.
- Jigsaw-with-strangers depends on the mesh architecture but not solo, local, local-first, server,
  or ordinary PeerJS architecture packages.
- Private/public game flows, persistence, lobby behavior, mobile behavior, and current performance
  assertions remain covered.

## Phase 6: Extract the remaining app packages

Use the same pattern for every app:

```text
src/index.ts             # registration/library API only
src/StandaloneApp.tsx    # selected standalone architecture
src/main.tsx             # createRoot only
src/*.module.css         # app-owned styles
index.html
vite.config.ts
package.json
```

For each folder, run `dosido barrel --dry-run --json`, review the public surface, then run
`dosido workspace extract ... --dry-run --json` before applying the extraction.

Each app owns its Typia-generated schema/validator in source. Add `@typia/unplugin` to its Vite and
Vitest configs so both standalone builds and unit tests transform those calls. The super-app also
keeps the plugin because it consumes these private source-exported packages.

### 6A. Block notes and rich notes

1. Extract the two least coupled app folders first.
2. Keep their model/schema/runtime/registration at the package root.
3. Compose each standalone with the server architecture package and the existing
   `react-crdt-server` service endpoint configuration.
4. Move app-owned CSS and unit tests; ensure block-editor CSS/assets are imported through public
   package exports.

### 6B. Whiteboard

1. Replace server-named UI presence imports with neutral status payloads/formatters.
2. Extract the whiteboard registration, model, commands, gestures, components, CSS, and tests.
3. Compose the standalone with the server architecture and preserve ephemeral presence/selection
   behavior.

### 6C. Todos

1. Move remaining cross-architecture migration tests to the integration/E2E package.
2. Keep current, v1, and v3 app definitions/registrations and pure migration recipes in
   `app-todos`.
3. Keep the standalone default on the current todo version and compose it with the server
   architecture.
4. Leave super-app-specific server/local-first binding objects in the super-app registry, built
   from the exported versions and migration recipes.
5. Move todo CSS, reorder animation code, persistence, and unit tests with the package.

### 6D. Wordsearch

1. Separate the neutral registered wordsearch app from `WordsearchPeerJsDemo` before extraction.
2. Make chat/presence components accept neutral connection/status view models rather than import
   server and PeerJS implementation types directly.
3. Extract the app and compose `StandaloneApp` with the ordinary PeerJS architecture.
4. Move wordsearch CSS, persistence, and tests.
5. Remove the old wordsearch HTML/config/main/script from the super-app without a compatibility
   path.

### Phase 6 verification

- Each app package independently passes `typecheck`, `test`, and `build`.
- Each server-backed standalone can create/load its own app documents against
  `examples/react-crdt-server`.
- Wordsearch host/client works from its standalone root URL.
- Every package root can be imported without running browser bootstrap side effects.
- All app production imports use package public exports, never another package's `src` path.

## Phase 7: Recompose and slim the super-app

1. Replace `src/lib/appRegistry.ts` concrete relative imports with package-root imports from:
   - `@umkehr/app-todos`
   - `@umkehr/app-whiteboard`
   - `@umkehr/app-rich-notes`
   - `@umkehr/app-block-notes`
   - `@umkehr/app-wordsearch`
   - `@umkehr/app-jigsaw-with-strangers`
2. Keep one contained heterogeneous registry/composition type. Do not spread `as any` casts into
   architecture or app packages.
3. Attach server and local-first schema/migration bindings in the super-app registry. Preserve the
   current todo migration routes and stale-change policy.
4. Preserve the current mode list and each app's current supported modes; introduce no new
   restrictions.
5. Keep only super-app-owned code in `examples/react-crdt`:
   - App/mode selection and URL routing.
   - `DemoTopBar`.
   - Mode adapter composition.
   - Seed fixture generation and super-app seed catalog.
   - Small global theme/reset and super-app chrome styles.
6. Reduce the super-app to one `index.html`, one `src/main.tsx`, and one `vite.config.ts`.
7. Update its manifest dependencies and scripts, then run cleanup/audit.
8. Rerun `dosido workspace graph` on any remaining `src/lib/*`; either justify each remaining
   super-app-private folder or extract it if it has a real second consumer.

### Phase 7 verification

- Super-app routing still selects every app and every currently supported mode.
- No concrete app implementation remains under `examples/react-crdt/src/apps`.
- No standalone-specific Vite config or HTML remains in the super-app.
- Super-app source imports apps and architectures only through public package exports.
- Smoke tests for todos, whiteboard, notes, wordsearch, and jigsaw render through the registry.

## Phase 8: Move CSS and assets to final ownership

This work occurs alongside Phases 3-7, but finish with an explicit ownership audit.

1. Split the current global stylesheet by selector ownership:
   - App styles into each `app-*` or shared jigsaw package.
   - Mode shell/controls styles into each architecture package.
   - Document modal styles into `@umkehr/react-crdt-app`.
   - Top bar and registry styles into the super-app.
   - Only reset, typography defaults, and theme variables remain global.
2. Convert moved feature areas to CSS Modules. Use an explicit public CSS export only where a
   reusable package component cannot import its own module directly.
3. Replace Playwright class-name dependencies with accessible locators or stable data attributes
   before CSS Module hashing.
4. Move generated catalogs, test data, and Vite-served assets with the importing package.
5. Verify asset URLs for Vite dev, production build, and relative-base static preview.
6. Confirm no standalone imports `examples/react-crdt/src/style.css` or any other package-private
   stylesheet.

### Phase 8 verification

- Every selector and asset has one owning package.
- Standalone apps render correctly without loading the super-app bundle or stylesheet.
- Desktop and mobile screenshots show no missing/overlapping UI after CSS moves.

## Phase 9: Create the dedicated E2E package

1. Create `examples/react-crdt-e2e` as a private package with Playwright and all required server,
   PeerJS, lobby, and app workspace dependencies.
2. Move existing `tests/**`, Playwright configs, and helpers with `dosido move` where applicable.
3. Divide configs/suites by deployed target:
   - Super-app smoke, routing, local, solo, local-first, server, and demo suites.
   - Wordsearch ordinary PeerJS standalone.
   - Jigsaw-with-strangers static, public lobby, invite, and performance suites.
   - Jigsaw creator standalone smoke.
4. Change standalone base URLs from old HTML paths to each package's `/` root.
5. Make web-server commands use `pnpm --filter <package>` rather than assuming
   `examples/react-crdt` is the working directory.
6. Make helpers resolve the server, PeerJS executable, and lobby by stable workspace package path
   or declared dependency rather than the old relative layout.
7. Preserve the existing environment-variable overrides for app, server, PeerJS, and lobby ports.
8. Add package scripts matching the current logical suites, including the jigsaw mobile performance
   command.
9. Keep unit tests out of the E2E package unless they intentionally span two or more workspace
   packages; move cross-mode migration/seed/protocol fixture tests here or to an explicit
   integration subdirectory.

### Phase 9 verification

- Each Playwright config starts only the target app(s) and services it needs.
- All helpers work independently of the caller's current directory.
- Super-app and standalone suites pass against their new root URLs.
- Failure artifacts remain under the E2E package and performance output remains separately named.

## Phase 10: Cleanup and full verification

1. Remove empty old folders, obsolete configs, old standalone HTML files, old output-dir scripts,
   and stale README instructions.
2. Update root scripts/filters so:
   - All public `packages/*` build/typecheck/test/pack-check.
   - Private `examples/app-*` and the super-app build/typecheck.
   - E2E scripts are discoverable from the root or documented package commands.
3. Regenerate the lockfile once all manifests are final.
4. For every extracted package, run:

   ```sh
   dosido workspace cleanup-manifest <package-dir> --dry-run --json
   dosido workspace audit <package-dir> --json
   ```

   Apply reviewed cleanup changes, retaining only dependencies needed dynamically or by tooling.
5. Rerun workspace graphs and `dosido incoming` checks to confirm there are no private-path imports
   or reverse dependencies from foundations/architectures to apps.
6. Run the full verification matrix:

   ```sh
   pnpm build
   pnpm typecheck
   pnpm typecheck:examples
   pnpm test
   pnpm pack:check
   ```

7. Build every standalone app explicitly and run the E2E package's smoke, server, PeerJS,
   local-first, mesh static, and performance scripts.
8. Preview each standalone and the super-app at desktop and mobile widths. Verify routing,
   document creation/persistence, imports/assets, and that no page depends on an old HTML path.
9. Update package READMEs with public library APIs, standalone development/build commands, required
   server/lobby services, and the final dependency diagram.

## Completion criteria

- `@umkehr/crdt-app` is framework-independent and publishable.
- `@umkehr/react-crdt-app` is the sole owner of the React registration/runtime contract.
- Every architecture is independently buildable and imports no concrete app.
- Every `app-*` package is independently deployable and consumable through its root library export.
- Jigsaw creator and jigsaw-with-strangers share `@umkehr/react-jigsaw-app`; neither owns the
  other's implementation.
- Jigsaw-with-strangers uses only the PeerJS-mesh persistence architecture in its standalone
  dependency graph.
- Todos, whiteboard, rich notes, and block notes use server persistence standalone; wordsearch uses
  ordinary PeerJS.
- The super-app vendors all registrations through package exports and preserves current behavior.
- CSS/assets are package-owned, and no standalone depends on super-app-private files.
- Cross-package Playwright coverage lives in `examples/react-crdt-e2e` and passes against the new
  root URLs.
- All new public-ready packages pass build, typecheck, tests, audit, and pack-check; all private
  apps pass build, typecheck, tests, and their relevant E2E suites.
