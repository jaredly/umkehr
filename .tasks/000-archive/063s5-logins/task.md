examples/app-jigsaw-with-strangers: ok so I think we need persisted games, and logins. Here's my thinking:
- some jigsaw puzzles can be very large, and take days to finish
- we want to allow people to work on it asynchronously, and not have to be online at the same time
- but we want this to be an exclusive feature, as it would be more taxing on the server.

So here's the idea:
- at the lobby, you can 'log in' with a username/password (determined by a preset probably)
- once logged in, you can see your persisted games, to join them. you can also, when creating a private game, elect to make it 'persisted'
- a persisted game has the server act as an always-on peer, participating in the mesh
- invites should be able to proceed the same. however, in the lobby, persisted games have a link to 'copy the server invite' which is the invite with the server's peerid, which will always be good

Having the server be 'just another peer in the mesh' is probably the least implementation work upfront, but it might make more sense architecturally to have a 'server / clients` architecture for persisted games.
We'll have to see what is simplest / most efficient, keeping peer-mesh-lobby's cloudflare deployment in mind.
