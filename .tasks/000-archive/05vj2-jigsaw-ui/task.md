The jigsaw-with-strangers UI needs some tightening and better information design.
Currently there are several screens:
1. "Puzzles with strangers", buttons "create private game | create public game | public lobby | saved games"
2. "Create private game" jigsaw creator UI
3. "Create public game" same use as private, but no image upload
4. "Public lobby" lists games from the lobby server
5. "Saved games" lists locally saved games

This could be simplified to just two screens.

"Home screen"
- lists public games
- also lists saved games with a 'Resume' button
- if a public game is also saved, only render it once, not twice
- Has buttons for 'create public' and 'create private' games

"Create game screen"
- has a toggle to switch between public & private
- if you've uploaded an image and try to toggle to public, show a dialog confirming the choice, explaining that custom images are only supported for private games
