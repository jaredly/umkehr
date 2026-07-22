# Research: Split `examples/react-crdt` into deployable app packages

## Summary

This refactor is feasible, but `src/apps/*` cannot be extracted cleanly before a small neutral
application API is pulled out of `src/lib`. A `dosido workspace graph` run against the current
tree reports every app folder as blocked. The common blockers are imports of `lib/crdtApp.ts` and
`lib/artifacts`; several apps also import types or helpers from a particular persistence mode.

The recommended target is:

1. A framework-independent `@umkehr/crdt-app` package for document definitions, artifact
   handling, initialization, schema fingerprinting, and other pure data/protocol concerns.
2. A thin `@umkehr/react-crdt-app` adapter for React rendering, editor hooks, runtime providers,
   and `RegisteredApp`.
3. Separate packages for each persistence architecture. In particular, ordinary PeerJS and
   PeerJS mesh should not be one package.
4. One Vite package per standalone app. Each package has a normal Vite entrypoint and a library
   entrypoint that exports its `RegisteredApp` (or, for the creator, its component).
5. A much smaller `examples/react-crdt` super-app that imports those library entrypoints and
   binds them to the full set of demo persistence modes.
6. A shared jigsaw React/domain package used by both jigsaw deployables, rather than making the
   creator and "with strangers" packages import each other.

The important dependency rule is that app registrations describe an app, but do not import or
configure every persistence architecture. The super-app owns those bindings. This is what allows
the standalone jigsaw-with-strangers package to depend on PeerJS mesh without also depending on
solo, local simulator, local-first, server, or ordinary PeerJS implementations.

## Current shape

`examples/react-crdt` currently combines four kinds of code in one workspace package:

- Seven app folders: block notes, jigsaw, jigsaw strangers, rich notes, todos, whiteboard, and
  wordsearch.
- Five general demo modes: solo, local simulator, PeerJS, local-first, and server.
- Three standalone Vite builds: jigsaw board creator, jigsaw strangers, and PeerJS wordsearch,
  plus the main super-app build.
- Shared application contracts, artifact handling, document archive UI, routing, demo chrome,
  seed generation, scripts, unit tests, and all Playwright suites.

The source is already large enough that directory boundaries no longer imply ownership:

| Area | Source files observed |
| --- | ---: |
| `apps/jigsaw-strangers` | 44 |
| `apps/jigsaw` | 25 plus test data |
| `apps/whiteboard` | 22 |
| `apps/todos` | 19 |
| `apps/wordsearch` | 11 |
| `lib/server` | 21 |
| `lib/peerjs` | 17 |
| `lib/local-first` | 15 |

The package also has 4,927 lines of global/shared CSS across `src/style.css` and
`apps/jigsaw-strangers/jigsawStrangers.css`. The standalone builds currently work because every
entrypoint imports the same global stylesheet. That is hidden coupling which a TypeScript import
graph cannot repair automatically.

The workspace only includes direct children of `examples/*` and `packages/*`. New packages should
therefore be direct siblings such as `examples/app-wordsearch`, unless `pnpm-workspace.yaml` is
intentionally changed to include nested packages.

## `dosido` findings

The following commands were run read-only:

```sh
dosido workspace graph examples/react-crdt --folders 'src/apps/*' --dry-run --json
dosido workspace graph examples/react-crdt --folders 'src/lib/*' --dry-run --json
```

### App candidates

| Candidate | Extractable now | Incoming edges | Outgoing edges | Source-package blockers |
| --- | --- | ---: | ---: | --- |
| block notes | no | 4 | 4 | app contract, artifacts |
| jigsaw | no | 54 | 5 | app contract, artifacts |
| jigsaw strangers | no | 3 | 69 | jigsaw, app contract, artifacts, schema fingerprint, PeerJS, store |
| rich notes | no | 3 | 2 | app contract |
| todos | no | 7 | 21 | app contract, local-first, server, store |
| whiteboard | no | 4 | 5 | app contract, server presence helpers |
| wordsearch | no | 3 | 15 | app contract, artifacts, schema fingerprint, PeerJS, server presence, store |

