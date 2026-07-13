# Plan 2: Command Handler Extraction

## Goal

Finish step 2 from `remaining-work.md`: make plugin command declarations executable and reduce
`BlockRichTextEditor.tsx` to a thin command host/router.

The immediate implementation goal is not to move every command in one pass. The first goal is to
expand `BlockEditorCommandContext` enough that bundled plugin handlers can own real behavior without
reaching back into central editor branches. Once that context exists, migrate command families in a
safe order:

1. Inline marks, links, math, and inline date.
2. Code block and inline-code option commands.
3. Image upload and image metadata commands.
4. Link preview insertion and preview metadata commands.
5. Poll voting and poll option commands.
6. Columns, slides, and table structural commands.
7. Annotation commands and annotation body commands.

After this work, toolbar items, slash commands, renderer callbacks, and option panels should all
dispatch through the same registry command path. Feature availability should come from
`registry.commands`, but feature execution should live in the plugin that declares the command.

## Non-Goals

- Replacing central clipboard feature knowledge. That is step 3.
- Moving option-panel body rendering. Step 1 added the option-panel host; step 4 owns the panel UI
  migration. This plan may add option-panel command targets, but it should not move the full panel
  bodies unless it is a small dependency of a command migration.
- Making `RichBlockMeta` generic or moving bundled metadata unions into plugins.
- Renaming `legacyRichText*` internals.
- Rewriting core text-editing algorithms. Helpers in `blockCommands.ts` and
  `multiSelectionCommands.ts` can remain shared command primitives while execution ownership moves
  into plugin modules.
- Making command handlers handle browser events directly. DOM event interpretation can stay in the
  editor shell or renderer services; handlers should receive typed command payloads.

## Current Source Shape

Step 1 has completed renderer cleanup:

- inline rendering dispatches through `registry.inlineRenderers`;
- block option panels have a registry-backed host;
- bundled block renderer fallbacks have been narrowed or removed;
- slide measurement now lives in the slide renderer.

The remaining command state is transitional:

- `BlockEditorCommandContext` in `plugins/types.ts` only exposes:
  - `state`;
  - `selection`;
  - `dispatch(command)`.
- `BlockEditorCommand` is `{id: string; payload?: JsonValue}`, so built-in commands do not have
  typed payloads or payload validation.
- `BlockEditorCommandResult` only contains `state`, `ops`, and optional `selection`, while the
  editor submission path can also carry command metadata such as `commandLabel` and `pollVote`.
- `BlockRichTextEditor.tsx` still centrally handles many command ids in `runToolbarCommand(...)`:
  - history;
  - inline marks;
  - code and math toggles;
  - link editing;
  - date embed insertion;
  - image upload selection capture;
  - annotation creation;
  - dynamic `block-type:*` conversions.
- Slash commands still special-case date embeds and block-type conversion before falling through to
  `registry.commands`.
- `plugins/structuralHelpers.ts` still creates no-op command handlers:
  `ids.map((id) => ({id, handle: () => undefined}))`.
- Render services contain command-like central bridges for previews, table actions, slide metadata,
  poll voting, poll answers, and annotation body operations.
- Option-panel central branches still perform metadata mutations for code, callout, image, poll,
  columns, slide deck, slide, and block styles.
- UI state needed by commands currently lives in the editor component:
  - live DOM selection and focus restoration;
  - pending inline marks and retained inline-mark sessions;
  - link/code/embed popovers;
  - pending image upload selection and async attachment creation;
  - annotation sidebar/body focus state;
  - poll edit/view modes;
  - slide deck/orphan slide UI state;
  - table drag/drop and keyboard helpers.

## Design Direction

Keep the central editor responsible for host concerns:

- reading live DOM selection;
- submitting local CRDT ops into the undo/sync pipeline;
- scheduling focus and selection restoration;
- maintaining React-only UI state;
- opening popovers/dialogs and file pickers;
- calling async host callbacks such as image attachment creation;
- mapping browser events to typed command payloads.

Move feature decisions into plugins:

- whether a command applies;
- how metadata changes;
- which block/text command primitive to call;
- what command label or feature-specific undo metadata to emit;
- which typed follow-up effects the host should apply.

