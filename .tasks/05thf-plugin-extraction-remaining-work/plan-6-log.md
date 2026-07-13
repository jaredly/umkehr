# Implementation Log: Plan 6 Internal Naming Cleanup

## Phase 0: Baseline And Decisions

- Started from a clean worktree.
- Inventory confirmed live `legacyRichText*`/`legacy-rich-text*` hits are limited to:
  - default preset composition and CSS imports;
  - `legacyRichTextUi` helper/plugin module and feature-plugin helper imports;
  - empty `legacyRichTextBlocks` placeholder plugin/CSS/tests;
  - default CRDT composition names and tests;
  - package smoke guards for the removed public preset alias.
- Decision: do not keep deprecated `legacyRichText*` aliases in the public `block-editor` export.
- Decision: remove the empty legacy blocks placeholder instead of renaming it.
- Decision: delete `isLegacyRichBlockMeta(...)`; it has no production callers and would preserve a
  stale central metadata switch.

## Phase 1: Neutral Toolbar And Slash Helpers

- Added `plugins/blockTypeMenu.ts` for shared block-type menu ordering, toolbar item helpers, slash
  command helpers, and toolbar-to-menu derivation.
- Updated bundled feature plugins and `BlockRichTextEditor.tsx` to import helper utilities from the
  neutral module instead of `legacyRichTextUi`.
- Issue: the old UI module temporarily re-exported/used neutral helpers during the phase boundary;
  it is removed by the Phase 2 rename rather than kept as a compatibility shim.

## Phase 2: Default UI Plugin Rename

- Renamed `legacyRichTextUi` source, test, and CSS files to `defaultBlockEditorUi`.
- Renamed the live plugin/export surface to `defaultBlockEditorUiPlugin`,
  `defaultBlockEditorSlashCommandSpecs`, `defaultBlockEditorToolbarItemSpecs`, and
  `defaultBlockTypeMenuItems`.
- Changed the plugin id and style id from `legacy-rich-text-ui` to `default-block-editor-ui`.
- Updated the default preset, toolbar default block menu items, CSS preset import, plugin barrel,
  and registry snapshot expectations.
- Verification by search: no `legacyRichTextUi`, `legacy-rich-text-ui`, or `legacyRichTextUi.css`
  hits remain in `src/block-editor`.

## Phase 3: Empty Blocks Placeholder Removal

- Removed `legacyRichTextBlocksPlugin` from `defaultBlockEditorPlugins`.
- Deleted the empty `plugins/legacyRichTextBlocks.ts` module, empty CSS file, and obsolete tests.
- Removed `legacyRichTextBlocks.css` from `defaultBlockEditorPlugins.css`.
- Updated default registry plugin/style snapshots to drop `legacy-rich-text-blocks`.
- Issue/workaround: `isLegacyRichBlockMeta(...)` was deleted rather than replaced because it had no
  production callers; retaining it would keep a central metadata switch after metadata narrowing.

## Phase 4: Default CRDT Composition Rename

- Renamed `legacyRichTextCrdtPlugins` to `defaultBlockEditorCrdtPlugins`.
- Renamed `legacyRichTextCrdtRegistry` to `defaultBlockEditorCrdtRegistry`.
- Removed empty/trivial CRDT alias exports (`legacyAnnotationsCrdtPlugin`,
  `legacyPollsCrdtPlugin`, and `legacyStructuralCrdtPlugin`).
- Kept `richTextCrdtConfig(...)` as the existing behavior-facing helper, now defaulting to
  `defaultBlockEditorCrdtRegistry`.
- Updated CRDT tests and the default UI plugin conflict test to use the new default CRDT names.
- Verification by search: only package smoke guards for removed `legacyRichTextPlugins` remain in
  `src`/`examples`.

## Phase 5: Export And Package Cleanup

- Updated package smoke coverage to assert:
  - `defaultBlockEditorUiPlugin` is exported with id `default-block-editor-ui`;
  - old internal `legacyRichTextUiPlugin`, `legacyRichTextBlocksPlugin`,
    `legacyRichTextCrdtPlugins`, and `legacyRichTextCrdtRegistry` exports are absent;
  - `defaultBlockEditorUi.css` is present in built plugin CSS output;
  - the built default preset CSS imports `defaultBlockEditorUi.css` and contains no
    `legacyRichText` import references.
- Verification:
  - `npm exec vitest -- run src/block-editor/defaultBlockEditorPlugins.test.ts src/block-editor/editorCrdtConfig.test.ts src/block-editor/plugins/registry.test.ts src/block-editor/plugins/compatibility.test.ts src/block-editor/plugins/defaultBlockEditorUi.test.ts src/block-editor/markdownShortcuts.test.ts src/block-editor/slashCommands.test.ts`
    passed: 6 files, 52 tests. Note: `src/block-editor/slashCommands.test.ts` does not exist, so
    Vitest ran the six matching files.
  - `npm run build` passed.
  - `npm exec vitest -- run src/package-smoke.test.ts` passed: 1 file, 13 tests.
  - `npm run typecheck` passed.
  - `npm run typecheck:tests` passed.
  - `rg -n "legacyRichText|legacy-rich-text" src examples -g '*.ts' -g '*.tsx' -g '*.css'`
    only reports the intended package-smoke negative assertions.
- Issue noted: an unrelated untracked `.tasks/05u83-jigsaw-server-hardening/` directory is present
  in the worktree and was left untouched.