The high incoming count for jigsaw is meaningful: it is already a shared domain/UI module used by
jigsaw strangers, the creator entrypoint, scripts, tests, and the main app registry. It should be
made a shared package before either jigsaw deployable is extracted.

The high outgoing count for jigsaw strangers shows that moving the folder first would merely turn
private relative imports into a large accidental API. Its dependencies need named package
boundaries first.

### Library candidates

Only `src/lib/artifacts` is directly extractable. The other library folders import files that
would remain in the source package:

| Candidate | Extractable now | Main coupling |
| --- | --- | --- |
| artifacts | yes | none |
| chrome | no | registry, mode options, URL selection |
| document archive | no | app contract, artifacts, several mode persistence APIs |
| local simulator | no | archive, chrome, seed, server/local-first helpers, store |
| local-first | no | app contract, archive, PeerJS, seed, store |
| PeerJS | no | app contract, archive, local-first, jigsaw test dependencies, store |
| seed | no | todos, whiteboard, local-first, server, server example |
| server | no | app contract, archive, local-first, seed, store |
| solo | no | app contract, archive, seed; app-specific tests |

A dry run extracting artifacts to `@umkehr/crdt-app` produced the expected new package and
rewrote all consumers to the package import. This confirms `dosido workspace extract` is suitable
once the intended folders have a curated entrypoint. The dry run touched many consumers, so each
real extraction should be done and verified separately.

All graph candidates currently report no entry file. Before extraction, each package boundary
needs an `index.ts`. `dosido barrel` can generate and rewrite a barrel, but its generated public
surface should be reviewed; not every internal symbol imported today should become a permanent
API.

## Contract problem to resolve first

There are currently two different `RegisteredApp` shapes:

- `lib/crdtApp.ts` exports a lightweight type with `app`, optional `crdt`, and optional `history`.
- `lib/appRegistry.ts` declares a private richer type with `routeId`, required runtimes,
  unsupported modes, server schema configuration, local-first schema configuration, and server
  stale-change policy.

The private shape is useful to the super-app, but it is the wrong library boundary. If it becomes
the app-package contract, an app registration can acquire dependencies on server and local-first
packages even when its standalone build only uses PeerJS mesh.

The current `AppDefinition` is also mixed across the framework boundary. Its schema, validation,
initial state, artifacts, and initialization logic are framework-independent, but `renderPanel`
and `documentInit.renderFields` return `ReactElement`. The current editor contexts import
`@umkehr/react`'s `Context`; `CrdtRuntime` and `HistoryRuntime` are composed from React providers
and hooks. Those pieces must not move into the framework-independent package.

`@umkehr/crdt-app` should expose a data-only contract along these lines:

```ts
export type CrdtDocumentInitializer<TState, TInit extends Record<string, unknown>> = {
    required?: boolean;
    defaultParams(): TInit;
    validate(value: TInit):
        | {success: true; data: TInit}
        | {success: false; message: string};
    prepare?(params: TInit): Promise<TInit> | TInit;
    initialState(params: TInit): TState;
    initialArtifacts?(params: TInit): SerializedArtifact[];
};

export type CrdtAppDefinition<
    TState,
    TExtensions extends readonly LeafBuilderExtensionAny[] = [],
> = {
    id: string;
    title: string;
    schemaVersion: number;
    tagKey: string;
    schema: IJsonSchemaCollection<'3.1', [TState]>;
    validateState(input: unknown): IValidation<TState>;
    initialState: TState;
    initialTimestamp?: HlcTimestamp;
    leafPlugins?: readonly LeafCrdtPluginAny[];
    builderExtensions?: TExtensions;
    artifacts?: ArtifactStore;
    documentInit?: CrdtDocumentInitializer<TState, any>;
};
```

`@umkehr/react-crdt-app` should extend that contract with the UI and runtime surface. It can keep
the public `RegisteredApp` name expected by the task:

```ts
export type ReactAppDefinition<TState, TEphemeral, TExtensions> =
    CrdtAppDefinition<TState> & {
        renderDocumentInitFields?(props: DocumentInitFieldProps): ReactElement;
        renderPanel(props: AppPanelProps<TState, TEphemeral, TExtensions>): ReactElement;
    };

export type RegisteredApp<
    TState,
    TAnnotations = never,
    TEphemeral = never,
    TExtensions extends readonly LeafBuilderExtensionAny[] = [],
> = {
    routeId?: string;
    app: ReactAppDefinition<TState, TEphemeral, TExtensions>;
    crdt: CrdtRuntime<TState, TEphemeral, TExtensions>;
    history: HistoryRuntime<TState, TAnnotations>;
    supportedModes?: readonly AppModeId[];
};
```

The React adapter may define `AppModeId` as a string union for its super-app UI, but mode-specific
configuration should not be part of `RegisteredApp`. The super-app registry should combine a
registration with optional adapters:

```ts
type SuperAppEntry = {
    registered: RegisteredApp<any, any, any, any>;
    localFirst?: LocalFirstAppBinding<any>;
    server?: ServerAppBinding<any>;
};
```

This also removes the current `as any` pressure in `App.tsx` from the package API. The heterogeneous
registry will still need a contained existential/erased type at the composition point, but each
app package and each mode adapter can remain fully generic internally.

## Proposed package layout

Names below are recommendations, not requirements. `@umkehr/react-crdt` already names the
published low-level React binding. `@umkehr/crdt-app` sits below it; the distinct
`@umkehr/react-crdt-app` name is reserved for the app-level React adapter.

```text
packages/
  crdt-app/                          # @umkehr/crdt-app; no React dependency
  react-crdt-app/                    # @umkehr/react-crdt-app
  react-crdt-architecture-solo/      # @umkehr/react-crdt-architecture-solo
  react-crdt-architecture-local/     # @umkehr/react-crdt-architecture-local
  react-crdt-architecture-peerjs/    # host/client PeerJS
  react-crdt-architecture-peerjs-mesh/
  react-crdt-architecture-local-first/
  react-crdt-architecture-server/
  react-jigsaw-app/                  # shared React jigsaw domain/UI

examples/
  app-todos/
  app-whiteboard/
  app-rich-notes/
  app-block-notes/
  app-wordsearch/
  app-jigsaw-creator/
  app-jigsaw-with-strangers/
  react-crdt/                        # reduced super-app
  react-crdt-server/                 # existing server example
  react-crdt-e2e/                    # optional centralized cross-package tests
```

This is deliberately more granular than the current `lib`, but the first migration does not need
to create every architecture package at once. The minimum useful split is framework-independent
app core, its React adapter, PeerJS mesh, shared jigsaw, the two jigsaw deployables, and then the
remaining app packages.

### `@umkehr/crdt-app`

This framework-independent foundation should contain:

- `CrdtAppDefinition` and data-only document initialization contracts.
- Initial CRDT/history creation and document-init validation/preparation helpers.
- Artifact types, validation, canonical hashing, and artifact-store helpers.
- Schema fingerprinting. It is currently under `local-first`, but jigsaw persistence uses it
  without otherwise using local-first.
- The non-React half of the tiny external-store abstraction (`ExternalStore` and
  `createExternalStore`) if it remains necessary.
- Architecture-neutral presence display helpers and types. `colorForUserId`, initials, and app
  status payloads are not intrinsically server-only even though they currently live in
  `lib/server/presence.ts` and `lib/server/types.ts`.

Its manifest and source should not depend on or import `react`, `react-dom`, `@umkehr/react`, or
`@umkehr/react-crdt`. It should also not contain JSX, providers, hooks, routing, a top bar,
IndexedDB databases, PeerJS, WebSocket URLs, login UI, or Vite environment handling.

### `@umkehr/react-crdt-app`

This package adapts the core definition to the existing React application model. It should
contain:

- `ReactAppDefinition`, `RegisteredApp`, and document-init field rendering.
- `AppEditorContext`, `CrdtEditorContext`, `HistoryEditorContext`, and `AppPanelProps`.
- `CrdtRuntime`, `HistoryRuntime`, provider signatures, and the React-specific helper that disables
  ephemeral APIs.
