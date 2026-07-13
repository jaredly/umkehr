# Plan 4: Option Panel Extraction

## Goal

Finish step 4 from `remaining-work.md`: move bundled block option panel bodies out of
`BlockRichTextEditor.tsx` and into the plugins that own the corresponding block metadata.

The target shape is:

- `BlockRichTextEditor.tsx` owns only the option-popover host frame, event containment, focus
  behavior, and core block-style controls;
- plugins own the body UI for their feature metadata;
- plugin option panels mutate feature metadata through plugin-owned commands where those commands
  already exist;
- the central host no longer contains broad `meta.type` branches for bundled option-panel bodies.

This plan assumes steps 1 through 3 are complete:

- renderer execution is registry-backed;
- command execution is routed through plugin command handlers for many bundled command families;
- clipboard capability and serialization are registry-backed.

## Non-Goals

- Do not replace the common `<details>`/`<summary>` option-popover frame with plugin-owned popovers.
- Do not move core `block.style` semantics into feature plugins. Core defines `block.style`, so core
  should keep the style controls unless the metadata-model work changes that boundary.
- Do not make `RichBlockMeta` generic in this pass.
- Do not rename `legacyRichText*` internals.
- Do not extract table, annotation, or renderer-local popovers unless they are directly needed by
  block option panels.
- Do not export option-panel React components as stable public APIs unless the later public export
  audit intentionally promotes them.

## Current Source Shape

Step 1 already introduced a registry-backed `BlockOptions` host:

- `BlockRichTextEditor.tsx` reads `registry.optionPanels.get(meta.type)`;
- `BlockEditorOptionPanelSpec.render(block, context)` exists in `plugins/types.ts`;
- plugin declarations exist for code, callout, image, preview, poll, columns, slide deck, slide,
  todo, and related structural blocks.

The host is still transitional:

- `BlockOptions` renders central branches for:
  - code language and code preview toggle;
  - callout kind;
  - image size;
  - poll choice/display/result settings;
  - columns display mode;
  - slide deck size/footer;
  - slide title/transition;
  - core block style controls.
- Most plugin `optionPanels` are placeholders from `declarationOptionPanel(...)` or
  `structuralOptionPanels(...)` and return `null`.
- The option-panel render context has `updateBlockMeta`, `updateBlockStyle`, and `dispatch`, but
  `BlockOptions` currently passes no-op `updateBlockStyle` and no-op `dispatch`.
- Many metadata commands already exist and should be reused:
  - `code:set-language`;
  - `code:set-preview`;
  - `image:set-size`;
  - `poll:set-choice-mode`;
  - `poll:set-display-mode`;
  - `poll:set-allow-change`;
  - `poll:set-rating-maximum`;
  - `poll:set-rating-presentation`;
  - `columns:set-display`;
  - `slides:set-deck-size`;
  - `slides:set-deck-footer`;
  - `slides:set-title-visibility`;
  - `slides:set-transition`.
- `callout:set-kind` is still declared as a no-op command, and central code still mutates callout
  metadata directly.
- `linkPreviewPlugin` declares `options:preview`, but the current preview URL editing UI lives in
  `PreviewBlockCard`, not in `BlockOptions`. There is no need to add a separate preview option
  panel for this extraction.
- `slideRenderer.tsx` also has a renderer-local `SlideBlockOptions` for overview mode, duplicating
  slide option controls and core block-style controls.

## Design Direction

Keep option panels as plugin-owned React renderers, but keep mutation routing narrow and explicit.

Recommended panel context shape:

```ts
type BlockEditorOptionPanelRenderContext<Meta> = BlockEditorRenderContext<Meta> & {
    blockId: string;
    dispatch(command: BlockEditorCommand): void;
    updateBlockMeta(blockId: string, meta: Meta): void;
    updateBlockStyle(blockId: string, attribute: RichBlockStyleAttribute, value: string | null): void;
};
```

Feature panels should prefer `dispatch(...)` to call plugin commands. `updateBlockMeta(...)` should
remain available as a compatibility escape hatch for low-level or custom plugins, but bundled panels
should use typed command ids so command ownership and option-panel ownership stay aligned.

Core style controls can either remain as internal JSX inside the host or become a core-owned
non-plugin option panel helper. The key boundary is that style controls stay central and do not
block feature panel extraction.

## Resolved Decisions

- Add `blockId` to `BlockEditorOptionPanelRenderContext`. Do not change the first `render(...)`
  argument to a new id-bearing object for this pass.
- Do not build a separate `linkPreviewPlugin` option panel. URL editing and metadata refresh should
  stay in `PreviewBlockCard`; remove the empty `options:preview` declaration if no real panel body
  is planned.