The command context should expose narrow feature-safe services, not the entire editor component. It
should be powerful enough for bundled plugins but still clear enough that third-party commands can
use it without depending on private React state.

## Resolved Decisions

- Command handlers should be pure. They may read command context and return document changes,
  typed host effects, command metadata, or follow-up commands, but they should not imperatively call
  React setters, open popovers, trigger file pickers, or mutate host UI state.
- `BlockEditorCommandSpec` should be generic over typed payloads. Keep an erased registry boundary
  only where needed for lookup, but bundled plugin handlers and command helpers should be strongly
  typed.
- Command result metadata should stay strongly typed. Replace named ad hoc fields such as
  `pollVote` with a typed history metadata union or generic result metadata parameter, not an
  untyped plugin metadata map.
- Command execution should remain synchronous. Async workflows, such as image attachment creation
  or preview fetching, should be represented as a typed host effect followed by a synchronous
  follow-up command once the async result exists.
- `history:undo` and `history:redo` remain editor-host commands. The router can keep these as small
  central exceptions.
- Dynamic `block-type:*` commands should use a generic core block-type command for simple metadata
  changes. Plugins with richer behavior should declare typed commands and may return follow-up
  command sequences for composition.
- Shared text/block algorithms can remain in `blockCommands.ts` and `multiSelectionCommands.ts`
  when they are useful primitives. Move helpers into plugin modules only when doing so clarifies
  ownership or removes central feature knowledge.
- Keep explicit `annotation:body-*` command ids while annotation body selections have different
  scope and focus semantics from the main editor. Share implementation helpers with main-editor
  commands where practical.
- Table mutations should become typed commands. DOM hit-testing, pointer interpretation, and
  transient drag state should remain render/host responsibilities.
- Do not create accidental public APIs for feature command helpers. Keep new helpers plugin-local or
  internal unless a later public export audit intentionally promotes them.

## Phase 0: Baseline And Command Inventory

Build a precise inventory before changing the command API.

Work items:

- List every command id declared by bundled plugins and classify it as:
  - already executable through a plugin handler;
  - declared but no-op;
  - not declared but centrally handled;
  - host-only and intentionally central.
- List every central command switch or bridge:
  - `runToolbarCommand(...)`;
  - `runSlashCommand(...)`;
  - block renderer services in `makeBlockRenderContext(...)`;
  - inline renderer `dispatch(...)` usage;
  - destination renderer `dispatch(...)` usage;
  - option-panel `dispatch(...)` and direct metadata mutation paths.
- Identify the command primitives each migration will reuse from `blockCommands.ts`,
  `multiSelectionCommands.ts`, `annotations.ts`, `pollBlocks.ts`, table helpers, and slide helpers.
- Add or identify regression tests for the first migration families:
  - inline mark toggles for caret and range selections;
  - code/math/date toolbar and slash commands;
  - link auto-apply versus link popover open;
  - command absence when the plugin is removed;
  - toolbar and slash command dispatch hitting the registry path.

Exit criteria:

- There is a written inventory in the implementation log or PR notes.
- Every command family has a target plugin owner and a known host-effect dependency list.
- The first command migration can be tested without relying only on visual examples.

## Phase 1: Command API And Result Shape

Strengthen the public command contract before moving handlers.

Work items:

- Expand `BlockEditorCommandResult` so plugin handlers can return all data the central submit path
  already understands:
  - `state`;
  - `ops`;
  - optional `selection`;
  - optional strongly typed history metadata, including command labels and feature-specific undo
    records;
  - optional typed host effects;
  - optional typed follow-up commands;
  - optional submit options such as `constrainFullscreenSlideSelection`.
- Add a typed command/effect/result model:
  - `BlockEditorCommand<Id, Payload>`;
  - `BlockEditorCommandSpec<Meta, Command, Effects, HistoryMetadata>`;
  - `BlockEditorCommandResult<Meta, Effects, HistoryMetadata>`;
  - a type-erased registry adapter used only for heterogeneous map storage and runtime lookup.
