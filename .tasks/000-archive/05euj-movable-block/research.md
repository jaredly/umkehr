# Research: Positioned Block Style

## Goal

Add block positioning for `examples/block-rich-text` without adding a dedicated `movable` block type.

Any normal rich-text block can become positionable by setting block style fields:

```ts
export type BlockLayoutDims = {
    left: number;
    top: number;
    width: number;
    height: number;
};
```

The intended persisted style shape is:

```ts
{
    dims: {left: 120, top: 80, width: 320, height: 160},
    zIndex: 10,
}
```

A positioned block remains a normal CRDT block in the document tree. Eligible renderers take it out of normal linear layout and render it with absolute positioning. The block type remains whatever it already is, such as `paragraph`, `heading`, `image`, or `poll`.

The positioning behavior should only be respected when the styled block is:

- a direct child of the document root, or
- a direct child of a `slide` block.

In all other positions, the style should remain valid and persist through sync/import/export, but the block should render in the normal linear tree. This keeps document structure and layout policy separate.

## Current Architecture

The CRDT core now supports arbitrary per-block style independently from block metadata:

- `packages/block-crdt/src/types.ts`
  - `Block` has a `style: BlockStyle` field.
  - `BlockStyle` is `Record<string, {value: JsonValue; ts: HLC}>`.
  - `BlockStylePatch` is applied through `block:style` ops.
- `packages/block-crdt/src/changes.ts`
  - `setBlockStyleOps` emits `block:style` operations.
- `packages/block-crdt/src/apply.ts`
  - `applyBlockStyle` applies style patches.
  - `mergeBlockStyle` merges style values by independent style attribute timestamps.
- `packages/block-crdt/src/undo.ts`
  - `block:style` undo is already supported.
- `packages/block-editor/src/blockStyle.ts`
  - Defines the editor-facing style attribute union, normalizers, and document-style export helpers.
- `packages/block-editor/src/blockCommands.ts`
  - `updateBlockStyle` currently handles string-valued style attributes.
- `packages/block-editor/src/blockOptionControls.tsx`
  - `BlockStyleControls` currently exposes text color, background color, font size, and padding.
- `examples/block-rich-text/src/documentFormat.ts`
  - Imports and exports public document JSON style fields.
  - Currently narrows style to known editor style attributes.
- `examples/block-rich-text/src/history.ts`
  - Validates replayed `block` and `block:style` ops.
  - The history validator accepts generic JSON style values.

Rendering is editor-layer only:

- `packages/block-editor/src/BlockRichTextEditor.tsx`
  - `buildRenderTree` builds a nested render tree from materialized blocks.
  - Root blocks render from `renderTree.map(...)` inside `.blockList`.
  - `renderBlockNode` renders normal block nodes and descendants.
- `packages/block-editor/src/plugins/slideRenderer.tsx`
  - `SlideBlockView` renders slide children inside `.slideBody`.
  - Slide rendering already has a logical `width`/`height` and a responsive scale layer.
- `packages/block-editor/src/plugins/slides.css`
  - `.slideViewport`, `.slideScaleLayer`, `.slideSurface`, and `.slideBody` define the current slide layout.

Block movement and drop targets still use the visible CRDT outline:

- `packages/block-editor/src/blockCommands.ts`
  - `moveBlock`, `indentBlock`, `unindentBlock`, `visibleBlockChildren`, and slide helpers preserve regular tree semantics.
- `packages/block-editor/src/useBlockReorder.ts`
  - Hit testing and drop indicators assume normal-flow block rows.

## Proposed Data Shape

Do not add a metadata variant and do not add a new block type. Keep `RichBlockMeta` unchanged.

Extend the block style schema instead:

```ts
export type BlockLayoutDims = {
    left: number;
    top: number;
    width: number;
    height: number;
};

export type RichBlockStyleAttribute =
    | 'background-color'
    | 'color'
    | 'font-size'
    | 'padding'
    | 'dims'
    | 'zIndex';

export type RichBlockDocumentStyle = Partial<{
    'background-color': string | null;
    color: string | null;
    'font-size': RichBlockStyleSize | null;
    padding: RichBlockStyleSize | null;
    dims: BlockLayoutDims | null;
    zIndex: number | null;
}>;
```

