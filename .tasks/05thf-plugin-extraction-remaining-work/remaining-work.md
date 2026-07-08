# Remaining Work: Block Editor Plugin Extraction

This is the extraction work left after Phase 14 of `.tasks/05i2x-plugins/plan.md`. The public preset is now
`defaultBlockEditorPlugins`; `legacyRichTextPlugins` has been removed. Some internal modules still
use `legacyRichText*` names, but those are implementation names, not the removed preset alias.

See also .tasks/05jv1-plugin-finish/ for some previous work.

## Current State

Plugin declarations own most feature metadata:

- block types, marks, inline embeds, selection types, toolbar items, slash commands, markdown
  shortcuts, option panel declarations, code preview renderers, styles, and CRDT hooks are registry
  contributions;
- `BlockRichTextEditor` uses registry availability to show or run many feature surfaces;
- document compatibility checks verify registered support for block types, marks, inline embeds,
  persisted selection types, and persisted code preview metadata.

The main remaining gap is execution ownership. Bundled block and annotation destination rendering
has mostly moved behind plugin renderers, but several execution surfaces are still transitional:

- `BlockRichTextEditor.tsx` still builds broad render service bridges and keeps fallback render
  branches for some formerly central renderers;
- inline DOM behavior is still centrally composed from feature availability rather than owned by
  `inlineRenderers`;
- command handlers are still mostly central, with plugin command declarations acting as
  availability gates;
- clipboard behavior and option-panel UI are still feature-aware central implementations.

## 1. Renderer Extraction

Status as of 2026-07-08 source audit:

- execution-capable block/destination render context types exist in `plugins/types.ts`;
- `BlockRichTextEditor.tsx` dispatches block rendering through `registry.blockRenderers` before
  falling back to legacy central branches;
- `BlockRichTextEditor.tsx` dispatches `footer`, `sidebar`, and `floating` destinations through
  `registry.destinationRenderers`;
- real plugin-owned block renderers exist for headings, lists, todos, quote, callouts,
  ingredients, image, link preview, code, polls, columns, slides, and tables;
- real annotation destination/body renderers live in `plugins/annotationRenderer.tsx` and are wired
  from `annotationsPlugin`;
- table selection and DOM hit-testing helpers have been moved into reusable table modules.

Remaining renderer work:

- convert inline rendering from central feature flags to `inlineRenderers` dispatch for links,
  code, math, embeds, annotations, and inline date behavior;
- move option-panel body rendering through `registry.optionPanels` as part of section 4;
- remove or narrow stale central fallback branches once plugin renderers are the only supported
  bundled execution path;
- revisit broad render service bridges after command/option-panel extraction, especially services
  that currently call central command paths;
- revisit slide viewport measurement, which currently flows through
  `context.slides.measureElement(...)` as transitional renderer plumbing.

## 2. Command Handler Extraction

Toolbar and slash command declarations are plugin-owned, but many command implementations remain in
`BlockRichTextEditor.tsx` or `blockCommands.ts`.

Examples still centrally bridged:

- inline marks: bold, italic, strikethrough, underline, code, math;
- link editing and link popovers;
- date inline embeds;
- image upload;
- annotation create/resolve and annotation body commands;
- structural conversions for table, columns/card columns, slide deck, slide, and preview blocks;
- table keyboard, drag/drop, row/column/cell movement, and cell selection commands;
- poll voting and poll option editing;
- code language and preview metadata updates;
- block option panel updates for callouts, images, polls, columns, slides, and styles.

Required work:

- expand `BlockEditorCommandContext` beyond `{state, selection, dispatch}` with feature-safe editor
  services:
  - `nextTs`;
  - selection read/write helpers;
  - focused block lookup;
  - attachment creation/lookup/merge services;
  - preview metadata fetch/update services;
  - popover/open-dialog services where commands need UI;
  - user id and presence context where commands need actor-specific state;
  - access to registry and CRDT virtual parent config;
- move command implementations into plugin modules as real `commands` handlers;
- keep central dispatch as a thin command router only.

Suggested order:

1. Inline marks, links, math, and inline date.
2. Code block options.
3. Image upload and image options.
4. Link preview insertion/update.
5. Poll commands.
6. Columns/slides/table structural commands.
7. Annotation commands and annotation body commands.

## 3. Clipboard Ownership

`clipboard.ts` is still feature-aware. It directly knows about:

- annotations and annotation body blocks;
- image attachment ids;
- table-cell selection clipboard behavior;
- block meta filtering by registry block types;
- mark filtering for links, annotations, embeds, math, and boolean marks;
- HTML element choices for headings, blockquotes, code, and list items;
- preview block HTML rendering;
- ingredient highlighting.

