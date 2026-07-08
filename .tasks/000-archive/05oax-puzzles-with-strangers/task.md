examples/react-crdt/src/apps/jigsaw: I want to build on this jigsaw puzzle setup to create a 'puzzles with strangers' website. Here are the broad strokes:

A user goes to the website. They can choose to either create or join a game.

- create: they pick an image (or pick 'random') from a set of my choosing (some nasa pictures, some creative commons flickr, etc. probably ~100 or so), and configure the board type, tile type, and tile count. Then they are placed into the game.
- join: they see a list of 'available games to join', with details on the board type, tile type, and tile count. (they don't get to see the picture). Available games are: games that started within the last 20 minutes and have not yet 'filled up' (had 10 people join)

Backend: either a simple bun/sqlite server on my linode instance, or cloudflare/durable objects.
Sync: peerjs full mesh. the server only knows metadata about a game, not the data itself. If all players drop, the game data is lost.

If a game fills up (10 people join) or times out (20 minutes pass), the server 'forgets' about it (or at least archives it). However, any players who have already joined are able to continue playing together as long as they want.

They can also create a 'private' game:
- it is not listed on the 'games to join'
- they are allowed to upload their own photo
- this immediately drops them into the game ui. from there, they can copy an 'invite link', which contains their own peerid, so that other peers can connect to them. due to the full mesh nature, any player can generate their own 'invite link'. However, if they drop out, their invite link becomes invalid, as they can no longer provide the 'first connection' to new players.

- private games don't really need to interact with the server at all. they just use the peerjs signaling server.

- public games also have the 'invite link' mechanic; if you join a public game, you can also provide others with an invite link to join you, using your peerjis id

As far as milestones go:

M1: private game functionality (no server needed)

M2: public games with linode bun/sqlite backend

M3 (optional): cloudflare/durable objects backend

Gameplay / architecture differences from the current jigsaw app:
- puzzle canvas should take up the full page, less a thin header
- no undo/redo, or 'disconnect' UI
- peerjs full mesh, with peer forwarding (if someone joins you, let all your peers know about them so they can establish direct connections)
- should be very mobile friendly
