# Plan 5: Metadata Model Narrowing

## Goal

Finish step 5 from `remaining-work.md`: narrow the central metadata model so bundled block metadata
is owned by the plugins that define those blocks, while core editor code depends only on metadata
shape it actually needs.

The target shape is:

- core editor helpers know about timestamped metadata and the core paragraph block;
- bundled plugins own their metadata types, validators, default factories, and timestamp-preserving
  update helpers;
- the default preset exposes a composed bundled metadata type;
- `RichBlockMeta` remains only as a compatibility alias or legacy name, not the central place where
  every bundled block type must be edited;
- public editor genericity is an explicit decision, not an accidental mismatch between generic
  helper types and a concrete `BlockRichTextEditor` implementation.

This plan assumes steps 1 through 4 are complete:

- renderer execution is registry-backed;
- command execution routes through plugin command handlers;
- clipboard capability and serialization are registry-backed;
- option-panel bodies are plugin-owned.

## Recommended Decision

For this step, make the metadata model modular and make core/helper APIs generic where practical,
but keep the existing `BlockRichTextEditor` product surface specialized to the default bundled
editor unless the implementation proves the remaining host services are already feature-neutral.

Reasoning:

- the actual `BlockRichTextEditor.tsx` implementation is currently concrete over `RichBlockMeta`;
- several host render services still expose bundled concepts such as table, slide, poll, image,
  annotation, and core block-style services;
- making the React host honestly generic in the same pass would mix metadata extraction with a much
  larger feature-service extraction;
- a composed default metadata type plus compatibility alias preserves current users while removing
  the central union as the only source of bundled metadata truth.

If the team wants custom plugin metadata to be first-class in the React editor immediately, treat
Phase 6 as required instead of optional. Otherwise Phase 6 should end with a deliberate follow-up
issue for a generic editor host.

## Non-Goals

- Do not rename `legacyRichText*` internals in this pass. That is step 6.
- Do not perform the root public export audit in this pass. Step 5 may add compatibility exports,
  but step 7 decides the final public surface.
- Do not redesign the document JSON format or rich clipboard MIME format.
- Do not move feature command/render logic again unless it is necessary to move the metadata type
  and validators to the owning plugin.
- Do not introduce a catch-all `{type: string}` metadata arm into the default bundled union just to
  appear extensible. Unknown metadata should be handled through generic APIs and registry
  validation, not by weakening the bundled type.
- Do not make block styles plugin-owned unless a concrete owner is introduced. `block.style` is a
  CRDT/core field today, so style helpers can remain core but should move out of bundled metadata
  modules if needed.

## Current Source Shape

The code already has some generic metadata groundwork:

- `TimestampedBlockMeta` is the CRDT-level constraint.
- `plugins/metadata.ts` defines `CoreBlockMeta`, `coreParagraphMeta(...)`,
  `validateBlockEditorMeta(...)`, and `blockEditorMetaWithTs(...)`.
- registry/plugin types are mostly generic over `Meta extends TimestampedBlockMeta`.
- compatibility checks validate document block types against `registry.blockTypes`.

The central bundled union is still dominant:

- `blockMeta.ts` defines `RichBlockMeta` and most bundled metadata-adjacent helpers:
  - code preview metadata types and helpers;
  - image size types;
  - poll metadata types;
  - columns, slide deck, and slide metadata types;
  - block style helper types;
  - `paragraphMeta(...)`;
  - `sameTypeWithTs(...)`;
  - feature type guards such as `isSlideBlock(...)`.
- `defaultBlockEditorPlugins.ts` is typed as `readonly BlockEditorPlugin<RichBlockMeta>[]`.
- `BlockRichTextEditor.tsx`, `BlockEditorReplica`, command context creation, render-tree helpers,
  and many service types are concrete over `RichBlockMeta`.
- `blockCommands.ts`, `multiSelectionCommands.ts`, `clipboard.ts`, `blockTypeHelpers.ts`, and the
  example document import/export path all use `RichBlockMeta`.
- plugin modules import their metadata types from `blockMeta.ts` even when the metadata is now
  owned by that plugin at runtime.
- `types.ts` contains generic public-looking editor types, but the exported concrete component
  props from `BlockRichTextEditor.tsx` are not generic. This mismatch should be resolved or made
  clearly transitional.

## Design Direction

Separate three concepts that are currently conflated:

