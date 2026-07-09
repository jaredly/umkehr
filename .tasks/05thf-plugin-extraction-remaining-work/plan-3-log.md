# Plan 3 Implementation Log

## 2026-07-08

### Phase 0: Baseline And Inventory

- Started clipboard ownership extraction from `plan-3.md`.
- Confirmed current central ownership:
  - `clipboard.ts` owns rich payload parsing, inline/block filtering, HTML/plain-text rendering,
    annotation graph copy, image attachment filtering, and table TSV serialization.
  - `multiSelectionCommands.ts` owns rich paste insertion, mark application, annotation id remapping,
    annotation body import, and table-cell paste modes.
  - `BlockRichTextEditor.tsx` and `plugins/annotationRenderer.tsx` derive clipboard feature
    availability from renderers/commands rather than clipboard hooks.
- Target plugin owners for this pass:
  - `basicMarksPlugin`: boolean mark copy/paste/HTML.
  - `linksPlugin`: link mark copy/paste/HTML and block-link paste gating.
  - `mathPlugin`: math mark copy/paste/HTML.
  - `inlineDatePlugin`: date inline embed copy/paste/plain text/HTML.
  - `annotationsPlugin`: annotation mark copy/HTML and existing central annotation graph paste while
    the graph hook is introduced.
  - block plugins: block metadata preservation and block-specific HTML choices.
  - `imagesPlugin`: image block support and serialized attachment resource ownership.
  - `tablePlugin`: table-cell selection copy and TSV gating.

Issues/workarounds:

- None yet.

Verification:

- `npm run typecheck -- --pretty false` passed after Phase 1-6 integration fixes.

### Phase 1: Clipboard Hook Contract And Core Orchestrator

- Expanded `BlockEditorClipboardHooks` in `src/block-editor/plugins/types.ts` into scoped hook
  families:
  - mark hooks;
  - inline embed hooks;
  - block hooks;
  - resource hooks;
  - selection hooks.
- Added a registry-backed `BlockEditorClipboardPlan` in `clipboard.ts`.
- Kept legacy feature-set helpers as compatibility adapters, but changed them to build clipboard
  plans internally.
- Changed selection serialization to use `registry.clipboard` when available instead of deriving
  support from renderers or the `table:clipboard` command id.

Issues/workarounds:

- The hook-facing types currently import clipboard payload types from `clipboard.ts` via type-only
  imports. This avoids runtime cycles, but a later cleanup can still split payload types into a
  dedicated `clipboardTypes.ts` module.

### Phase 2: Mark And Inline Embed Hooks

- Added real clipboard mark/inline embed hooks for:
  - boolean marks in `basicMarksPlugin`;
  - link marks in `linksPlugin`;
  - math marks in `mathPlugin`;
  - date inline embeds in `inlineDatePlugin`;
  - annotation marks in `annotationsPlugin`.
- Updated rich paste mark application in `multiSelectionCommands.ts` to use mark hooks for
  non-annotation marks.
- Left annotation id remapping/body import as a central special case until the annotation graph hook
  is fully extracted.

Issues/workarounds:

- Initial test run exposed a runtime initialization bug in `basicMarks.ts`: a hook array called a
  `const` helper before initialization. Converted it to a hoisted function.

### Phase 3: Block Metadata, Plain Text, And HTML Hooks

- Added block clipboard hooks for headings, lists, quote, todos, callouts, code, ingredients,
  images, link previews, polls, columns, slides, and table.
- Moved block-specific HTML choices behind block hooks:
  - headings choose `h1`/`h2`/`h3`;
  - quotes use `blockquote`;
  - code uses `pre`;
  - lists use `li`;
  - link previews render their preview URL/title HTML;
  - ingredients own ingredient highlighting wrappers.
- Kept block style serialization in core.

Issues/workarounds:

- A bad import while adding the table clipboard hook briefly imported `blockContents` from
  `blockCommands`; typecheck caught it and it was moved back to the CRDT module import.

### Phase 4: Image Attachment Resource Hooks

- Added an image attachment resource hook to `imagesPlugin`.
- Central copy/filter code now asks resource hooks to collect/filter attachments.
- Main editor paste now asks resource hooks for attachments to merge before running paste ops.

Issues/workarounds:

- The payload still uses the existing top-level `attachments` field for version 1 compatibility.

### Phase 5: Annotation Graph Hooks

- Added annotation mark clipboard ownership to `annotationsPlugin`.
- Kept recursive annotation body collection/import in central code for now, but it is now gated by
  annotation clipboard hook presence.
- Updated annotation body copy/cut/paste to use the shared registry clipboard plan.

Issues/workarounds:

- Full graph extraction remains the largest leftover inside step 3. The mark ownership and gating
  are plugin-owned; body graph import is still central transitional code.

### Phase 6: Table Selection Hooks

- Added a table selection clipboard hook to `tablePlugin` for table-cell block enumeration and TSV
  serialization.
- Removed the placeholder `table:clipboard` command declaration.
- Updated the structural plugin test to assert `registry.clipboard` ownership instead of command
  ownership.

Issues/workarounds:

- Table rich paste modes are still implemented in `multiSelectionCommands.ts`, but the capability
  gate and TSV serialization now come from the table clipboard hook.

Verification:

- `npm exec vitest -- run src/block-editor/clipboard.test.ts src/block-editor/plugins/registry.test.ts src/block-editor/defaultBlockEditorPlugins.test.ts src/block-editor/plugins/structuralPlugins.test.ts src/block-editor/plugins/annotations.test.ts` passed.
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx -t "copy|paste|clipboard|annotation|table|image|link|date"` passed.

### Phase 7: Host Integration And Cleanup

- Updated `BlockRichTextEditor.tsx` to use `clipboardPlanFromRegistry(registry)` for:
  - copy payload serialization;
  - rich payload filtering;
  - resource merge extraction;
  - rich paste mark support.
- Updated `plugins/annotationRenderer.tsx` to use the same registry clipboard plan for annotation
  body copy/cut/paste.
- Removed the renderer-derived inline clipboard feature helper from both host paths.
- Kept the old `filterRichClipboardPayloadInlineFeatures(...)` and
  `filterRichClipboardPayloadBlockFeatures(...)` exports as compatibility adapters over clipboard
  plans because tests and downstream code still use those helpers directly.

Issues/workarounds:

- `clipboard.ts` still contains built-in legacy adapter hooks for callers that do not pass a
  registry. Registry-backed editor paths use plugin declarations. A future public API cleanup can
  decide whether to remove or deprecate the feature-set helpers.
- Annotation body graph import and table-cell rich paste modes remain central transitional code, but
  both are now gated by plugin clipboard ownership.

Final verification:

- `npm run typecheck -- --pretty false` passed.
- `npm exec vitest -- run src/block-editor/clipboard.test.ts src/block-editor/plugins/registry.test.ts src/block-editor/defaultBlockEditorPlugins.test.ts src/block-editor/plugins/structuralPlugins.test.ts src/block-editor/plugins/annotations.test.ts` passed.
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx` passed: 251 passed, 1 skipped.
- `npm exec vitest -- run examples/block-rich-text/src/multiSelectionCommands.test.ts examples/block-rich-text/src/undoHistory.test.ts` passed.