- The `useStore` hook, implemented over `ExternalStore` from `@umkehr/crdt-app`.

It should depend on `@umkehr/crdt-app`, `react`, `@umkehr/react`, and
`@umkehr/react-crdt`. React should be a peer dependency when this package is built as a reusable
library.

### Architecture packages

Each architecture package should expose logic and an optional shell component without importing
an app package:

| Package | Likely current ownership |
| --- | --- |
| solo | `lib/solo`, its history persistence and views |
| local | `lib/local`, after removing seed/server coupling |
| PeerJS | `PeerJsApp`, star protocol/types, `usePeerJsSync`, controls |
| PeerJS mesh | mesh protocol/sync, peer options/self-test, presence probe, lobby client types |
| local-first | protocol, persistence, replay, migration, session, vectors, sync hook |
| server | protocol, client persistence, migration, state, sync hook, server-specific UI |

Framework-independent protocol, validation, persistence, and state-machine code in these packages
should depend on `@umkehr/crdt-app`. React hooks and shells should additionally depend on
`@umkehr/react-crdt-app`. If keeping both layers in one package makes a nominally core import pull
in React, expose separate `./core` and `./react` entrypoints or split the package again.

PeerJS mesh should depend on those foundations and any truly shared PeerJS wire helpers, not on
the ordinary PeerJS app shell. `usePeerJsMeshSync.ts` is already a large independent subsystem and
deserves an explicit React entrypoint; its protocol and reconciliation helpers can remain in a
React-free core entrypoint.

`packages/peer-mesh-lobby` remains the lobby server library. The mesh client package can consume
its shared public types if that package exposes browser-safe types; otherwise the wire DTOs should
move to a small neutral module rather than be duplicated between client and server.

The document archive is not initially a good standalone package because it reaches into multiple
mode persistence implementations. Keep it in the super-app in the first pass, then invert those
dependencies behind an archive adapter if standalone apps also need the same UI.

`lib/seed` should also remain super-app/test-fixture code initially. It deliberately knows about
todo versions, whiteboard, local-first, server protocol, and the server example.

### App packages

Each deployable app package should have two entry paths:

```text
src/
  index.ts               # library exports only; no createRoot and no global side effects
  StandaloneApp.tsx      # selected architecture composition
  main.tsx               # createRoot for Vite
  app.module.css         # app-owned styles
index.html
vite.config.ts
package.json
```

The package root should export app definitions, runtimes, types, and registrations. `main.tsx`
must never be imported by the library entry. The Vite app consumes the same library code; it is
not a second implementation.

For private monorepo packages, the simplest first step is an export map that points at
`./src/index.ts`, because the Vite super-app can compile workspace source. If these packages must
be consumed outside this workspace, they instead need a separate library build producing JS,
declarations, and CSS plus an app build. That publication decision should be made before package
manifests are finalized.

Suggested standalone architecture defaults need product decisions. The current behavior implies:

| Package | Library export | Standalone architecture |
| --- | --- | --- |
| app-todos | current and migration registrations | solo or local-first, undecided |
| app-whiteboard | whiteboard registration | local or PeerJS, undecided |
| app-rich-notes | rich-notes registration | undecided |
| app-block-notes | block-notes registration | undecided |
| app-wordsearch | wordsearch registration | ordinary PeerJS, matching current standalone |
| app-jigsaw-creator | `JigsawBoardCreator` and its public props/types | component tool; no registration |
| app-jigsaw-with-strangers | jigsaw registration plus social standalone UI | PeerJS mesh only |

"Only PeerJS mesh" should mean the jigsaw-with-strangers package manifest does not depend on
local, solo, local-first, server, or ordinary PeerJS architecture packages. The super-app can
still run its exported jigsaw registration in any supported mode by supplying those modes itself.

## Jigsaw boundary

The current `apps/jigsaw` folder serves three consumers:

1. The registered jigsaw app in the super-app.
2. The standalone board creator.
3. The jigsaw-with-strangers social/mesh app.

Neither deployable should own the other. Extract a shared `@umkehr/react-jigsaw-app` package with:

- Jigsaw state, schema, app/runtime definition, artifacts, and board logic.
- `JigsawBoard`, panel, minimap, completion UI, image processing, and catalog APIs.
- `JigsawBoardCreator` and creator props.
- The registered jigsaw app value.

Then:

- `app-jigsaw-creator` provides the creator page and re-exports `JigsawBoardCreator` from the
  shared package as its documented library surface.
- `app-jigsaw-with-strangers` provides social/mesh behavior and re-exports the jigsaw
  `RegisteredApp` as its super-app surface.
- The super-app imports the registration from `@umkehr/app-jigsaw-with-strangers`, as requested,
  without importing that package's Vite entrypoint.

The current scripts that generate/catalog/benchmark jigsaw data should move with the shared
jigsaw package or become a sibling tooling package. Leaving them in the super-app would recreate
an incoming dependency on the extracted package, which is technically valid but puts ownership in
the wrong place.

## App-specific coupling to remove

Before app extraction, these dependencies should be made explicit or neutralized:

- Todos imports server presence/session types and puts local-first/server migration tests inside
  the app folder. Keep pure status payloads and formatting helpers in `@umkehr/crdt-app`; keep
  React presentation in the app or React adapter; move cross-architecture migration tests to
  integration tests.
- Whiteboard imports server-named presence helpers. Move generic selection/status presentation
  into the appropriate core or React support layer.
- Wordsearch combines the neutral registered app and its PeerJS standalone shell in one folder.
  Split `WordsearchPeerJsDemo` into the standalone composition entry. Its panel/chat should accept
  neutral connection/presence view models rather than import both PeerJS and server types.
- Jigsaw strangers imports schema fingerprinting from local-first solely for persistence identity.
  Move fingerprinting to `@umkehr/crdt-app`.
- PeerJS protocol tests import jigsaw definitions. Those are integration tests and should not
  remain in the architecture package's unit-test boundary.
- Solo tests import todo panels. Move them to cross-package integration tests.

An architecture package unit test may use a local fixture, but it should not depend on one of the
deployable app packages unless it is intentionally an integration test.

## CSS and assets

Package extraction will not be complete while app rendering depends on `react-crdt/src/style.css`.
CSS should be moved with ownership before or during each app extraction:

- Keep a small global reset/theme in the standalone/super-app shells.
- Move app selectors to the app or shared jigsaw package.
- Move architecture shell selectors to their architecture package.
- Move super-app top bar, registry picker, and document archive styles to the super-app.
- Import package CSS from the component/library entry that owns the markup, or expose an explicit
  `./styles.css` subpath. Do not rely on the consumer knowing private class names.
- Preserve stable Playwright selectors with roles, accessible names, or `data-testid`; several
  existing helpers still query CSS classes.

The previously researched CSS Modules migration is aligned with this package split. Doing the
ownership split first, even if CSS Modules are introduced incrementally, will reduce the risk of
standalone apps silently rendering without required styles.

Generated jigsaw catalogs, image data, and any Vite-served static assets also need to live in the
package that owns the importing module. Verify asset URLs under both Vite dev and a relative-base
static build.

## Tests and deployment

Unit tests should move with the source package they cover. Cross-package tests should be explicit:

- Each app package owns its component/model tests and a small standalone smoke test.
- Each architecture package owns protocol, persistence, and sync unit tests using local fixtures.
- The super-app owns routing and "all registrations render in all supported modes" tests.
- A central `react-crdt-e2e` package can own full server, local-first, PeerJS, mesh lobby, and demo
  recordings. Keeping all of these inside one app package would retain the current operational
  coupling.

The current Playwright configs assume commands run from `examples/react-crdt`, start its Vite
scripts, and use paths such as `/jigsaw-strangers.html`. Independent deployables will normally
serve their app at `/`; either update the tests and deployment URLs or provide temporary legacy
HTML wrappers in the super-app.

The existing `react-crdt-server` package is not source-coupled to the client package, but E2E
helpers and seed generation are. Those helpers should locate packages by workspace/package name or
stable repository-relative paths rather than assume the current directory layout.

Each final app package should independently pass at least:

```sh
pnpm --filter @umkehr/app-<name> typecheck
pnpm --filter @umkehr/app-<name> test
pnpm --filter @umkehr/app-<name> build
```

The jigsaw-with-strangers package additionally needs its static and mobile performance suites,
and the super-app needs the existing routing/mode smoke matrix.

## Suggested migration sequence

Keep every step buildable. Do not attempt one large `workspace extract` across the existing graph.

1. Define the final package names, whether packages are private/source-exported, and the standalone
   architecture for each app.
2. Split the current `crdtApp.ts` concepts in place into data-only definitions/helpers and React
   definitions/runtimes. Separate `documentInit.renderFields` from data initialization.
3. Consolidate the two `RegisteredApp` definitions in the React layer without adding mode-specific
   configuration to the registration.
4. Move schema fingerprinting, pure presence/status data, artifacts, and `createExternalStore`
   beside the data-only contract. Keep React presentation and `useStore` in the React layer. Use
   `dosido move`/`extract` and dry-run first.
5. Create reviewed barrels, then extract `@umkehr/crdt-app` followed by
   `@umkehr/react-crdt-app` with `dosido workspace extract`.
6. Split `lib/peerjs` internally into ordinary PeerJS, PeerJS mesh, and any small wire/common area.
   Rerun `workspace graph`, create reviewed barrels, and extract PeerJS mesh first.
7. Split current jigsaw code into the shared React/domain package. Move its scripts and tests with
   it. Rerun the graph until the shared package is extractable.
8. Extract `app-jigsaw-creator` and `app-jigsaw-with-strangers`, add their single default Vite
   configs, and move their CSS. Verify both standalone builds before changing the super-app.
9. Split wordsearch's registered app from its PeerJS standalone composition and extract it.
10. Neutralize server/presence imports in whiteboard and todos; move cross-mode tests out. Extract
   block notes, rich notes, whiteboard, and todos one at a time.
11. Extract the remaining architecture packages as their graphs become clean. Keep archive,
    chrome, routing, registry, and seed code in the super-app until there is a demonstrated second
    consumer.
12. Replace the super-app registry's relative imports with package imports and attach its server
    and local-first adapter configuration there.
13. Relocate Playwright suites/configs, add temporary compatibility scripts if desired, then run
    full typecheck, unit, build, static, server, PeerJS, local-first, and performance verification.
14. Run `dosido workspace cleanup-manifest` and `dosido workspace audit` on every new package.

Representative commands for an implementation pass:

```sh
dosido barrel examples/react-crdt/src/lib/artifacts --dry-run --json
dosido workspace extract examples/react-crdt/src/lib/artifacts packages/crdt-app \
  --from-package examples/react-crdt --name @umkehr/crdt-app --dry-run --json

dosido workspace graph examples/react-crdt --folders 'src/apps/*' --dry-run --json
dosido workspace extract examples/react-crdt/src/apps/whiteboard examples/app-whiteboard \
  --from-package examples/react-crdt --name @umkehr/app-whiteboard --dry-run --json

dosido workspace cleanup-manifest examples/app-whiteboard --dry-run --json
dosido workspace audit examples/app-whiteboard --json
```

The real commands should only follow review of each dry-run change set. `workspace extract` handles
TypeScript moves, imports, workspace dependencies, and manifests; Vite HTML/config files and CSS
ownership still need deliberate edits around it.

## Acceptance criteria

- Every `app-*` package has an independent `dev`, `build`, `typecheck`, and relevant `test` flow.
- `@umkehr/crdt-app` has no React/JSX source and no dependency or peer dependency on `react`,
  `react-dom`, `@umkehr/react`, or `@umkehr/react-crdt`.
- React elements, hooks, providers, editor contexts, and `RegisteredApp` live in
  `@umkehr/react-crdt-app` or a higher React-facing package.
- The super-app imports app packages through their public package exports, never their `src` paths.
- Each registered app can still run in the same supported super-app modes as today.
- `app-jigsaw-with-strangers` has no package dependency on solo, local, local-first, server, or
  ordinary PeerJS architecture packages.
