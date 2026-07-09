# Plan 3: Clipboard Ownership

## Goal

Finish step 3 from `remaining-work.md`: move clipboard feature knowledge out of the central
clipboard/paste implementation and into the plugins that own those features.

The target shape is:

- core clipboard code owns selection slicing, block ordering, MIME wrapping, payload parsing, and
  hook orchestration;
- plugins own how their marks, inline embeds, block metadata, resources, and selection scopes
  serialize to and deserialize from clipboard payloads;
- `BlockRichTextEditor.tsx` and annotation body rendering keep browser event and host integration
  responsibilities, but stop deriving clipboard behavior from renderer availability or central
  feature switches.

This plan assumes steps 1 and 2 are complete:

- renderer execution has moved behind plugin renderers;
- command execution is routed through the registry, with many bundled command handlers already
  plugin-owned.

## Non-Goals

- Do not redesign the public rich clipboard MIME format unless a hook migration cannot preserve the
  existing shape. Prefer keeping `RichClipboardPayload.version === 1`.
- Do not make `RichBlockMeta` generic over plugin metadata in this pass. Clipboard hook types can be
  generic, but the bundled editor can continue using `RichBlockMeta` until the metadata narrowing
  milestone.
- Do not implement arbitrary HTML import. Continue using the embedded Umkehr rich payload from
  `text/html` when present, then fall back to plain text.
- Do not move async browser clipboard APIs into plugins. Browser `ClipboardEvent`,
  `navigator.clipboard`, file paste detection, and host callbacks stay in the editor host.
- Do not use clipboard hooks as a command system. Clipboard hooks may produce ops and resource
  records, but command routing remains owned by the command extraction work.
- Do not make all clipboard helper functions public. Keep new hook helpers internal unless the later
  public export audit promotes them.

## Current Source Shape

`src/block-editor/plugins/types.ts` already declares `BlockEditorClipboardHooks`, and the registry
collects plugin `clipboard` contributions into `registry.clipboard`. The hook shape is currently too
small and mostly unused:

```ts
export type BlockEditorClipboardHooks<Meta> = {
    id: string;
    pluginId?: BlockEditorPluginId;
    serialize?(context: {state: CachedState<Meta>}): JsonValue | undefined;
    deserialize?(context: {state: CachedState<Meta>; data: JsonValue}): Array<Op<Meta>>;
};
```

The actual behavior is still central:

- `clipboard.ts` owns `RichClipboardPayload`, parsing, inline feature filtering, block feature
  filtering, rich payload serialization, HTML serialization, plain-text serialization, table TSV
  serialization, annotation graph collection, image attachment filtering, and all mark-specific
  clipboard data validation.
- `multiSelectionCommands.ts` owns rich paste insertion, pasted block metadata updates, pasted style
  updates, mark application, annotation id remapping, annotation body import, and table-cell paste
  behavior.
- `BlockRichTextEditor.tsx` derives clipboard availability from renderers:
  - inline support comes from `registry.inlineRenderers`;
  - block support comes from `registry.blockRenderers`;
  - table clipboard support is gated by `registry.commands.has('table:clipboard')`;
  - image attachment merge and block-link paste behavior are central branches.
- `plugins/annotationRenderer.tsx` duplicates inline clipboard feature derivation for annotation
  body copy/paste.
- Placeholder clipboard declarations exist for images, link previews, and recipe ingredients:
  - `imagesPlugin.clipboard = [{id: 'clipboard:image'}]`;
  - `linkPreviewPlugin.clipboard = [{id: 'clipboard:preview'}]`;
  - `ingredientsPlugin.clipboard = [{id: 'clipboard:recipe-ingredient'}]`.
- Table clipboard is currently represented by a no-op command id, `table:clipboard`, rather than a
  clipboard hook.
- Basic marks, links, math, inline date embeds, and annotations do not yet declare executable
  clipboard ownership.

## Design Direction

Keep the payload envelope stable and move feature decisions behind hook dispatch.

The core layer should still be responsible for:

- resolving retained selections;
- slicing text ranges and block-level selections into ordered fragments;
- embedding/parsing `BLOCK_RICH_TEXT_MIME` and the HTML comment payload;
- writing `text/plain`, `text/html`, and `text/tab-separated-values`;
- composing hook output into a single payload;
- providing conservative fallbacks for unsupported features.

Plugins should be responsible for:

