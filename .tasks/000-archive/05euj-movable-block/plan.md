# Plan: Positioned Block Style

## Decisions

- Do not add a `movable` block type. Positioning is a block style concern.
- A block is visually positioned only when it has valid `style.dims` and is a direct child of the document root or a direct child of a `slide` block.
- Root-level coordinates are CSS pixels in the root editor content surface.
- Slide-level coordinates are logical slide coordinates and scale with the slide.
- `dims.left` and `dims.top` are required. `dims.width` and `dims.height` are optional.
- `dims` merges as one style attribute. Concurrent edits to individual dimension fields are last-writer-wins as a group.
- Positioned blocks render above non-positioned blocks. Among positioned siblings, explicit `zIndex` wins; otherwise use CRDT sibling order.
- Positioned children should be clamped to the visible containing surface instead of expanding root document height.
- Layout controls should only appear for blocks that would be visually impacted: direct root children and direct slide children.
- Enabling positioning should derive initial `left` and `top` from the block's current rendered rect relative to the eligible containing surface. Leave `width` and `height` unset until the user enters them or resizes.
- Drag-to-position and resize handles are part of the first implementation.

## Phase 1: Style Schema And Normalization

1. Extend `packages/block-editor/src/blockStyle.ts`.

   Add style support for:

   ```ts
   export type BlockLayoutDims = {
       left: number;
       top: number;
       width?: number;
       height?: number;
   };
   ```

   Extend the editor style attribute union with `dims` and `zIndex`.

2. Split style helper behavior by value type.

   The current helpers assume string values. Add typed helpers for layout style:

   - `normalizeBlockLayoutDims(value: unknown): BlockLayoutDims | null | undefined`
   - `normalizeBlockZIndex(value: unknown): number | null | undefined`
   - `blockLayoutDimsValue(style: BlockStyle | undefined): BlockLayoutDims | null`
   - `blockZIndexValue(style: BlockStyle | undefined): number | null`

   Keep existing string-style helpers compatible for `color`, `background-color`, `font-size`, and `padding`.

3. Validation rules:

   - `dims === null` clears dimensions.
   - `dims` must be an object when present.
   - `left` and `top` must be finite numbers.
   - `width` and `height` are optional, but when present must be finite positive numbers.
   - `zIndex === null` clears z-index.
   - `zIndex` must be a finite integer when present.

4. Do not change CRDT core types or op shapes.

   Continue using generic `BlockStyle`, `BlockStylePatch`, and `block:style`.

## Phase 2: Commands

1. Add focused layout commands in `packages/block-editor/src/blockCommands.ts`.

   Suggested commands:

   - `setBlockLayoutDims(state, blockId, dims | null, context)`
   - `patchBlockLayoutDims(state, blockId, patch, context)`
   - `setBlockZIndex(state, blockId, zIndex | null, context)`

2. Commands must emit `block:style` ops only.

   Do not use `block:meta`, and do not change the block type.

3. Preserve unrelated style attributes.

   Updating `dims` must preserve `zIndex`, colors, font size, and padding. Updating `zIndex` must preserve `dims`.

4. Clamp command inputs before writing.

   For root and slide eligible blocks, clamp `left`/`top` so the positioned block remains inside the visible containing surface. If width/height are known, clamp against the box extent; otherwise clamp the origin.

   Commands may need container bounds from UI context for drag/resize. Pure command helpers should still validate finite values and leave UI-specific geometry calculation to the caller.

5. Keep initial geometry calculation out of pure commands.

   UI code should calculate the initial `left`/`top` from DOM geometry when a user enables positioning. Commands should accept already-normalized style values.

## Phase 3: Document Format, Clipboard, And History

1. Update `examples/block-rich-text/src/documentFormat.ts`.

   Add `dims` and `zIndex` to:

   - `RichBlockDocumentStyle`
   - `STYLE_ATTRIBUTES`
   - `parseStyle`
   - `styleOpsForDocumentBlock`
   - export through `documentStyleFromBlockStyle`

