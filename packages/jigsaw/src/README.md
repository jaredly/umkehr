# Jigsaw

Pure jigsaw board generation and SVG outline utilities.

This directory owns the reusable generation code for rectangular, Voronoi, hat monotile, and hex tile jigsaw boards, including tabbed pieces and torus surfaces where supported. It deliberately does not include gameplay behavior such as dragging, snapping, packing, collaboration, or React rendering.

## Generate An SVG

From the repository root:

```sh
bun src/jigsaw/jigsaw-board-svg.ts '{"pieceCount":12,"tabs":true,"seed":"readme","stroke":"#0f172a","strokeWidth":1.5}' src/jigsaw/readme-example.svg
bun src/jigsaw/jigsaw-board-svg.ts '{"pieceCount":30,"type":"hex","tabs":true,"seed":"hex"}' src/jigsaw/readme-hex.svg
```

After the package is built or installed, the same CLI is exposed as:

```sh
jigsaw-board-svg '{"pieceCount":12,"tabs":true,"seed":"readme","stroke":"#0f172a","strokeWidth":1.5}' readme-example.svg
```

## Example

![Generated 12 piece tabbed jigsaw outline](./readme-example.svg)

![Generated 12 piece tabbed voronoi jigsaw outline](./readme-voronoi.svg)

## Library Usage

```ts
import {generateJigsawBoard, jigsawBoardToSvg} from '@umkehr/jigsaw';

const board = generateJigsawBoard({
    type: 'voronoi',
    fundamentalShape: 'square',
    surface: 'plane',
    mobiusOrientation: null,
    imageSize: {width: 720, height: 540},
    shapesAcross: 6,
    shapesDown: 5,
    jitterRatio: 0.18,
    dropAreaRatio: 0,
    tabs: true,
    tabOffset: 0.5,
    suppressTabsBelowEdgeLengthRatio: 0.2,
    seed: 'example',
    margin: {width: 0, color: '#000000'},
});

const svg = jigsawBoardToSvg(board, {
    title: '30 piece Voronoi example',
    strokeWidth: 1.5,
});
```

`shapesDown` is optional for Voronoi boards. When omitted, it follows `shapesAcross`. `tabOffset` ranges from `0` for centered tabs to `1` for the full safe random offset; legacy input may omit it and defaults to `0`.