- Model host/UI work as serializable or at least plain typed effects, for example:
  - `{type: 'open-link-popover', ranges, href, position}`;
  - `{type: 'restore-selection', selection}`;
  - `{type: 'request-image-upload', selection}`;
  - `{type: 'open-annotation-sidebar'}`;
  - `{type: 'focus-annotation-body', blockId, selection}`.
- Keep handlers synchronous. Async work such as image file creation and preview fetching should
  start from host effects and finish by dispatching a synchronous typed command with the result.
- Replace untyped built-in payload use with typed command helpers:
  - keep command ids for registry lookup;
  - define local discriminated command/payload/result types for bundled command families;
  - use payload guard helpers only at erased boundaries, tests, or external dispatch inputs.
- Replace `commandLabel` and `pollVote` with a strongly typed history result, for example:
  - `{history: {label: 'Vote in poll', metadata: {type: 'poll-vote', ...}}}`;
  - no metadata for commands that do not need feature-specific undo data.
- Define no-op behavior consistently:
  - returning `undefined` means the command did not apply;
  - returning `{state, ops: [], selection}` means the command was handled but made no document
    change, often because it returned host effects only.
- Add registry tests that prove duplicate command ids still fail and migrated command handlers are
  real functions, not declaration placeholders.

Exit criteria:

- Plugin command results can flow through the same submission code as central `MultiCommandResult`.
- Typed built-in command payloads and typed host effects exist for the first migrated command
  family.
- Poll vote data has a typed result metadata path even if poll commands migrate in a later phase.
- Existing no-op command declarations are either removed for migrated commands or explicitly marked
  as temporary for later phases.

## Phase 2: Command Context Services

Expand `BlockEditorCommandContext` in service groups. Start with the groups needed by inline, link,
math, date, and code commands, then add feature-specific groups as later migrations require them.

Core services:

- `clock`:
  - `actor`;
  - `nextTs()`.
- `registry`:
  - access to registered block types, marks, inline embeds, command specs, code preview renderers,
    and CRDT config.
- `selection`:
  - current retained selection;
  - live DOM selection when the command is user-initiated from toolbar/slash/editor UI;
  - resolved selection helpers using registered selection plugins;
  - primary selection helpers;
  - replace primary selection;
  - retain/resolve conversions;
  - pure helpers for building restore-selection effects.
- `blocks`:
  - focused block lookup;
  - block text/plain text helpers;
  - visible/editable block ids;
  - block type metadata construction through registry-backed specs.
- `transactions`:
  - normalize a `CommandResult` to a retained-selection result;
  - run a command over all retained selections;
  - append ops while updating working state;
  - preserve command labels and feature undo metadata.
- `crdt`:
  - virtual parent config from the registry;
  - annotation/table virtual-parent helpers where the command primitive needs them.
- `host`:
  - read-only UI snapshots needed for command decisions, such as whether the command came from a
    slash menu or annotation body selection;
  - stable position snapshots supplied by the host when a command needs to open a popover;
  - pure helpers for constructing typed host effects, not setters or imperative callbacks.
- `user`:
  - current user id;
  - presence access only if a command genuinely needs it.

Feature services to add only when needed:

- `inlineMarks`:
  - read pending inline marks and retained inline-mark sessions;
  - build effects to update or clear pending inline marks;
  - close retained inline mark sessions;
  - build effects to store updated retained inline-mark sessions.
- `attachments`:
  - get attachment by id;
  - build upload-request effects;
  - accept created attachment ids only through follow-up typed commands.
- `previews`:
  - build preview-fetch effects when needed;
  - accept fetched metadata only through follow-up typed commands.
- `polls`:
  - get per-block edit/view mode;
  - build effects for poll UI mode changes;
  - build typed poll history metadata.
- `slides`:
  - get deck UI state;
  - get orphan slide mode;
  - build effects for deck/orphan mode changes;
  - build submit options for fullscreen selection constraints.
- `tables`:
  - table selection conversion helpers;
  - row/cell lookup helpers;
  - typed drag/drop targets;
  - keyboard-navigation movement helpers.
