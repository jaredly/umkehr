# Write a CRDT getting started guide

Write `docs/crdt/getting-started.md` and link to it from the README.

The README describes how the CRDT layer behaves, but never shows how to use it. Someone who has only
used `umkehr` and `umkehr/react` should be able to follow the guide and end up with two browser tabs
editing the same document.

## What to cover

In this order, building up one small example (a todo list works: it has an array, which is where the
CRDT matters most).

1. **When to use it.** Plain history is enough for one user on one device. Compare briefly with Yjs
   and Automerge.
2. **Setup.** Installing `typia` and its compiler plugin, with a Vite config. Show what a schema looks
   like, for people who would rather supply one without typia.
3. **Create a document.** `createCrdtDocument`, `createCrdtLocalHistory`, actors, and the `hlc` clock.
   Say clearly that replicas must start from the same initial document, and show how to arrange that.
4. **Make and exchange updates, without React.** `applyLocalCommand` on one replica,
   `receiveRemoteUpdate` on the other. Show both making a change at once and ending up the same.
5. **React.** `createSyncedContext` and a complete `SyncedTransport`. Use `BroadcastChannel`, so that
   it runs in two tabs with no server.
6. **Undo and redo.** They affect only your own changes. Explain when undo is blocked.
7. **Save and load.** What to store, and how to restore it. A document carries its schema, and leaf
   plugins are code, so it cannot all go through JSON.
8. **Untrusted updates.** `applyCrdtUpdate` does not validate, by design. Show
   `createCrdtUpdateValidator` at the network and storage boundary.
9. **Changing your state type.** A short example with `umkehr/migration`.
10. **Limits.** See below.

Link to `docs/crdt/plugins.md` for rich text and custom fields instead of repeating it.

## Limits to state

- The stored and synced formats are in beta and may change.
- Deletes leave tombstones that are never reclaimed. Adding and removing 2,000 items left 268 KB of
  metadata in an empty list.
- Metadata is about 10 times the size of the state, and edits slow down with list size: about 1 ms at
  1,000 items and 14 ms at 10,000. These come from one short run in Node, so measure again first.
- Replicas are assumed to be honest. There is no protection against malicious updates.
- Edits that reach a replica before the whole-array or whole-field replacement they were based on are
  lost. See the end of `packages/crdt/src/proof.md`.

## Done when

- Every snippet compiles in a test. Extend `packages/umkehr/src/readme.test.ts` to cover this file,
  and fix the absolute-links rule to suit it: relative links are fine in `docs/`, but not in the README.
- The finished example is a runnable package in `examples/`, imports from `umkehr` as a user would, and
  is typechecked in CI.
- A test runs the two-replica part and checks that both end up the same.
- The README's entry point table and CRDT section link to the guide.

## Where to look

- `packages/umkehr/src/compat/`: what each `umkehr/*` entry point exports.
- `packages/integration-tests/src/react-crdt/react-crdt.test.tsx`: a minimal `TestTransport`.
- `packages/react-crdt-architecture-local`: two replicas on one page, with persistence.
- `examples/react/vite.config.ts`: the typia plugin setup.
- `packages/crdt/src/proof.md`: exactly what convergence does and does not promise.

## Open questions

- Should the library ship a `BroadcastChannel` transport, and a helper for saving and loading? If the
  guide needs many lines for either, that is a sign that it should.
- Should people without typia be supported properly, or only mentioned?