- whether a mark, inline embed, block type, resource, or selection type is supported;
- how supported feature data is represented in a clipboard fragment;
- how feature data is rendered to plain text and HTML;
- how pasted feature data is validated and transformed into CRDT ops;
- how related resources such as image attachments and annotation body blocks are copied and
  imported.

The main API change should be an executable clipboard hook contract, likely split by concern rather
than one broad `serialize`/`deserialize` pair. A possible direction:

```ts
type BlockEditorClipboardHooks<Meta> = {
    id: string;
    pluginId?: BlockEditorPluginId;

    marks?: readonly BlockEditorClipboardMarkHook<Meta>[];
    inlineEmbeds?: readonly BlockEditorClipboardInlineEmbedHook<Meta>[];
    blocks?: readonly BlockEditorClipboardBlockHook<Meta>[];
    resources?: readonly BlockEditorClipboardResourceHook<Meta>[];
    selections?: readonly BlockEditorClipboardSelectionHook<Meta>[];
};
```

The exact names can change during implementation, but the important point is that hook dispatch is
scoped. A links hook should not need to know about image attachments, and a table selection hook
should not need to know how math marks serialize.

## Phase 0: Baseline And Inventory

Build a precise inventory before changing the hook contract.

Work items:

- List every feature-specific branch in `clipboard.ts` and `multiSelectionCommands.ts`, grouped by
  owning plugin:
  - basic boolean marks;
  - links and block-link paste;
  - math marks;
  - inline date embeds;
  - annotations and annotation body blocks;
  - images and serialized attachments;
  - link previews;
  - recipe ingredients;
  - table-cell selections and TSV;
  - block styles;
  - headings, quote, code, list items, and other HTML tag choices.
- Decide which behavior is core and which plugin should own each branch. Suggested ownership:
  - core: paragraph fallback, plain text slicing, block style attributes, payload envelope;
  - basic marks plugin: bold/italic/strikethrough/underline mark payload and HTML wrappers;
  - links plugin: link mark payload, HTML wrapper, block-link paste behavior;
  - math plugin: math mark payload and HTML wrapper;
  - inline date plugin: date embed payload, plain text, HTML wrapper, paste mark op;
  - annotations plugin: annotation mark payload, related body blocks, id remapping, body import;
  - images plugin: image block metadata resource collection and attachment merge data;
  - link preview plugin: preview block metadata and HTML rendering;
  - ingredients plugin: ingredient HTML highlighting;
  - table plugin: table selection serialization, TSV, and table-cell paste behavior.
- Record current tests that must keep passing:
  - `src/block-editor/clipboard.test.ts`;
  - annotation body copy/paste tests in `examples/block-rich-text/src/App.test.tsx`;
  - table copy/paste tests in `examples/block-rich-text/src/App.test.tsx`;
  - default registry tests that should assert executable clipboard hook registration.
- Add focused regression tests before migration where coverage is weak:
  - a registry without `linksPlugin` strips link marks on copy and paste;
  - a registry without `inlineDatePlugin` strips date embeds on copy and paste;
  - a registry without `imagesPlugin` degrades pasted image fragments and does not merge image
    attachments;
  - a registry without `tablePlugin` does not serialize table-cell TSV;
  - annotation copy still carries nested annotation body blocks when annotations are registered.

Exit criteria:

- There is a written ownership inventory in the implementation log.
- Every central branch has a target owner or is explicitly left in core.
- New tests fail only where they intentionally capture plugin-owned behavior not yet implemented.

## Phase 1: Clipboard Hook Contract And Core Orchestrator

Replace the placeholder hook shape with an API that can express the current bundled clipboard
behavior without giving plugins direct browser event ownership.

Work items:

- Move shared clipboard payload types into a dependency-safe module if needed. `plugins/types.ts`
  should not create a hard runtime cycle with `clipboard.ts`. A likely split is:
  - `clipboardTypes.ts` for payload, fragment, mark, resource, and hook-facing types;
  - `clipboard.ts` for parsing, serialization orchestration, and HTML/plain text helpers.
- Expand `BlockEditorClipboardHooks` into scoped hook types. Minimum hook families:
  - mark hooks for run marks;
  - inline embed hooks for embeds carried by the embed mark;
  - block hooks for block metadata, fragment HTML, and paste metadata;
  - resource hooks for attachments and related graph data;
  - selection hooks for non-range selections such as table cells.
- Add registry helpers that produce a clipboard capability plan from `registry.clipboard`, not from
  renderers or commands.
