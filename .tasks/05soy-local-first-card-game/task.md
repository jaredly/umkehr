Let's make a very basic 'local first card game'. say, Uno. Each person should have a keypair, stored in localStorage. They sign their moves. They also encrypt their hands.
but is there a way to not cheat? idk maybe not. like, is there a way for the deck to not be visible, but still usable? like the deck could rely on randomness with an encrypted seed. but what's the point of that.

azul
cuttlefish

for cuttlefish, the plays need to be chained. and we need a way to validate that the moves happened in the right order. we could just do 'causal parent'.

```ts
type Move = {
    id: string,
    parentMove: string,
    actor: string,
    signature: string, // signed hash of the move json w/ the actor's privkey
}

type UserSessions = {
    [signature]: {
        sessionid: string,
        signature: string, // signing the sessionid with privkey
        pubkey: string,
    }
}
```

Session-only privkeys

We need a CRDT algorithm that rejects incorrectly signed infos.

We need some mechanism to:
- register a userid + pubkey + session
- first to claim that userid wins
- user can register subsequent sessions, as long as they're signed w/ the same keypair
- incorrectly signed claims are rejected
- the user needs a way to update parts of the document (username) without other users being allowed to update them.

We need the concept of an 'authed document'
or a 'document with users'
the 'users' section of the document is ... oh, a special leaf crdt? yeah that might work.
and it does the reconciliation itself. that's kindof tidy.

We can have other leafs that are just 'typed user data' that reference a 'users' bit, maybe? idk. maybe not. might have to bake it all in.

ooh we could have a chess game.
