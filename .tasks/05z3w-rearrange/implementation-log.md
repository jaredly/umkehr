# Implementation Log

## 2026-07-13

### Phase 1: workspace initialization

- Started from a clean tracked worktree; only `.tasks/05z3w-rearrange/*` was untracked.
- Ran `dosido workspace graph . --folders 'src/*' --json` and saved the baseline graph to `/tmp/umkehr-phase1-graph.json`.
- Ran `dosido workspace init-package . packages/umkehr --name umkehr --dry-run --json`.
  - The planned change moves package-owned files into `packages/umkehr`, creates a private root `package.json`, updates `pnpm-workspace.yaml`, and leaves the current package as `packages/umkehr`.
  - Issue: dry-run output is extremely large because it includes full file contents for every moved file; use redirected JSON files for future large dry-runs.
- Ran baseline `npm run typecheck`; it passed before migration changes.
- Applied `dosido workspace init-package . packages/umkehr --name umkehr`.
- Patched the generated root workspace metadata:
  - root package renamed to `umkehr-workspace`
  - recursive pnpm build/test/typecheck scripts added
  - `pnpm-workspace.yaml` now includes `examples/*` and `packages/*`
  - `packages/umkehr` version set to `0.2.0`
  - all example package manifests now have stable private names and version `0.2.0`
- Workaround: until `@umkehr/jigsaw` is extracted, `examples/react-crdt` points its `jigsaw:svg` script at `../../packages/umkehr/src/jigsaw/jigsaw-board-svg.ts`.
- Ran `npm run typecheck` in `packages/umkehr`; it passed.
  - Issue: the shell printed `Error connecting to agent: Operation not permitted` before npm output, but the command exited successfully. Treating this as an environment warning, not a project failure.

### Phase 2: clean leaf package extraction

- Reran `dosido workspace graph packages/umkehr --folders 'src/*' --json`; `branches`, `peritext`, and `jigsaw` remained the only no-blocker extraction candidates.
- Ran dry-runs for `@umkehr/branches`, `@umkehr/peritext`, and `@umkehr/jigsaw`; each planned only the expected folder moves, import rewrites, manifest updates, and workspace updates.
- Applied the three extractions with `dosido workspace extract`.
- Added basic `build`, `typecheck`, and `test` scripts to the three new packages; also added `typescript` devDependencies so recursive package verification can run.
- Ran typecheck for `@umkehr/branches`, `@umkehr/peritext`, and `@umkehr/jigsaw`; all passed.
- Issue: `packages/umkehr` typecheck failed immediately after extraction because `@umkehr/branches` and `@umkehr/peritext` workspace links did not exist yet. Running a workspace install to refresh links and lockfile.
- Issue/workaround: after workspace links existed, `packages/umkehr` still could not typecheck until extracted packages had emitted `dist/*.d.ts`, because package export maps point to `dist`. Built `@umkehr/branches` and `@umkehr/peritext` to provide declarations.
- Issue: `@umkehr/jigsaw` build initially failed because `jigsaw-board-svg.ts` uses `node:fs` and `process`; added `@types/node` to `packages/jigsaw`.
- Ran `pnpm install --no-frozen-lockfile`; it completed from cached packages and refreshed workspace links.
- Built `@umkehr/jigsaw`; it passed after adding Node types.
- Reran `packages/umkehr` typecheck; it passed.

### Phase 3: core consolidation

- Issue: after the workspace install, `node_modules/.bin/dosido` is no longer linked at the root because `dosido` belongs to `packages/umkehr`; using `packages/umkehr/node_modules/.bin/dosido` for subsequent commands.
- Moved root primitive files (`core.ts`, `types.ts`, `helper.ts`, `make.ts`, `ops.ts`, `internal.ts`, `builderExtensions.ts`, `deepEqual.ts`, `statuses.ts`, `ephemeral.ts`) into `packages/umkehr/src/core/` with `dosido move`.
- Moved `history`, `framework-core`, and `validation` into `packages/umkehr/src/core/` with `dosido move`.
  - Workaround: the single-file `framework-core/index.ts` move had to use the explicit destination file path; passing the destination directory made `dosido` report that the target file already existed.
