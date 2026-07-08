# Plan 1: Renderer Cleanup

## Goal

Finish milestone 1 from `remaining-work.md`:

- inline rendering dispatches through plugin `inlineRenderers` instead of central feature flags;
- block option popovers have a registry-backed dispatch host;
- stale bundled block-render fallback branches are removed or narrowed to deliberate core fallback
  behavior.

After this work, `BlockRichTextEditor.tsx` should still own editor shell concerns such as DOM
selection, row hosting, focus restoration, command routing, and common editable-surface mechanics.
It should not centrally decide how links, code, math, annotations, inline embeds, or bundled block
types visually render once their plugins are registered.

## Non-Goals

- Moving command implementations into plugins. Renderer callbacks may still dispatch central
  commands until milestone 2 and later command milestones.
- Replacing central clipboard feature knowledge.
- Making `RichBlockMeta` generic or moving bundled metadata unions.
- Renaming `legacyRichText*` internals.
- Building a general layout service. Slide renderers only need available width/size information,
  so avoid expanding this into broad renderer layout infrastructure.

## Current Source Shape

- `plugins/types.ts` already has execution-capable renderer types:
  - `BlockEditorBlockRenderer`;
  - `BlockEditorInlineRenderer`;
  - `BlockEditorDestinationRenderer`;
  - `BlockEditorOptionPanelSpec`.
- `BlockRichTextEditor.tsx` dispatches block rendering through
  `registry.blockRenderers.get(meta.type)`, then falls back to central branches.
- Real bundled block renderers exist for the current default block set, including columns, polls,
  images, link previews, code, slides, and tables.
- Destination rendering already goes through `registry.destinationRenderers`.
- Inline rendering is still centralized:
  - `inlineRenderFeaturesFromRegistry(...)` converts registered renderers into booleans;
  - `renderRunChunkNode(...)` and `applyRunClasses(...)` directly know about boolean marks, code,
    links, math, annotations, and date embeds;
  - most bundled inline renderer declarations are placeholders returning `null`.
- Option panels are declared by plugins, but `BlockOptions` still renders central branches gated by
  `optionPanelBlockTypes`.
- `EditableBlock` still contains central feature-wrapper fallbacks for image, preview, poll, and
  code, even though the corresponding plugin renderers now exist.

## Resolved Decisions

- Inline renderers should use DOM-oriented hooks. The editable-surface renderer already creates
  DOM nodes directly, so the plugin contract should return DOM nodes or mutate DOM render
  descriptors rather than returning React elements.
- Inline rendering should use separate hook kinds, not one ambiguous combined callback:
  - `decorate` for classes, attributes, and datasets on the normal text span;
  - `replace` for renderers that replace a chunk with custom DOM, such as inline date embeds or
    inactive math previews;
  - `afterRun` for nodes appended after a rendered chunk, such as footnote references.
- Inline renderer ordering should come from a top-level explicit plugin order for plugins that
  provide inline behavior. If no order is configured, the registry should warn and use plugin id
  sorting as the deterministic fallback.
- Footnote numbering should be a shared pre-render pass. Inline annotation rendering and footer
  destination rendering should read the same computed numbering data instead of either renderer
  owning number assignment.
- Generic block style controls are core-library behavior. Since core defines `block.style`, core
  should manage editing for those controls; feature plugins should own only their feature metadata
  option panels.
- Option panels can use direct `updateBlockMeta(...)` for this milestone.
- Unsupported block fallback can be basic. Compatibility checks should prevent normal missing
  bundled plugins, but custom or unsupported metadata should still render a simple stable fallback.
- `InlineRenderFeatures` does not need to be preserved for compatibility. Prefer removing it once
  annotation body rendering can use the plugin inline renderer dispatch path.
- Slide measurement should become an available-size service for plugin renderers, not a general
  layout render service and not a hook-shaped `measureElement(...)` API if that can be avoided.

## Phase 0: Baseline And Exit Criteria

Establish what must not regress before changing renderer ownership.

Work items:

- Record the current default registry coverage for block renderers, inline renderers, destination
  renderers, option panels, and styles.
- Identify the tests that exercise visible behavior for:
  - link/code/math/date inline rendering and popovers;
  - annotation inline marks, sidebar references, footnote references, and popovers;
  - block option popovers for code, callout, image, poll, columns, slides, and styles;
  - image, preview, poll, columns, slides, table, quote, and callout rendering.
- Add focused tests only where current coverage cannot catch the intended ownership change. Good
  candidates:
  - a registry without `linksPlugin` renders link-marked text as plain text with no link dataset;
  - a registry with `linksPlugin` renders the same mark through the link inline renderer;
  - option panel host calls registered panels in order for a matching block type;
  - bundled block renderers cover every non-core bundled block type used by the default preset.

Exit criteria:

- There is a short test list for the implementation phases.
- Any new tests fail for the current central path only where they intentionally lock in plugin
  dispatch behavior.

## Phase 1: Inline Renderer Contract