- `annotations`:
  - read rendered annotation state needed by command decisions;
  - build sidebar/body focus effects;
  - expose pure helpers for annotation virtual-parent body mutations.

Work items:

- Build the command context in a small factory instead of inlining it at every dispatch call.
- Do not expose raw React setters or imperative host callbacks. Convert host interaction into typed
  effects returned by the command result.
- Reuse service names between command context and render context where that makes ownership clearer,
  but avoid passing render-only services into command handlers.
- Keep the context generic over `Meta` where possible. Bundled-only services can be typed around
  `RichBlockMeta` until the metadata model is narrowed in a later step.

Exit criteria:

- A registry command handler can perform an inline mark toggle without calling a central
  `runInlineMarkToggle(...)` branch.
- A handler can request UI work, such as opening the link popover, by returning a typed effect
  without importing component state setters.
- The command context is documented enough in `plugins/types.ts` that new plugin handlers can be
  implemented without reading all of `BlockRichTextEditor.tsx`.

## Phase 3: Unified Command Router

Create one command execution path and route all command sources through it.

Work items:

- Add a central `runRegistryCommand(command, options)` or equivalent helper in
  `BlockRichTextEditor.tsx`.
- The router should:
  - check command availability in `registry.commands`;
  - build the command context once;
  - call the handler;
  - normalize missing selection to the current retained selection;
  - process typed follow-up commands synchronously through the same registry path;
  - apply typed host effects after command normalization;
  - preserve typed history metadata and submit options;
  - avoid exposing recursive imperative `context.dispatch(...)` to handlers.
- Route toolbar item clicks through the router.
- Route slash commands through the router after slash-trigger deletion. Special handling should be
  limited to deleting the trigger and preserving the slash-menu selection.
- Route renderer and destination `dispatch(...)` calls through the same router.
- Keep `history:undo` and `history:redo` as host-only central exceptions.
- Keep host-only file-picker activation central. The plugin command should return a
  `request-image-upload` effect with the retained selection snapshot the host must use for the
  eventual follow-up command.

Exit criteria:

- For migrated commands, `runToolbarCommand(...)` no longer contains feature-specific switch
  branches.
- Slash commands and toolbar commands invoke the same plugin handler for the same command id.
- Returned follow-up commands are routed through the same availability checks as direct commands.
- Returned host effects are applied by the editor shell, not by plugin handlers.
- Removing a feature plugin removes both the command declaration and the execution path.

## Phase 4: Inline, Link, Math, Date, And Inline-Code Commands

This is the first real migration and should prove the command context shape.

Target plugin ownership:

- `basicMarksPlugin`:
  - `mark:bold`;
  - `mark:italic`;
  - `mark:strikethrough`;
  - `mark:underline`.
- `codePlugin`:
  - `mark:code`;
  - inline code language apply/clear/remove commands used by the code popover.
- `mathPlugin`:
  - `mark:math`;
  - `mark:display-math`.
- `linksPlugin`:
  - `link:edit`;
  - link apply/remove commands used by the link popover and paste-as-link behavior.
- `inlineDatePlugin`:
  - `inline-embed:date`;
  - inline date edit/apply command for the embed popover if that remains command-routed.

Work items:

- Move inline mark toggle handlers into the owning plugin modules.
- Move caret pending-mark behavior behind an `inlineMarks` command service so basic marks and code
  share the same behavior.
- Move range-based code/math mark toggles into `codePlugin` and `mathPlugin`.
- Move link selection analysis into `linksPlugin` or a link command helper owned by that plugin.
- Add commands for popover apply/remove paths so popover components do not call central
  `applyLinkToRanges(...)`, `removeLinkFromRanges(...)`, `applyCodeLanguageToRanges(...)`,
  `clearCodeLanguageFromRanges(...)`, or `removeCodeFromRanges(...)` directly.
- Move date embed insertion into `inlineDatePlugin`.
- Update paste-as-link logic only as far as needed to dispatch the link command; full clipboard
  ownership remains later.

Exit criteria:

- The toolbar switch has no feature branches for migrated inline commands.
- Slash date insertion dispatches `inline-embed:date` through the registry handler.
- Link/code popover apply and remove paths dispatch plugin commands.
- Tests cover:
  - caret pending mark toggles;
  - range mark toggles;
  - link auto-apply for link-like selected text;
  - link popover open for non-URL selected text;
  - date insertion from toolbar and slash menu;
  - command absence when the owning plugin is omitted.

## Phase 5: Code Block, Image, And Link Preview Commands

Move media and preview mutations behind plugins after the inline command context has settled.

Target plugin ownership:

- `codePlugin`:
  - code block language update;
  - code preview enable/disable;
  - code preview metadata choices derived from `registry.codePreviewRenderers`.
- `imagesPlugin`:
  - image upload request;
  - image block insertion once the host has created an attachment;
  - image size update.
- `linkPreviewPlugin`:
  - preview block insertion;
  - preview URL update;
  - preview fetched metadata update.

Work items:

- Add typed payloads for code-block option commands.
- Move central code option metadata updates to `codePlugin` handlers.
- Make image upload a two-step command flow:
  - `image:upload` requests the host picker or captures the current selection snapshot;
  - `image:insert-uploaded` receives an attachment id from the host's async upload result and
    inserts the block synchronously.
- Move image size mutation to `imagesPlugin`.
- Move preview block insertion out of `runBlockTypeCommandEverywhere(...)`.
- Change preview renderer services to dispatch `preview:set-url` and `preview:set-metadata`
  instead of calling central `setPreviewBlockData(...)` directly.

Exit criteria:

- Code, image, and preview option paths are command-routed even if their option-panel UI is still
  central.
- Preview renderer callbacks no longer contain feature-specific central mutation logic.
- Tests cover code language/preview settings, image upload insertion, image size setting, preview
  URL setting, and preview metadata update.

## Phase 6: Poll Commands

Move poll execution out of render services and option-panel branches.

Target plugin ownership:

- `poll:vote`;
- `poll:clear-vote`;
- `poll:answer-long` if introduced separately from `poll:vote`;
- `poll:set-choice-mode`;
- `poll:set-display-mode`;
- `poll:set-allow-change`;
- `poll:set-rating-maximum`;
- `poll:set-rating-presentation`.

Work items:

- Add typed poll command payloads and guards in the poll plugin.
- Move vote and long-answer logic from `context.polls.vote(...)` and
  `context.polls.answerLong(...)` into `pollsPlugin`.
- Keep per-block edit/view mode as host UI state changed through typed host effects.
- Preserve poll-vote undo data through typed history metadata so undo/history behavior does not
  regress.
- Move poll option mutations from central `BlockOptions` callbacks to plugin command handlers.

Exit criteria:

- Poll renderer dispatches commands for votes and long answers.
- Poll option controls dispatch commands for metadata changes.
- Poll command behavior remains disabled when `pollsPlugin` is omitted.
- Existing poll example tests pass, including vote/result display and option editing.

## Phase 7: Structural Commands For Columns, Slides, And Tables

Move structural block commands after simpler metadata and inline commands are stable.

Target plugin ownership:

- `columnsPlugin`:
  - convert block to columns/card columns;
  - set display mode;
  - move/drop commands if they remain command-routed.
- `slidesPlugin`:
  - create deck;
  - add slide;
  - set deck size/footer;
  - set title visibility;
  - set transition;
  - set presentation mode or host UI mode where appropriate.
- `tablePlugin`:
  - create table;
  - create missing cell;
  - add row/column;
  - move row/cell/rectangle;
  - delete/clear selection;
  - split/delete row headers;
  - keyboard-navigation commands;
  - drag/drop commands.

Work items:

- Replace `structuralCommands(...)` no-op declarations with real handlers or feature-specific
  helper factories.
- Model dynamic `block-type:*` commands with a generic core command for simple metadata changes.
- For structural block types, let the owning plugin declare typed commands and have toolbar/slash
  declarations target those commands directly or return a follow-up command sequence from the
  generic block-type handler.
- Move `runBlockTypeCommandEverywhere(...)` behavior into command handlers:
  - simple type changes through registry metadata factories;
  - table, columns, slide deck, slide, and preview conversions through owning plugin handlers.
