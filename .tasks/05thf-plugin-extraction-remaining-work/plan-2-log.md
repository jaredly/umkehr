# Plan 2 Implementation Log

## 2026-07-08

### Phase 0: Baseline And Command Inventory

- Started implementation from `plan-2.md`.
- Audited the central command surfaces in `BlockRichTextEditor.tsx`, `plugins/types.ts`,
  `plugins/structuralHelpers.ts`, and the current renderer/option-panel bridge points.
- Confirmed the main pre-migration gaps:
  - command context only carried `state`, `selection`, and imperative `dispatch`;
  - command specs were untyped and result metadata was too narrow;
  - toolbar/slash/render/option callbacks still had central command logic for most features.

Issues/workarounds:

- None.

### Phase 1: Typed Command API And Result Shape

- Added typed command/result primitives in `src/block-editor/plugins/types.ts`:
  - `BlockEditorCommand<Id, Payload>`;
  - `BlockEditorAnyCommand`;
  - generic `BlockEditorCommandSpec`;
  - generic `BlockEditorCommandResult`.
- Added typed host effects for selection restoration, inline mark state, popovers, image upload
  requests, poll UI mode, and annotation focus/sidebar behavior.
- Added typed poll-vote history metadata as the first feature-specific history metadata case.
- Removed imperative `dispatch(command)` from `BlockEditorCommandContext`.

Issues/workarounds:

- Kept the registry command map erased through default generics so plugin handlers can migrate
  incrementally.
- Host effect payloads are plain typed in-process objects, not strictly JSON-constrained.

Verification:

- `npm run typecheck -- --pretty false` passed.

### Phase 2: Command Context Services

- Expanded `BlockEditorCommandContext` with:
  - `clock`;
  - `registry`;
  - `selectionServices`;
  - `inlineMarks`;
  - `host`;
  - `user`.
- Added `makePluginCommandContext(...)` in `BlockRichTextEditor.tsx`.
- Added `staticPluginCommandContext(...)` for transitional renderer-local command dispatch.
- Updated registry test helpers to build the expanded context shape.

Issues/workarounds:

- The static renderer context uses the retained selection as its live selection and should remain
  transitional. Mutating renderer commands should route through the component command router.

Verification:

- `npm run typecheck -- --pretty false` passed.

### Phase 3: Unified Command Router

- Added host-side command effect application in `BlockRichTextEditor.tsx`.
- Added `runPluginCommandInTransaction(...)` to execute registry commands, collect ops/effects,
  carry working state across follow-up commands, and translate typed poll-vote history metadata
  back to the existing `MultiCommandResult.pollVote` field.
- Added `runRegistryCommand(...)` for toolbar/host command dispatch.
- Routed the toolbar fallback path and slash-command registry fallback path through the shared
  runner.
- Updated `submitCommand(...)` to honor submit options returned by plugin command results.

Issues/workarounds:

- Existing special-case toolbar/slash branches remain for unmigrated command families.
- A poll-mode host effect type narrowing issue was fixed by narrowing the string to
  `PollEditorMode` before setting React state.

Verification:

- `npm run typecheck -- --pretty false` passed.

### Phase 4: Inline, Link, Math, Date, And Inline-Code Commands

- Added `src/block-editor/plugins/inlineCommandHandlers.ts`.
- Added real plugin handlers for:
  - basic boolean marks;
  - inline code mark toggle and code popover mutations;
  - math and display math marks;
  - inline date insert/update;
  - link edit/apply/remove.
- Routed migrated toolbar commands, slash date insertion, link popover actions, and code popover
  actions through registry commands.
- Removed central duplicate link/code range mutation helpers that became unused.

Issues/workarounds:

- Strong typed payloads exposed that the erased registry boundary could not stay constrained to
  JSON payloads. Fixed by adding `BlockEditorAnyCommand`.
- Some inline renderer services still call central helpers and remain transitional.
- Link edit uses a plugin-returned `open-link-popover` effect, while DOM geometry remains
  host-owned.
