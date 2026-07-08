examples/react-crdt/src/apps/jigsaw: monotile tabs aren't working quite right, in a couple of ways:
- some shared edges aren't getting tabs at all
- in places where one edge of one tile is matched with two edges of two separate tiles, the one edge doesn't have any tabs, when it should have two. (logically, that edge should be split into two edges, so that it can properly snap)