1. Core metadata:

   ```ts
   type CoreBlockMeta = {type: 'paragraph'; ts: HLC};
   ```

   Core owns paragraph fallback creation, plain text editing defaults, and generic timestamp
   handling. Core should not know about headings, polls, slides, images, or other bundled feature
   metadata.

2. Bundled/default metadata:

   ```ts
   type DefaultBlockEditorMeta =
       | CoreBlockMeta
       | HeadingBlockMeta
       | ListItemBlockMeta
       | TodoBlockMeta
       | QuoteBlockMeta
       | CodeBlockMeta
       | CalloutBlockMeta
       | IngredientBlockMeta
       | TableBlockMeta
       | ColumnsBlockMeta
       | SlideDeckBlockMeta
       | SlideBlockMeta
       | PollBlockMeta
       | ImageBlockMeta
       | LinkPreviewBlockMeta;
   ```

   The exact type names can vary, but the union should be composed from owning plugin exports.
   `RichBlockMeta` can temporarily alias `DefaultBlockEditorMeta` for compatibility.

3. Generic plugin metadata:

   Generic helpers should accept `Meta extends TimestampedBlockMeta` and use registry block type
   specs for validation and `withTs(...)` updates. Custom metadata should be valid in generic
   registry/helper paths without requiring edits to a central bundled union.

## Phase 0: Baseline And Ownership Inventory

Build a precise inventory before moving type definitions.

Work items:

- List all imports of `RichBlockMeta` and group them by why they need it:
  - true bundled metadata ownership;
  - core text/selection helper that only needs `TimestampedBlockMeta`;
  - block style helper that does not need bundled metadata;
  - command/render helper that still branches on bundled metadata;
  - test or example fixture;
  - public export compatibility.
- Record current metadata owners:
  - paragraph -> core metadata helper;
  - heading -> `headingsPlugin`;
  - list item -> `listsPlugin`;
  - todo -> `todosPlugin`;
  - blockquote -> `quotePlugin`;
  - code -> `codePlugin`;
  - callout -> `calloutsPlugin`;
  - recipe ingredient -> `ingredientsPlugin`;
  - table -> `tablePlugin`;
  - columns -> `columnsPlugin`;
  - slide deck and slide -> `slidesPlugin`;
  - poll -> `pollsPlugin`;
  - image -> `imagesPlugin`;
  - preview -> `linkPreviewPlugin`.
- Identify central helpers that can become generic without behavior changes:
  - `charUtils.ts`;
  - `localTextOps.ts`;
  - retained selection helpers that do not need table-specific selection logic;
  - selection-set helpers that can use registry selection plugins;
  - core block style helpers.
- Identify helpers that should stay default/bundled for now:
  - default block type menu helpers;
  - bundled fixture import/export;
  - feature-specific command primitives that still create table/columns/slides/polls/images.
- Add or extend type-focused tests:
  - a custom registry with `{type: 'card'; title: string; ts: string}` validates and timestamps
    metadata through plugin block type specs;
  - generic helpers do not import `RichBlockMeta`;
  - default preset still validates every bundled metadata type through registered plugin specs.

Exit criteria:

- Every `RichBlockMeta` import has a target category.
- There is a clear list of files that should be generic, default-only, or plugin-owned.
- Type tests lock in registry-backed validation and timestamp behavior for custom metadata.

## Phase 1: Establish The New Metadata Modules

Create the module structure before moving call sites.

Work items:

- Keep or move core paragraph metadata into a core-facing module:
  - reuse `plugins/metadata.ts` if that remains the right home;
  - or introduce a small `coreBlockMeta.ts` that exports `CoreBlockMeta`, `coreParagraphMeta(...)`,
    and core metadata predicates, then re-export from `plugins/metadata.ts`.
- Introduce a default preset metadata module, likely `defaultBlockEditorMeta.ts`, that composes the
  bundled metadata union from plugin-owned types.
- Change `blockMeta.ts` into a compatibility/re-export layer, or split it into:
  - `defaultBlockEditorMeta.ts` for the default union;
  - `blockStyle.ts` for core block style helpers;
  - plugin-owned metadata modules for feature metadata;
  - compatibility exports for old names.
- Add a compatibility alias:

  ```ts
  export type RichBlockMeta = DefaultBlockEditorMeta;
  ```

  Keep this alias for at least this pass to reduce public churn.