- Keep unsupported behavior conservative:
  - unsupported marks are omitted;
  - unsupported inline embeds become plain text where possible;
  - unsupported block metadata degrades to paragraph metadata;
  - unsupported resources are dropped;
  - unsupported selection types produce no rich payload unless core can safely serialize them as
    normal ranges.
- Add registry tests:
  - duplicate clipboard hook ids still fail;
  - hook families can be registered by bundled plugins;
  - renderer availability no longer implies clipboard availability.

Exit criteria:

- `registry.clipboard` is the only source of plugin clipboard capability.
- Existing behavior can still be implemented through transitional central adapters.
- Typecheck passes before feature migrations start.

## Phase 2: Mark And Inline Embed Hooks

Move inline mark and inline embed serialization/deserialization into their owning plugins.

Work items:

- Add mark hooks for `basicMarksPlugin`:
  - serialize boolean marks from formatted runs;
  - apply pasted boolean marks to destination ranges;
  - wrap HTML using `strong`, `em`, `s`, and `u`.
- Add a links mark hook:
  - serialize link marks with href data;
  - validate pasted href data;
  - apply pasted link marks;
  - render link HTML.
- Add a math mark hook:
  - serialize inline/display math mode;
  - validate pasted math data;
  - apply pasted math marks using existing math mark helpers;
  - render math HTML attributes.
- Add an inline-date embed hook:
  - serialize date embed data;
  - convert copied embed characters to date plain text;
  - render date embed HTML;
  - apply pasted embed marks.
- Replace `ClipboardInlineFeatureSet`, `NormalizedClipboardInlineFeatureSet`, and
  `inlineClipboardFeaturesFromRegistry(...)` with registry clipboard plans in both
  `BlockRichTextEditor.tsx` and `plugins/annotationRenderer.tsx`.
- Keep annotation marks out of this phase unless the hook contract needs the placeholder to avoid
  duplicate work in Phase 5.

Exit criteria:

- Copying and pasting basic marks, links, math, and inline date embeds is controlled by clipboard
  hooks, not renderer presence.
- Removing one of those plugins removes that feature from copied/pasted rich payloads.
- `clipboard.ts` no longer directly imports `LINK_MARK`, `MATH_MARK`, or the inline date embed
  registry only to decide feature support.

Verification:

- `npm run typecheck -- --pretty false`
- `npm exec vitest -- run src/block-editor/clipboard.test.ts src/block-editor/plugins/basicMarks.test.ts src/block-editor/plugins/inlinePlugins.test.ts src/block-editor/plugins/code.test.ts`
- Focused app tests for link, math/code/date copy-paste behavior if existing coverage is not
  enough.

## Phase 3: Block Metadata, Plain Text, And HTML Hooks

Move block-specific clipboard behavior into block-owning plugins while leaving core responsible for
fragment ordering and fallback paragraph metadata.

Work items:

- Add block clipboard hooks for bundled block metadata:
  - headings own heading HTML tag choice;
  - quote owns blockquote HTML;
  - code owns preformatted HTML choice;
  - lists own list-item HTML choice, if list clipboard semantics remain plain fragment based;
  - link preview owns preview HTML and preview metadata validation;
  - ingredients owns ingredient-specific HTML highlighting;
  - images owns image block fragment support but not attachment resource import yet;
  - table owns table metadata support separately from table-cell selection behavior.
- Replace `ClipboardBlockFeatureSet` and `blockRenderFeaturesFromRegistry(...)` with block clipboard
  capability checks.
- Move block metadata validation for parsed fragments behind registered block hooks where possible.
  Until the metadata narrowing milestone, keep `RichBlockMeta` validation as the central safety net,
  but require registered support before preserving non-core metadata on paste.
- Keep block style clipboard behavior in core for this pass unless there is a clear feature owner
  for `block.style`.
- Preserve current HTML output unless a plugin-specific hook intentionally improves it.

Exit criteria:

- Pasting unsupported block metadata no longer depends on renderer availability.
- `htmlTagForMeta(...)`, preview-specific HTML, and ingredient highlighting are no longer central
  feature switches.
- Image, preview, and ingredient placeholder clipboard declarations become executable.

Verification:

- `npm run typecheck -- --pretty false`
- `npm exec vitest -- run src/block-editor/clipboard.test.ts src/block-editor/defaultBlockEditorPlugins.test.ts src/block-editor/plugins/structuralPlugins.test.ts`
- Focused app tests for preview/image/ingredient copy-paste if available.

## Phase 4: Image Attachment Resource Hooks

Move image attachment collection and merge decisions into the images plugin.

