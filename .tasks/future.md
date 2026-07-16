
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
