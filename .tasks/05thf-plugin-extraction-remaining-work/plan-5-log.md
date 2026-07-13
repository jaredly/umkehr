# Plan 5 Implementation Log

## 2026-07-09

### Phase 0: Baseline And Ownership Inventory

- Started metadata model narrowing from `plan-5.md`.
- Confirmed `RichBlockMeta` is still the concrete type for `BlockRichTextEditor.tsx`,
  `BlockEditorReplica`, command helpers, clipboard, selection helpers, and the example app.
- Confirmed generic groundwork already exists in `plugins/metadata.ts`:
  `CoreBlockMeta`, `coreParagraphMeta(...)`, registry-backed metadata validation, and
  `blockEditorMetaWithTs(...)`.
- Current owner map for bundled metadata:
  - paragraph -> core metadata;
  - headings -> `headingsPlugin`;
  - list items -> `listsPlugin`;
  - todos -> `todosPlugin`;
  - quote -> `quotePlugin`;
  - code -> `codePlugin`;
  - callouts -> `calloutsPlugin`;
  - recipe ingredients -> `ingredientsPlugin`;
  - table -> `tablePlugin`;
  - columns -> `columnsPlugin`;
  - slide decks/slides -> `slidesPlugin`;
  - polls -> `pollsPlugin`;
  - images -> `imagesPlugin`;
  - link previews -> `linkPreviewPlugin`.

Issues/workarounds:

- The worktree already had unrelated changes: an untracked `plan-6.md` and a modified jigsaw
  Playwright config. Left them untouched.

### Phase 1: Establish The New Metadata Modules

- Added dependency-light metadata modules:
  - `coreBlockMeta.ts`;
  - `blockStyle.ts`;
  - plugin-owned `*Meta.ts` modules for headings, lists, todos, quote, code, callouts, ingredients,
    table, columns, slides, polls, images, and link previews.
- Added `defaultBlockEditorMeta.ts`, composing `DefaultBlockEditorMeta` from core and plugin-owned
  metadata types.
- Updated `plugins/metadata.ts` to re-export core paragraph metadata from `coreBlockMeta.ts`.
- Replaced the old central `blockMeta.ts` union with compatibility exports:
  - `RichBlockMeta` now aliases `DefaultBlockEditorMeta`;
  - old metadata/style type and helper names still export from `blockMeta.ts`;
  - old block-style helpers delegate to `blockStyle.ts`.

Issues/workarounds:

- Kept `RichBlockMeta` and old helper names as compatibility exports to avoid public and example
  churn during the first phase.
- Temporarily simplified `sameTypeWithTs(...)` to a shallow `{...meta, ts}` update. Typecheck will
  decide whether this needs the previous explicit union switch.

Verification:

- `npm run typecheck -- --pretty false` passed.

### Phase 7: Compatibility Cleanup And Verification

- Kept compatibility exports in `blockMeta.ts`:
  - `RichBlockMeta`;
  - legacy factory/helper names such as `paragraphMeta(...)`, `sameTypeWithTs(...)`,
    `defaultRatingPollMeta(...)`, `defaultSlideDeckMeta(...)`, and `defaultSlideMeta(...)`;
  - old block style type/helper names.
- Added new owner modules without changing public import requirements for examples or downstream
  callers.
- Confirmed `DefaultBlockEditorMeta` is available through the existing `blockMeta.ts` export path
  and used directly by the default editor host and default plugin preset.

Issues/workarounds:

- Did not remove `RichBlockMeta` from all internal files. Remaining uses are compatibility/default
  preset typing, not the source of the central union.
- Did not update root public exports beyond compatibility re-exports. The full root export audit is
  still step 7 from `remaining-work.md`.
- Existing unrelated worktree changes remained present outside this task:
  `.tasks/05tpw-jigsaw-tests/implementation-log.md`,
  `examples/react-crdt/playwright.jigsaw-strangers-static.config.ts`, and untracked
  `.tasks/05thf-plugin-extraction-remaining-work/plan-6.md`.

Final verification:

