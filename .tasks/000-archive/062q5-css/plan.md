# Plan: Restore Block Notes CSS and Split App-Owned Styles

## Decisions

- Fix the immediate Block Notes failure by loading
  `@umkehr/block-editor/defaultBlockEditorPlugins.css` at the standalone application entrypoint.
- Keep block editor CSS static; do not add runtime style injection to `BlockRichTextEditor` or the
  plugin registry.
- Keep stylesheet ownership at host/application boundaries. Do not make `BlockNotesPanel` import
  global CSS as a component side effect.
- Clean up `@umkehr/react-crdt-app/styles.css` now by separating shared application-shell rules from
  feature rules owned by the individual example apps.
- Add build-level coverage that fails when the Block Notes production bundle omits the editor preset
  CSS.

## Non-Goals

- Do not redesign the Block Notes editor or change its plugin set.
- Do not change plugin style metadata or introduce automatic CSS loading.
- Do not turn the private example apps into published packages or add a new combined Block Notes CSS
  product. CSS subpath exports are only for explicit composition by workspace examples.
- Do not split shared shell CSS further by architecture package in this task. Server, peer, history,
  document-manager, and common responsive rules can remain in the shared shell stylesheet unless a
  rule is clearly owned by one feature app.
- Do not use CSS bundle size as the only correctness check; selector presence and browser rendering
  are the required signals.

## Phase 1: Inventory and Define CSS Ownership

Audit `packages/react-crdt-app/src/styles.css` before moving rules and classify complete selector
groups, keyframes, and responsive overrides.

- Keep shared/global rules in `@umkehr/react-crdt-app/styles.css`, including resets, common buttons,
  standalone/demo top bars, document management, generic panel/grid layout, architecture mode shells,
  presence/history/server controls, and shared responsive layout.
- Move `.jigsaw*` feature rules and their keyframes/media rules to the relevant jigsaw app stylesheet.
- Move `.wordsearch*` rules to `examples/app-wordsearch`.
- Move `.todo*` rules to `examples/app-todos`.
- Move `.richNotes*` rules to `examples/app-rich-notes`.
- Move `.whiteboard*` rules to `examples/app-whiteboard`.
- Keep genuinely cross-feature selectors shared, but replace mixed selector lists with separate rules
  when necessary so an app-owned selector does not force an unrelated rule to remain shared.
- Record representative selector names for each ownership group; these will be used in build checks
  to catch accidental loss or duplication.

Expected result:

- Every moved rule has one source of truth.
- `react-crdt-app/styles.css` no longer contains selectors for application features it does not own.

## Phase 2: Create Feature-Only Stylesheet Entrypoints

Give each affected private app a feature-only CSS file that can be consumed independently of its
standalone shell.

- Move each app's feature rules into a dedicated source file, for example `src/app.css`.
- Keep each existing `src/style.css` as the standalone composition point:
  - import `@umkehr/react-crdt-app/styles.css` once,
  - import the local feature-only stylesheet,
  - retain standalone top-bar overrides that are genuinely local.
- Add a private `./styles.css` export in the affected app `package.json` files that points to the
  feature-only stylesheet. This export exists so `examples/react-crdt` can compose registered apps
  without importing their standalone shell CSS repeatedly.
- Ensure package `sideEffects` metadata preserves CSS imports if any affected manifest needs it.
- Do not add an app-level CSS export for an app with no feature CSS unless the composed host actually
  needs it.

Expected result:

- Standalone examples continue to load shared shell CSS plus only their own feature CSS.
- The multi-app host can explicitly aggregate feature styles without relying on a monolithic shared
  package stylesheet.

## Phase 3: Fix Block Notes Preset Styling

Update `examples/app-block-notes/src/main.tsx` to import the full block editor preset next to the
existing standalone stylesheet:

```ts
import '@umkehr/block-editor/defaultBlockEditorPlugins.css';
import './style.css';
```

- Keep `examples/app-block-notes/src/style.css` focused on shared shell composition and local Block
  Notes/top-bar layout.
- Do not import the preset from `BlockNotesPanel.tsx`; the same registered app can still be hosted by
  `examples/react-crdt`, whose entrypoint already loads the preset.
