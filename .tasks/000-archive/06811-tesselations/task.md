examples/app-jigsaw-creator: I've added the tesselations and tesselations-studio packages to this project. I'd like you to:
1. add 'tesselated hex', 'tesselated square', and 'tesselated rhombus' tile types
2. when using tesselated tiles, don't do tabs, jitter, etc. although we do need a random seed to pass to the tesselations algorithm. we also can specify an 'initial position' and 'rotation angle'. Once tesselations has produced a board for us, we clip it to the puzzle area.
3. once a tesselated tile has been selected, I want the user to be able to pick from a couple of presets (for example "beetles", "snowflakes", and "leaves"), and also there should be a button to open a modal with tesselations-studio to make their own.