- Ran `dosido barrel packages/umkehr/src/core --specifier-style js` to create `src/core/index.ts` and rewrite external imports through the barrel.
- Ran `packages/umkehr` typecheck before extraction; it passed.
- Extracted `packages/umkehr/src/core` to `packages/core` as `@umkehr/core`.
- Added `build`, `typecheck`, and `test` scripts to `@umkehr/core`.
- Issue: the generated `packages/core/tsconfig.json` included tests, unlike the old root build. Core tests do not typecheck under build settings because they intentionally pass `null` context values where the public builder defaults to `undefined`. Restored old build behavior by excluding `**/*.test.ts[x]`.
- Issue: `@umkehr/core` still exposes a pre-existing `React.MouseEvent` type in patch builder APIs. Added `@types/react` as a dev dependency so the package can build. This should be revisited because core should ideally not expose React types.
- Ran `pnpm install --no-frozen-lockfile`; it completed after one registry retry.
- Built `@umkehr/core`; it passed.
- Reran `packages/umkehr` typecheck; it passed.

### Phase 4: integration test package

- Created `packages/integration-tests` as a private workspace package at version `0.2.0` with `typecheck` and `test` scripts.
- Moved CRDT/rich-text/block-editor integration tests out of the legacy package:
  - `crdt/leafPlugin.test.ts`
  - `crdt/merge.test.ts`
  - `crdt/richtext.test.ts`
  - `migration/migration.test.ts`
- Moved shared React DOM setup from `packages/umkehr/src/react/test-dom.ts` to `packages/integration-tests/src/test-support/test-dom.ts`.
- Moved React cross-boundary tests into `packages/integration-tests`:
  - `react-core/index.test.tsx`
  - `react-crdt/react-crdt.test.tsx`
  - `react-rich-text/RichTextEditor.test.tsx`
  - `react-rich-text/selection.test.ts`
  - `react/react.test.tsx`
- Workaround: running the `test-dom.ts` move first rewrote the still-in-place React tests to the new support module. Rerunning the test-file dry-runs afterwards confirmed the moved tests would import `../test-support/test-dom` from their final location.
- Issue: leaving `react/react.test.tsx` in `packages/umkehr` created a workspace graph package cycle (`umkehr -> @umkehr/integration-tests -> umkehr`) because it imported the new test DOM support. Moving that test into `packages/integration-tests` removed the runtime package's dependency on test infrastructure.
- Reran the workspace graph after the initial CRDT/migration test moves; `block-crdt`, `crdt`, and `remix` are extractable with no blockers. React packages still need the planned runtime cycle cleanup before extraction.

### Phase 5: React cycle cleanup

- Moved `useLatest` from `packages/umkehr/src/react/useLatest.ts` to `packages/umkehr/src/react-core/useLatest.ts` with `dosido move`.
- Extracted `RichTextBinding` from `packages/umkehr/src/react-crdt/react-crdt.tsx` to `packages/umkehr/src/react-rich-text/binding.ts` with `dosido extract`.
- Patched the extracted type import to be type-only and use a `.js` specifier, then exported `RichTextBinding` from `react-rich-text`.
- Removed the legacy `RichTextEditor` re-export from `react-crdt` and updated the integration test to import `RichTextEditor` from `react-rich-text`.
- Reran the workspace graph:
  - `react-core` is now extractable.
  - `react-rich-text` is still blocked only by its dependency on the not-yet-extracted rich-text package.
  - `react` and `react-crdt` are still blocked by expected dependencies on packages that should be extracted first.
- Ran `npm run typecheck` in `packages/umkehr`; it passed.
  - The environment still prints `Error connecting to agent: Operation not permitted` before npm output, with a successful exit code.

### Phase 6: runtime package extraction

- Extracted and built/audited runtime packages in dependency order:
  - `@umkehr/crdt`
  - `@umkehr/richtext`
  - `@umkehr/migration`
  - `@umkehr/block-crdt`
  - `@umkehr/block-editor`
  - `@umkehr/block-richtext`
  - `@umkehr/react-core`
  - `@umkehr/react`
  - `@umkehr/remix`
  - `@umkehr/react-rich-text`
  - `@umkehr/react-crdt`