- Confirm the import order does not unintentionally override editor rules. The local application CSS
  should follow the preset only where deliberate shell/panel overrides are needed.

Expected result:

- The standalone editor receives core toolbar, block-row, selection, popover, and default plugin
  styles.
- The composed `react-crdt` host remains styled without duplicate runtime injection.

## Phase 4: Update the Multi-App CSS Composition

Adjust `examples/react-crdt` after feature rules leave the shared package stylesheet.

- Keep a single import of `@umkehr/react-crdt-app/styles.css` for shared chrome and architecture
  layouts.
- Import the feature-only CSS subpath for every registered app rendered by the host: Block Notes if it
  gains local feature rules, jigsaw, word search, todos, rich notes, and whiteboard.
- Keep `@umkehr/block-editor/defaultBlockEditorPlugins.css` at the host entrypoint for Block Notes.
- Prefer collecting the CSS imports in `examples/react-crdt/src/style.css` or another single
  composition file rather than scattering them across app registration/component modules.
- Remove the component-level shared CSS import from `examples/react-crdt/src/App.tsx` once the entry
  composition file owns it.

Expected result:

- Switching routes in the composed demo does not lose any app styling.
- Shared shell CSS appears once, and each feature stylesheet is included explicitly.

## Phase 5: Add Bundle-Level Regression Coverage

Add a small post-build assertion for `examples/app-block-notes`.

- Create a Node script under the example (for example `scripts/assert-built-css.mjs`) that reads all
  emitted `dist/assets/*.css` files after Vite builds.
- Assert the bundle contains representative core preset selectors such as `.blockList` and
  `.blockRow`, plus at least one default-plugin UI selector from
  `defaultBlockEditorPlugins.css`.
- Assert the standalone Block Notes bundle does not contain representative selectors from unrelated
  apps, such as `.jigsawViewport`, `.wordsearchBoard`, `.todoItem`, `.richNotesPanel`, or
  `.whiteboardViewport`.
- Make the example's `build` script run the assertion after `vite build`, so normal workspace builds
  exercise the regression check automatically.
- Keep the checks semantic and readable; do not assert exact hashed filenames, byte sizes, or the
  full minified CSS output.

Expected result:

- Removing the preset import makes the Block Notes build fail with a specific missing-selector
  message.
- Reintroducing the old monolithic app stylesheet also fails because unrelated feature selectors are
  detected.

## Phase 6: Automated Verification

Run focused checks after the moves:

1. `pnpm --filter @umkehr/react-crdt-app build`
2. `pnpm --filter @umkehr/app-block-notes build`
3. Build each app whose stylesheet moved.
4. `pnpm --filter @umkehr/example-react-crdt build`
5. Run existing tests for `@umkehr/app-block-notes`, `@umkehr/react-crdt-app`, and
   `@umkehr/example-react-crdt`.
6. Run `git diff --check` and inspect generated CSS imports/exports for stale paths.

When inspecting output, verify both sides of the split:

- Block Notes output contains block editor selectors and shared shell/server selectors.
- Block Notes output excludes unrelated app feature selectors.
- The composed `react-crdt` output still contains one representative selector for every registered
  feature app.

## Phase 7: Browser Verification

Run the standalone Block Notes app and the composed `react-crdt` example in a browser.

- In standalone Block Notes, verify toolbar layout, editable block rows, selection affordances,
  popovers/menus, spacing, and a representative plugin surface such as a table or callout.
- Verify document picker, connection state, server controls, and narrow viewport layout still use the
  shared shell styles after the split.
- In the composed demo, switch through every registered app and confirm each retained its feature
  styling.
- Check desktop and mobile widths for incoherent overlap or missing responsive rules caused by moving
  an app-specific media query separately from its base selectors.

## Implementation Order

1. Inventory selector ownership and identify mixed/shared rules.
2. Move feature CSS to app-owned files and add only the required private CSS exports.
3. Update standalone and composed-host CSS imports.
4. Add the Block Notes default preset import.
5. Add the post-build CSS assertions.
6. Run package/example builds and tests.
7. Perform standalone and composed browser checks, correcting any missed responsive or keyframe
   ownership before completion.