- Bundled feature option panels should prefer plugin commands for metadata changes. Keep
  `updateBlockMeta(...)` as a compatibility escape hatch for custom plugins and rare low-level
  cases.

## Phase 0: Baseline And Inventory

Create a tight inventory before moving JSX.

Work items:

- List every existing `BlockOptions` central branch and target owner:
  - code controls -> `codePlugin`;
  - callout kind -> `calloutsPlugin`;
  - image size -> `imagesPlugin`;
  - poll settings -> `pollsPlugin`;
  - columns display -> `columnsPlugin`;
  - slide deck settings -> `slidesPlugin`;
  - slide settings -> `slidesPlugin`;
  - block style controls -> core host.
- Confirm each target command exists and behaves correctly. Add or fix missing commands:
  - implement real `callout:set-kind`;
  - keep direct style updates central unless a core style command is introduced.
- Mark `options:preview` as intentionally removed/deferred rather than migrating it to a new panel.
- Record current coverage:
  - registry tests for declared option panels;
  - plugin tests for metadata commands;
  - app tests that open block option menus and change settings.
- Add focused tests where behavior is not covered:
  - option panel host calls a registered panel with real `dispatch`;
  - removing a plugin removes that feature panel body;
  - `callout:set-kind` changes callout metadata through the command router;
  - a plugin panel returning `null` does not suppress core style controls.

Exit criteria:

- Every bundled option panel has an owner and mutation route.
- Missing command behavior is identified before JSX moves.
- Tests can catch a regression where a panel body remains central or dispatch is a no-op.

## Phase 1: Strengthen The Host Contract

Make the existing option-panel host capable enough for real plugin panels.

Work items:

- Add `blockId` to `BlockEditorOptionPanelRenderContext`.
- Make `context.dispatch(command)` in `BlockOptions` call the same central command router used by
  toolbar, slash, renderer, and inline dispatch.
- Make `context.updateBlockMeta(...)` and `context.updateBlockStyle(...)` real services:
  - `updateBlockMeta` should submit `setBlockMeta(...)` for the target block;
  - `updateBlockStyle` should call the existing `updateBlockStyle(...)` command path and preserve
    the current selection.
- Simplify `BlockOptions` props by replacing feature-specific callbacks with the shared context
  services.
- Stop passing `optionPanelBlockTypes` into `BlockOptions`. The host can use
  `registry.optionPanels` directly.
- Define host rendering rules:
  - render plugin panels in registry order;
  - render core style controls after plugin panels;
  - hide feature controls when the owning panel is absent;
  - keep the menu visible when only core style controls apply.
- Add a small reusable internal helper for common option UI classes if it reduces duplication:
  - field label;
  - toggle label;
  - select;
  - numeric input row.

Exit criteria:

- A real plugin panel can update metadata using `dispatch(...)`.
- `BlockOptions` no longer needs one prop per bundled feature setting.
- Existing central branches still work until they are moved, or are deliberately removed in the
  same phase that introduces the plugin-owned panel.

## Phase 2: Extract Low-Risk Panels

Move the simplest panels first to validate the contract.

Work items:

- Move the code option body into `codePlugin`:
  - language input dispatches `code:set-language`;
  - preview checkbox dispatches `code:set-preview`;
  - preview availability still comes from `codePreviewRendererForLanguage(registry, language)`.
- Implement `callout:set-kind` in `calloutsPlugin`.
- Move the callout kind panel into `calloutsPlugin`.
- Move the image size panel into `imagesPlugin`, dispatching `image:set-size`.
- Replace `declarationOptionPanel(...)` placeholders for those plugins with real renderers.
- Remove the corresponding central branches from `BlockOptions`.

Exit criteria:

- Code, callout, and image option controls render only when their plugins are registered.
- Their metadata updates go through plugin commands.
- `BlockRichTextEditor.tsx` has no central branches for code, callout, or image option bodies.

## Phase 3: Extract Structural Panels

Move structural block option panels whose commands already exist.

Work items:

- Move columns display controls into `columnsPlugin`, dispatching `columns:set-display`.
- Move slide deck controls into `slidesPlugin`:
  - width/height dispatch `slides:set-deck-size`;
  - footer dispatches `slides:set-deck-footer`;
  - preserve `normalizeSlideDeckSize(...)` behavior in the command handler.
- Move slide controls into `slidesPlugin`:
  - title visibility dispatches `slides:set-title-visibility`;
  - transition dispatches `slides:set-transition`.
- Decide whether panel bodies live directly in `columns.ts`/`slides.ts` via `createElement(...)` or
  in adjacent `.tsx` modules imported by the plugin declarations. Prefer adjacent `.tsx` modules if
  the JSX is large.