- Issue/workaround: `@umkehr/crdt` initially failed downstream typecheck because `versionOf` and `collectRequiredLeafPlugins` were used by migration but not exported from the CRDT entrypoint. Added explicit exports to `packages/crdt/src/index.ts`.
- Issue/workaround: `@umkehr/block-crdt` extraction initially failed because callers used non-entry helpers (`compareLseqIds`, `createLseqIdBetween`, `initialState`, `initialStateWithMeta`). Added those exports to the block-CRDT entrypoint before extraction.
- Issue/workaround: `@umkehr/react-core` extraction initially failed because `useLatest` was not exported from the entrypoint. Added it to the `react-core` barrel before extraction.
- Issue/workaround: `@umkehr/react-rich-text` extraction initially failed because integration tests imported selection/editor helpers from non-entry files. Exported `domPointForTextOffset`, `restoreSelection`, `selectionRangeIn`, and `richTextSnapshotFromHtml` from the entrypoint.
- Added package build/typecheck/test scripts and TypeScript dev dependencies to every extracted runtime package.
- Added production test excludes (`**/*.test.ts[x]`) to packages whose generated tsconfig would otherwise compile existing tests into package output or fail on test-only typing patterns.
- Added a package-local `packages/block-editor/scripts/copy-css.mjs` and wired the block-editor build to copy CSS exports into `dist`.
- Ran `pnpm install --no-frozen-lockfile` in CI mode after adding workspace packages so pnpm refreshed workspace links.
- Built and audited each new runtime package after extraction; all audits passed.
- Ran `npm run typecheck` in `packages/umkehr` after each extraction group; it passed.
- Reran the workspace graph after runtime extractions; `packages/umkehr` has no remaining `src/*` extraction candidates.

### Phase 7: legacy compatibility package

- Ran `dosido workspace compat-package packages/umkehr --packages '@umkehr/*'` with a dry-run first, then applied the generated compatibility wrappers.
- Issue/workaround: `compat-package` generated `umkehr/validation` as `@umkehr/validation`, but validation was folded into `@umkehr/core`. Patched the wrapper to re-export `@umkehr/core` and removed the nonexistent dependency.
- Issue/workaround: `compat-package` intentionally skipped wildcard and CSS export copying for `block-crdt`, `block-richtext`, and block editor CSS. Added `packages/umkehr/scripts/copy-compat-assets.mjs` and wired the legacy build to copy the needed built/package CSS assets into `dist/src/...` for the old export map.
- Removed the stale legacy `jigsaw-board-svg` bin from `umkehr`; ownership now lives in `@umkehr/jigsaw`.
- Removed the stale `test:e2e:migration` script after `dosido workspace audit` flagged it.
- Simplified `packages/umkehr/vitest.config.ts` so it no longer references old source-folder aliases or `@typia/unplugin`.
- Updated the compatibility package smoke test to verify generated `src/compat` wrappers and copied CSS/wildcard assets.
- Cleaned stale dependencies from `packages/umkehr/package.json` and moved `dosido` to the root workspace dev dependencies.
- Issue/workaround: the smoke test initially failed because `umkehr/validation` expected `validatePatch` and `PatchValidationError`, but `@umkehr/core` only exported `createPatchValidator` from its barrel. Added the missing validation exports to `@umkehr/core`.
- Ran `CI=true pnpm install --no-frozen-lockfile`; it completed with the usual peer warning class.
- Ran `npm run typecheck`, `npm test`, and `dosido workspace audit packages/umkehr --json`; all passed for the compatibility package.

### Phase 8: examples

- Rewrote example imports from old `umkehr` and `umkehr/*` specifiers to scoped workspace packages.
  - `umkehr` and `umkehr/validation` now import from `@umkehr/core`.
  - React rich text editor imports now come from `@umkehr/react-rich-text` instead of the old `react-crdt` re-export.
  - Jigsaw helpers and the `jigsaw:svg` script now use `@umkehr/jigsaw` and its `jigsaw-board-svg` bin.
