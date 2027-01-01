# @umkehr/crdt

JSON CRDT documents with typed updates, validation, merging, and local undo/redo.

Turns Umkehr patches into updates that replicas can exchange in any order. Also available as `umkehr/crdt`.

`applyCrdtUpdate` does not validate its input. Check updates from the network or storage with `createCrdtUpdateValidator` first.

Part of [Umkehr](https://github.com/jaredly/umkehr).
