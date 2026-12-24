

for tessellations, let's make it so that we can adjust the coordinates of things a bit, including
control points. So that each tile isn't quite exactly the same.
could be interesting with the monotile too.

tessera:

OOI
OIO
OII
IOO
IOI
III

IIO
OOO

Hex, symmetrical.
1 edge contour, not symmetrical.


Tessera is a tiling game

A hexagon tile consists of
6 sides

Each side has a direction (arrow pointing from one point to the other, or the reverse)
and color (red or blue)

In order for two hexagon tiles to 'pair', the touching sides must match color and arrow direction.

Each hexagon tile, with points A,B,C,D,E,F
has the following directional sides:

AB BC CD
AF FE FD

The colors are also symmetrical, so if AB is red, then AF is as well.
There are eight possible such tiles (corresponding to the eight 3-bit binary numbers).



reds pair with reds, blues with blues. arrows must be going in the same direction to pair.






--



block-rich-text ...
... what about compaction?
our server should have configurable compaction.
now with the app registry, we should be able to compact

oh but the block rich text dealio doesn't run on our server



ohhhh hay I should publish my jigsaw puzzle thing fully.
now that it was extracted and such.


---

What do I want?
-> to know that umkehr is ready for prime time.

How do I get there?
-> umkehr/core, which just describes the data-access helper, is in good shape.
-> umkehr/history, the basic 'get your simple app undo/redo' is in good shape.
-> umkehr/crdt, also doing good things

Big umkehr questionmark: can we do authenticated changes?
Can we do encrypted changes?

Options for organization:
- user identity lives at the document root, in some kind of special metadata
- privacy is defined more flexibly, just that anything at $private[xyz] needs to encrypt with ... something, and anything at $owned[xyz] needs to sign changes with the private key. the private key could potentially be shared between users in the same group, if needed.

but does private even make sense? like we could have a very hard privacy that says everything is an opaque blob, but then we can't do any kind of reconciliation. I guess what we'd have to say is that '$private things we're not auth'd to get ignored by us', but that precludes the option of starting a sync as anonymous, and then logging in, and getting access to ones owned things.
there's a rather softer privacy that says: the contents of `private` are encrypted at the leaf level, but what can you really do about that. because you're exposing all kinds of information by the shape of the data, even if the leaves are encrypted.

So I think what we say is: private doesn't make a ton of sense.
if you want private data, save it in a private document.
I guess we could have 'the crdt' be 'a list of all CRDTUpdates, encrypted'. which wouldn't leak info.
and it could possibly be OK for a rarely-updated data structure.
Yeahhh I guess it's like 'the only thing here is pending'.
So $private[xyz] has pubkey in the meta.

And here's the thing:
- access control. If we have a doc with access control, it means all changes need to be
  signed in order to be valid. and they must be attributed to a known user.
  This also means that knowledge of the user is causally dependent on ... accepting that user's changes.
- the user's public/private keypair is immutable for the lifetime of the document.

I certainly like the idea of being able to invite users to the document, by like oh maybe giving them access to the private key? that way you don't need to have heard about the user in order to accept their changes.
however.
this means that you cannot disinvite a user.
unless like you rotated the keys



ok BUT
user management if there's a central server is easy.
docs maintain a metadata access-control list
docs can be private/public/world-writable etc.


Can I build foood on the new dealio






Is block-rich-text ready to hit the shelves?
-> the core algorithm makes sense
-> fleshing out the whole google docs experience is a little bit of gilding the lilly
-> but we love it





---

can we get block notes working
can we make the server arch do real auth w/ passkeys? might require prf

ok so the passkey thing is kindof just a way to get around having a username and password
but we can just have a username and password.



---

Let's talk about authentication.
For the server backend:
- we want to authenticate (ok passkeys sound good for this)
- we want
    - documents that are private to a user
        - we can do basic access control there
    - docuemnts that are writable only by the user
        - access control
    - subsections of a document that are private or writable only by a given user
        - private would have to mean encrypted
        - server needs to know a magic path pattern that means 'private' or 'owned'
        - so for private & owned, that means 'validate the hash against the public key'
        - but the only difference is that owned data is not encryped, and private data is.
        - BUT we want a way so that the user doesn't have to care about that
            - like, the at-rest data values need to be locally unencrypted, right?
            - unfortunately, I think this means that encrypted data can't be updated piecemeal, otherwise that would reveal sensitive information.
            - I guess what it amounts to is: let's not worry about private data in shared documents. if you want to encrypt, go for it.

anyway, I wonder if it's possible to use passkeys to ... decrypt something.
YAYS with the PRF extension, they give you a secret you can use to do symmetric encryption.
So.
Idea being:
doc has a "/users/{id}" path that has a special CRDT 'creds' field in the metadata, which cannot be updated.
```ts
type UserCreds = {
    publicKey: string,
    privateKeyEncrypted: string,
    privateKeySalt: string,
}
```
And the update requirement is that the CRDT updates are validatable with the publicKey.
metadata has a `signature` that matches the publicKey.
Also publicKey


- [ ] lilyponddd music yay

- jigsaw open on laptop and phone ... managed to lose connection. rejoining from the public lobby didn't fix it.
    - haven't been able to reproduce

Journaling app where are you at
Keep (notes) app pls
Things to Share yas


- [x] adding a subboard should expand it
- [x] better initial UI / lobby stuff
- [x] higher res photos
- [x] more example photos
- [x] custom table background
- [ ] the fancy tilingssss
- [x] home screen should report percent completion
- [x] in-game completion reporting should be '# of tiles - # of components' / '# of tiles', instead of connection count. Determining your contribution would be '# your connections / # all created connections'
- [x] main lobby connection validation -- is there no way to ping a peerId to see if it's still live?


nowwww do we split it up maybe


- refactor block-rich-text so that
    - the 'single block editor' can be used indpendently as like a Peritext+ editor
    - the full editor can be used, with a variety of plugins adding block types
        - so the very basic editor doesn't have any marks or any paragraphs other than block
        - but then there's like a 'batteries included' one or something
- make everything a monorepo with packages by pnpm
- make a 'block doc with embeds' example. this would have the doc be at the second level of a json object, with a peer being like word searches etc. And you could embed a word search.
- could do the jigsaw puzzle too

- make the peerjs wordsearch exportable independently.
- yayyy
- the playable wordsearch ... needs realtime chat probably. ephemeral tho



jiiiigsaaaaawpuuuuuzle
so there's kindof a lot of options here
but the most basic is squares
and the next one is voronoi shapes around poisson points

and then we can get the mechanics actually going

and then we could do smaller shapes that glom together
-> hexagons

jigsaw puzzle on interesting surfaces!
- torus (can still have 'edge pieces' if we want)
- mobius strip
- klein bottle



- look at examples/block-rich-text. Are there ways we should change block-crdt to make the editor implementation simpler/more straightforward? Are there any utilities that should be moved into (or out of) the library?
- let's make `row header` editing less different. I don't think it needs a separate editor component.
- can we make annotation block editing less different? Does it really need a separate editor component?
- rows as subtables?
- in children of cards, the content can grow to render over the handle. this is bad.
- drop targets should be handled holistically, not ad-hoc maybe.

- table of contents
- transclusions
- columns
- link to headers (or arbitary blocks)
    - what if you "block copy" and then "selection paste" it does a link?
- link decorations indicating [local] [on-site] [off-site]
- [on-site/off-site] link preview cards
