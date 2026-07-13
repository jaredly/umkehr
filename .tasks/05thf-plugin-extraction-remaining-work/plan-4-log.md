# Plan 4 Implementation Log

## 2026-07-09

### Phase 0: Baseline And Inventory

- Started option panel extraction from `plan-4.md`.
- Confirmed current central ownership in `BlockRichTextEditor.tsx`:
  - code language/preview controls;
  - callout kind controls;
  - image size controls;
  - poll settings;
  - columns display;
  - slide deck size/footer;
  - slide title/transition;
  - core block style controls.
- Confirmed plugin command coverage exists for code, image, poll, columns, and slides option
  mutations.
- Identified two cleanup targets:
  - `callout:set-kind` is still a no-op command and needs a real handler;
  - `linkPreviewPlugin` still declares an empty `options:preview` panel even though URL editing
    lives in `PreviewBlockCard` and no separate panel is needed.

Issues/workarounds:

- The worktree has unrelated jigsaw changes. These are outside the task scope and are left alone.

### Phases 1-4: Host Contract And Plugin-Owned Panels

- Added `blockId`, real `dispatch(...)`, and real block style/update services to option panel
  render context.
- Added plugin-owned option panels for:
  - code language/preview;
  - callout kind;
  - image size;
  - columns display;
  - slide deck size/footer;
  - slide title/transition;
  - poll settings by poll kind.
- Replaced central `BlockOptions` feature branches with registry panel rendering plus core style
  controls.
- Implemented the real `callout:set-kind` command.
- Removed command-handler gating on `context.registry.optionPanels.has(...)` for code, poll,
  columns, and slides metadata commands.
- Removed the empty `linkPreviewPlugin` `options:preview` declaration.

Issues/workarounds:

- The old central `BlockOptions` branch was large, so it was removed in smaller feature chunks to
  avoid accidental edits to adjacent editor keyboard/selection logic.

Verification:

- `npm run typecheck -- --pretty false` passed.

### Phase 5: Core Style Controls And Slide Overview Reuse

- Factored core block style controls into `blockOptionControls.tsx`.
- Reused the shared style controls in normal `BlockOptions`.
- Reused the plugin-owned slide settings body in the slide overview popover while keeping the
  renderer-local overview placement.

Issues/workarounds:

- Slide overview cannot use the normal block-row option host directly because its controls are
  positioned inside the slide viewport in overview mode. The shared body component keeps behavior
  aligned without changing placement.

Verification:

- `npm run typecheck -- --pretty false` passed.

### Phase 6: Cleanup And Verification

- Removed unused placeholder option-panel helpers:
  - `declarationOptionPanel(...)`;
  - `structuralOptionPanels(...)`.
- Removed the empty todo option-panel declaration.
- Updated plugin registry tests to assert real option panel renderers and to expect no preview
  option panel.
- Confirmed stale central option-panel references are gone:
  - no `optionPanelBlockTypes`;
  - no `options:preview`;
  - no `context.registry.optionPanels.has(...)` command gating;
  - no central feature-specific option callbacks in `BlockRichTextEditor.tsx`.

Issues/workarounds:

- The first cleanup patch missed the todo option-panel line because the local context differed from
  the planned patch shape. Re-read the files and applied the cleanup in smaller chunks.

Final verification:

- `npm run typecheck -- --pretty false` passed.
- `npm exec vitest -- run src/block-editor/plugins/simpleBlockPlugins.test.ts src/block-editor/plugins/structuralPlugins.test.ts src/block-editor/plugins/code.test.ts src/block-editor/defaultBlockEditorPlugins.test.ts src/block-editor/plugins/registry.test.ts` passed.
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx` passed: 251 passed, 1 skipped.
