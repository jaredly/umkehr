The 'puzzle creation UI' is currently pretty basic.
I'd like it to expose sliders for various aspects of the board creator, as well as an SVG preview of the pieces, so the user can decide whether the config values are appropriate.

Here's what I'm thinking:
- first you pick the image (which determines dimensions / aspect ratio)
- then you pick the 'type [monotile vs voronoi]' and 'surface' (if voronoi)
- at that point, the generation is populated with default values, and you can preview the board. You can also fiddle with the settings, as described below.

Note that rectangular and hex boards are just voronoi boards with zero jitter and specific point configurations.

[Monotile Board]
- monotile width [decimal as fraction of image width]
- initial tile location [x, y]
- tabs [y/n]
- random seed (used to generate the specific tiling and tab orientation)
- clip to board [y/n]
- solid color margin around image [width in pixels] [color in hex]

[Voronoi Board]
- fundamental shape [square, hex, triangle]
- fundamental shape edge length [decimal as fraction of image width]
- jitter [decimal as fraction of edge length]
- drop pieces with area smaller than [decimal as fraction of the total image area]
- tabs [y/n]
- suppress tabs smaller than [decimal as fraction of fundamental shape edge length]
- random seed (used for jitter and tab orientation)
- solid color margin around image [width in pixels] [color in hex]

When dropping pieces from the voronoi board, you drop the points that spawned those pieces, and then recalculate the voronoi.
The points used for the voronoi board are the centroids of the tiled shapes. You then jitter the points, and compute the voronoi. If there's no jitter, the voronoi should map back to the regular shapes (except at edges).
