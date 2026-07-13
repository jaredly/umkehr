# Plan 6: Internal Naming Cleanup

## Goal

Finish step 6 from `remaining-work.md`: remove or neutralize the remaining
`legacyRichText*` internal names now that the removed public preset alias has been replaced by
`defaultBlockEditorPlugins` and steps 1 through 5 have moved execution and metadata ownership into
plugins.

The target shape is:

- default preset internals use names that describe current ownership, not the historical extraction
  path;
- feature plugins no longer import shared toolbar/slash helpers from a `legacyRichTextUi` module;
- empty or placeholder legacy plugins are removed unless they still carry real behavior;
- CRDT preset helpers use default block editor naming;
- package smoke tests continue to assert that the removed `legacyRichTextPlugins` preset and CSS
  entrypoint are not public;
- the root export surface is not fully redesigned in this pass, but it should stop leaking renamed
  legacy symbols when the fix is mechanical and local.

This plan assumes steps 1 through 5 are complete:

- renderer execution is registry-backed;
- command execution is plugin-owned;
- clipboard serialization is plugin-owned;
- option-panel bodies are plugin-owned;
- bundled metadata has been narrowed into plugin/default-owned modules.

## Recommended Decision

Rename the remaining live defaults and remove the empty placeholder:

- `legacyRichTextUiPlugin` -> `defaultBlockEditorUiPlugin`;
- `legacyRichTextUi.ts` -> `defaultBlockEditorUi.ts`;
- `legacyRichTextUi.css` -> `defaultBlockEditorUi.css`;
- plugin id `legacy-rich-text-ui` -> `default-block-editor-ui`;
- `legacyRichTextCrdtPlugins` -> `defaultBlockEditorCrdtPlugins`;
- `legacyRichTextCrdtRegistry` -> `defaultBlockEditorCrdtRegistry`;
- remove `legacyRichTextBlocksPlugin` from the default preset if it still has no block type specs
  and only contributes an empty stylesheet;
- delete `legacyRichTextBlocks.css` if the plugin is removed;
- replace `isLegacyRichBlockMeta(...)` with a registry-backed `isDefaultBlockEditorMeta(...)` only
  if there is still a real caller. Otherwise delete it with the legacy block plugin tests.

Do not keep deprecated `legacyRichText*` aliases by default. The package is still pre-1.0 and the
old full preset alias is already intentionally gone. Keeping aliases would preserve the leak this
step is meant to clean up. If compatibility aliases are required, make that an explicit decision in
Phase 0 and add tests documenting the sunset.

## Non-Goals

- Do not reintroduce `legacyRichTextPlugins` or `legacyRichTextPlugins.css`.
- Do not perform the full step 7 public export audit. Keep changes focused on legacy-name cleanup
  and directly affected exports.
- Do not rename archived task notes under `.tasks/000-archive/`.
- Do not change editor behavior, document JSON, rich clipboard payloads, or CRDT semantics.
- Do not rename `BlockRichTextEditor` or broad "rich text" user-facing concepts that still describe
  the product surface. This step is about stale `legacyRichText*` extraction names.
- Do not change bundled feature plugin ids such as `code`, `polls`, `slides`, or `table`.

## Current Source Shape

Remaining live names are concentrated in a few places:

- `plugins/legacyRichTextUi.ts` owns:
  - `legacyRichTextUiPlugin`;
  - history toolbar items;
  - paragraph block toolbar/slash declarations;
  - `LegacyBlockTypeMenuItem`;
  - shared helpers: `blockSlashCommand(...)`, `toolbarItem(...)`, `withOrder(...)`, and
    `blockTypeMenuItemsFromToolbarSpecs(...)`.
- many feature plugins import those shared helpers from `legacyRichTextUi.ts`, even though the
  helpers are not legacy-specific.
- `plugins/legacyRichTextUi.css` contains live slash command popover styles.
- `plugins/legacyRichTextBlocks.ts` currently has no block type declarations, but still exports:
  - `legacyRichTextBlockTypeIds`;
  - `legacyRichTextBlockTypeSpecs`;
  - `legacyRichTextBlocksPlugin`;
  - `isLegacyRichBlockMeta(...)`.