- A later full example run caught that `inline-embed:date` initially only inserted at the primary
  cursor. Fixed by routing the date insert handler through the retained-selection command helper.

Verification:

- `npm run typecheck -- --pretty false` passed.
- `npm exec vitest -- run src/block-editor/plugins/registry.test.ts src/block-editor/plugins/basicMarks.test.ts src/block-editor/plugins/code.test.ts src/block-editor/plugins/inlinePlugins.test.ts src/block-editor/plugins/annotations.test.ts`
  passed.
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx -t "runs a slash date embed command|inserts and edits a date inline embed from the toolbar|uses Cmd\\+B as a pending bold style|toggles pending bold off|applies inline code to ranges|edits inline code language|turns a link-like selection into a link|shows link hover actions"`
  passed.
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx -t "inserts date embeds from slash commands across multiple cursors"`
  passed after the retained-selection fix.

### Phase 5: Code Block, Image, And Link Preview Commands

- Added `RenderBlockContext.runCommand(...)`.
- Added plugin handlers for:
  - `code:set-language`;
  - `code:set-preview`;
  - `image:upload`;
  - `image:insert-uploaded`;
  - `image:set-size`;
  - `preview:set-url`;
  - `preview:set-metadata`.
- Routed code option callbacks, image upload/insert/size callbacks, and preview renderer metadata
  callbacks through plugin commands.

Issues/workarounds:

- Code option commands initially missed a `codeMetaWithPreviewForRegistry` import; typecheck caught
  it.
- Image upload remains a host-owned async workflow. The plugin owns the synchronous upload request
  effect and follow-up insertion command.
- Link preview insertion through `block-type:preview` remains part of structural block-type command
  extraction.

Verification:

- `npm run typecheck -- --pretty false` passed.
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx -t "shows the preview checkbox only for previewable code languages|keeps focus in the code language field while typing|changes image size|converts a block to preview from the toolbar and rejects invalid URLs|commits preview URLs|stores fetched preview metadata"`
  passed.
- `npm exec vitest -- run src/block-editor/plugins/registry.test.ts src/block-editor/plugins/simpleBlockPlugins.test.ts src/block-editor/plugins/code.test.ts src/block-editor/defaultBlockEditorPlugins.test.ts`
  passed.

### Phase 6: Poll Commands

- Added plugin-owned poll command handlers in `src/block-editor/plugins/polls.ts`:
  - `poll:vote`;
  - `poll:answer-long`;
  - `poll:clear-vote`;
  - `poll:set-choice-mode`;
  - `poll:set-display-mode`;
  - `poll:set-allow-change`;
  - `poll:set-rating-maximum`;
  - `poll:set-rating-presentation`.
- Moved shared poll vote helpers into `pollBlocks.ts`.
- Routed poll renderer vote/long-answer callbacks through `RenderBlockContext.runCommand(...)`.
- Routed poll option-panel callbacks through registry commands instead of central metadata mutation
  branches.

Issues/workarounds:

- `poll:set-mode` remains local host UI state for now. It does not mutate document state, and the
  renderer mode service is still host-owned.
- Poll handlers keep the existing registry option-panel gate so commands are no-ops when poll
  support is absent.
- `poll:clear-vote` was previously only a placeholder and is not currently used by UI. It now
  behaves conservatively: no active vote or `allowChange: false` means no change.

Verification:

- `npm run typecheck -- --pretty false` passed.
- `npm exec vitest -- run src/block-editor/plugins/structuralPlugins.test.ts src/block-editor/defaultBlockEditorPlugins.test.ts src/block-editor/plugins/registry.test.ts`
  passed.
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx -t "configures answer polls|toggles answer polls|configures matrix polls|toggles matrix polls|configures rating polls|shows rating poll stats|configures long-answer poll"`
  passed.

### Phase 7A: Columns And Slides Structural Commands

- Added `src/block-editor/plugins/structuralCommandHandlers.ts` for plugin-owned structural
  commands that need to run over retained selections.
