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
import {generateJigsawBoard, jigsawBoardToSvg} from 'umkehr/jigsaw';

const board = generateJigsawBoard(30, {
    type: 'voronoi',
    tabs: true,
    seed: 'example',
});

const svg = jigsawBoardToSvg(board, {
    title: '30 piece Voronoi example',
    strokeWidth: 1.5,
});
```