2. Public document JSON should look like:

   ```json
   {
     "type": "paragraph",
     "style": {
       "dims": {"left": 120, "top": 80, "width": 320},
       "zIndex": 10
     },
     "content": "Floating note"
   }
   ```

3. Keep the semantic block type unchanged on import/export.

   A positioned paragraph exports as `type: "paragraph"`, not `type: "movable"`.

4. Add history coverage in `examples/block-rich-text/src/history.test.ts`.

   The validator already accepts JSON-shaped style values, but tests should lock in `dims` and `zIndex` replay compatibility.

5. Review clipboard paths.

   Where rich clipboard payloads preserve block style, ensure `dims` and `zIndex` round-trip as supported style attributes. If external HTML paste does not preserve layout styles, that is acceptable for the first pass.

## Phase 4: Eligibility And Render Partitioning

1. Add shared render helpers in the package editor layer.

   Suggested helpers:

   - `isPositionEligibleParent(parentKind)`
   - `partitionPositionedChildren(children)`
   - `positionedBlockStyle(node, siblingIndex, bounds)`

2. Root rendering in `packages/block-editor/src/BlockRichTextEditor.tsx`.

   Replace direct root `renderTree.map(...)` with:

   - normal layer for root children without eligible `dims`
   - positioned layer for direct root children with valid `dims`

   Keep `buildRenderTree` unchanged.

3. Slide rendering in `packages/block-editor/src/plugins/slideRenderer.tsx`.

   Partition direct slide children inside `SlideBlockView`:

   - normal children render in `.slideBody`
   - positioned children render in a `.slidePositionedLayer`

   Slide positioned blocks use logical slide coordinates, so the absolute wrapper should live inside the scaled slide surface.

4. Ineligible blocks stay linear.

   A block with `dims` nested under a paragraph, callout, column, table cell, or other non-root/non-slide parent renders exactly as a normal child.

5. Preserve descendants.

   Only the positioned block is removed from its eligible parent's normal flow. Its own children still render under it through the existing recursive block renderer.

6. Stacking behavior:

   - Positioned layer renders above normal flow.
   - Blocks with explicit `zIndex` use that value.
   - Blocks without `zIndex` use stable sibling-order stacking.

## Phase 5: CSS And Geometry

1. Add root positioned layer styles.

   Use `.blockList` as the root positioning surface or add a dedicated inner canvas if that is cleaner.

   Required behavior:

   - normal content remains selectable/editable
   - positioned layer does not block pointer events globally
   - each positioned block receives pointer events

2. Add slide positioned layer styles in `packages/block-editor/src/plugins/slides.css`.

   The layer should cover the slide surface and sit above normal slide body content but below editor overlays that need to remain interactive.

3. Apply width and height conditionally.

   - If `dims.width` is present, set `width`.
   - If `dims.height` is present, set `height`.
   - If either is missing, let content determine that dimension.

4. Clamp rendering as a defensive fallback.

   Even if an old document contains out-of-bounds `dims`, rendering should clamp visible position into the containing surface. The command/UI paths should also write clamped values.

## Phase 6: Contextual Layout Controls

1. Extend `packages/block-editor/src/blockOptionControls.tsx`.

   Add layout controls for:

   - enable positioning
   - left
   - top
   - width
   - height
   - z-index
   - clear layout

2. Show controls only when the selected block is eligible.

   Eligibility means the block is currently a direct root child or a direct slide child. Do not show these controls for nested blocks where `dims` would persist but not visually affect rendering.

3. Support blocks with and without existing `dims`.

   For an eligible block without `dims`, show an enable-positioning action. Enabling positioning should write initial `left`/`top` from the current rendered rect and should not write `width`/`height`.

4. Make width and height optional in the UI.

   Empty width or height should clear only that optional field while preserving left/top and the other dimension.

