# Implementation Log

- Added monotile `dropAreaRatio` and `suppressTabsBelowEdgeLengthRatio` options, with defaults of `0` and `0.08` to preserve prior monotile output.
- Exposed `Drop small pieces` and `Suppress small tabs` sliders in monotile mode. `Drop small pieces` is disabled when `Clip to board` is off because generation ignores it in that mode.
- Implemented monotile small-piece dropping after board clipping. Small clipped polygons pick a random current neighbor, merge with it, and then neighbors/tabs are regenerated from the merged outlines.
- Made monotile tab suppression use the new ratio instead of the old hard-coded `0.08` threshold.
- Added regression tests for monotile tab suppression, clipped small-piece joins, clip-off behavior, and the board creator controls.
- Issue encountered: the slider label wrapped an `<output>`, so Testing Library found both the output and the range input as labeled controls. Fixed by giving the range input a dedicated `<label>` inside a field container.
- Workaround/implementation note: polygon joining is implemented with local boundary splitting/stitching instead of a new geometry dependency. It removes shared seam fragments between adjacent polygons and keeps the largest stitched boundary ring.

Verification:

- `npm exec vitest -- run src/jigsaw/index.test.ts`
- `npm exec vitest -- run examples/react-crdt/src/apps/jigsaw/JigsawBoardCreator.test.tsx examples/react-crdt/src/apps/jigsaw/jigsaw.test.ts`
- `npm exec tsc -- -p tsconfig.json --noEmit`
- `npm exec tsc -- -p examples/react-crdt/tsconfig.json --noEmit`
