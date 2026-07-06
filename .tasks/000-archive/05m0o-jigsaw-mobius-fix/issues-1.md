Another issue:
- when connecting across the mobius boundary, the piece that should be rendered flipped, stops being rendered flipped when it should, and is being rendered flipped when it shouldn't

Here's the repro:
- place the bottom left piece in the bottom left corner
- place the top right piece in the top right corner, such that it snaps to the bottom of the bottom left piece
- observe that the top right piece is now rendered in reverse of what it should be

nice that finally fixed that issue. Here's a rendering issue I see with the rectangle tabbed board: the part of the piece that's 'across the seam' is sampling from the original image, not the back-side image.