The current `BlockEditorInlineRenderer.render(run, context): ReactElement | null` shape is the
wrong execution model for the editable-surface path. Inline rendering currently creates DOM nodes,
adds offset sentinels, composes several overlapping marks onto the same run, sometimes replaces a
text run with an interactive node, and sometimes appends nodes after a run. The plugin contract
should match that DOM renderer directly.

Refine the inline renderer API before moving feature code.

Work items:

- Replace `InlineRenderFeatures` usage in renderer code with a registry-derived inline render plan.
- Change inline renderers from the current React-element callback to DOM-oriented hooks:
  - `decorate(chunk, context)` returns or applies classes, attributes, and dataset entries to the
    normal text span;
  - `replace(chunk, context)` returns an `HTMLElement` or `Node` when the renderer owns the whole
    chunk;
  - `afterRun(chunk, context)` returns extra `Node[]` to append after the rendered chunk.
- Extend `BlockEditorInlineRenderContext` with the data the existing central code needs:
  - `blockId`;
  - `startOffset` and `endOffset`;
  - visible char ids by offset or `charIdAt(offset)`;
  - current editor selection;
  - visible block id lookup for dead block links;
  - math renderer access;
  - popover annotation text;
  - shared footnote numbering produced by the pre-render annotation numbering pass;
  - rainbow Lamport id setting;
  - core helpers for offset sentinels and retained-selection decorations.
- Keep core responsible for chunking runs, creating the default text span, inserting retained
  carets, and applying offset sentinels.
- Add top-level inline renderer ordering:
  - accept an explicit order for plugins with inline renderers;
  - apply that order across `decorate`, `replace`, and `afterRun`;
  - if no order is configured, log a warning and sort by plugin id for deterministic behavior.
- Define replacement conflict behavior:
  - after ordering, the first replacement hook that returns a node wins;
  - later replacement hooks are skipped for that chunk;
  - add a development warning when two replacement-capable renderers match the same chunk, because
    the result is order-dependent.
- Add registry validation for invalid hook declarations, missing plugin ids, and duplicate renderer
  ids.

Exit criteria:

- The inline renderer type can express all currently central inline behavior without relying on
  hard-coded feature booleans.
- The contract explicitly handles overlapping marks such as bold plus link, code plus annotation,
  and math plus annotation.
- Renderer order is explicit for the default preset and deterministic with a warning for custom
  registries that omit the order.

## Phase 2: Plugin-Owned Inline Renderers

Move the existing inline rendering decisions into plugin modules.

Target ownership:

- `basicMarksPlugin`: bold, italic, strikethrough, underline classes.
- `codePlugin`: inline code classes, code language datasets, code range offsets.
- `linksPlugin`: link classes, href/start/end datasets, dead block-link class.
- `mathPlugin`: math classes and inactive math preview replacement.
- `inlineDatePlugin`: date inline embed replacement and plain text label behavior.
- `annotationsPlugin`: annotation classes, sidebar/popover datasets, and footnote reference
  after-run rendering.
- Shared annotation render data: compute footnote numbers once before inline/destination rendering
  and expose the result to both paths.

Work items:

- Move feature-specific helpers out of `BlockRichTextEditor.tsx` where practical:
  - link dataset/class decisions into `plugins/links.ts` or a renderer helper module;
  - code dataset/class decisions into `plugins/code.ts`;
  - math preview rendering into `plugins/math.ts` or a `plugins/mathRenderer.tsx` helper;
  - date embed rendering out of `inlineEmbeds.ts` into the inline-date plugin, leaving only shared
    embed parsing utilities in core;
  - annotation inline class/dataset/reference rendering into the annotations plugin.
- Update `renderRunChunkNode(...)` to dispatch through the inline render plan.
- Update annotation body rendering to use the same plugin inline render plan where practical, then
  remove `InlineRenderFeatures` rather than preserving a compatibility adapter.
- Remove `inlineRenderFeaturesFromRegistry(...)`, `inlineRenderFeaturesKey(...)`, and central
  feature booleans.
- Keep core-owned behavior in core:
  - text chunking;
  - retained caret insertion;
  - syntax decorator chunks if they remain tied to code-block editing mechanics;
  - generic plain-text fallback for unhandled marks.
- Preserve DOM contract details used by popover and selection code:
  - `data-link-*`;
  - `data-code-*`;
  - `data-math-*`;
  - `data-inline-embed` and embed datasets;
  - `data-sidebar-annotation-ids`;
  - `data-popover-id` and `data-popover-ids`;
  - offset sentinel nodes.

Exit criteria:

- Inline rendering output changes when the corresponding plugin is removed from the registry.
- Default preset output remains behaviorally equivalent for links, code, math, dates, annotations,
  and basic marks.
- `BlockRichTextEditor.tsx` no longer imports feature constants only to decide inline visual
  rendering.

## Phase 3: Option Panel Dispatch Host

Introduce a real host for `registry.optionPanels` without forcing all option-panel UI ownership into
this milestone.

Work items:

- Replace `optionPanelBlockTypes` gating with a `BlockOptions` host that:
  - receives the current block id, block record, style, and registry;
  - looks up `registry.optionPanels.get(meta.type)`;
  - calls each matching panel's `render(block, context)` in registry order;
  - renders the common `<details>`, `<summary>`, menu frame, focus/pointer containment, and aria
    label in core;
  - renders the core block-style controls for blocks that support `block.style`;
  - hides itself if no registered panel returns content and no core block-style controls apply.