5. Keep existing block style controls intact.

   Text color, background color, font size, and padding should continue to work for all blocks as they do now.

## Phase 7: Drag And Resize

1. Add drag-to-position for eligible blocks.

   Dragging the layout handle should update `style.dims`, not issue `block:move`. If an eligible block does not already have `dims`, the drag start should first establish initial `left`/`top` from its current rendered rect.

2. Keep block reorder drag behavior separate.

   Existing block drag handles should continue to reorder the CRDT tree. Layout dragging needs a distinct handle or gesture so users do not accidentally reorder while trying to reposition.

3. Use the right coordinate system.

   - Root drag deltas write CSS-pixel deltas.
   - Slide drag deltas divide by the current slide scale before writing logical coordinates.

4. Add resize handles.

   Resize handles update optional `width` and `height` in `style.dims`. If a block previously had only left/top, the first resize should establish width and/or height from the current rendered size plus the pointer delta.

5. Clamp during drag and resize.

   Keep the positioned box within the visible containing surface. For content-sized dimensions, clamp the origin. For explicit dimensions, clamp both origin and size.

6. Batch or throttle history sensibly.

   Avoid emitting an excessive history action for every pointer move. Prefer updating local interaction state during drag and committing a style op at the end, unless the existing editor history model has a clear batching primitive.

7. Selection behavior during gestures:

   - Suppress text selection while dragging/resizing.
   - Preserve normal editing when interacting inside the block content.
   - Keep focus restoration compatible with existing block selection logic.

## Phase 8: Tests

1. Unit tests for style helpers.

   Cover valid/invalid `dims`, optional width/height, `null` clearing, and valid/invalid `zIndex`.

2. `blockCommands.test.ts`.

   Cover:

   - setting `dims`
   - patching one dimension field
   - clearing optional width/height
   - clearing all layout dims
   - setting/clearing `zIndex`
   - preserving unrelated style attributes
   - producing `block:style` ops only

3. `documentFormat.test.ts`.

   Cover:

   - import/export of positioned paragraph
   - optional width/height
   - semantic block type preservation
   - invalid coordinate rejection
   - invalid width/height rejection
   - invalid z-index rejection

4. `history.test.ts`.

   Cover replay of:

   - `block` op containing `style.dims` and `style.zIndex`
   - `block:style` op patching `dims`
   - `block:style` op patching `zIndex`

5. `App.test.tsx` rendering coverage.

   Cover:

   - direct root positioned child renders in positioned layer
   - direct slide positioned child renders in slide positioned layer
   - nested positioned-style block renders linearly when ineligible
   - positioned blocks preserve normal block type classes
   - positioned descendants still render
   - z-order follows explicit `zIndex` and sibling order fallback
   - layout controls only appear for visually impacted blocks

6. Interaction tests where practical.

   Cover:

   - drag-to-position commits `style.dims`
   - resize commits optional `width`/`height`
   - root drag clamps to visible root surface
   - slide drag uses scale-adjusted logical coordinates
   - block reorder drag still emits `block:move`, not layout updates

## Phase 9: Manual QA

1. Root-level paragraph:

   - add layout dims
   - drag it
   - resize it
   - edit text inside it
   - clear layout dims

2. Slide child:

   - add layout dims
   - verify logical coordinates scale with the slide
   - drag and resize
   - verify clamping inside the slide

3. Ineligible nested block:

   - move a positioned root block under a normal block
   - verify it renders linearly and layout controls disappear
   - move it back to root or slide and verify positioning resumes

4. Persistence:

   - undo/redo layout changes
   - export/import document JSON
   - replay history
   - copy/paste rich blocks where supported

## Implementation Order

1. Style schema and document format support.
2. Commands and unit tests.
3. Root and slide render partitioning with CSS.
4. Contextual manual controls.
5. Drag and resize interactions.
6. Rendering and interaction tests.
7. Manual QA and cleanup.
