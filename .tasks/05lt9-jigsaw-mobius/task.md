examples/react-crdt: let's make a `mobius strip` board layout for our jigsaw puzzle. we currently have `torus` which does simple x/y wrapping at the edges. mobius strip should prevent x-scroll, and y-scroll should flip the pieces and mirror them across the y axis when they wrap past the top or bottom edge.

For this layout, pieces will have both a front and a back image. Also, the input image will need to be twice as tall as the board rectangle shown to users. So if you upload a 200x400px image, the board you will see will be 200x200, and panning 200 vertical pixels will result in all of the pieces being flipped to their back side.
Similar to torus, if you upload a picture that isn't seamless in the y direction, there will be a visible seam across some tiles.