Validation recommendations:

- `dims.left` and `dims.top` must be finite numbers.
- `dims.width` and `dims.height` must be finite positive numbers.
- `zIndex` must be a finite integer.
- `null` clears the corresponding style attribute.
- Missing `dims` means the block is not positionable.
- `zIndex` without valid `dims` is preserved but should not affect normal-flow rendering.

Coordinate spaces:

- document root: CSS pixels in the root editor content surface
- slide: logical slide coordinates, using the slide deck's stored `width` and `height`

Using logical coordinates for slide children matches the existing slide scale model. A block at `{left: 100, top: 100, width: 300, height: 120}` should occupy those logical coordinates inside the slide and then scale with `.slideScaleLayer`.

## Rendering Model

Keep `buildRenderTree` unchanged. Positioned blocks should stay in the normal tree so selection, commands, import/export, undo, and remote sync continue to use existing CRDT behavior.

Add a renderer partition only at supported parent boundaries:

```ts
const blockLayoutDims = (style: BlockStyle): BlockLayoutDims | null => {
    // Normalize style.dims.value and return null for missing or invalid values.
};

const isPositionedBlock = (node: RenderTreeNode): boolean =>
    blockLayoutDims(node.block.block.style) !== null;

const partitionPositionedChildren = (
    parentKind: 'root' | 'slide' | 'linear',
    children: RenderTreeNode[],
) => {
    const linear = [];
    const positioned = [];
    // Only root and direct slide children split into positioned.
    // All other parents keep children linear, even if the child has dims.
};
```

Root rendering can wrap the editor block list in a positioned canvas and render two layers:

- normal layer: all root children without eligible `dims`
- absolute layer: direct root children with valid `dims`

`SlideBlockView` can do the same inside the slide surface:

- normal slide body layer: all direct slide children without eligible `dims`
- absolute slide layer: direct slide children with valid `dims`

Important detail: children of a positioned block should continue to render as descendants of that positioned block. Only the positioned block itself is removed from its eligible parent's normal child list.

The positioned wrapper should apply:

- `left`
- `top`
- `width`
- `height`
- `zIndex` when present, otherwise use sibling order or a stable default

## CSS Sketch

Root container:

```css
.blockList {
    position: relative;
}

.positionedBlockLayer {
    position: absolute;
    inset: 0;
    pointer-events: none;
}

.positionedBlock {
    position: absolute;
    pointer-events: auto;
}
```

Slide surface:

```css
.slideSurface {
    position: relative;
}

.slidePositionedLayer {
    position: absolute;
    inset: 0;
    pointer-events: none;
}

.slidePositionedBlock {
    position: absolute;
    pointer-events: auto;
}
```

The exact selectors should follow the existing `blockRow`, `renderTreeBranch`, and slide plugin conventions. Avoid wrapping positioned blocks in card-like containers; the wrapper should only establish layout.

## Command And UI Touchpoints

No block type plumbing is needed:

- Do not add `'movable'` to `RichBlockMeta`.
- Do not add a `movable` `BlockTypeMenuValue`.
- Do not add slash-command or toolbar block-type entries.
- Do not update `sameTypeWithTs` or block metadata merge hooks for positioning.

Style schema and command updates:

- Add `dims` and `zIndex` to the editor style attribute surface.
- Generalize style value helpers so non-string values can be normalized and read.
- Keep using `setBlockStyleOps`; do not introduce a new CRDT op.
- Add focused commands such as:
  - `setBlockLayoutDims(state, blockId, dims | null, context)`
  - `setBlockZIndex(state, blockId, zIndex | null, context)`
- These commands should emit `block:style` patches:

```ts
setBlockStyleOps(state, {
    block: state.state.blocks[blockId].id,
    style: {
        dims: {value: dims, ts: context.nextTs()},
        zIndex: {value: zIndex, ts: context.nextTs()},
    },
});
```