- `app-jigsaw-creator` publicly exports `JigsawBoardCreator` and has no `RegisteredApp` requirement.
- App package roots do not import `main.tsx`, call `createRoot`, or install browser-global side
  effects.
- No architecture package imports a concrete app package in production source.
- App UI does not import server-named types merely to render generic presence/status information.
- App and architecture styles/assets are owned by their packages; standalone builds do not depend
  on the super-app stylesheet.
- The current super-app routing/mode matrix and standalone jigsaw/wordsearch behaviors remain
  covered.
- `dosido workspace audit` is clean for each extracted package, and root workspace typecheck/build
  succeeds.

## Risks

- The CSS move is nearly as significant as the TypeScript move and is not represented in the
  `dosido` dependency graph.
- Source-exported private packages are easy for Vite but are not equivalent to distributable npm
  libraries. Choosing the wrong packaging target will cause a second manifest/build refactor.
- Typia's Vite transform is currently installed/configured at the large example package level.
  Every standalone app that evaluates `typia` schema generation needs the plugin in its own Vite
  and test configuration.
- React and React DOM must remain peer/deduped dependencies across React-facing library packages
  to avoid hook failures. `@umkehr/crdt-app` must not acquire those peers. Standalone app packages
  can own concrete React versions.
- Splitting `documentInit.renderFields` and `useStore` from their data-only counterparts changes
  internal APIs and should be completed before package extraction, not papered over with a
  type-only React import in the core package.
- Moving tests after production extraction can hide accidental cycles. Classify unit versus
  integration tests before using `dosido` suggestions to relocate blockers.
- Existing scripts, task documentation, CI filters, and deployment jobs refer to old package names,
  script names, output directories, and HTML paths.
- The working tree already contains active jigsaw/PeerJS/performance edits. An implementation
  should start from a coordinated checkpoint and preserve those changes while moving files.

## Open questions

1. Are the `app-*` packages private workspace libraries consumed only by Vite in this monorepo, or
   must they produce publishable JS/declaration/CSS artifacts for external consumers?
    - private for now at least
2. Should the package directories be the requested short names (`examples/app-wordsearch`) or
   namespaced for the demo (`examples/react-crdt-app-wordsearch`)?
    - shorter is better
3. Does "jigsaw-with-strangers exposes a `RegisteredApp`" mean the current normal jigsaw app should
   appear in the super-app, or should the social/lobby experience itself become a new kind of
   registered app? The current `RegisteredApp` contract cannot represent the latter directly.
    - sorry I meant the normal jigsaw app, which jigsaw-with-strangers also uses
4. Is a third shared `@umkehr/react-jigsaw-app` package acceptable, or should shared jigsaw code be
   placed in one of the two deployable packages despite the ownership coupling?
    - yeah a shared lib is great
5. Which persistence architecture should each newly standalone block-notes, rich-notes, todos, and
   whiteboard app use by default?
    - server
6. Must every app preserve all currently supported super-app modes, or can packages explicitly
   narrow their `supportedModes`?
    - I don't see why they would need to narrow them
7. Should old commands such as `build:jigsaw-strangers` and old paths such as
   `/jigsaw-strangers.html` remain as compatibility wrappers during migration?
    - no need
8. Should the CSS Modules work from task `049-css-modules` be completed before package extraction,
   or should styles be moved and modularized package by package in this task?
    - if it's convenient to do so, go for it
9. Should cross-package Playwright suites remain under the super-app for now, or move immediately
   to a dedicated `react-crdt-e2e` workspace package?
    - the dedicated package sounds like a good idea
10. Should browser-safe lobby protocol DTOs be exported from the existing
    `@umkehr/peer-mesh-lobby` package, or owned by the new PeerJS-mesh client package?
    - either is fine
11. Should todo v1/v3 registrations and migration fixtures ship from `app-todos`, or remain
    super-app/test-only demonstrations while the standalone todos app exports only the current
    schema?
    - either is fine
12. Are `@umkehr/crdt-app` and the React adapter intended to become supported public packages, or
    should one or both remain explicitly private example infrastructure?
    - yes they'll become public eventually
