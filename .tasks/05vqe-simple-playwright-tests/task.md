examples/react-crdt: Can you figure out why these tests aren't working? it seemed liked something to do with the peerjs server not connecting:

```
cd examples/react-crdt
npm exec -- playwright test -c playwright.config.ts tests/peerjs/jigsaw-strangers-invite.spec.ts tests/peerjs/jigsaw-strangers-public-smoke.spec.ts
```

Can you make sure it's configured to connect to the local peerjs signaling server (`npm run -C examples/peer-mesh-lobby local-peerjs`) and not the cloud one?