Because style merge is per attribute, concurrent `dims` and `zIndex` edits can merge independently. However, `left`, `top`, `width`, and `height` are one `dims` value, so concurrent edits inside `dims` are still last-writer-wins for the whole dimensions object. If independent coordinate merging becomes important, split `dims` into separate style attributes later.

UI options:

- Add numeric controls in block options for `left`, `top`, `width`, `height`, and `zIndex`.
- The controls may be shown for any selected block, since style is valid everywhere.
- The UI should make eligibility clear through disabled preview behavior or subtle context, not by preventing persistence.
- A later pass can add drag-to-position and resize handles. Manual fields are easier to validate first.

## Eligibility Semantics

Recommended rule:

- A block is positioned when it has valid `style.dims` and its visible/materialized parent id is root.
- A block is positioned when it has valid `style.dims` and its visible/materialized parent block has `meta.type === 'slide'`.
- All other blocks render linearly, even if they have `style.dims` and `style.zIndex`.
- Eligibility is checked at render time, not stored in metadata or style.

Reasons:

- Moving a styled block under a normal paragraph should immediately make it linear.
- Moving it back to root or into a slide should immediately make the same style positional again.
- Normal block type behavior remains unchanged.
- CRDT structure and rendering policy stay separate.

Be explicit about direct children. A block with `dims` inside a callout inside a slide should render linearly inside the callout, because its direct parent is not the slide.

## Drag/Drop Considerations

Existing block drag/drop is flow-based. Absolute root or slide blocks may not produce good drop indicators with the current row hit-testing.

Lowest-risk first version:

- Preserve existing block reorder drag handles.
- Let positioned blocks be dragged/reordered as blocks in the CRDT outline.
- Use manual style fields for `left`, `top`, `width`, `height`, and `zIndex`.
- Do not implement drag-to-position in the first pass.

If drag-to-position is added later:

- It should update `style.dims`, not issue `block:move`.
- It needs to distinguish "move this block in layout coordinates" from "reorder this block in the tree".
- Slide coordinate updates should divide pointer deltas by the current slide scale.
- Root coordinate updates can use CSS pixels unless the root editor later gains zoom.
- Resize handles should update `width` and `height` in the same `dims` value.

## Selection And Editing

Because positioned blocks still render the normal editable block UI, normal text selection and editing should mostly continue to work.

Areas to verify:

- DOM selection lookup in `domSelection.ts` queries `[data-block-id]`, so absolute position should be fine as long as the editable block keeps the same data attribute.
- Vertical caret movement may become surprising across absolute blocks because current logic assumes visual line proximity in normal flow.
- Root positioned blocks overlaying normal blocks can interfere with pointer hit testing. Use explicit z-index/layering and keep absolute layers `pointer-events: none` with individual positioned blocks `pointer-events: auto`.
- Block selection affordances and inline controls should remain anchored to the positioned block's rendered row.

## Import/Export And History Compatibility

This example validates historical actions and document JSON strictly.

History replay already accepts JSON-shaped block style entries:

```ts
{
  "type": "block:style",
  "id": [1, "left"],
  "style": {
    "dims": {"value": {"left": 120, "top": 80, "width": 320, "height": 160}, "ts": "..."},
    "zIndex": {"value": 10, "ts": "..."}
  }
}
```

Still add explicit history coverage so future validation changes do not accidentally reject layout styles.

Document JSON needs coordinated updates because `documentFormat.ts` currently enumerates public style attributes and normalizes their values.

Suggested JSON shape:

```json
{
  "type": "paragraph",
  "style": {
    "dims": {"left": 120, "top": 80, "width": 320, "height": 160},
    "zIndex": 10
  },
  "content": "Floating note"
}
```

The type remains the semantic block type. Positioning is entirely in `style`.

Import/export tasks:

- Add `dims` and `zIndex` to the public document style type.
- Update `STYLE_ATTRIBUTES` and `parseStyle`.
- Add normalization helpers for `dims` and `zIndex`.
- Update `documentStyleFromBlockStyle`.
- Update `blockStyleHasDocumentValues` if needed for object and numeric values.
- Update `styleOpsForDocumentBlock` so `dims` and `zIndex` are written through `setBlockStyleOps`.
- Ensure clipboard paths that preserve block style can round-trip these values when appropriate.

