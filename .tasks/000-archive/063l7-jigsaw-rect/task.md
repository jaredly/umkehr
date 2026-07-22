packages/jigsaw: For board creation shapes, we currently do a square grid, even when a slightly rectangular grid would fit much better.
- we have `shapesAcross` for the voronoi creator. I would like us to add an optional `shapesDown`. When shapesDown is missing, it defaults to equal `shapesAcross`.
- we'll want to change the jigsawboardcreator to surface shapesDown, with the slider tracking the shapesAcross until you set it manually
