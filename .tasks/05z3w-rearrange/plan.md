# Plan: monorepo reorganization

## Agreed Direction

- Use scoped package names under `@umkehr/*`.
- Set every package version to `0.2.0`.
- Breaking public API changes are acceptable.
- Still use `dosido workspace compat-package` where it helps preserve old wrapper/CSS behavior during the migration.
- Fold root core, history, framework-core, validation, status, and ephemeral primitives into one package: `@umkehr/core`.
- Keep `react-core` as its own package: `@umkehr/react-core`.
- Keep `react-rich-text` as its own package: `@umkehr/react-rich-text`.
- Move `jigsaw-board-svg` ownership to `@umkehr/jigsaw`.
- Create a dedicated `packages/integration-tests` workspace for cross-package tests.
- Make every current `examples/*` project a workspace package.

## Migration Guardrails

- Use `dosido` for file moves, folder/package extraction, compat wrappers, and manifest cleanup whenever it can model the change.
- Run every non-trivial `dosido` command first with `--dry-run --json`, inspect the planned changes, then apply.
- After each phase, rerun the workspace graph for the remaining legacy package and run at least typecheck for changed packages.
- Do not trust `workspace cleanup-manifest` blindly; apply it only after reviewing `--keep` entries for CLI/tooling, peer dependencies, and script-only dependencies.
- Keep generated `dist/` output out of the migration decisions; rebuild it from package sources.

## Phase 1: Initialize The Workspace

1. Capture a fresh baseline:

    ```bash
    node_modules/.bin/dosido workspace graph . --folders 'src/*' --json
    node_modules/.bin/dosido workspace audit . --json
    npm run typecheck
    ```

2. Convert the current package root into a workspace root plus legacy package:

    ```bash
    node_modules/.bin/dosido workspace init-package . packages/umkehr --name umkehr --dry-run --json
    node_modules/.bin/dosido workspace init-package . packages/umkehr --name umkehr
    ```

3. Make the root `package.json` private and workspace-oriented.

4. Update `pnpm-workspace.yaml`:

    ```yaml
    packages:
      - packages/*
      - examples/*
    ```

5. Add/normalize private names and version `0.2.0` for all example packages:

    - `examples/react`
    - `examples/react-crdt`
    - `examples/block-rich-text`
    - `examples/plim-block-crdt`
    - `examples/react-crdt-server`
    - `examples/remix3`
    - `examples/peer-mesh-lobby`

6. Remove nested example lockfiles once the root workspace install owns dependency resolution.

## Phase 2: Extract Already-Clean Leaf Packages

These folders were directly extractable in the initial graph and should move first.

1. Rerun the graph from the legacy package:

    ```bash
    pnpm exec dosido workspace graph packages/umkehr --folders 'src/*' --json
    ```

2. Extract `branches`:

    ```bash
    pnpm exec dosido workspace extract packages/umkehr/src/branches packages/branches --from-package packages/umkehr --name @umkehr/branches --dry-run --json
    pnpm exec dosido workspace extract packages/umkehr/src/branches packages/branches --from-package packages/umkehr --name @umkehr/branches
    ```

3. Extract `peritext`:

    ```bash
    pnpm exec dosido workspace extract packages/umkehr/src/peritext packages/peritext --from-package packages/umkehr --name @umkehr/peritext --dry-run --json
    pnpm exec dosido workspace extract packages/umkehr/src/peritext packages/peritext --from-package packages/umkehr --name @umkehr/peritext
    ```

4. Extract `jigsaw`:

    ```bash
    pnpm exec dosido workspace extract packages/umkehr/src/jigsaw packages/jigsaw --from-package packages/umkehr --name @umkehr/jigsaw --dry-run --json
    pnpm exec dosido workspace extract packages/umkehr/src/jigsaw packages/jigsaw --from-package packages/umkehr --name @umkehr/jigsaw
    ```

5. Confirm `@umkehr/jigsaw` owns the `jigsaw-board-svg` bin and remove any legacy `umkehr` bin exposure unless `compat-package` generates a temporary wrapper that is useful during migration.

## Phase 3: Build And Extract `@umkehr/core`

The current root loose files are the main blocker for most remaining packages. Consolidate them, plus history/framework-core/validation, into one core source folder.