## Testing Plan

Focused unit tests:

- `documentFormat.test.ts`
  - imports and exports a normal block with `style.dims` and `style.zIndex`
  - verifies the exported block type remains its semantic type, not `movable`
  - rejects non-object `dims`
  - rejects missing `dims` fields
  - rejects non-finite coordinates
  - rejects non-positive width/height
  - rejects non-integer or non-finite `zIndex`
- `history.test.ts`
  - accepts `block` ops with style containing `dims` and `zIndex`
  - accepts `block:style` ops with style patches containing `dims` and `zIndex`
- `blockCommands.test.ts`
  - sets and clears `dims`
  - sets and clears `zIndex`
  - verifies `dims` and `zIndex` produce `block:style` ops, not `block:meta` ops
  - verifies changing `zIndex` preserves existing `dims`

Rendering tests:

- Add or extend `App.test.tsx` to assert:
  - a direct root child with `dims` renders in the root positioned layer
  - the same block keeps its normal block type class
  - a block with `dims` nested under a paragraph/callout renders in normal flow
  - a direct slide child with `dims` renders in the slide positioned layer
  - a block with `dims` nested below a non-slide child inside a slide renders linearly
  - `zIndex`, `left`, `top`, `width`, and `height` are reflected in rendered style

Manual QA:

- Set `dims` on a root paragraph and edit its text.
- Set `dims` on a slide child and verify it scales with the slide.
- Move a positioned block under a normal block and back to root/slide.
- Clear `dims` and verify the block returns to normal flow.
- Verify selection, copy/paste, undo/redo, import/export, and history replay.

## Open Questions

1. Should root-level coordinates be CSS pixels forever, or should the root canvas eventually get a logical coordinate system like slides?

   CSS pixels are the lowest-risk first version. A logical root canvas would make zoom and export behavior easier later, but adds another layout model now.

    - CSS pixels

2. Should `dims.width` and `dims.height` be required?

   Requiring all four fields gives stable layout boxes and predictable slide authoring. Allowing only `left`/`top` would preserve content-based sizing but makes overlap, export, and resize behavior less predictable.

    - Not required

3. Should concurrent edits to individual dimension fields merge independently?

   With `dims` as one style attribute, `left`, `top`, `width`, and `height` are last-writer-wins as a group. `dims` and `zIndex` merge independently from each other. If field-level merging matters, use separate style keys instead of a nested `dims` object.

    - as a group

4. What z-order should apply when `zIndex` is absent?

   Existing CRDT sibling order can define stacking order. Explicit `zIndex` should override that only for positioned siblings.

    - all abs positioned blocks should render above non-abs-positioned blocks. after that, sibling order 

5. How should root-level absolute positioning affect document height?

   Absolute children do not contribute to normal flow. The root canvas may need a minimum height or bottom padding based on positioned block extents, otherwise root positioned blocks can overflow invisibly or overlap following UI.

    - childrens positioned should be clamped to be within the visible document

6. Should layout controls be available for every block?

   The simplest model allows style everywhere and only changes rendering in eligible contexts. A stricter model would disable controls outside root/slide positions, but that couples UI command availability to current tree position.

    - only show the controls for blocks that would be visually impacted

7. Should drag-to-position and resize handles be part of the first implementation?

   They are user-visible and expected, but they touch pointer handling, slide scale math, selection suppression, and history batching. A safer first pass can ship style schema, rendering, manual controls, and tests.

    - yes

## Recommendation

Implement this in two passes.

First pass:

- Add `dims` and `zIndex` to block style normalization and document JSON.
- Add focused style commands and manual numeric controls.
- Render eligible root and direct slide children in absolute layers.
- Keep all block types and metadata unchanged.
- Add unit and rendering tests.

Second pass:

- Add drag-to-position and resize handles with slide scale conversion.
- Add z-order controls beyond manual numeric entry if needed.
- Revisit `dims` as separate style attributes if concurrent field-level merging matters.
- Add root canvas sizing behavior based on positioned block extents.