Required work:

- replace registry-derived block/mark filtering with plugin-owned clipboard hooks;
- extend clipboard hook shape so plugins can participate by block scope, mark scope, inline embed
  scope, selection type, and HTML/plain-text serialization;
- add a way for plugins to serialize/deserialize related resources such as image attachments and
  annotation body blocks;
- keep the core clipboard layer responsible for document slicing, ordering, MIME wrapping, and
  composing plugin hook output.

Suggested order:

1. Mark and inline embed serialization hooks.
2. Block meta serialization hooks.
3. Attachment/resource hooks for images.
4. Annotation graph hooks.
5. Table selection hooks.

## 4. Option Panel Extraction

`optionPanels` are declared by plugins, but `BlockOptions` still renders central branches for:

- code language/preview;
- callout kind;
- image size;
- poll choice/display/result settings;
- columns display mode;
- slide deck size/footer;
- slide title/transition;
- block styles.

Required work:

- make `BlockEditorOptionPanelSpec.render(...)` powerful enough to update block metadata through a
  plugin-owned command or mutation service;
- move each option panel UI to its plugin module;
- leave only the option panel host/popover frame in `BlockRichTextEditor.tsx`.

## 5. Metadata Model Narrowing

`RichBlockMeta` still centrally names every bundled block type. That is useful for current internal
type safety, but it means custom plugin metadata is not first-class at the editor boundary.

Required work:

- decide whether the public editor remains specialized to bundled `RichBlockMeta` or becomes
  generic over registry metadata;
- if generic, move bundled metadata unions to plugin modules and compose a preset metadata type from
  the bundled plugin set;
- narrow central helpers to core paragraph/plain text metadata where possible.

Risk:

- this is high-churn because command helpers, render helpers, fixtures, and tests currently rely on
  the central union.

## 6. Internal Naming Cleanup

The removed preset alias is gone, but these names remain:

- `legacyRichTextUiPlugin`;
- `legacyRichTextBlocksPlugin`;
- `legacyRichTextCrdtPlugins`;
- `legacyRichTextCrdtRegistry`;
- `legacyRichTextUi.css`;
- `legacyRichTextBlocks.css`.

These names are now internal-ish, but they leak through exports because `plugins/index.ts` exports
the modules. Decide whether to:

- keep them as historically named low-level internals;
- rename them to neutral names such as `defaultEditorUiPlugin`, `defaultBlockCorePlugin`, and
  `defaultBlockEditorCrdtPlugins`;
- or remove empty/placeholder plugins if their declarations have fully moved elsewhere.

Do this after renderer/command extraction, otherwise the names still reflect real transitional
ownership.

## 7. Public Export Audit

`src/block-editor/index.ts` still exports many feature implementation modules directly. After
extraction, audit whether the root entrypoint should export:

- stable public APIs: editor component, registry, plugin types, default preset, built-in plugins,
  compatibility helpers, selection helpers, style helpers;
- plugin-owned feature APIs through plugin modules;
- fewer central implementation helpers.

Goal:

- users should import feature APIs from the plugin that owns the feature, not from central editor
  implementation modules.

## Suggested Milestones

1. Finish renderer cleanup: inline renderer dispatch, option-panel dispatch host, and dead fallback
   removal.
2. Expand plugin command contexts enough for real feature command ownership.
3. Move inline mark/link/date/code commands.
4. Move image and link-preview commands plus attachment/preview services.
5. Move poll, columns, slides, table, and annotation commands out of central bridges.
6. Move option panel rendering into plugin modules.
7. Replace central clipboard feature knowledge with plugin hooks.
8. Revisit `RichBlockMeta` and internal `legacyRichText*` names.
9. Audit public exports and docs.

## Verification Targets

Keep these areas covered during extraction:

- registry conflict and ordering tests;
- document compatibility tests;
- default preset smoke tests;
- clipboard round-trip tests;
- annotation tests;
- table selection and keyboard tests;
- code preview tests;
- example document fixture tests;
- package smoke tests for exported JS and CSS entrypoints.

## Follow-Up Notes

- Slide viewport measurement currently flows through a `context.slides.measureElement(...)` hook
  service added during slide renderer extraction. This is acceptable as transitional renderer
  plumbing, but it should be revisited after command/option-panel extraction. Prefer either a
  plugin-owned measurement hook that does not need to be passed through central context, or a
  clearly documented public measurement service if other structural renderers also need it.
