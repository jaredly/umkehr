# Research: Jigsaw Image Downsampling and Zoom Limits

## Task

`examples/react-crdt/src/apps/jigsaw`: image downsampling is too aggressive for larger piece counts, especially 120 pieces and up. The max zoom level is also too restrictive.

## Relevant Files

- `examples/react-crdt/src/apps/jigsaw/JigsawApp.tsx`
  - Upload processing constants are near the top: `maxProcessedImageEdge = 720`, `processedImageQuality = 0.78`.
  - `processJigsawImageFile` decodes an uploaded image, resizes it to `processedImageSize`, draws it into a canvas, and stores only the encoded downsampled data URL.
  - `processedImageSize` clamps the longest uploaded-image edge to 720px and forces an even dimension for Mobius images.
- `examples/react-crdt/src/apps/jigsaw/JigsawPanel.tsx`
  - `maxZoom = 2.5` clamps ctrl/meta wheel zoom.
  - `canvasBackingScale()` currently derives every piece canvas backing store from `ceil(devicePixelRatio * maxZoom)`, capped at `maxCanvasBackingScale = 4`.
  - `PieceCanvas` renders each piece into its own canvas using `bounds.width * backingScale` by `bounds.height * backingScale`.
  - `SolvedImageCanvas` uses the same backing-scale strategy for the preview/solved-image canvas.
- `examples/react-crdt/src/apps/jigsaw/artifacts.ts`
  - Custom image artifacts store the processed image dimensions and data URL.
  - `initialJigsawArtifacts` passes the processed image dimensions into board generation, so the board geometry is based on the downsampled image, not the original upload.
- `src/jigsaw/generate.ts`
  - `gridForPieceCount` maps 120 -> 15x8, 600 -> 30x20, 1000 -> 40x25.
- `src/jigsaw/types.ts`
  - The stock/default image size is 720x540.

## Current Behavior

Uploaded images are always normalized so their longest edge is at most 720px. That limit is independent of piece count.

For a landscape image that becomes 720x540:

- 120 rectangular pieces use a 15x8 grid, so each piece is about 48x67.5 source pixels.
- 600 pieces use a 30x20 grid, so each piece is about 24x27 source pixels.
- 1000 pieces use a 40x25 grid, so each piece is about 18x21.6 source pixels.

At those sizes, zooming in cannot reveal more detail because the source image has already been destroyed during upload processing. Raising only `maxZoom` will make piece edges easier to inspect, but it will not fix blurred/custom-image detail unless the processed source resolution also increases.

The active zoom cap is 2.5. The renderer already creates high-resolution per-piece canvases with a backing scale based on `devicePixelRatio * maxZoom`, capped at 4. On a typical 2x display, the current formula already hits the backing-scale cap: `ceil(2 * 2.5) = 5`, then clamped to 4.

## Likely Fix Direction

The image-size limit should become piece-count aware. A fixed 720px longest edge is reasonable for 9/12/30/60 pieces, but too low for 120/600/1000.

A simple policy could be:

- Keep 720px for <= 60 pieces.
- Use 1440px for 120 pieces.
- Use 2160px or 2880px for 600 pieces.
- Use 2880px or higher for 1000 pieces, if artifact size and render performance are acceptable.

Another way to frame the policy is target source pixels per rectangular cell:

- `minSourcePixelsPerCell = 72` or `96`.
- Required width = grid cols * target cell width.
- Required height = grid rows * target cell height.
- Clamp to a global maximum edge to avoid huge artifacts.

For example, targeting roughly 72 source pixels across the narrower cell dimension gives:

- 120: max edge around 1080px for 15 columns, but 1440px gives better zoom headroom.
- 600: around 2160px for 30 columns.
- 1000: around 2880px for 40 columns.

The upload processing path currently receives `file` and `surface`, but not `pieceCount` or generation type. To make downsampling piece-count aware, thread the selected `pieceCount` into `processJigsawImageFile` from the create-form `value`.

Zoom can probably be raised separately by increasing `maxZoom`, for example from 2.5 to 5 or 6. However, the current `canvasBackingScale()` depends on `maxZoom` globally, so increasing `maxZoom` without changing that function may increase every piece canvas backing store for all zoom levels until it hits `maxCanvasBackingScale`. Since the cap is already 4 on common high-DPI screens, the practical change may be small there, but on 1x displays a max zoom of 6 would raise backing scale from 3 to 4.

A better zoom/rendering policy would separate:

- Interaction max zoom, e.g. `maxZoom = 5`.
- Canvas backing scale cap, e.g. keep `maxCanvasBackingScale = 4`.
- Actual backing scale based on the current zoom, not the maximum possible zoom, if performance becomes a problem. That would require passing zoom down to `PieceCanvas` and accepting more rerenders/redraws when zoom changes.

## Testing Notes

Useful focused tests:

- Add or update tests around `processedImageSize` if it is exported or extracted for testability. It is currently private in `JigsawApp.tsx`.
- Validate that 120/600/1000 piece custom-image artifacts produce larger `image.width`/`image.height` than 720 when the uploaded source supports it.
- Preserve Mobius even-dimension handling after changing processed sizes.
- Add a UI-level or component test that verifies zoom clamps to the new max.
- Manually verify memory/performance with 600 and 1000 pieces, especially tabbed/Voronoi boards where bounds can exceed simple rectangular cell sizes.

## Implementation Risks

- Larger image artifacts will increase serialized document size. Images are stored as data URLs, so a 2880px image can materially increase saved state size compared with the current 720px cap.
- Rendering many high-resolution piece canvases may increase memory use. 1000 pieces at a 4x backing scale is the case to watch.
- Custom image processing happens before the document is created. If image size depends on selected piece count, changing the piece count after selecting an image should either reprocess the image or clearly require reselecting/reuploading. The current form does not retain the original `File`, only the processed artifact.
- Stock hue puzzles still use the generated board image size. If only upload processing changes, stock 600/1000-piece puzzles remain based on the default 720x540 size unless board generation defaults are also adjusted.

## Open Questions

- What artifact size is acceptable for saved/shared documents? This determines whether 2160/2880px caps are safe or too large.
    - as long as we can chunk it for transfer over peerjs, I think going up to 5mb should be fine
- Should the higher-resolution policy apply only to uploaded images, or should generated stock hue boards also use larger `imageSize` for 120+ pieces?
    - yeah let's make them larger too
- Should changing piece count after image upload automatically clear the processed image, reprocess from a retained original file, or keep the current image artifact?
    - let's only downsize on pressing 'new document', so we can use the final piece count
- What target max zoom feels right: 4x, 5x, 6x, or something piece-count dependent?
    - piece count dependent. it should zoom to (1 avg piece width = 10% of horizontal screen space)
- Should canvas backing scale remain capped at 4, or should very high zoom allow higher backing scale on demand?
    - idk, we can see how it looks
- Do we need a create-form warning for very large piece counts/images if processing or saved artifact size becomes slow?
    - maybe