- Convert table render services that currently mutate state into typed command dispatches.
- Keep DOM hit-testing and keyboard event prevention in the host/render layer; dispatch typed table
  command payloads after interpreting the event.
- Move slide metadata mutations from render services and option callbacks into `slidesPlugin`.
- Preserve fullscreen slide selection constraints through command submit options or returned slide
  host effects.

Exit criteria:

- `structuralCommands(...)` is gone or only used for commands that are intentionally pending.
- Dynamic block-type conversion no longer requires central feature-specific branches.
- Table renderer/services dispatch typed commands for mutations.
- Slide renderer/services dispatch typed commands for metadata changes.
- Existing table keyboard/selection and slide presentation tests pass.

## Phase 8: Annotation Commands And Annotation Body Commands

Annotations depend on selection, virtual parents, sidebar/body focus, popovers, and annotation body
editing, so leave them until the command context and structural command patterns are proven.

Target plugin ownership:

- `annotation:sidebar`;
- `annotation:footnote`;
- `annotation:popover`;
- `annotation:resolve`;
- annotation body replace/split/delete/remove commands;
- annotation body mark/link/code commands.

Work items:

- Add typed payloads for annotation create, resolve, and body commands.
- Move annotation creation from `runToolbarAnnotationCommand(...)` into `annotationsPlugin`.
- Preserve sidebar creation side effects through typed annotation host effects:
  - open sidebar;
  - request body focus;
  - track last edited body block.
- Move annotation resolve from render services into a plugin command.
- Move body editing helpers behind annotation commands while keeping shared text primitives in core
  helper modules.
- Keep explicit `annotation:body-*` ids for body-scoped commands, while sharing implementation
  helpers with main-editor commands where the behavior is identical.

Exit criteria:

- Toolbar annotation commands are plugin handlers.
- Sidebar/footer/floating annotation renderers dispatch commands for resolve/body operations.
- Annotation body editing no longer uses central command branches except for host-level DOM event
  plumbing.
- Existing annotation tests pass.

## Phase 9: Cleanup And Public Boundary

After command families have moved, remove transitional APIs and stale central branches.

Work items:

- Delete no-op command declarations from `structuralHelpers.ts`.
- Remove feature-specific command branches from `BlockRichTextEditor.tsx`.
- Remove render service methods that only existed to call central command paths.
- Narrow command context services that became too broad during migration.
- Add documentation comments to stable public command services and mark unstable/internal services
  clearly.
- Audit `plugins/index.ts` exports for command helper modules introduced during migration.
- Update default preset tests to assert important command ids have handlers and that command
  availability follows plugin inclusion.

Exit criteria:

- Central dispatch is a router, not a feature implementation layer.
- Bundled plugin modules own the implementation for their declared commands.
- Feature removal through registry omission disables both UI availability and command execution.
- Typecheck and targeted example tests pass.

## Implementation Guidance

- Prefer pure command handlers plus typed effects even when an imperative host callback would be
  faster to wire. This keeps handlers testable and prevents plugin modules from depending on React
  component state.
- Prefer strong types at the command boundary. Use erased adapters only for registry storage,
  external inputs, or test helpers that intentionally exercise invalid payloads.
- Keep shared algorithmic helpers central by default. Move code into plugin modules when the helper
  encodes feature policy, not merely because a plugin now calls it.
- Treat table mutations as commands and table DOM interpretation as render/host plumbing.
- Keep annotation body command ids explicit until the body selection model can be proven equivalent
  to the main editor selection model.
- Keep new command helper exports internal unless an export is clearly stable and intentionally
  public. The public export audit remains a later milestone.

## Verification Targets

Run targeted verification as each family moves:

- registry command conflict/ordering tests;
- default preset smoke tests;
- inline mark and inline renderer tests;
- toolbar and slash command tests in `examples/block-rich-text`;
- link and code popover tests;
- code preview tests;
- image upload and image option tests;
- preview block URL/metadata tests;
- poll voting and option tests;
- table selection, keyboard, and drag/drop tests;
- slide presentation and slide option tests;
- annotation tests;
- `npm run typecheck -- --pretty false`.
