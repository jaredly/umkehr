examples/jigsaw-strangers-lobby was created to facilitate the 'jigsaw with strangers' game, but it ought to be flexible enough to support non-jigsaw-puzzle games. The basic idea is that it's a coordinator for peerjs-mesh-based games. The server stores only the information required to facilitate the peer discovery and connection.
What's required to make the server more generic?
I'm imagining that the server would be initialized with a config file detailing the different "kinds" of games to expect, each configured with 'max player count', 'max retention time', etc.
