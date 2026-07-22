# Research: Absolute Positioned Block Polish

## Scope

Task target is `examples/block-rich-text`, but the implementation lives mostly in `packages/block-editor` because the example imports the shared `BlockRichTextEditor` and default editor CSS.

Requested behavior:

- Absolute-positioned blocks should show a default white background even when the block has no stored `background-color`.
- Absolute-positioned blocks should have a subtle box shadow.
- The block dropdown menu should render outside the positioning parent so it is not clipped.
- The menu should stack above any positioned block, including blocks with high user-controlled `zIndex`.

## Current Rendering Path

Positioned blocks are driven by block style, not by a special block type:

- `packages/block-editor/src/blockStyle.ts` normalizes `style.dims` and `style.zIndex`.
- `packages/block-editor/src/positionedBlocks.ts` partitions children with valid `dims` into positioned entries and computes wrapper style.
- `packages/block-editor/src/BlockRichTextEditor.tsx` renders eligible root children inside `.positionedBlockLayer > .positionedBlock`.
- `packages/block-editor/src/plugins/slideRenderer.tsx` renders eligible slide children inside `.slidePositionedLayer > .slidePositionedBlock`.

Only direct root children and direct slide children are currently rendered as positioned. Nested blocks may still persist `dims`, but they render linearly when their parent is not an eligible positioning surface.

The root and slide positioned layers intentionally clip their content:

- `.positionedBlockLayer` has `overflow: hidden`.
- `.slidePositionedLayer` has `overflow: hidden`.
- `.slideViewport` also has `overflow: hidden`.
- `.positionedBlock` and `.slidePositionedBlock` cap their own max width/height.

That clipping is consistent with positioned blocks staying inside their canvas, but it clips the options dropdown because the menu is currently a child of the block row.

## Dropdown Finding

The relevant dropdown appears to be the per-block options menu:

- `BlockOptions` in `packages/block-editor/src/BlockRichTextEditor.tsx` renders a `<details className="blockOptions">`.
- The menu is `.blockOptionsMenu`, absolutely positioned relative to `.blockOptions`.
- Since `BlockOptions` lives inside `.blockRow`, a positioned block menu is also inside `.positionedBlock` / `.slidePositionedBlock` and their clipped ancestors.

The slash command popover and link/code popovers are already rendered near the editor root with `position: fixed`; they are less likely to be the clipping issue described by this task.

## Browser API Notes

The Popover API is a good fit for the stacking part of this task. The HTML spec defines `showPopover()` as adding the element to the top layer, and the CSS top-layer spec says top-layer elements cannot be clipped by document ancestors and are painted above document stacking contexts.

Relevant references:

- HTML popover attribute and `showPopover()`: https://html.spec.whatwg.org/multipage/popover.html
- CSS top layer: https://drafts.csswg.org/css-position-4/#top-layer
- React portals: https://react.dev/reference/react-dom/createPortal

Important distinction: React `createPortal` changes physical DOM placement; the Popover API changes browser painting/stacking by putting the element in the top layer. To satisfy both "portal outside the positioning parent" and "higher than any other blocks", use both where available.

## Recommended Implementation

### 1. Style Positioned Wrappers

Prefer CSS on positioned wrappers instead of writing default background into block style state.

Suggested selectors:

```css
.positionedBlock,
.slidePositionedBlock {
    background: #fff;
    border-radius: 6px;
    box-shadow: 0 8px 22px rgb(31 45 58 / 12%);
}
```

Why wrapper CSS:

- It applies only to blocks that are actually rendered as positioned.
- It does not change CRDT state, import/export JSON, undo history, or clipboard serialization.
- Explicit block background styles still render through the existing inline `.blockRow` style.
- It covers plugin-rendered blocks as well as plain editable blocks.

Potential adjustment: if the shadow feels too prominent inside slide thumbnails, use a slightly smaller shadow for `.slidePositionedBlock` or reduce opacity.

### 2. Replace `<details>` Menu With A Controlled Portal