1. Stage core files with `dosido move`:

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
    - `src/history/**`
    - `src/framework-core/**`
    - `src/validation/**`

2. Create/update a core barrel with `dosido barrel` so callers can import from `@umkehr/core` rather than deep local paths.

3. Move unit tests for those primitives with their package. Any test that imports future sibling packages should go to `packages/integration-tests` instead.

4. Extract the staged folder:

    ```bash
    pnpm exec dosido workspace extract packages/umkehr/src/core packages/core --from-package packages/umkehr --name @umkehr/core --dry-run --json
    pnpm exec dosido workspace extract packages/umkehr/src/core packages/core --from-package packages/umkehr --name @umkehr/core
    ```

5. Set `packages/core/package.json` version to `0.2.0` and review exports. The preferred public API is `@umkehr/core`; keep subpath exports only where internal consumers still need them.

## Phase 4: Move Cross-Package Tests To Integration Tests

1. Create `packages/integration-tests` as a private workspace package at version `0.2.0`.

2. Move tests that cross future package boundaries with `dosido move`. Expected candidates include:

    - `src/crdt/leafPlugin.test.ts`
    - CRDT tests that import rich text or block editor packages
    - block editor tests that import block CRDT internals beyond the package public API
    - React and React CRDT tests that import `src/react/test-dom.ts`
    - migration tests that combine CRDT, rich text, validation, and history behavior

3. Move `src/react/test-dom.ts` into integration-test support, or a small private test-support package if multiple packages need a side-effect test DOM setup.

4. Keep true unit tests beside their owning package.

## Phase 5: Break React Package Cycles

1. Move `useLatest` down into `react-core`:

    ```bash
    pnpm exec dosido move packages/umkehr/src/react/useLatest.ts packages/umkehr/src/react-core/useLatest.ts --dry-run --json
    pnpm exec dosido move packages/umkehr/src/react/useLatest.ts packages/umkehr/src/react-core/useLatest.ts
    ```

2. Rerun graph and confirm `react-core` no longer depends on `react`.

3. Move `RichTextBinding` out of `react-crdt` so `react-rich-text` can be extracted separately:

    - Create `packages/umkehr/src/react-rich-text/binding.ts`.
    - Use `dosido extract` or `dosido move`-based refactoring so `RichTextBinding` is exported by `react-rich-text`.
    - Update `react-crdt` to import the type from `react-rich-text`.
    - Remove the `RichTextEditor` re-export from `react-crdt`; breaking API changes are allowed.

4. Rerun graph and confirm `react-rich-text` no longer imports from `react-crdt`.

## Phase 6: Extract Runtime Packages In Dependency Order

Run each extraction with `--dry-run --json`, apply, then audit the new package.

1. Extract `@umkehr/crdt`.

    Dependencies should include `@umkehr/core` and `@umkehr/branches`.

2. Extract `@umkehr/richtext`.

    Dependencies should include `@umkehr/core`, `@umkehr/crdt`, and `@umkehr/peritext`.

3. Extract `@umkehr/migration`.

    Dependencies should include `@umkehr/core`, `@umkehr/crdt`, and `@umkehr/richtext`.

4. Extract `@umkehr/block-crdt`.

    Dependencies should include `@umkehr/branches`; add `@umkehr/core` only if imports require it after extraction.

5. Fix the block editor CSS side-effect blocker:

    ```ts
    // examples/react-crdt/src/main.tsx
    import 'umkehr/block-editor/defaultBlockEditorPlugins.css';
    ```

6. Extract `@umkehr/block-editor`.

    Dependencies should include `@umkehr/block-crdt` and `@umkehr/crdt`.

7. Extract `@umkehr/block-richtext`.

    Dependencies should include `@umkehr/core`, `@umkehr/crdt`, `@umkehr/block-crdt`, and `@umkehr/block-editor`.

8. Extract `@umkehr/react-core`.

    Dependencies should include `@umkehr/core` and `react`.

9. Extract `@umkehr/react`.

    Dependencies should include `@umkehr/core`, `@umkehr/react-core`, and `react`.

10. Extract `@umkehr/remix`.

    Dependencies should include `@umkehr/core` and the Remix peer dependency.

11. Extract `@umkehr/react-rich-text`.

    Dependencies should include `@umkehr/richtext`, `@umkehr/peritext`, `react`, and `react-dom`.