- Remove the corresponding central branches from `BlockOptions`.

Exit criteria:

- Columns, slide deck, and slide option bodies are plugin-owned.
- `BlockRichTextEditor.tsx` no longer imports structural option types only to render controls.
- Structural plugin tests assert real panel renderers rather than placeholder declarations.

## Phase 4: Extract Poll Panel

Move the largest option body after the host and simple panels are stable.

Work items:

- Move poll option rendering into `pollsPlugin`.
- Dispatch existing poll commands:
  - `poll:set-choice-mode`;
  - `poll:set-display-mode`;
  - `poll:set-allow-change`;
  - `poll:set-rating-maximum`;
  - `poll:set-rating-presentation`.
- Preserve per-kind control visibility:
  - rating polls: allow changes, max, presentation;
  - children polls: display, selection, allow changes;
  - matrix polls: selection, allow changes;
  - long-answer polls: allow changes.
- Keep `normalizedRatingMax(...)` in the command path, not the UI path.
- Add tests for each poll kind because this branch has the most conditional UI.

Exit criteria:

- Poll option UI is fully plugin-owned.
- All poll metadata changes still use poll command handlers and existing merge semantics.
- Central `BlockOptions` no longer imports poll-specific metadata types for option rendering.

## Phase 5: Core Style Controls And Slide Overview Reuse

Clean up the shared pieces left after feature panels move.

Work items:

- Keep normal block style controls in the central `BlockOptions` host.
- Factor core style controls into a reusable internal component/helper so normal `BlockOptions` and
  slide-overview controls do not duplicate:
  - color;
  - background color;
  - font size;
  - padding.
- Revisit `plugins/slideRenderer.tsx` `SlideBlockOptions`:
  - either reuse the same slide option panel body plus core style helper;
  - or keep it renderer-local but share the exact slide controls component used by
    `slidesPlugin.optionPanels`.
- Ensure the slide overview still uses renderer-local placement and mode-specific visibility. The
  extraction should not force the normal block-row option host into slide overview layout.

Exit criteria:

- Core style controls are still available in normal block option menus.
- Slide overview options remain visible and functional.
- Duplicated slide/style option JSX is either removed or explicitly justified as renderer-local
  layout code.

## Phase 6: Cleanup And Ownership Checks

Remove transitional adapters and stale imports.

Work items:

- Delete unused `declarationOptionPanel(...)` and `structuralOptionPanels(...)` uses where all
  panels are real. Keep the helpers only if other placeholder declarations remain intentional.
- Remove the empty `linkPreviewPlugin` `options:preview` declaration unless a later requirement adds
  a real preview option body.
- Audit option-related imports in `BlockRichTextEditor.tsx` and remove feature-specific option
  metadata types no longer needed by the host.
- Audit command handlers that currently check `context.registry.optionPanels.has(...)`. Decide
  whether these should instead check block type and command ownership, because command availability
  should not necessarily depend on the option-panel UI being registered.
- Update registry/default-preset tests so they assert executable option panels for bundled features.
- Update the implementation log with the final ownership map and any deferred cleanup.

Exit criteria:

- `BlockRichTextEditor.tsx` has no central bundled feature option-panel branches.
- Bundled feature option bodies live in their owning plugin modules.
- Remaining central option code is limited to host frame behavior and core block styles.

## Remaining Open Questions

1. Should plugin command handlers continue gating option mutations with
   `context.registry.optionPanels.has(...)`? Recommended: no long term. A command should be
   available because its plugin command is registered; the option panel is only one UI surface.

2. Should core block style controls remain hard-coded in the host or be represented as a core
   option-panel contribution? Recommended for this step: keep them host-owned, but factor the JSX so
   slide overview can reuse it.

3. Should slide overview use the same option-panel renderer as normal block rows? Recommended:
   share the option body components and command ids, but keep the overview-specific popover
   placement in `slideRenderer.tsx`.

4. Are option-panel body components considered public plugin APIs? Recommended: no. Keep them
   internal until the public export audit.

## Verification Targets

- `npm run typecheck -- --pretty false`
- `npm exec vitest -- run src/block-editor/plugins/simpleBlockPlugins.test.ts src/block-editor/plugins/structuralPlugins.test.ts src/block-editor/plugins/code.test.ts`
- `npm exec vitest -- run src/block-editor/defaultBlockEditorPlugins.test.ts src/block-editor/plugins/registry.test.ts`
- Focused app tests for block option menus in `examples/block-rich-text/src/App.test.tsx`
- A full `examples/block-rich-text/src/App.test.tsx` run after the central branches are removed
