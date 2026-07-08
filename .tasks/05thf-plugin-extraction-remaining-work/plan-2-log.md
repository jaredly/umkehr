# Plan 2 Implementation Log

## 2026-07-08

### Phase 0: Baseline And Command Inventory

- Started implementation from `plan-2.md`.
- Baseline source audit:
  - `BlockEditorCommandContext` in `src/block-editor/plugins/types.ts` is still minimal:
    `state`, `selection`, and imperative `dispatch(command)`.
  - `BlockEditorCommand` is still untyped at the public registry boundary:
    `{id: string; payload?: JsonValue}`.
  - `BlockEditorCommandResult` only carries document state/ops/selection; central editor submission
    still has richer metadata in `MultiCommandResult`, including `commandLabel` and `pollVote`.
  - `BlockRichTextEditor.tsx` still owns the feature command switch for inline marks, code/math,
    links, dates, image upload selection capture, annotations, and dynamic `block-type:*`
    conversions.
  - `runSlashCommand(...)` still special-cases date embed insertion and block type conversion before
    falling through to `registry.commands`.
  - `plugins/structuralHelpers.ts` still manufactures placeholder no-op handlers for structural
    commands.
  - Renderer services still bridge several command-like mutations centrally, especially preview
    metadata, table actions, slide metadata, poll voting/answers, and annotation body operations.
  - Option-panel bodies still perform feature metadata mutations centrally, even though the host now
    dispatches panel rendering through `registry.optionPanels`.
- Initial command-family ownership inventory:
  - basic marks: `basicMarksPlugin` owns toolbar declarations but has no command handlers yet.
  - links: `linksPlugin` owns link mark metadata/rendering but no `link:edit` handler yet.
  - code: `codePlugin` owns rendering and toolbar declarations but no mark/block option handlers yet.
  - math: `mathPlugin` owns rendering and toolbar declarations but no command handlers yet.
  - inline date: `inlineDatePlugin` owns renderer/toolbar/slash declarations but no handler yet.
  - images, link previews, polls, columns, slides, tables, todos, callouts, and annotations declare
    command ids that are still no-op placeholders or centrally bridged.
  - `history:undo` and `history:redo` remain host-only by decision.
- Verification targets for the first implementation pass:
  - `npm run typecheck -- --pretty false`
  - `npm exec vitest -- run src/block-editor/plugins/registry.test.ts`
  - `npm exec vitest -- run src/block-editor/plugins/basicMarks.test.ts`
  - `npm exec vitest -- run src/block-editor/plugins/code.test.ts`
  - targeted `examples/block-rich-text/src/App.test.tsx` cases after migrating visible commands.

Issues/workarounds:

- None yet.

### Phase 1: Typed Command API And Result Shape

- Added typed command primitives in `src/block-editor/plugins/types.ts`:
  - `BlockEditorCommand<Id, Payload>`;
  - generic `BlockEditorCommandSpec<Meta, Command, Effect, HistoryMetadata>`;
  - generic `BlockEditorCommandResult<Meta, Effect, HistoryMetadata, FollowUpCommand>`.
- Added typed host-effect and history metadata shapes:
  - host effects for selection restoration, pending inline mark state, link/code/embed popovers,
    image upload requests, poll UI mode, and annotation focus/sidebar effects;
  - typed poll-vote history metadata as the first built-in feature metadata case.
- Removed imperative `dispatch(command)` from `BlockEditorCommandContext`.
- Updated existing erased command handler call sites and registry tests to pass the pure command
  context shape.

Issues/workarounds:

- Kept the registry map type erased through the default `BlockEditorCommandSpec<Meta>` generic so
  existing plugin declarations can migrate incrementally.
- Host effect payloads are deliberately plain typed objects. They are not all JSON-constrained
  because they can carry editor selection/range structures used only inside the host process.

Verification:

- `npm run typecheck -- --pretty false` passed.

### Phase 3: Unified Command Router

- Added host-side command effect application in `BlockRichTextEditor.tsx`.
- Added `runPluginCommandInTransaction(...)` to:
  - execute typed plugin handlers through the registry;
  - carry working state/selection across follow-up commands;
  - collect ops, effects, typed history metadata, and submit options;
  - convert typed poll-vote history metadata back to the existing `MultiCommandResult.pollVote`
    field while the example undo stack still uses that shape.
- Added `runRegistryCommand(...)` for direct toolbar/host command dispatch.
- Updated the toolbar fallback path to use `runRegistryCommand(...)`.
- Updated the slash-command registry fallback path to use the transaction runner after slash trigger
  deletion, while preserving deletion ops.
- Updated `submitCommand(...)` to honor submit options returned by plugin command results.

Issues/workarounds:

- The old special-case toolbar and slash branches remain for the unmigrated command families. The
  shared router is now available, but those branches will only disappear as plugin handlers move in
  subsequent phases.
- One type narrowing issue appeared for the generic poll-mode host effect. Fixed by narrowing the
  string to `PollEditorMode` before updating React state.

Verification:

- `npm run typecheck -- --pretty false` passed.

### Phase 2: Command Context Services

- Expanded `BlockEditorCommandContext` with pure/read-only service groups:
  - `clock` for actor and timestamp creation;
  - `registry`;
  - `selectionServices` for live selection snapshots, registry-aware resolve/primary helpers,
    primary replacement, and restore-selection effect construction;
  - `inlineMarks` for pending and retained inline mark state snapshots;
  - `host` for annotation selection and popover position snapshots.
- Added typed command host effects for pending inline marks, retained inline marks, popovers, image
  upload requests, poll UI state, and annotation focus/sidebar state.
- Added a component-local `makePluginCommandContext(...)` factory in `BlockRichTextEditor.tsx`.
- Added a transitional `staticPluginCommandContext(...)` for renderer-local command dispatches that
  still run outside the component router.
- Updated registry tests to build the expanded context shape.

Issues/workarounds:

- The static renderer context uses the current retained selection as the live selection and creates
  a host timestamp only as a fallback. Mutating renderer commands should be moved to the component
  router in later phases rather than relying on this transitional context.

Verification:

- `npm run typecheck -- --pretty false` passed.
