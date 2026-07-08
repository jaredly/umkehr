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
- Fully finalizing slide measurement ownership if the existing service is still the only practical
  API for slide renderers.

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

The current `BlockEditorInlineRenderer.render(run, context): ReactElement | null` shape is not
enough for the editable-surface path as implemented. Inline rendering currently creates DOM nodes,
adds offset sentinels, composes several overlapping marks onto the same run, sometimes replaces a
text run with an interactive node, and sometimes appends nodes after a run.

Refine the inline renderer API before moving feature code.

Work items:

- Replace `InlineRenderFeatures` usage in renderer code with a registry-derived inline render plan.
- Extend `BlockEditorInlineRenderContext` with the data the existing central code needs:
  - `blockId`;
  - `startOffset` and `endOffset`;
  - visible char ids by offset or `charIdAt(offset)`;
  - current editor selection;
  - visible block id lookup for dead block links;
  - math renderer access;
  - popover annotation text and footnote numbering;
  - rainbow Lamport id setting;
  - core helpers for offset sentinels and retained-selection decorations.
- Choose an explicit composition model. Recommended shape:
  - core still chunks runs and inserts retained carets;
  - ordinary mark renderers contribute classes, attributes, and dataset entries to the current span;
  - replacement renderers may replace the current chunk with a custom `HTMLElement` for cases like
    inline date embeds and inactive math preview;
  - after-run renderers may append nodes for cases like ending footnote references.
- Keep deterministic ordering from the registry. If multiple renderers want to replace the same
  chunk, the contract should define whether the first non-null replacement wins or whether this is
  a registry error.
- Add registry validation for any new exclusivity rules.

Exit criteria:

- The inline renderer type can express all currently central inline behavior without relying on
  hard-coded feature booleans.
- The contract explicitly handles overlapping marks such as bold plus link, code plus annotation,
  and math plus annotation.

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

Work items:

- Move feature-specific helpers out of `BlockRichTextEditor.tsx` where practical:
  - link dataset/class decisions into `plugins/links.ts` or a renderer helper module;
  - code dataset/class decisions into `plugins/code.ts`;
  - math preview rendering into `plugins/math.ts` or a `plugins/mathRenderer.tsx` helper;
  - date embed rendering out of `inlineEmbeds.ts` into the inline-date plugin, leaving only shared
    embed parsing utilities in core;
  - annotation inline class/dataset/reference rendering into the annotations plugin.
- Update `renderRunChunkNode(...)` to dispatch through the inline render plan.
- Remove `inlineRenderFeaturesFromRegistry(...)`, `inlineRenderFeaturesKey(...)`, and central
  feature booleans once callers no longer need them.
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
  - hides itself if no registered panel returns content and no shared style panel applies.
- Strengthen `BlockEditorOptionPanelRenderContext` enough for transitional panels:
  - `state` and `registry`;
  - `updateBlockMeta` or a safer `mutateBlockMeta(blockId, updater)` that stamps `ts`;
  - `updateBlockStyle`;
  - `dispatch(command)`;
  - `nextTs` if plugins are expected to build full metadata records themselves.
- Decide where the shared block-style controls live:
  - keep them as core fallback controls for now; or
  - register them from `legacyRichTextUiPlugin` as an option panel that applies to all editable
    block types.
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
- Make unsupported fallback visible and boring. It should not silently mimic bundled feature
  behavior when the matching plugin is absent.
- Revisit imports after deletion. `BlockRichTextEditor.tsx` should stop importing feature render
  components from `mediaBlocks.tsx` if only plugins use them.

Exit criteria:

- Removing a bundled block renderer from the registry removes that feature renderer instead of
  falling back to an equivalent central branch.
- Default preset still renders all bundled block types through plugin renderers.
- `BlockRichTextEditor.tsx` only contains the core render host and generic fallback for block
  rendering.

## Phase 5: Slide Measurement Follow-Up

Slide rendering still uses `context.slides.measureElement(...)`. This is acceptable transitional
plumbing, but this milestone should decide whether to leave it as an explicit service or reshape it.

Work items:

- Audit whether only slide renderers need element measurement.
- If only slides need it, document `measureElement` as slide-renderer-specific transitional API and
  leave deeper ownership changes for the slide command/option-panel phase.
- If other structural renderers need the same pattern, move it to a generic renderer service such
  as `context.layout.measureElement(...)`.

Exit criteria:

- The service is intentionally named and documented.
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

## Open Questions

- Should inline renderers return real DOM nodes, React elements, or declarative descriptors? The
  current editable-surface renderer directly creates DOM nodes, so React elements may be the wrong
  public contract unless the editable-surface implementation changes first.
    - DOM nodes is right
- Should inline rendering use one combined ordered pipeline, or separate hook kinds such as
  `decorate`, `replace`, and `afterRun`? Separate hook kinds better match current behavior and avoid
  ambiguity when marks overlap.
    - separate hooks sounds good
- How should replacement conflicts be handled? For example, an inline embed and an inactive math
  preview cannot both replace the same chunk.
    - have the toplevel config declare an ordering of all plugins that provide inline functionality. if no config is provided, log a warning and sort based on plugin id
- Are footnote reference numbers part of annotation inline rendering, annotation destination
  rendering, or a small core after-run service? They are inline DOM output, but depend on footer
  numbering data.
    - good question. seems like there ought to be some separate pass that runs to determine numbers, which then the inline render & the destination render can access
- Should block style controls remain a core option panel, move to `legacyRichTextUiPlugin`, or move
  to a new neutral style plugin?
    - if they're defined by the core library, editing should be managed by the core library
- Should option-panel renderers mutate metadata directly through `updateBlockMeta`, dispatch plugin
  commands, or use a typed patch/updater service that owns timestamping? Direct mutation is fastest
  for this milestone, but command dispatch aligns better with later command extraction.
    - updateBlockMeta is fine
- How visible should unsupported block fallback be in production builds? Compatibility checks should
  prevent normal missing-plugin documents, but custom metadata may still need a stable fallback.
    - we can do something basic
- Can `InlineRenderFeatures` be removed entirely after annotation body rendering moves to plugin
  dispatch, or does `plugins/annotationRenderer.tsx` still need a temporary compatibility adapter?
    - you decide. I'm not super worried about backwards compatibility
- Should `context.slides.measureElement(...)` remain slide-specific until slide option/command
  extraction, or become a generic render layout service now?
    - this is for determining the available width, right? Seems like we ought to provide 'here's the width available' to a plugin renderer, without needing to do a full 'layout render service' or even measureElement as it's currently implemented.