- Resolve the naming choice before large moves:
  - recommended new type name: `DefaultBlockEditorMeta`;
  - acceptable alternatives: `DefaultRichBlockMeta`, `BundledBlockEditorMeta`.

Exit criteria:

- New modules exist with no behavioral changes.
- `RichBlockMeta` can be mechanically replaced in internal code later without changing public
  behavior.
- The default preset has a named metadata type that is not defined as one giant central union in
  `blockMeta.ts`.

## Phase 2: Move Plugin-Owned Metadata Definitions

Move metadata types and validation helpers to owning plugins, one family at a time.

Work items:

- Simple text-like blocks:
  - `HeadingBlockMeta` and heading level validation -> `headingsPlugin`;
  - `ListItemBlockMeta` and list kind validation -> `listsPlugin`;
  - `TodoBlockMeta` -> `todosPlugin`;
  - `QuoteBlockMeta` -> `quotePlugin`;
  - `IngredientBlockMeta` -> `ingredientsPlugin`.
- Rich single-block features:
  - `CodeBlockMeta`, `CodePreviewKind`, and code preview metadata helpers -> `codePlugin` or a
    code-adjacent metadata module;
  - `CalloutBlockMeta` and callout kind validation -> `calloutsPlugin`;
  - `ImageBlockMeta` and `ImagePresentationSize` validation -> `imagesPlugin`;
  - `LinkPreviewBlockMeta` and `PreviewMetadata` validation -> `linkPreviewPlugin`.
- Structural features:
  - `TableBlockMeta` -> `tablePlugin`;
  - `ColumnsBlockMeta` and `ColumnsDisplayMode` -> `columnsPlugin`;
  - `SlideDeckBlockMeta`, `SlideBlockMeta`, slide size/footer/transition helpers -> `slidesPlugin`;
  - `PollBlockMeta`, poll vote types, and poll option validators -> `pollsPlugin`.
- Update each plugin `blockTypes` declaration so its `validate(...)`, `isMeta(...)`, `create(...)`,
  and `withTs(...)` logic lives next to the metadata type.
- Prefer small adjacent `*Meta.ts` modules when moving types directly into a `.tsx` renderer or a
  command-heavy plugin module would create cycles.
- Keep runtime validators stable. This is a type/model migration, not a document format migration.

Exit criteria:

- Adding a new bundled block type no longer requires editing a central `RichBlockMeta` union.
- Each default plugin exports its metadata type or an intentionally internal metadata alias.
- `defaultBlockEditorMeta.ts` composes the bundled union from plugin-owned metadata exports.

## Phase 3: Replace Central Timestamp And Factory Logic

Stop using `sameTypeWithTs(...)` as the bundled metadata authority.

Work items:

- Replace central `sameTypeWithTs(...)` use in generic paths with
  `blockEditorMetaWithTs(registry, meta, ts)`.
- Ensure every bundled block type spec supplies `withTs(...)` where shallow `{...meta, ts}` is not
  sufficient or where explicit copying is useful:
  - poll votes should preserve merge semantics and copy vote maps only where needed;
  - code should preserve preview/language metadata;
  - slides should preserve size/footer/title/transition metadata;
  - image and preview should preserve resource ids and metadata.
- Move default factories to owner modules:
  - default paragraph -> core;
  - default rating poll -> polls;
  - default slide deck and slide -> slides;
  - columns factories -> columns;
  - image/preview factories -> images/link preview where needed.
- Update block type conversion helpers to use registry block type specs where possible:
  - simple metadata creation should call plugin `create(...)` or a plugin command;
  - richer structural conversions can stay command-owned in the plugin modules.
- Keep compatibility exports for old factory names if tests or downstream imports still use them.

Exit criteria:

- Generic timestamp refresh does not import bundled metadata helpers.
- Plugin block type specs are the source of metadata validation and timestamp update behavior.
- Default block creation is either core paragraph creation or plugin-owned feature creation.

## Phase 4: Genericize Core Helpers

Narrow central helper modules to the metadata shape they really need.

Work items:

- Convert core text helpers to `Meta extends TimestampedBlockMeta`:
  - `charUtils.ts`;
  - `localTextOps.ts`;
  - any text-only functions in `blockCommands.ts` that do not inspect `meta.type`.