- `plugins/legacyRichTextBlocks.css` is only a comment.
- `editorCrdtConfig.ts` exports:
  - `legacyAnnotationsCrdtPlugin`;
  - `legacyStructuralCrdtPlugin`;
  - `legacyPollsCrdtPlugin`;
  - `legacyRichTextCrdtPlugins`;
  - `legacyRichTextCrdtRegistry`.
- `defaultBlockEditorPlugins.ts` composes `legacyRichTextBlocksPlugin`,
  `legacyRichTextUiPlugin`, and `legacyRichTextCrdtPlugins`.
- `defaultBlockEditorPlugins.css` imports the two legacy CSS files.
- `plugins/index.ts` exports the legacy UI and block modules, so these internals leak through the
  root `block-editor` entrypoint.
- tests currently assert legacy plugin ids and style ids in registry snapshots.
- package smoke tests already assert that `legacyRichTextPlugins` and
  `legacyRichTextPlugins.css` are absent.

## Open Questions

- Are plugin ids and style ids considered stable public API?

  Recommended answer: treat the old `legacy-rich-text-ui` and `legacy-rich-text-blocks` ids as
  internal because they only came from the transitional extraction preset. Rename/remove them and
  update registry snapshot tests. If downstream code is known to filter by those ids, add
  short-lived aliases and document their removal.

- Should `legacyRichTextBlocksPlugin` survive under a neutral name?

  Recommended answer: no, if it still has no declarations and only an empty stylesheet. Delete it
  rather than rename an empty placeholder. If a real core/default block plugin is needed later,
  introduce it around concrete ownership such as paragraph metadata or core style contributions.

- What should happen to `isLegacyRichBlockMeta(...)`?

  Recommended answer: delete it unless there is an external caller or a test-only need. If a public
  predicate is useful, create `isDefaultBlockEditorMeta(...)` in the default metadata module and
  implement it through registry metadata validation rather than a central stale switch.

- Should `richTextCrdtConfig(...)` be renamed too?

  Recommended answer: not in this step unless the team wants a small compatibility break. The
  requested cleanup is the stale `legacyRichText*` prefix. A separate `defaultBlockEditorCrdtConfig`
  helper can be added, but removing or renaming `richTextCrdtConfig(...)` fits better with the
  public export audit.

- Should old source files remain as compatibility re-export shims?

  Recommended answer: avoid shims if possible. If compatibility is required, keep shim files out of
  `plugins/index.ts` and root exports so the new public-looking surface is neutral.

## Phase 0: Baseline And Decisions

Lock down the intended compatibility stance before renaming files.

Work items:

- Run `rg -n "legacyRichText|legacy-rich-text" src examples` and classify each hit as:
  - live source symbol;
  - plugin id/style id expectation;
  - CSS filename or import;
  - test fixture/snapshot;
  - package smoke guard against removed public APIs.
- Decide whether to keep any deprecated alias exports. If yes, list each alias and the test that
  proves it remains deprecated and out of the default preset.
- Confirm whether `isLegacyRichBlockMeta(...)` has production callers. If not, mark it for deletion.
- Confirm whether `legacyRichTextBlocksPlugin` still has no block type specs, commands, renderers,
  clipboard hooks, CRDT hooks, or non-empty CSS.
- Record the expected default registry plugin ids and style ids after cleanup.

Exit criteria:

- A single compatibility decision exists for exported `legacyRichText*` symbols.
- The implementation can proceed as either "remove all legacy aliases" or "keep specific deprecated
  aliases"; no mixed accidental surface remains.

## Phase 1: Extract Neutral Toolbar And Slash Helpers

Move shared helper utilities before renaming the UI plugin so feature plugin imports become
descriptive.

Work items:

- Add a neutral helper module, likely `plugins/blockTypeMenu.ts` or `plugins/toolbarSpecs.ts`.
- Move these exports out of `legacyRichTextUi.ts`:
  - block type menu ordering;
  - `blockSlashCommand(...)`;
  - `toolbarItem(...)`;
  - `withOrder(...)`;
  - `blockTypeMenuItemsFromToolbarSpecs(...)`;
  - `LegacyBlockTypeMenuItem`, renamed to `BlockTypeMenuItem` or `DefaultBlockTypeMenuItem`.
- Update feature plugins and `BlockRichTextEditor.tsx` to import from the neutral helper module.
- Keep behavior and ordering identical.
- Move or rename tests that only cover helper behavior so they no longer depend on the UI plugin
  filename.

Exit criteria:

- No feature plugin imports toolbar/slash helpers from a legacy-named module.
- Helper tests pass with the same menu and slash command ordering.

## Phase 2: Rename The Default UI Plugin

Rename the remaining UI plugin around its real current ownership: default editor UI declarations
and slash popover styling.

Work items:

- Rename `plugins/legacyRichTextUi.ts` to `plugins/defaultBlockEditorUi.ts`.
- Rename exports:
  - `legacyRichTextUiPlugin` -> `defaultBlockEditorUiPlugin`;
  - `legacyBlockTypeMenuItems` -> `defaultBlockTypeMenuItems`;
  - `legacySlashCommandSpecs` -> `defaultBlockEditorSlashCommandSpecs`;
  - `legacyToolbarItemSpecs` -> `defaultBlockEditorToolbarItemSpecs`.
- Change the plugin id to `default-block-editor-ui`.
- Rename `plugins/legacyRichTextUi.css` to `plugins/defaultBlockEditorUi.css`.
- Update `bundledPluginStyle(...)`, `defaultBlockEditorPlugins.css`, style id tests, and style
  import tests.
- Update `defaultBlockEditorPlugins.ts` to include `defaultBlockEditorUiPlugin`.
- Update tests to describe the default UI plugin rather than the legacy UI plugin.
- If deprecated aliases are required, add them in a small compatibility module and do not include
  alias plugin ids in the default preset.

Exit criteria:

- The live UI plugin, plugin id, style id, stylesheet filename, and tests use default naming.
- `rg "legacyRichTextUi|legacy-rich-text-ui" src/block-editor` returns no live source hits unless
  Phase 0 explicitly approved compatibility aliases.

## Phase 3: Remove Or Replace The Legacy Blocks Placeholder

Do not rename an empty placeholder unless it still has a real purpose.

Work items:

- If `legacyRichTextBlocksPlugin` still has no declarations, remove it from
  `defaultBlockEditorPlugins`.
- Delete `legacyRichTextBlockTypeIds` and `legacyRichTextBlockTypeSpecs`.
- Delete `plugins/legacyRichTextBlocks.css` and remove its import from
  `defaultBlockEditorPlugins.css`.
- Delete `plugins/legacyRichTextBlocks.ts` if `isLegacyRichBlockMeta(...)` is also removed.
- If a metadata predicate is still needed, create `isDefaultBlockEditorMeta(...)` in the default
  metadata module and back it with `validateBlockEditorMeta(createBlockEditorRegistry(defaultBlockEditorPlugins), value)`
  or an equivalent registry-backed validator.
- Update or remove `legacyRichTextBlocks.test.ts`.
- Update registry plugin/style snapshots to reflect the removed placeholder.

Exit criteria:

- The default preset contains no empty placeholder plugin solely for historical naming.
- No default CSS import points at an empty legacy stylesheet.
- Metadata validation tests cover the replacement path, if one remains.

## Phase 4: Rename Default CRDT Composition

Rename CRDT preset composition without changing CRDT behavior.

Work items:

- Rename `legacyRichTextCrdtPlugins` to `defaultBlockEditorCrdtPlugins`.
- Rename `legacyRichTextCrdtRegistry` to `defaultBlockEditorCrdtRegistry`.
- Remove trivial aliases such as `legacyAnnotationsCrdtPlugin` and `legacyPollsCrdtPlugin`; use
  `annotationsPlugin` and `pollsPlugin` directly in the composition.
