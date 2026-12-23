examples/react-crdt: the puzzles with strangers lobby currently has two buttons that go to the same place, "create private game" and "create public game". There should just be one button, 'create new game'.
Then there should be a modal with a simplified new game form.

- [ preset image | swirling colors | custom image ] as a radio-style button group
- if "preset image" is selected, the next line is a chooser, which defaults to empty (random). if "custom image" is selected, it's a file input which shows a thumbnail of the image when populated
- visibility: [ public | private ] - if 'custom image' is selected above, this is disabled with private selected, and an (i) icon with a tooltip explaining that custom images are only available for private games
- puzzle size: [small | medium | large | huge] - where the sizes correspond approximately to
    - small: 30 pieces
    - medium: 80 pieces
    - large: 200 pieces
    - huge: 500 pieces
- tile shape: [ square | irregular ] - with little svg representations of a square tile (0 jitter) vs an irregular tile (0.5 jitter)