- Convert registry-backed selection helpers where practical:
  - initial core selection can depend only on visible/editable block ids;
  - registry-backed retain/resolve/compare helpers should be generic over `Meta`;
  - table-cell selection can remain table-plugin/default typed until its remaining assumptions are
    isolated.
- Move block style helpers out of the bundled metadata module:
  - `RichBlockStyleAttribute`;
  - `RichBlockStyleSize`;
  - `normalizeRichBlockStyleValue(...)`;
  - `documentStyleFromBlockStyle(...)`;
  - `richBlockStyleValue(...)`.
- Rename style types only if the churn is worth it. A low-churn path is to keep old exported type
  names as aliases over new core names:

  ```ts
  export type RichBlockStyleAttribute = BlockEditorStyleAttribute;
  ```

- Split default-only helpers from generic helpers:
  - `blockTypeHelpers.ts` can remain default-preset UI logic;
  - core editor utilities should not import default block type menu values.

Exit criteria:

- Core text and style helpers no longer import `RichBlockMeta`.
- Default-preset helpers are clearly named or located as default-preset helpers.
- Type errors identify remaining true feature ownership rather than accidental central coupling.

## Phase 5: Move Remaining Bundled Metadata Branches To Plugins

After the type definitions move, remove central branches whose only purpose is bundled metadata
knowledge.

Work items:

- Audit `blockCommands.ts` and `multiSelectionCommands.ts` for functions that still construct or
  narrow bundled metadata:
  - if the function is a reusable text primitive, make it generic;
  - if the function creates/updates a feature block, move it next to the owning plugin or expose it
    as an internal plugin helper;
  - if the function is still used by multiple plugins, keep it internal but parameterize the
    feature-specific metadata factory.
- Audit `clipboard.ts` for remaining hard-coded bundled metadata validation that should now be
  delegated to clipboard block hooks or registry block type specs.
- Audit `BlockRichTextEditor.tsx` for metadata-specific branches:
  - leave host UI state and service wiring in place if the editor remains default-specialized;
  - move feature metadata decisions into plugin commands/renderers when the branch no longer needs
    host state;
  - keep unsupported/custom block fallback rendering basic and registry-driven.
- Audit `virtualParents.ts` and CRDT config helpers:
  - annotation virtual parents should be annotation-plugin owned;
  - table virtual parent helpers should be table-plugin owned;
  - default CRDT config can compose plugin hooks through the registry.
- Update example document import/export to import metadata types and validators from the owning
  plugin modules or the composed default metadata module, not from a monolithic central union.

Exit criteria:

- Remaining central `meta.type` switches are either core paragraph/default UI concerns or explicitly
  default-preset concerns.
- Plugin-owned features do not need central metadata edits when their metadata changes.
- Compatibility checks still report missing registered block types, marks, inline embeds, selection
  types, and code preview renderers.

## Phase 6: Decide And Implement The React Editor Boundary

Make the public component boundary honest.

Recommended low-churn path for this pass:

- Type `BlockRichTextEditor`, `BlockEditorReplica`, and related implementation props with
  `DefaultBlockEditorMeta` instead of `RichBlockMeta`.
- Keep `RichBlockMeta` as a compatibility alias.
- Remove or rename the generic-looking exported editor prop types from `types.ts` if they imply the
  current concrete component accepts arbitrary metadata.
- Document internally that the default React editor is a default-preset editor until a generic host
  is intentionally introduced.

Full generic path, if chosen:

- Make `BlockRichTextEditorProps<Meta extends TimestampedBlockMeta = DefaultBlockEditorMeta>` real
  in `BlockRichTextEditor.tsx`.
- Make `BlockEditorReplica<Meta>`, command submission, render tree construction, and registry
  creation generic over `Meta`.
- Replace every remaining default feature service in the host with either:
  - a registry/plugin service;
  - a generic optional capability;
  - or a default-preset-only adapter layered outside the generic host.
- Ensure a registry containing a custom block type can:
  - validate metadata;
  - render through a custom block renderer;
  - update timestamps through `withTs(...)`;
  - serialize/deserialize clipboard data through plugin hooks;
  - avoid default block menu conversions for unknown block types.

Exit criteria:

- Public TypeScript types no longer suggest unsupported generic behavior.
- If the low-churn path is chosen, default editor types consistently use `DefaultBlockEditorMeta`.
- If the generic path is chosen, there is a passing custom metadata integration test against the
  real component or a focused host harness.

