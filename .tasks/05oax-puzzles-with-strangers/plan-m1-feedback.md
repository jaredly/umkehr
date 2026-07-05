
### Step 3

Note that we should support storing multiple games (by gameid).
We should probably use indexeddb.

### Step 4

Instead of hiding UI elements, you should refactor jigsaw panel so there's a JigsawBoard that doesn't have any of the UI elements, and a wrapper that has the UI.
Then the new app can use JigsawBoard.

### Step 5

Sending a snapshot to a newly connected peer shouldn't automatically include replicating the artifact contents, just the IDs. If a peer sees an artifact ID it doesn't recognize, it should request the artifact contents.
