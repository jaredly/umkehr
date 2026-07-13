examples/react-crdt: we need to rearchitecture the mobius layout. I've tried incremental bugfixes but it keeps not working.
Currently, we've got pieces that can be 'flipped' to reveal their 'back side'. Some pieces are connected from their back sides to other pieces front sides.

New architecture: paired pieces.
So if we have an input image that looks like:
12
34
56
78

The bottom half of the image is snipped off, flipped left to right, and glued onto the back of the top half. (this is the same as the current architecture).
The difference is: we actually make pieces for the full image, and we just pair pieces from the top half with pieces from the bottom half.
So piece 1 would be paired with piece 6, piece 2 with 5, piece 3 with 8, etc.
If a connection is made between 1 & 2, then a paired connection would automatically be made between 5 & 6.

If piece 1 is moved, then piece 6 needs to be moved as well, keeping a fixed y distance apart, and with the x coordinate being flipped.
If both paired pieces have concrete positions, we do LWW to see which one is authoritative.
If the authoritative position is 'outer', then the paired piece is not rendered.

We could have the paired connections be virtual; they wouldn't necessarily have to be literally created, unless that would make things easier in practice.

For voronoi layout, the voronoi points in the bottom half would be made to mirror those in the top half, so that the paired pieces would actually be mirrors of each other.
We'll also need to make sure we make the proper tabs & connections "over the loop" between 1&7 and 2&8.
