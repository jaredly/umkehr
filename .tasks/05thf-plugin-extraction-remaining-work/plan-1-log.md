# Plan 1 Implementation Log

## 2026-07-08

### Phase 0: Baseline And Exit Criteria

- Started implementation from `plan-1.md`.
- Baseline source audit:
  - `BlockRichTextEditor.tsx` still owns inline rendering through `InlineRenderFeatures`,
    `renderRunChunkNode(...)`, `applyRunClasses(...)`, and central inline embed/math/annotation
    helpers.
  - `plugins/types.ts` exposes `BlockEditorInlineRenderer.render(...)` as a React-element shaped
    callback, but the editable surface actually renders DOM nodes directly.
  - `registry.inlineRenderers` is currently a sorted array of placeholder declarations for most
    bundled plugins.
  - `BlockOptions` still uses central branches gated by `optionPanelBlockTypes`.
  - Bundled block renderers exist for image, preview, code, poll, columns, slides, table, quote,
    callout, headings, lists, todos, and ingredients, while central fallback branches still duplicate
    some of them.
- Verification targets selected for the first implementation pass:
  - `npm exec vitest -- run src/block-editor/plugins/registry.test.ts`
  - `npm exec vitest -- run src/block-editor/plugins/inlinePlugins.test.ts`
  - `npm exec vitest -- run src/block-editor/plugins/basicMarks.test.ts`
  - `npm exec vitest -- run src/block-editor/plugins/code.test.ts`
  - `npm exec vitest -- run src/block-editor/inlineRunRendering.test.ts`
  - targeted example tests only after renderer output changes are wired into `BlockRichTextEditor`.

Issues/workarounds:

- None yet.

### Phase 1/2: Inline Renderer Contract And Bundled Inline Hooks

- Added DOM-oriented inline renderer hook types:
  - `decorate(...)` for classes/attributes/datasets;
  - `replace(...)` for element replacement;
  - `afterRun(...)` for appended nodes.
- Updated registry validation so inline renderers must declare at least one hook.
- Moved bundled inline rendering behavior into plugin declarations:
  - basic mark classes in `basicMarksPlugin`;
  - inline code classes and code datasets in `codePlugin`;
  - link classes/link datasets/dead-link class in `linksPlugin`;
  - math source decoration and math preview replacement in `mathPlugin`;
  - date embed replacement in `inlineDatePlugin`;
  - annotation classes, popover/sidebar datasets, and footnote reference appends in
    `annotationsPlugin`.
- Updated `BlockRichTextEditor.tsx` so editable-surface DOM rendering dispatches through
  `registry.inlineRenderers`.
- Removed render-time use of `InlineRenderFeatures`.
- Kept registry-derived clipboard feature filtering as a compatibility bridge because clipboard
  ownership is explicitly a later milestone.

Issues/workarounds:

- The plan called for a top-level plugin order for inline renderer conflicts. For this pass, order
  is expressed on inline renderer contributions via the existing `order` field. This keeps the
  implementation small and deterministic, but a later cleanup can move that order into registry
  construction options if desired.
- Annotation body copy/paste still needs inline feature filtering for clipboard behavior. It now
  derives a `ClipboardInlineFeatureSet` from the registry instead of using render feature flags.

Verification:

- `npm exec vitest -- run src/block-editor/plugins/registry.test.ts src/block-editor/plugins/inlinePlugins.test.ts src/block-editor/plugins/basicMarks.test.ts src/block-editor/plugins/code.test.ts src/block-editor/plugins/annotations.test.ts src/block-editor/inlineRunRendering.test.ts`
  passed.
- `npm run typecheck -- --pretty false` passed.

### Phase 3: Option Panel Dispatch Host

- Added registry-backed option panel dispatch in `BlockOptions`.
- `BlockOptions` now calls registered `registry.optionPanels.get(meta.type)` renderers before the
  transitional bundled controls.
- Added generic metadata update plumbing from render context to option panel render context.
- Kept core block-style controls in `BlockOptions`, as planned.
- Suppressed transitional central controls when a plugin panel returns content for the same block so
  future plugin-owned panels do not duplicate UI.

Issues/workarounds:

- Plugin option panel declarations mostly still return `null`, so this phase creates the execution
  host but does not move the high-churn panel bodies yet.
- `BlockEditorOptionPanelRenderContext.updateBlockStyle(...)` is currently a no-op in the host
  because core style controls still use the existing attribute-level handler.
- The first implementation compared a string block id with a raw CRDT Lamport id. Fixed by passing
  the formatted string block id separately from the raw block record.

Verification:

- `npm exec vitest -- run src/block-editor/plugins/simpleBlockPlugins.test.ts src/block-editor/plugins/structuralPlugins.test.ts src/block-editor/plugins/code.test.ts src/block-editor/defaultBlockEditorPlugins.test.ts`
  passed.
- `npm run typecheck -- --pretty false` passed.

### Phase 4: Stale Central Renderer Fallback Removal

- Removed central fallback branches for bundled grouped/structural renderers from
  `BlockRichTextEditor.tsx`:
  - columns/card columns;
  - blockquote/callout grouped subtree rendering;
  - poll child-backed rendering.
- Removed central feature-wrapper rendering for bundled image, preview, code-preview, and poll UI.
- Moved the remaining poll display UI into `plugins/pollRenderer.tsx`, including rating, child
  option, matrix, long-answer, result-background, archived option, and edit/view mode rendering.
- Narrowed `BlockEditorEditableBlockOptions` by removing poll-specific options and the obsolete
  `renderFeatureWrapper` bypass.
- Added a generic `renderContent(editableSurface)` editable-block render option so plugin renderers
  can wrap the editable surface with plugin-owned UI while preserving the core block row shell.
- Updated bundled image, preview, code, and poll renderers to call `renderEditableBlock(...)`
  without central wrapper flags.

Issues/workarounds:

- Targeted example tests initially failed for poll rendering because plugin-owned poll controls were
  rendered outside the `.blockType-poll` row. Fixed by adding the generic `renderContent(...)` slot
  and using it from the poll renderer; this preserves existing DOM placement without restoring
  poll-specific central rendering.
- Poll vote and long-answer execution still flow through central render-context services. That is
  intentionally left for the command extraction phases.

Verification:

- `npm run typecheck -- --pretty false` passed.
- `npm exec vitest -- run src/block-editor/plugins/structuralPlugins.test.ts src/block-editor/plugins/simpleBlockPlugins.test.ts src/block-editor/plugins/code.test.ts src/block-editor/defaultBlockEditorPlugins.test.ts`
  passed.
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx -t "wraps blockquote descendants|changes callout kind|changes image size|commits preview URLs|stores fetched preview metadata|configures answer polls|toggles answer polls|configures matrix polls|toggles matrix polls|configures rating polls|shows rating poll stats|configures long-answer poll|keeps code Enter"`
  passed.

### Phase 5: Slide Measurement Narrowing

- Moved slide viewport measurement execution out of `BlockRichTextEditor.tsx`.
- `SlideBlockView` now uses the plugin-local `useElementSize(...)` hook from
  `plugins/slideRenderer.tsx`.
- Removed hook-shaped `context.slides.measureElement(...)` from `BlockEditorSlideRenderServices`.
- Removed central `context.slides.calculateScale(...)` and `context.slides.footerText(...)`
  services; the slide renderer now uses its own `calculateSlideScale(...)` and
  `slideFooterText(...)` helpers directly.
- Kept only editor-shell slide services in the central render context: deck UI state, block
  selection, viewport row registration, slide insertion, and slide option mutations.

Issues/workarounds:

- No regressions encountered. This also removed the awkward pattern where a plugin renderer invoked
  a context callback that internally called React hooks from the central editor module.

Verification:

- `npm run typecheck -- --pretty false` passed.
- `npm exec vitest -- run src/block-editor/plugins/slideRenderer.test.ts src/block-editor/plugins/structuralPlugins.test.ts src/block-editor/defaultBlockEditorPlugins.test.ts`
  passed.
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx -t "drags rendered slides|drags a child block inside a selected slide|clicks the rendered slide rim|clicks the rendered slide background|still allows text selection inside rendered slides|renders slide content in a metadata-sized logical layer|shows slide options|clamps slide deck option edits|advances presentation slides|does not advance presentation slides|full screen slide controls"`
  passed.