12. Extract `@umkehr/react-crdt`.

    Dependencies should include `@umkehr/core`, `@umkehr/crdt`, `@umkehr/richtext`, `@umkehr/peritext`, `@umkehr/react-core`, `@umkehr/react-rich-text`, and `react`.

For each package:

```bash
pnpm exec dosido workspace extract packages/umkehr/src/<folder> packages/<folder> --from-package packages/umkehr --name @umkehr/<folder> --dry-run --json
pnpm exec dosido workspace extract packages/umkehr/src/<folder> packages/<folder> --from-package packages/umkehr --name @umkehr/<folder>
pnpm exec dosido workspace audit packages/<folder> --json
pnpm exec dosido workspace cleanup-manifest packages/<folder> --dry-run --json
```

## Phase 7: Generate Legacy Wrappers Where Useful

Even though breaking changes are allowed, run compat generation to simplify old import rewrites and CSS wrapper handling:

```bash
pnpm exec dosido workspace compat-package packages/umkehr --packages '@umkehr/*' --dry-run --json
pnpm exec dosido workspace compat-package packages/umkehr --packages '@umkehr/*'
```

Review the generated wrappers, then intentionally remove anything that should not survive the breaking change.

Pay special attention to:

- `umkehr/block-editor/defaultBlockEditorPlugins.css`
- `umkehr/block-editor/style.css`
- `umkehr/block-editor/plugins/*.css`
- old subpaths that moved into `@umkehr/core`
- old `umkehr/react-crdt` exports that used to include `RichTextEditor`
- old `jigsaw-board-svg` bin exposure

## Phase 8: Update Examples

1. Convert all examples to workspace packages with version `0.2.0`.

2. Replace `umkehr` imports with the new package names where appropriate:

    - `@umkehr/core`
    - `@umkehr/react`
    - `@umkehr/react-crdt`
    - `@umkehr/react-rich-text`
    - `@umkehr/block-editor`
    - `@umkehr/jigsaw`

3. Replace direct source imports such as `../../../src/jigsaw/index` and `../../../src/block-editor/defaultBlockEditorPlugins.css` with workspace package imports.

4. Update example scripts to use workspace package bins, especially `@umkehr/jigsaw` for `jigsaw-board-svg`.

5. Run typecheck/build for every example package.

## Phase 9: Tooling, Scripts, And Package Metadata

1. Standardize every package on version `0.2.0`.

2. Add package-level scripts:

    - `build`
    - `typecheck`
    - `test` where package tests exist
    - `pack:check` for publishable packages

3. Update root scripts to delegate through pnpm:

    ```json
    {
      "build": "pnpm -r --filter './packages/*' build",
      "typecheck": "pnpm -r --if-present typecheck",
      "test": "pnpm -r --if-present test",
      "typecheck:examples": "pnpm -r --filter './examples/*' --if-present typecheck"
    }
    ```

4. Move block editor CSS copy/build behavior into `packages/block-editor`.

5. Update package smoke tests:

    - Move compatibility-package smoke tests under `packages/umkehr` if keeping wrappers.
    - Add package-level smoke tests for CSS exports, plugin subpaths, and `jigsaw-board-svg`.
    - Move cross-package behavioral tests to `packages/integration-tests`.

6. Run `workspace cleanup-manifest` dry-runs for every package, then apply reviewed dependency cleanup.

## Phase 10: Final Verification

Run the full workspace checks:

```bash
pnpm install
pnpm -r --filter './packages/*' --if-present build
pnpm -r --if-present typecheck
pnpm -r --if-present test
pnpm -r --filter './packages/*' --if-present pack --dry-run
```

Then inspect:

```bash
pnpm exec dosido workspace audit packages/umkehr --json
pnpm exec dosido workspace audit packages/core --json
pnpm exec dosido workspace audit packages/block-editor --json
pnpm exec dosido workspace audit packages/jigsaw --json
```

The migration is complete when:

- No package imports from `packages/umkehr/src/**` except generated compatibility wrappers.
- Examples import workspace packages, not source files.
- The remaining `packages/umkehr` package is either an intentional compatibility package or removed from publication scope.
- `@umkehr/*` packages build, typecheck, test, and pack at version `0.2.0`.