Work items:

- Add a resource hook shape that can:
  - inspect fragments selected for copy;
  - copy related resource data from host-provided resources;
  - filter resources when unsupported on paste;
  - report resources that the host must merge before document ops run.
- Keep the existing `attachments?: SerializedImageAttachment[]` payload field for compatibility
  unless a generic resource envelope is required. A compatibility adapter can treat image
  attachments as the first resource hook.
- Update `serializeSelectionToClipboardPayload(...)` so it no longer receives raw image attachments
  as an image-specific argument. Prefer a host resource snapshot keyed by resource type, or a narrow
  image resource provider attached to the clipboard context while the API is still internal.
- Update `BlockRichTextEditor.tsx` paste flow so `onMergeSerializedAttachments(...)` is triggered
  from resource hook output, not from central `filteredRich.attachments` checks.
- Add tests for:
  - copying image blocks includes only referenced attachments;
  - unsupported images drop attachments;
  - supported image paste merges attachments before image blocks are inserted.

Exit criteria:

- Image attachment filtering is owned by `imagesPlugin`.
- Central clipboard code no longer knows that image metadata uses `attachmentId`.
- Host code only performs resource merge effects returned by clipboard orchestration.

Verification:

- `npm run typecheck -- --pretty false`
- `npm exec vitest -- run src/block-editor/clipboard.test.ts examples/block-rich-text/src/App.test.tsx -t "image"`

## Phase 5: Annotation Graph Hooks

Move annotation mark serialization and related annotation body import into the annotations plugin.

Work items:

- Add an annotation mark hook:
  - serialize annotation mark refs;
  - validate annotation mark data;
  - render annotation HTML wrappers;
  - apply pasted annotation marks with destination id remapping.
- Add an annotation resource or graph hook:
  - collect annotation body blocks for copied refs;
  - recursively collect nested annotation refs inside body blocks;
  - serialize body block fragments using the shared clipboard orchestrator;
  - import fresh annotation body blocks on paste;
  - preserve the existing behavior of reusing destination annotation ids when the referenced
    annotation already exists.
- Remove annotation-specific logic from `clipboard.ts`:
  - `collectAnnotations(...)`;
  - `bodyFragmentsForAnnotation(...)`;
  - `ClipboardAnnotationRef` validation, unless moved to annotation-owned clipboard types.
- Remove annotation-specific paste logic from `multiSelectionCommands.ts`:
  - annotation id remapping;
  - annotation body import;
  - annotation-specific `clipboardMarkOp(...)` branch.
- Update annotation body renderer copy/paste to use the shared registry clipboard plan instead of
  its local inline feature derivation.

Exit criteria:

- Annotation clipboard data is included only when `annotationsPlugin` is registered.
- Nested annotation bodies still round trip.
- Central clipboard code only sees annotation graph data as plugin-owned related resources.

Verification:

- `npm run typecheck -- --pretty false`
- `npm exec vitest -- run src/block-editor/clipboard.test.ts src/block-editor/plugins/annotations.test.ts`
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx -t "annotation|copy|paste"`

## Phase 6: Table Selection Hooks

Replace `table:clipboard` command gating and table-specific central selection handling with a table
clipboard selection hook.

Work items:

- Add a selection clipboard hook for `table-cells` that can:
  - decide whether table-cell selections are copyable;
  - enumerate selected cell block ids through table selection helpers;
  - serialize TSV for the primary table-cell selection;
  - provide source selection metadata for paste;
  - handle table-cell rich paste modes currently in `pasteRichClipboardIntoBlockSelection(...)`.
- Move table TSV generation out of `clipboard.ts`.
- Move table-cell rich paste branches out of `multiSelectionCommands.ts`:
  - paste as cell children;
  - paste as full table row;
  - paste as full table column;
  - no-op behavior for unsupported table selection shapes.
- Replace the `registry.commands.has('table:clipboard')` check with table clipboard hook
  availability.
- Decide whether to remove the placeholder `table:clipboard` command id immediately or keep it as a
  temporary compatibility declaration until command cleanup.

Exit criteria:

- Table copy/paste behavior is gated by table clipboard hook registration.
- Central clipboard code can support unknown selection types by asking registered selection hooks,
  without table-specific imports.
- `table:clipboard` is removed or explicitly marked as transitional.

Verification:

- `npm run typecheck -- --pretty false`
- `npm exec vitest -- run src/block-editor/clipboard.test.ts src/block-editor/plugins/structuralPlugins.test.ts`
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx -t "table"`

