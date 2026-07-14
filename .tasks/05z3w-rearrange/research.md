# Research: monorepo reorganization with dosido

## Request

Plan a reorganization of this project into a monorepo using `dosido`.

No mutating `dosido` commands were run for this research. Commands used:

```bash
node_modules/.bin/dosido workspace graph . --folders 'src/*' --json
node_modules/.bin/dosido workspace audit . --json
node_modules/.bin/dosido workspace cleanup-manifest . --dry-run --json
```

## Current State

- The root package is the published package, `umkehr`.
- `pnpm-workspace.yaml` exists, but it currently includes only `examples/peer-mesh-lobby`; most examples are standalone private packages with their own manifests and some nested lockfiles.
- The root `package.json` exposes many subpaths from a single `src/` tree: core, CRDT, rich text, React, Remix, block CRDT, block editor, jigsaw, CSS files, and a `jigsaw-board-svg` bin.
- `dosido` is already installed and available at `node_modules/.bin/dosido`.
- The root build emits one `dist/src/**` tree from `tsconfig.json`, and `scripts/copy-css.mjs` manually copies block editor CSS into `dist/src/block-editor/**`.

## Dosido Graph Findings

`dosido workspace graph . --folders 'src/*' --json` reports only three top-level source folders are directly extractable today:

| Folder | Extractable now | Incoming edges | Outgoing edges | Main blockers |
| --- | ---: | ---: | ---: | --- |
| `src/branches` | yes | 3 | 0 | none |
| `src/jigsaw` | yes | 3 | 0 | none |
| `src/peritext` | yes | 13 | 0 | none |
| `src/block-crdt` | no | 110 | 2 | depends on `src/branches`; one test blocker |
| `src/block-editor` | no | 49 | 106 | direct source CSS side-effect import; heavy dependency on `src/block-crdt`; test blockers |
| `src/block-richtext` | no | 2 | 21 | depends on core files, CRDT, block CRDT, block editor |
| `src/crdt` | no | 35 | 26 | depends on root core files and `src/branches`; several integration-style tests |
| `src/framework-core` | no | 2 | 3 | depends on root core files |
| `src/history` | no | 9 | 7 | depends on root core files; one test blocker |
| `src/migration` | no | 1 | 21 | depends on core, CRDT, history, validation, rich text |
| `src/react` | no | 21 | 11 | depends on root core files and `src/react-core`; `src/react/test-dom.ts` side-effect test support blocker |
| `src/react-core` | no | 3 | 10 | depends on root core files, `src/framework-core`, and `src/react/useLatest.ts` |
| `src/react-crdt` | no | 4 | 26 | depends on core, CRDT, rich text, peritext, React, and `src/react-rich-text` |
| `src/react-rich-text` | no | 3 | 9 | type-level dependency on `src/react-crdt/react-crdt.tsx` |
| `src/remix` | no | 0 | 8 | depends on core, history, framework core |
| `src/richtext` | no | 6 | 20 | depends on core, CRDT, history, peritext |
| `src/validation` | no | 1 | 1 | depends on root core types |

The key shape is:

- Root loose files in `src/*.ts` are the main source-package remainder blocker for most packages. These include `core.ts`, `types.ts`, `helper.ts`, `make.ts`, `ops.ts`, `internal.ts`, `builderExtensions.ts`, `deepEqual.ts`, `statuses.ts`, and `ephemeral.ts`.
- `src/react` and `src/react-core` currently form a package-boundary cycle because `react-core` imports `src/react/useLatest.ts`, while `react` imports `react-core`.
- `src/react-crdt` and `src/react-rich-text` also form a cycle: `react-rich-text` imports the `RichTextBinding` type from `react-crdt`, and `react-crdt` re-exports `RichTextEditor`.
- `src/block-editor` has one non-test side-effect blocker: `examples/react-crdt/src/main.tsx` imports `../../../src/block-editor/defaultBlockEditorPlugins.css` directly. `examples/block-rich-text` already imports the public subpath, `umkehr/block-editor/defaultBlockEditorPlugins.css`.
- `dosido workspace audit . --json` found no current stale export-map or script-path issues.
- `dosido workspace cleanup-manifest . --dry-run --json` would remove static-unused dependencies such as `add`, `dosido`, `playwright`, `oxfmt`, and some type/tooling packages. Treat this as a later cleanup aid, not an automatic change; static manifest cleanup can remove tool dependencies that are used through scripts or developer workflows.

## Recommended Target Shape

Use the root as a private workspace orchestrator, and move the publishable compatibility package into `packages/umkehr`.