Replace `BlockOptions`' native `<details>` with a controlled button plus portaled menu:

- Keep the button in the block row so hover/focus behavior remains familiar.
- Render `.blockOptionsMenu` with `createPortal(..., document.body)` while open.
- Measure the trigger button with `getBoundingClientRect()` and position the menu with `position: fixed`.
- Clamp the menu to the viewport.
- Reposition or close on scroll/resize.
- Preserve `stopEditorControlEvent` behavior on the trigger and menu root.

Recommended progressive enhancement:

- If `HTMLElement.prototype.showPopover` exists, render the portaled menu with `popover="auto"` and call `menu.showPopover({source: button})`.
- Listen for the popover `toggle` event so browser light-dismiss updates React state.
- If Popover API is unavailable, keep the same portal and fixed-position behavior as a fallback.

This keeps tests viable in environments that do not implement `showPopover()` while giving real browsers the top-layer behavior.

### 3. Menu Stacking

With Popover API, document z-index is no longer the main ordering mechanism because the menu is in the browser top layer. For fallback CSS, use a high editor overlay z-index, for example:

```css
.blockOptionsMenuPortal {
    z-index: 2147483000;
}
```

This is still only a fallback. Block `zIndex` accepts any finite integer, so no normal document z-index can guarantee being above every user-authored block.

## Test Targets

Add or extend tests in `examples/block-rich-text/src/App.test.tsx`:

- Positioned wrapper style: after enabling positioning, assert the positioned wrapper exists and has the expected class/style path. If CSS is loaded in the test environment, assert computed `background-color` and non-empty `box-shadow`.
- Root menu portal: enable positioning, open block options from the positioned block, and assert `.blockOptionsMenu` is not contained by `.positionedBlockLayer`, `.positionedBlock`, or `.blockRow`.
- Slide menu portal: load a fixture with positioned slide children, open options for a positioned slide child, and assert the same outside-parent behavior.
- Fallback safety: tests should pass without `showPopover()` in jsdom, so feature detection needs coverage.
- Regression: keep existing positioning tests for enable, drag, resize, split, and fixture loading.

Manual/browser check:

- Open a positioned block near the bottom/right of the root block surface and verify the menu is not clipped.
- Repeat inside a slide viewport.
- Give another positioned block a very high z-index and verify the menu still appears above it.

## Risks

- Popover API is browser-level; jsdom may not implement it. Feature detection and a portal-only fallback are required.
- React portal events still bubble through the React tree, so the portaled menu must continue stopping pointer/mouse/click events to avoid editor selection changes.
- Native popover light-dismiss can close the menu outside React unless the `toggle` event updates component state.
- Two side-by-side editors render in the same `document.body`; avoid global IDs that can collide between editors.
- A fixed-position menu can drift if the page scrolls while open. Recompute on scroll/resize or close on scroll.
- Replacing `<details>` removes native summary/open behavior, so keyboard and accessibility behavior must be re-created deliberately with `aria-expanded`, `aria-controls`, and Escape handling.

## Open Questions

- Does "abs positioned blocks" include both root-positioned blocks and slide-positioned blocks? Recommendation: apply the visual treatment to both `.positionedBlock` and `.slidePositionedBlock`.
    - yes both
- Is the dropdown definitely the per-block options menu, or is there another dropdown in the reproduction? Current code points to `BlockOptions` as the clipped menu.
    - the per-block options menu
- Should the shadow apply even when the block has an explicit background color? Recommendation: yes; the task asks for positioned blocks to read as floating blocks.
    - yes
- Should an open menu stay anchored while users scroll/resize, or should it close on scroll? Recommendation: close on scroll unless there is a strong reason to keep it open.
    - close on scroll is fine
- Should the portaled panel use `role="dialog"`/`aria-label` rather than menu semantics? The contents are form controls, not command menuitems, so `dialog` or no explicit role is safer than `role="menu"`.
    - yeah dialog sounds right