- Remove `legacyStructuralCrdtPlugin` if it remains an empty plugin with no hooks.
- Update `defaultBlockEditorPlugins.ts` to spread `defaultBlockEditorCrdtPlugins`.
- Keep `blockEditorCrdtConfigFromRegistry(...)`, `richTextVirtualParentsFromRegistry(...)`, and
  `richTextCrdtConfig(...)` behavior unchanged unless Phase 0 explicitly decides to add neutral
  replacements.
- Update `editorCrdtConfig.test.ts` expectations and descriptions.

Exit criteria:

- Default CRDT composition names match the default block editor preset.
- CRDT config tests still prove annotation mark behavior, table virtual parents, and poll metadata
  merge behavior.

## Phase 5: Export And Package Cleanup

Make the source cleanup visible at the package boundary without doing the full step 7 export audit.

Work items:

- Update `plugins/index.ts` to export the neutral helper/UI modules and stop exporting deleted
  legacy modules.
- Update `src/block-editor/index.ts` only as needed through existing wildcard exports.
- Add package smoke assertions for the agreed compatibility stance:
  - always keep `legacyRichTextPlugins` absent;
  - always keep `legacyRichTextPlugins.css` absent;
  - if no aliases are kept, assert `legacyRichTextUiPlugin`, `legacyRichTextBlocksPlugin`,
    `legacyRichTextCrdtPlugins`, and `legacyRichTextCrdtRegistry` are absent from
    `umkehr/block-editor`.
- Update package CSS smoke expectations for renamed or removed plugin styles.
- Check generated declaration output after build to ensure deleted modules are not reachable through
  intended public entrypoints.

Exit criteria:

- Public-looking exports no longer leak stale legacy names, except for explicitly approved
  compatibility aliases.
- Package smoke tests document the final stance.

## Verification Targets

Run targeted tests first:

```sh
npm exec vitest -- run \
  src/block-editor/defaultBlockEditorPlugins.test.ts \
  src/block-editor/editorCrdtConfig.test.ts \
  src/block-editor/plugins/registry.test.ts \
  src/block-editor/plugins/compatibility.test.ts \
  src/package-smoke.test.ts
```

Also run the renamed plugin/helper tests after the file moves, replacing old filenames as needed:

```sh
npm exec vitest -- run \
  src/block-editor/plugins/defaultBlockEditorUi.test.ts \
  src/block-editor/markdownShortcuts.test.ts \
  src/block-editor/slashCommands.test.ts
```

Before declaring the cleanup complete:

```sh
rg -n "legacyRichText|legacy-rich-text" src examples
npm run typecheck
npm run build
```

The `rg` check should only show package smoke guards or explicitly approved deprecated aliases. It
should not show default preset composition, CSS imports, feature plugin helper imports, or registry
snapshot expectations using legacy names.

## Risks

- Renaming plugin ids changes registry snapshots and may affect downstream code that filters
  registry contributions by plugin id. Phase 0 should decide whether that is acceptable.
- Removing `legacyRichTextBlocksPlugin` changes default preset plugin/style ordering. This should
  be safe if the plugin remains empty, but snapshot tests and package CSS tests must be updated
  deliberately.
- Keeping compatibility aliases reduces churn but weakens this cleanup. If aliases are kept, avoid
  exporting them from `plugins/index.ts` unless the public compatibility requirement is explicit.
- A central `isDefaultBlockEditorMeta(...)` predicate can easily become another stale metadata
  switch. Prefer registry-backed validation or deletion.

## Completion Criteria

- No live default preset source uses `legacyRichText*` names.
- No bundled feature plugin imports helpers from a legacy-named UI module.
- The empty legacy blocks plugin and stylesheet are removed, or a concrete reason for keeping a
  neutral replacement is documented.
- CRDT default composition uses `defaultBlockEditor*` names.
- Tests cover registry ordering, style declarations, package exports, and CRDT behavior after the
  rename.