- Removed old TypeScript and Vite source aliases that pointed into the former root `src/**` tree.
- Added a workspace root `tsconfig.json` because example configs still extended the old root config after `init-package` moved the original into `packages/umkehr`.
- Added `@umkehr/block-editor/*` exports for the block-rich-text integration example's internal adapter.
- Added `@umkehr/crdt/hlc` as an explicit CRDT subpath export because block-rich-text examples imported the HLC helper module directly.
- Exposed the existing private test DOM helper as `@umkehr/integration-tests/test-dom` and updated example tests to use it.
- Created `@umkehr/example-migration-fixtures` for shared todo migration fixtures used by the React CRDT browser and server examples.
- Removed nested example lockfiles now that the root workspace owns dependency resolution.
- Issue/workaround: the first bulk import rewrite used a shell-quoted replacement incorrectly and blanked `editorInternals.ts` block-editor specifiers. Replaced that adapter explicitly with `@umkehr/block-editor/*` package imports and repaired malformed root imports before continuing.
- Issue/workaround: `remix3` typecheck failed against the installed Remix `3.0.0-beta.3` API (`BuildAction` and `remix/node-serve` no longer exist). Updated it to use `createAction` and `createRequestListener` from `remix/node-fetch-server`.
- Ran `CI=true pnpm install --no-frozen-lockfile`; it completed with the usual peer warning class.
- Ran `pnpm -r --filter './examples/*' --if-present build`; all example build scripts passed. Vite emitted existing large-chunk warnings for rich examples.
- Ran `pnpm run typecheck:examples`; all example typecheck scripts passed.

### Phase 9: tooling, scripts, and metadata

- Standardized package scripts across publishable packages:
  - `build` now cleans `dist` before compiling.
  - `typecheck` runs `tsc --noEmit`.
  - `test` runs package-local `src` tests only, with `--passWithNoTests` for packages whose behavioral tests moved to integration tests.
  - `pack:check` runs `npm --cache /tmp/umkehr-npm-cache pack --dry-run`.
- Added package `clean` scripts and a root `pack:check` script for recursive publishable-package dry-runs.
- Added typia Vitest plugin configs for packages/tests that still exercise `typia.create*` transforms:
  - `packages/richtext/vitest.config.ts`
  - `packages/block-richtext/vitest.config.ts`
  - `packages/integration-tests/vitest.config.ts`
- Added missing explicit exports discovered by package/example verification:
  - `@umkehr/crdt/hlc`
  - `@umkehr/crdt/proofTestHelpers`
  - `@umkehr/block-editor/*`
  - `@umkehr/integration-tests/test-dom`
- Added explicit integration-test dependencies and type packages so moved cross-package tests run from their own workspace package.
- Issue/workaround: initial recursive tests picked up stale `dist/*.test.js` output and untransformed typia calls. Fixed by cleaning before builds, targeting `vitest run src`, and adding typia Vitest plugins where needed.
- Issue/workaround: integration tests surfaced a few stricter type errors after moving across package boundaries. Narrowed CRDT update types and adjusted test-only typings without changing runtime behavior.
- Issue/workaround: package dry-runs show several packages still include `src` and some compiled test files in tarballs because most extracted packages do not yet define a `files` whitelist. This is not a functional blocker, but it is a good follow-up packaging cleanup.
- Ran `workspace cleanup-manifest` dry-runs across every package. Did not apply the suggestions because they mostly removed script-only build/test tooling (`typescript`, `vitest`), public type support (`@types/react` used by `@umkehr/core` declarations), or compatibility dependencies that static manifest cleanup cannot see.
- Issue/workaround: `@umkehr/block-editor` still generated bundled plugin style hrefs under the old `umkehr/block-editor/plugins/*.css` specifier. Updated the runtime hrefs to `@umkehr/block-editor/plugins/*.css`, adjusted tests/docs, and kept the legacy `umkehr` CSS exports covered by the compatibility smoke test.
- `ps` process inspection was blocked by the sandbox with `operation not permitted`; reran the verification command instead of relying on process state.

### Phase 10: final verification

- `pnpm run build` passed for all publishable packages.
- `pnpm run typecheck` passed across packages and examples with typecheck scripts.
- `pnpm run test` passed across packages and examples with test scripts.
- `pnpm -r --filter './examples/*' --if-present build` passed; Vite still emits existing large-chunk warnings for the rich examples.
- `pnpm run pack:check` passed for all publishable packages.
- Final planned `dosido workspace audit --json` checks passed with no issues for:
  - `packages/umkehr`
  - `packages/core`
  - `packages/block-editor`
  - `packages/jigsaw`
- Final stale import scan found old `umkehr` specifiers only inside the intentional `packages/umkehr` compatibility package docs/tests.