## Phase 7: Host Integration And Cleanup

Remove transitional feature derivation and central fallback branches after the hooks own execution.

Work items:

- Replace editor host clipboard helpers with a single registry-backed orchestration path:
  - current selection to payload;
  - event payload writing;
  - rich payload filtering/import preparation;
  - resource merge effects;
  - paste ops and selection restoration.
- Share DataTransfer rich payload parsing between `BlockRichTextEditor.tsx` and
  `plugins/annotationRenderer.tsx`.
- Remove central feature-set functions:
  - `inlineClipboardFeaturesFromRegistry(...)`;
  - `blockRenderFeaturesFromRegistry(...)`, if no other code uses it;
  - `filterRichClipboardPayloadInlineFeatures(...)`, or make it a hook-plan utility;
  - `filterRichClipboardPayloadBlockFeatures(...)`, or make it a hook-plan utility.
- Remove stale imports from `clipboard.ts` and `multiSelectionCommands.ts` that point at bundled
  feature modules only for clipboard behavior.
- Keep small core fallbacks:
  - plain text paste;
  - paragraph metadata fallback;
  - style preservation for core block styles;
  - embedded rich-payload parsing and MIME wrapping.
- Update default preset smoke tests so the default plugin set registers all expected clipboard
  owners.

Exit criteria:

- Central clipboard modules no longer directly name bundled feature types except for core paragraph
  and transitional `RichBlockMeta` validation.
- Plugin presence, not renderer/command presence, controls rich clipboard feature support.
- Annotation body and main editor copy/paste paths use the same clipboard capability plan.

Final verification for the pass:

- `npm run typecheck -- --pretty false`
- `npm exec vitest -- run src/block-editor/clipboard.test.ts`
- `npm exec vitest -- run src/block-editor/plugins/registry.test.ts src/block-editor/defaultBlockEditorPlugins.test.ts src/block-editor/plugins/structuralPlugins.test.ts src/block-editor/plugins/annotations.test.ts`
- `npm exec vitest -- run examples/block-rich-text/src/App.test.tsx`

## Open Questions

1. Where should hook-facing clipboard types live?

   Recommendation: create a small `clipboardTypes.ts` for shared payload and hook-facing types, then
   keep orchestration in `clipboard.ts`. This avoids a runtime cycle between `plugins/types.ts` and
   clipboard implementation code.

2. Should the rich clipboard payload become generic now?

   Recommendation: no. Keep `RichClipboardPayload` specialized for the bundled editor until the
   metadata narrowing milestone. Design hook types generically enough that a later generic payload
   can be introduced without another full API rewrite.

3. Should image attachments remain a top-level `attachments` field or move into a generic resource
   envelope?

   Recommendation: keep `attachments` for payload version 1 compatibility. Add a resource hook API
   that can adapt to the existing field. Introduce a generic resource envelope only if another
   non-annotation resource type needs it.

4. Are annotations marks, resources, or both?

   Recommendation: both. The visible inline annotation range is a mark hook. The copied body-block
   graph is a related-resource hook owned by the annotations plugin.

5. Should table clipboard support remain represented by `table:clipboard`?

   Recommendation: no. Replace it with a table selection clipboard hook. Keep the command id only as
   a short-lived compatibility marker if removing it causes unnecessary churn in the same pass.

6. Should block style clipboard behavior become a plugin hook?

   Recommendation: leave block style in core for now because `block.style` is core editor metadata.
   Revisit only if the metadata narrowing milestone moves style ownership.

7. Should plugin clipboard hooks render semantic external HTML?

   Recommendation: yes for plugin-owned feature semantics already represented today, such as
   heading tags, links, math attributes, preview links, and ingredient highlighting. Avoid expanding
   this into general external HTML import.

8. How public should clipboard hooks be after this pass?

   Recommendation: treat the hook contract as plugin API because plugins must implement it, but do
   not export every helper. The later public export audit should decide which helpers are stable.

9. Should clipboard hook application be allowed to be async?

   Recommendation: no. Keep hook application synchronous. Browser and host resource work can be
   represented as host-side preparation or merge effects before synchronous paste ops run.

10. What should happen when a plugin can deserialize a mark but cannot render it?

    Recommendation: clipboard support should be independent from renderer support, but the default
    preset should register both for bundled visible features. For custom registries, preserving a
    mark without a renderer is acceptable only if the mark spec is registered and the clipboard hook
    explicitly supports it.