```text
package.json                 # private workspace root, scripts delegate to pnpm
pnpm-workspace.yaml           # packages/* and examples/*
packages/
  umkehr/                     # package name: umkehr; compatibility facade
  core/                       # @umkehr/core; root patch/status/ephemeral primitives
  history/                    # optional @umkehr/history if not folded into core
  framework-core/             # optional @umkehr/framework-core if not folded into core
  branches/                   # @umkehr/branches
  peritext/                   # @umkehr/peritext
  crdt/                       # @umkehr/crdt
  richtext/                   # @umkehr/richtext
  validation/                 # @umkehr/validation
  migration/                  # @umkehr/migration
  block-crdt/                 # @umkehr/block-crdt
  block-editor/               # @umkehr/block-editor; owns CSS exports
  block-richtext/             # @umkehr/block-richtext
  react/                      # @umkehr/react; likely includes react-core initially
  react-crdt/                 # @umkehr/react-crdt; likely includes react-rich-text initially
  remix/                      # @umkehr/remix
  jigsaw/                     # @umkehr/jigsaw; owns jigsaw-board-svg bin unless compatibility keeps a shim
examples/
  react/
  react-crdt/
  block-rich-text/
  plim-block-crdt/
  react-crdt-server/
  remix3/
  peer-mesh-lobby/
```

The `umkehr` package should remain as a compatibility facade at first. It should preserve the existing public imports:

- `umkehr`
- `umkehr/crdt`
- `umkehr/branches`
- `umkehr/richtext`
- `umkehr/validation`
- `umkehr/migration`
- `umkehr/react`
- `umkehr/remix`
- `umkehr/react-crdt`
- `umkehr/react-rich-text`
- `umkehr/block-crdt`
- `umkehr/block-richtext`
- `umkehr/jigsaw`
- `umkehr/block-editor`, plugin subpaths, and CSS subpaths

That lets the repo reorganize internally without forcing a public API migration in the same change.

## Dosido-First Migration Plan

### Phase 1: Convert to workspace root

Run `dosido workspace init-package` in dry-run first:

```bash
node_modules/.bin/dosido workspace init-package . packages/umkehr --name umkehr --dry-run --json
```

Review the changed root/package manifests, then apply. After this, make the root package private and update `pnpm-workspace.yaml` to include:

```yaml
packages:
  - packages/*
  - examples/*
```

Give every example package a stable private name if pnpm requires it for recursive scripts.

### Phase 2: Extract packages that are already safe

After `init-package`, rerun graph against `packages/umkehr` and extract the no-blocker folders:

```bash
pnpm exec dosido workspace graph packages/umkehr --folders 'src/*' --json
pnpm exec dosido workspace extract packages/umkehr/src/branches packages/branches --from-package packages/umkehr --name @umkehr/branches --dry-run --json
pnpm exec dosido workspace extract packages/umkehr/src/peritext packages/peritext --from-package packages/umkehr --name @umkehr/peritext --dry-run --json
pnpm exec dosido workspace extract packages/umkehr/src/jigsaw packages/jigsaw --from-package packages/umkehr --name @umkehr/jigsaw --dry-run --json
```

Then apply one package at a time, running typecheck/tests after each or after each small batch.

`src/jigsaw` includes `jigsaw-board-svg.ts`; confirm whether `dosido` derives the `bin` entry into `@umkehr/jigsaw` and whether `umkehr` should keep a wrapper bin for compatibility.

### Phase 3: Establish core package boundaries

Most remaining blockers come from root loose files. Stage those into an extractable core folder with `dosido move`, then extract core.

Candidate core contents:

- `src/core.ts`
- `src/types.ts`
- `src/helper.ts`
- `src/make.ts`
- `src/ops.ts`
- `src/internal.ts`
- `src/builderExtensions.ts`
- `src/deepEqual.ts`
- `src/statuses.ts`
- `src/ephemeral.ts`

Keep `packages/umkehr/src/index.ts` as a compatibility entry that re-exports from `@umkehr/core` and `@umkehr/history` after extraction.

If the desired public shape is fewer packages, fold `src/history` and `src/framework-core` into the staged core folder before extracting. If the desired internal graph is stricter and closer to the current folder boundaries, leave them as folders and extract them as `@umkehr/history` and `@umkehr/framework-core` after `@umkehr/core` exists.

Then rerun:

```bash
pnpm exec dosido workspace graph packages/umkehr --folders 'src/*' --json
```

At that point `history`, `framework-core`, `validation`, `crdt`, and the UI packages should have fewer source-package remainder blockers.

### Phase 4: Extract layered runtime packages

Extract lower-level packages before higher-level packages:

1. `core`
2. `history` and/or `framework-core` if they are not folded into `core`
3. `validation`
4. `crdt`
5. `richtext`
6. `migration`
7. `block-crdt`
8. `block-editor`
9. `block-richtext`
10. `react`
11. `remix`
12. `react-crdt`

Use this pattern for each package:

```bash
pnpm exec dosido workspace extract packages/umkehr/src/<folder> packages/<folder> --from-package packages/umkehr --name @umkehr/<folder> --dry-run --json
pnpm exec dosido workspace extract packages/umkehr/src/<folder> packages/<folder> --from-package packages/umkehr --name @umkehr/<folder>
pnpm exec dosido workspace audit packages/<folder> --json
pnpm exec dosido workspace cleanup-manifest packages/<folder> --dry-run --json
```

Run `workspace cleanup-manifest` only after reviewing `--keep` requirements for script-only, peer, and test-only dependencies.

### Phase 5: Break or intentionally group cycles

For React:

- Preferred short-term path: keep `src/react` and `src/react-core` in one `@umkehr/react` package, because current source has a small cycle through `useLatest`.
- Cleaner split path: move `src/react/useLatest.ts` into `src/react-core/useLatest.ts` with `dosido move`, then extract `react-core` before `react`.

For React CRDT/rich text:

- Preferred short-term path: keep `src/react-crdt` and `src/react-rich-text` in one `@umkehr/react-crdt` package, with `umkehr/react-rich-text` preserved by the compatibility package.
- Cleaner split path: extract `RichTextBinding` into a neutral file or invert ownership so `react-rich-text` no longer imports from `react-crdt`; then extract `react-rich-text` before `react-crdt`.

### Phase 6: Compatibility wrappers

After extracting packages, run:

```bash
pnpm exec dosido workspace compat-package packages/umkehr --packages '@umkehr/*' --dry-run --json
```

Review generated wrapper files and export map updates. Pay special attention to:

- CSS subpaths under `umkehr/block-editor/**.css`
- wildcard exports such as `umkehr/block-crdt/*` and `umkehr/block-richtext/*`
- plugin subpaths under `umkehr/block-editor/plugins/*`
- `jigsaw-board-svg` bin compatibility

The existing `src/package-smoke.test.ts` hard-codes many root package export paths and CSS copy behavior. It should become either package-specific smoke tests or a compatibility-package smoke test.

### Phase 7: Tooling and verification

Expected root scripts after migration:

- `build`: `pnpm -r --filter './packages/*' build`
- `test`: package builds plus `pnpm -r test`, with integration tests run from a dedicated workspace package if cross-package
- `typecheck`: `pnpm -r typecheck`
- `typecheck:examples`: `pnpm -r --filter './examples/*' typecheck`
- `pack:check`: run against `packages/umkehr` and any newly publishable package

Useful checks after each phase:

```bash
pnpm install
pnpm -r build
pnpm -r test
pnpm -r typecheck
pnpm --filter umkehr pack --dry-run
```

## Known Prep Work

- Change `examples/react-crdt/src/main.tsx` from a direct source CSS import to `umkehr/block-editor/defaultBlockEditorPlugins.css`.
- Decide where `src/react/test-dom.ts` belongs. `dosido` suggests `src/react-test-support/index.ts`; that likely wants either an internal test-support package or an integration-test support folder.
- Move integration-style tests that import across future package boundaries into an integration test package, or keep them in the compatibility package. `dosido` suggested moves under `src/integration-tests/**` for many blockers.
- Move block editor CSS copy logic from root `scripts/copy-css.mjs` into the block-editor package, then decide how the `umkehr` compatibility package exposes CSS.
- Update examples to depend on workspace packages instead of direct source paths.
- Remove or consolidate nested example lockfiles after the workspace root owns installation.

## Open Questions

- Package naming: should extracted packages use an npm scope such as `@umkehr/core`, or unscoped names such as `umkehr-core`? Is the desired scope available and intended for publication?
    - scope @umkehr is available and should be used
- Compatibility: should `umkehr` keep all existing subpaths for at least one release, or is this reorganization allowed to be a breaking package API change?
    - we can do breaking api changes
- Package granularity: should `core`, `history`, `framework-core`, and `validation` be one package for simpler consumption, or separate packages for stricter dependencies?
    - one package is simpler
- React split: should `react-core` be an internal package, folded into `@umkehr/react`, or made public?
    - react-core should be its own package
- React CRDT split: should `react-rich-text` remain a separate public entry point, or be folded into `@umkehr/react-crdt` with only a compatibility export?
    - separate
- CSS compatibility: can `dosido compat-package` handle the block editor CSS subpaths well enough, or do those need explicit copied files/wrapper package assets?
    - go ahead and use compat-package
- Bin ownership: should `jigsaw-board-svg` move to `@umkehr/jigsaw`, stay on `umkehr`, or be exposed by both?
    - move to jigsaw
- Tests: should cross-package tests live in a dedicated `packages/integration-tests` workspace, or under each owning package with devDependencies on related packages?
    - integration-tests package sounds fine
- Examples: should all current `examples/*` become pnpm workspace packages, including server and deployment examples, or should some remain intentionally isolated?
    - yes, the examples should also become their own workspace packages
- Versioning and release: should packages version together with `umkehr`, independently, or remain private except for the compatibility package?
    - set the version for everything to 0.2.0