## Phase 7: Compatibility Cleanup And Migration Notes

Remove dead aliases only after internal call sites have moved.

Work items:

- Keep these compatibility exports for the rest of this pass unless there is a strong reason to
  break them:
  - `RichBlockMeta`;
  - old metadata factory names such as `paragraphMeta(...)`;
  - old block style type names.
- Update tests to prefer new names for new code:
  - `DefaultBlockEditorMeta`;
  - `coreParagraphMeta(...)` or the chosen core paragraph factory;
  - plugin-owned metadata types.
- Add a short implementation-log section with:
  - final metadata owner map;
  - any helpers intentionally left default-preset central;
  - any public aliases kept for compatibility;
  - the React editor boundary decision.
- Leave root export pruning to step 7, but note any duplicate/conflicting exports discovered during
  this pass.

Exit criteria:

- No compatibility alias is required by internal code except where explicitly retained for public
  API stability.
- New internal code imports metadata from the owner module or the default composed metadata module.
- Follow-up export cleanup has a concrete list of names to keep, deprecate, or remove.

## Open Questions

1. Should the real React editor become generic in this step?

   Recommendation: not by default. First make metadata ownership modular and core helpers generic.
   Then decide whether the remaining host services are neutral enough for a real generic component.

2. What should the composed bundled metadata type be named?

   Recommendation: `DefaultBlockEditorMeta`. It matches `defaultBlockEditorPlugins` and avoids
   preserving "rich text" as the primary concept.

3. Should `RichBlockMeta` remain public?

   Recommendation: keep it as a compatibility alias for at least one release or one follow-up
   cleanup pass. Prefer new internal imports from `DefaultBlockEditorMeta`.

4. Where should plugin metadata types live?

   Recommendation: export small metadata types from owning plugin modules when there is no cycle;
   otherwise use adjacent `*Meta.ts` modules imported by the plugin and by the default metadata
   composer.

5. Should block style helpers move out of `blockMeta.ts`?

   Recommendation: yes. `block.style` is core CRDT/editor data, not bundled block metadata. Keep
   old names as aliases if public imports rely on them.

6. Is paragraph the only core block type?

   Recommendation: yes for this pass. Blocks such as quote, list item, code, and callout are
   default plugin features, not core.

7. How should unknown/custom block types behave in the default editor?

   Recommendation: compatibility checks should report missing plugin support before normal editing.
   If unsupported metadata reaches rendering anyway, show a stable fallback editable block rather
   than weakening the default metadata union.

8. Should document import/export become plugin-extensible during this step?

   Recommendation: no. The example document format can remain default-preset-aware, but it should
   import validators/factories from plugin-owned metadata modules after they move.

9. Should clipboard payload metadata become generic now?

   Recommendation: only where existing clipboard hooks require it. Do not redesign the payload
   envelope; use registry block validators and plugin clipboard hooks to avoid central bundled
   metadata knowledge.

10. Should default block type menu values move into plugins?

    Recommendation: not in this pass unless it blocks metadata ownership. The menu is default UI
    composition and can be cleaned up during the public export/default preset audit.

## Verification Targets

- `npm run typecheck -- --pretty false`
- `npm exec vitest -- run src/block-editor/plugins/metadata.test.ts src/block-editor/plugins/compatibility.test.ts src/block-editor/plugins/registry.test.ts`
- `npm exec vitest -- run src/block-editor/defaultBlockEditorPlugins.test.ts src/block-editor/plugins/legacyRichTextBlocks.test.ts`
- `npm exec vitest -- run src/block-editor/clipboard.test.ts src/block-editor/plugins/simpleBlockPlugins.test.ts src/block-editor/plugins/structuralPlugins.test.ts src/block-editor/plugins/code.test.ts`
- `npm exec vitest -- run examples/block-rich-text/src/documentFormat.test.ts examples/block-rich-text/src/blockCommands.test.ts examples/block-rich-text/src/multiSelectionCommands.test.ts examples/block-rich-text/src/undoHistory.test.ts`
- A focused custom-metadata type test or harness proving registry validation and timestamp updates
  do not require editing `DefaultBlockEditorMeta`.
- A full `examples/block-rich-text/src/App.test.tsx` run after internal imports stop depending on
  the compatibility `RichBlockMeta` name.
