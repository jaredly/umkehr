There's a weird bug with examples/react-crdt/jigsaw-strangers.html.

Scenario:
- Player 1: open http://localhost:5173/jigsaw-strangers.html, make a new game
- copy invite link
- open that link in an incognito tab (Player 2)
- see that presence cursors are showing up for both
- close Player 2 tab
- copy the invite link from player 1 again
- open that link in another incognito tab (Player 3)
- see that cursors show up for both for the first few secconds. But after a bit (maybe 10 seconds), Player 3's tab shows an "Error connecting to peer" message, and it stops broadcasting presence cursors. CRDTUpdates are still sent fine in both directions