- `npm run typecheck -- --pretty false` passed.
- `npm exec vitest -- run src/block-editor/plugins/metadata.test.ts src/block-editor/plugins/compatibility.test.ts src/block-editor/plugins/registry.test.ts src/block-editor/defaultBlockEditorPlugins.test.ts src/block-editor/plugins/legacyRichTextBlocks.test.ts src/block-editor/clipboard.test.ts src/block-editor/plugins/simpleBlockPlugins.test.ts src/block-editor/plugins/structuralPlugins.test.ts src/block-editor/plugins/code.test.ts` passed: 9 files, 65 tests.
- `npm exec vitest -- run examples/block-rich-text/src/documentFormat.test.ts examples/block-rich-text/src/blockCommands.test.ts examples/block-rich-text/src/multiSelectionCommands.test.ts examples/block-rich-text/src/undoHistory.test.ts` passed: 4 files, 238 tests.
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx` passed: 251 passed, 1 skipped.

### Phase 6: React Editor Boundary

- Applied the low-churn boundary decision from `plan-5.md`.
- Updated `BlockRichTextEditor.tsx` and `defaultBlockEditorPlugins.ts` to use
  `DefaultBlockEditorMeta` directly.
- Kept the actual React editor default-preset-specialized rather than attempting a full generic
  host conversion.

Issues/workarounds:

- `types.ts` still contains generic lower-level editor value/prop helper types, but the root
  entrypoint exports the concrete `BlockRichTextEditorProps` from `BlockRichTextEditor.tsx`. Left
  the generic helper types alone to avoid unnecessary API churn.
- Many lower-level helpers still use the `RichBlockMeta` compatibility alias internally. Those are
  now compatibility/default-preset usages rather than the source of the default union.

Verification:

- `npm run typecheck -- --pretty false` passed.

### Phase 5: Remaining Bundled Metadata Branches

- Moved poll metadata validation into `plugins/pollsMeta.ts`.
- Kept `pollBlocks.ts` as a compatibility/export surface for `isPollMeta(...)` and
  `isPollVote(...)`.
- Added composed default metadata validators in `defaultBlockEditorMeta.ts`:
  - `isDefaultBlockEditorMeta(...)`;
  - `isDefaultClipboardBlockEditorMeta(...)` for the stricter clipboard preview URL rule.
- Replaced `clipboard.ts`'s central `isRichBlockMeta(...)` switch with
  `isDefaultClipboardBlockEditorMeta(...)`.
- Updated `virtualParents.ts` to import `tableVirtualParentsForBlock(...)` from
  `plugins/tableMeta.ts`.

Issues/workarounds:

- `clipboard.ts` still parses the version 1 rich payload as default-preset metadata. A fully custom
  clipboard metadata parser would need registry-aware payload parsing, which is larger than this
  phase and belongs with public clipboard API cleanup.
- Several command primitives in `blockCommands.ts` and `multiSelectionCommands.ts` still construct
  bundled metadata directly. They are now clearly default-preset command primitives; moving them
  wholesale would be a command-helper ownership follow-up rather than a metadata type split.

Verification:

- `npm run typecheck -- --pretty false` passed.

### Phase 4: Generic Core Helper Narrowing

- Genericized metadata-neutral text helpers:
  - `visibleCharIdBeforeOffset(...)` now accepts `CachedState<TimestampedBlockMeta>`;
  - `localInsertTextOps(...)` and `applyCharInsertOps(...)` are generic over
    `Meta extends TimestampedBlockMeta`.
- Moved internal style imports from `blockMeta.ts` to `blockStyle.ts` for:
  - `BlockRichTextEditor.tsx`;
  - `blockCommands.ts`;
  - `blockOptionControls.tsx`;
  - `plugins/slideRenderer.tsx`;
  - clipboard and multi-selection paths from earlier Phase 2 edits.

Issues/workarounds:

- Did not genericize `selectionModel.ts`, `retainedSelection.ts`, or `selectionSet.ts` in this pass.
  Those helpers still compose rich-text virtual parents and table-cell selection behavior, so making
  them honestly generic needs a registry/virtual-parent parameter rather than a mechanical type
  change.
- `applyCharInsertOpsOrApplyMany(...)` remains default-rich-text-specific because its fallback uses
  `richTextVirtualParents(...)`.

Verification:

- `npm run typecheck -- --pretty false` passed.

### Phase 3: Timestamp And Factory Ownership

- Changed `simpleRichBlockTypeSpec(...)` so plugin block type `withTs(...)` hooks use a local
  shallow `{...meta, ts}` update instead of routing through `blockMeta.ts` `sameTypeWithTs(...)`.
- Moved internal default block type helper imports for poll and slide factories to
  `plugins/pollsMeta.ts` and `plugins/slidesMeta.ts`.

Issues/workarounds:

- Kept `sameTypeWithTs(...)` as a compatibility export and for default command paths that do not
  yet receive a registry. Replacing those paths requires either registry-aware command primitives or
  a broader command-helper split.
- Public example imports still come through `umkehr/block-editor`; those remain compatibility
  imports until the public export audit.

Verification:

- `npm run typecheck -- --pretty false` passed.

### Phase 2: Plugin-Owned Metadata Definitions

- Updated plugin block type declarations to use owner metadata modules for validators:
  - headings/list/todo/quote/ingredient;
  - code/callout/image/link-preview;
  - columns/slides/polls/table.
- Moved table virtual parent ownership to `plugins/tableMeta.ts` and made the helper generic to
  avoid a type cycle with `DefaultBlockEditorMeta`.
- Updated feature helper imports:
  - `codePreviewRegistry.ts` uses `plugins/codeMeta.ts`;
  - `pollBlocks.ts`, poll renderer, and poll option panel use `plugins/pollsMeta.ts`;
  - image, link preview, columns, and slides option/command modules use their metadata modules.
- Removed duplicate image and preview metadata validators from `plugins/blockPluginUtils.ts`.
- Moved plugin type-contract imports for code preview, slide transition, and block style to owner
  modules.

Issues/workarounds:

- A broad patch missed local file context, so the migration was applied in smaller chunks.
- One poll option-panel import accidentally tried to import `RichBlockMeta` from `pollsMeta.ts`;
  corrected before typecheck.
- `clipboard.ts` still has a default-preset `isRichBlockMeta(...)` switch. That remains a Phase 5
  target because replacing it cleanly needs registry-backed payload validation.

Verification:

- `npm run typecheck -- --pretty false` passed.