- Added real column command handlers:
  - `block-type:columns`;
  - `block-type:card-columns`;
  - `columns:convert`;
  - `columns:set-display`.
- Added real slide command handlers:
  - `block-type:slide-deck`;
  - `slides:create-deck`;
  - `block-type:slide`;
  - `slides:add-slide`;
  - `slides:set-deck-size`;
  - `slides:set-deck-footer`;
  - `slides:set-title-visibility`;
  - `slides:set-transition`.
- Added a narrow `set-slide-deck-current-slide` host effect so `slides:add-slide` can keep the deck
  UI focused on the newly created slide without mutating React state from the plugin.
- Routed toolbar/slash block-type dispatch through registry commands when a `block-type:*` command
  handler exists.
- Routed column and slide option callbacks, plus slide renderer add/title/transition services,
  through registry commands.
- Removed stale central columns/slides branches from the generic block-type fallback and from the
  toolbar `onBlockType` fallback.

Issues/workarounds:

- Slide presentation/overview mode remains host UI state. Only document mutations and the current
  slide update caused by adding a slide moved in this slice.
- Table and preview block-type conversions still use central fallback logic pending later phases.

Verification:

- `npm run typecheck -- --pretty false` passed.
- `npm exec vitest -- run src/block-editor/plugins/structuralPlugins.test.ts src/block-editor/defaultBlockEditorPlugins.test.ts src/block-editor/plugins/legacyRichTextUi.test.ts src/block-editor/plugins/slideRenderer.test.ts`
  passed.
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx -t "converts a block to columns|converts a block to card columns|runs a slash columns command|drags rendered slides from the slide rim|renders slide content in a metadata-sized logical layer|shows slide options as an unscaled overview overlay only|clamps slide deck option edits|advances presentation slides"`
  passed.

### Phase 7B: Table Create, Add, Move, And Delete Commands

- Added real table command handlers in `tablePlugin`:
  - `block-type:table`;
  - `table:create`;
  - `table:create-missing-cell`;
  - `table:add-row`;
  - `table:add-column`;
  - `table:move-cell`;
  - `table:move-cell-rectangle`;
  - `table:drag-drop`;
  - `table:delete-selection`;
  - `table:keyboard-navigation` for Tab cell movement.
- Routed table renderer add-row/add-column/missing-cell controls through registry commands.
- Routed table cell drag/drop mutations through typed command payloads while keeping DOM hit-testing
  in the renderer/host layer.
- Routed table-cell selection delete/clear through `table:delete-selection`.
- Added a general `focus-selection-target` host effect for plugin commands that need block/table
  focus after document mutation.
- Routed Tab movement between table cells through `table:keyboard-navigation`.
- Removed stale central table block-type conversion and table add/move/delete imports that became
  unused.

Issues/workarounds:

- Table arrow-key navigation still returns an immediate boolean to the DOM event handler and remains
  central for now.
- Row-header split/delete and table-cell Enter advancement still have fallback text-edit behavior,
  so they remain central until the command router can express "not applied, continue fallback"
  cleanly at those call sites.
- Table drag/drop payload construction remains renderer-owned because it depends on DOM hit-testing
  and transient pointer state.

Verification:

- `npm run typecheck -- --pretty false` passed.
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx -t "table"` passed.
- `npm exec vitest -- run src/block-editor/plugins/structuralPlugins.test.ts src/block-editor/defaultBlockEditorPlugins.test.ts`
  passed.

### Final Verification For Current Pass

- `npm run typecheck -- --pretty false` passed.
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx` passed:
  251 passed, 1 skipped.
- `npm exec vitest -- run src/block-editor/plugins/registry.test.ts src/block-editor/plugins/basicMarks.test.ts src/block-editor/plugins/code.test.ts src/block-editor/plugins/inlinePlugins.test.ts src/block-editor/plugins/annotations.test.ts src/block-editor/plugins/structuralPlugins.test.ts src/block-editor/defaultBlockEditorPlugins.test.ts src/block-editor/plugins/slideRenderer.test.ts`
  passed.