- Strengthen `BlockEditorOptionPanelRenderContext` enough for transitional panels:
  - `state` and `registry`;
  - `updateBlockMeta(blockId, meta)`;
  - `updateBlockStyle`;
  - `dispatch(command)`;
  - `nextTs` if plugins are expected to build full metadata records themselves.
- Keep shared block-style controls in core because the core library defines `block.style`.
- During this milestone, either:
  - keep existing central option bodies as transitional renderer functions registered by the
    bundled plugins; or
  - leave central bodies behind a clearly named compatibility adapter in `BlockRichTextEditor.tsx`
    and move actual plugin modules in milestone 6.

Recommended scope:

- Build the dispatch host now.
- Move the smallest low-risk panels if convenient, such as callout kind and image size.
- Defer the high-churn panels, especially poll and slides, until command-context expansion makes
  their mutation services less central.

Exit criteria:

- `BlockOptions` no longer switches directly on every bundled `meta.type`.
- Plugin option-panel declarations are execution paths, not only availability gates.
- Text color, background color, font size, and padding controls remain core-owned.
- Remaining transitional central option-panel code is isolated and named as temporary.

## Phase 4: Remove Bundled Block Renderer Fallbacks

Once block plugin renderers are known to cover the bundled default block set, remove stale central
fallback branches from `renderBlockNode(...)` and `EditableBlock`.

Work items:

- Delete central `renderBlockNode(...)` fallback branches that duplicate plugin renderers:
  - columns;
  - quote and callout grouped subtree rendering;
  - child-backed poll child hiding/edit mode behavior.
- Delete central feature-wrapper branches in `EditableBlock` that duplicate plugin renderers:
  - image;
  - preview;
  - poll;
  - previewable code.
- Keep `context.blocks.renderEditableBlock(...)` as the core helper plugin renderers use for
  editable text/caption/question bodies.
- Keep an intentional core fallback for:
  - paragraph/plain editable blocks;
  - unsupported custom metadata in development or compatibility edge cases.
- Make unsupported fallback basic and stable. It should render editable text if possible and avoid
  silently mimicking bundled feature behavior when the matching plugin is absent.
- Revisit imports after deletion. `BlockRichTextEditor.tsx` should stop importing feature render
  components from `mediaBlocks.tsx` if only plugins use them.

Exit criteria:

- Removing a bundled block renderer from the registry removes that feature renderer instead of
  falling back to an equivalent central branch.
- Default preset still renders all bundled block types through plugin renderers.
- `BlockRichTextEditor.tsx` only contains the core render host and generic fallback for block
  rendering.

## Phase 5: Slide Measurement Follow-Up

Slide rendering still uses `context.slides.measureElement(...)`. The actual need is to give the
slide renderer the available width/size for scaling. Do not generalize this into a broad layout
render service.

Work items:

- Replace or wrap `measureElement(...)` with a renderer service that exposes available size,
  preferably as data passed by the core host rather than a plugin-owned measurement hook.
- Keep the service narrow:
  - slides need available width/height for viewport scaling;
  - no generic layout render service;
  - no new broad measurement namespace unless another renderer has the same concrete need.
- If the direct replacement is too much churn for this milestone, document `measureElement(...)` as
  transitional and add a follow-up to replace it with available-size context after command and
  option-panel extraction.

Exit criteria:

- The service is intentionally named around available size, not generic layout.
- No broader measurement refactor blocks inline renderer or fallback cleanup.

## Verification

Run the smallest relevant set during development, then broaden before landing:

- registry and plugin unit tests:
  - `src/block-editor/plugins/registry.test.ts`;
  - `src/block-editor/defaultBlockEditorPlugins.test.ts`;
  - inline plugin tests;
  - simple/structural plugin renderer tests;
- inline rendering tests:
  - `src/block-editor/inlineRunRendering.test.ts`;
  - existing editor tests that cover link, code, math, date, and annotation popovers;
- block renderer tests:
  - image, preview, poll, columns, slides, table, quote, and callout behavior;
- option panel tests:
  - code;
  - callout;
  - image;
  - poll;
  - columns;
  - slide deck and slide;
  - block styles;
- package or default preset smoke test if renderer public types change.

## Remaining Implementation Details

- Pick exact type names for the DOM inline hook contract. The important part is the shape:
  `decorate`, `replace`, and `afterRun`.
- Pick where the explicit inline plugin ordering lives. Likely candidates are the default preset
  builder or registry construction options.
- Decide how warnings are surfaced in tests. The default preset should provide explicit ordering and
  should not warn; custom registries without ordering should warn and fall back to plugin id sort.
- Define the shared annotation numbering pass API. It should compute footnote numbers once and make
  them available to both inline annotation rendering and destination rendering.
- Decide whether `updateBlockMeta(...)` stamps timestamps centrally or expects plugin panels to
  pass metadata with an updated `ts`. Keep the API direct either way.
