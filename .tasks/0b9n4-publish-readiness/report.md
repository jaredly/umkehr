# Publish readiness report

State of `main` at `c623de1`, reviewed 2027-01-01.

## Verdict

The code is close. The packaging, the docs and two React bugs are not.

The build, all typechecks and every test suite that CI runs pass. The CRDT layer has serious convergence tests
(property-based histories, bounded permutations, an independent reference model) and states plainly
what it does not claim. But publishing today would ship a block editor that fails on import, 29
packages npm would treat as private, a README whose typed examples do not compile, and a React
provider that can silently discard an update.

The decision to make first is **what you are publishing**. Right now it is 31 packages, and `umkehr`
itself depends on 15 of them, including a jigsaw puzzle generator. I recommend launching with a small
set and marking the rest private. That removes much of the work below.

## Recommended scope

> **Done** on this branch. The 11 launch and beta packages are public; the other 20 in this table,
> including the "Later" ones, are marked `private`. `umkehr` no longer depends on or exports
> `jigsaw`, `block-crdt`, `block-editor`, `block-richtext` or `remix`, so the "Duplicate code" item
> is also resolved. Blocker 2 remains, but only affects packages that are now private. A test in
> `packages/umkehr/src/package-smoke.test.ts` fails if a public package depends on a private one.
> The rest of this report describes the original state.

| Tier | Packages | Why |
| --- | --- | --- |
| **Launch** | `umkehr`, `core`, `react-core`, `react` | Small (root 5.9 KB, `umkehr/react` 7.1 KB, min+gzip, React excluded), tested, and mostly documented already. |
| **Launch, labelled beta** | `crdt`, `branches`, `migration`, `peritext`, `richtext`, `react-rich-text`, `react-crdt` | Well tested, but there is no getting-started guide and the wire format is not declared stable. |
| **Later** | `block-crdt`, `block-editor`, `block-richtext`, `remix` | The editor exports 173 runtime names and its main component is a 300 KB source file. The `block-crdt` readme says its op format can still change. `remix` targets a Remix 3 beta. |
| **Mark private for now** | `jigsaw`, `react-jigsaw-app`, `persisted-crdt-game`, `peer-mesh-lobby`, `peerjs`, `crdt-app`, `crdt-server-sync`, `react-crdt-app`, `react-crdt-document`, `react-crdt-presence`, the six `react-crdt-architecture-*` | Application code and shells for the examples. Publishing them creates support obligations for APIs nobody has asked for. |

This needs one structural change: remove `jigsaw`, `block-*` and `remix` from `umkehr`'s dependencies
and exports. A package cannot be held back while `umkehr` depends on it. None of them were in the
published 0.1.0, which had only `.` and `./react`, so no npm user loses anything.

## Blockers

Fix these before publishing anything in the affected package.

### 1. Updates dispatched while mounting are lost (React)

> **Fixed** on this branch, with tests in `packages/integration-tests/src/react/mountUpdates.test.tsx`.
> `react-crdt` did have the same provider bug: the write reached peers but was dropped locally.
> `useHistory`, `useLocalHistory`, `useCrdtPath`, `useCrdtMeta` and `useRichText` had the same
> subscription gap and are fixed too. The text below describes the original state.

Two separate bugs, both reproduced against packed tarballs with React 19.3:

- **The provider reverts the write.** A child that dispatches in its mount effect sets `n` to 5, and
  `save` receives 5. The provider's own effect then runs, sees that `initial` differs from the current
  state, and resets to `initial`. `latest()` returns 0, so saved and in-memory state now disagree.
  Cause: `packages/react/src/react.tsx:92` and `:133`. Fix: compare `initial` with the *previous
  `initial`*, not with the current state.
- **`useValue` misses updates made before it subscribes.** If a sibling's effect writes first, state
  is 5 but the component keeps showing 0. Cause: `useValue` in `packages/react-core/src/index.ts`
  subscribes in an effect without re-reading. `useStatusesFromStore`, in the same file, does re-read.
  Fix: re-read on subscribe, or move to `useSyncExternalStore`, which also prevents tearing in
  concurrent rendering.

`packages/react-crdt/src/react-crdt.tsx:440` has the same provider pattern. I did not run it, but
there the lost write may already have been published to peers, so replicas could diverge.

`react`, `react-core` and `react-crdt` have no tests of their own; their coverage is in
`integration-tests`, which has no case for this.

### 2. `block-editor` fails on import

`syntaxHighlight.ts` imports `highlight.js` at runtime, but it is only a dev dependency. In a clean
project with React installed, `umkehr/block-editor`, most of its plugin entry points and
`umkehr/block-richtext` all throw `Cannot find package 'highlight.js'`. Installing it by hand fixes
all of them. Move it to `dependencies`.

Related: `block-richtext` is a data type, but importing it loads the whole React editor. Anyone using
it on a server needs React.

### 3. Most packages cannot be published as they stand

> **Fixed** on this branch for the 11 public packages. Still to do: confirm you own the `@umkehr`
> scope, and always publish with `pnpm publish`, after a build.

- 29 of 31 lack `publishConfig.access: "public"`. Scoped packages default to restricted, so a plain
  publish fails or needs `--access public` every time.
- None of the six `@umkehr/*` names I checked is on npm. Confirm you own the `@umkehr` scope; I
  cannot see that from here.
- Publishing must use `pnpm publish`. `npm publish` leaves `workspace:*` in the manifest, which makes
  the package uninstallable. I confirmed this with `npm pack`.

### 4. There is no LICENSE file

> **Fixed.** `LICENSE` is at the root, and `pnpm pack` copies it into every tarball.

Every public manifest says MIT, but no licence text exists in the repo or in any tarball. GitHub
reports no licence either.

### 5. The README is missing, and its examples fail

> **Fixed.** The README is at the root and is copied into `umkehr` when packing. A test compiles its
> snippets and checks its links, and CI runs the three examples. The `DraftPatch` fix suggested below
> was wrong: changing the type's default broke helpers that pass drafts to a React `dispatch`.
> `createPatchBuilder` now returns drafts typed to work with any context, which fixes both uses.

- There is no root `README.md`, so the GitHub page has no introduction. The real one is
  `packages/umkehr/Readme.md`.
- Its links to `./examples/...` and `./docs/...` point at paths that do not exist beside it, so they
  break on both GitHub and npm.
- The `DraftPatch<State>` snippet gives three type errors when copied as written. `createPatchBuilder`
  returns `DraftPatch<State, 'type', undefined>`, and `DraftPatch<State>` defaults that parameter to
  `unknown`. Changing the type's default is better than changing the docs, because users will write
  the same thing.
- The commands in `examples/README.md` for `basic`, `history` and `tagged-union` all fail with
  `ERR_MODULE_NOT_FOUND`. Those folders have no `package.json`, and CI does not run them.

## Should fix before announcing

### Packaging

> **Done** on this branch for the public packages, except source maps. For `typia`, the types now come
> from `@typia/interface`, a small types-only dependency, instead of an optional peer: with a peer,
> users without `typia` would still get type errors when `skipLibCheck` is off.
> `require()` needs Node 20.19 or later.

- **Tarball contents.** 15 packages have no `files` list and ship `src/`, most of them with test
  files. `branches`, `jigsaw` and `peritext` also ship *compiled* tests that import `vitest`.
- **No `require()`.** Exports have only an `import` condition, so `require('umkehr')` throws
  `ERR_PACKAGE_PATH_NOT_EXPORTED` even on Node 22, which can otherwise `require` ES modules. Adding a
  `default` condition fixes this without a CommonJS build.
- **Duplicate code.** `umkehr` copies the built `block-crdt` and `block-richtext` into itself for
  subpath imports. `umkehr/block-crdt` and `umkehr/block-crdt/index` are therefore different module
  instances, and the copy uses `fast-deep-equal` without declaring it. Re-export instead of copying.
- **Undeclared `typia`.** The published types of `core`, `crdt`, `migration`, `richtext` and
  `block-richtext` reference `typia`, which is only a dev dependency there. Make it an optional peer,
  or define the small schema type yourself.
- **Test helpers are public.** `@umkehr/crdt` exports `./proofTestHelpers`.
- **Wildcard exports.** `block-crdt`, `block-editor` and `block-richtext` export `./*`, which makes
  every internal file public API.
- **Metadata.** 16 packages share the description "Typed JSON patch updates with undo/redo history…",
  including the jigsaw generator. 16 public packages have no readme at their root, so npm shows none.
- **No source maps or declaration maps**, so "go to definition" lands on `.d.ts` files.

### Documentation

- **CRDT getting started** (planned in `.tasks/0b9te-crdt-guide/task.md`)**.** This is the largest gap. The README describes CRDT *behaviour* but never
  shows how to create a document, make an update, or connect two replicas, and `umkehr/crdt`,
  `umkehr/react-crdt`, `umkehr/validation` and `umkehr/migration` are missing from the entry point
  table. Users also need to know that the documented schema route uses `typia`, which needs a compiler
  plugin.
- **Choosing a tool.** Say when to use this over Immer patches, Zustand with undo, Yjs or Automerge.
- **Persistence.** Show save, load and migrate. The README only says users must handle it.
- **`CONTRIBUTING.md` is out of date.** It still describes `src/crdt`, `src/react` and so on, from
  before the monorepo split.
- **`CHANGELOG.md`** has only a `0.0.0` entry, though 0.1.0 is on npm and the manifest says 0.2.0.

### API

- `resolveAndApply(state, drafts, undefined, 'type', Object.is)` is the first call in the quick start.
  Give the last three arguments defaults, as `dispatch` already does.
- `@umkehr/core` exports internals such as `notifyPaths` and `makePathListenerNode`. Move them to an
  `/internal` entry point before people depend on them.
- Decide what is stable: patch format, history format, CRDT update format. Stored and synced data
  outlives a release, so this matters more than the function signatures.

### Release process and CI

- **No release automation.** There is no versioning tool, publish workflow or provenance. Packages
  pin each other to exact versions, so releases must be coordinated or users will get duplicate copies
  of `core` and `crdt`. Changesets with a fixed version group suits this.
- **No consumer test.** `pack:check` is a dry run that lists files. Installing the tarballs in an
  empty project and importing every entry point would have caught blocker 2. `publint` and
  `@arethetypeswrong/cli` would catch several of the packaging items.
- **Browser tests never run in CI.** The `test` script in `react-crdt-e2e` only *lists* them. I ran the
  smoke folder: 20 pass and 7 fail, the same 7 when rerun, all in `jigsaw-solo.spec.ts`. Six wait for
  an "N pieces" control in the new puzzle dialog, and the one dialog snapshot I read did not show it,
  so they look out of date rather than evidence of a broken app. The seventh waits for a "Clue"
  button; I did not find out why.
- **Claimed versions are untested.** Manifests say Node >= 20 and React >= 18; CI runs only Node 24
  with React 19. Node 20 is also past end of life.
- **No linter, and formatting is not enforced.** `oxfmt --check` reports 1,179 files.

## Security

- **`better-auth` 1.6.11** has one critical and several high advisories, including signing in as
  another user. It affects `crdt-server-with-auth` (private) and the `notes-with-auth` example, so no
  published package is exposed. Upgrade to at least 1.7.16 before deploying either one or presenting
  it as a reference.
- **`vite`** in two examples has a critical development-server advisory, fixed in 7.3.8. Across the
  repo `pnpm audit --prod` lists 97 advisories. All are reached through examples or
  `crdt-server-with-auth`.
- **Link schemes are not checked.** The rich text and block editors put a collaborator's link straight
  into `href`, including `javascript:`. I could not get it to run through the editor's popover in
  Chromium, because the link opens in a new tab, and React 19 blocks it too. React 18 does not. Allow
  only `http`, `https`, `mailto` and block links, as link previews already do.
- **Vega charts load what the document says.** A Vega-Lite block uses Vega's default loader, so a
  shared document can probably make a reader's browser fetch any URL. I read this in the code and did
  not test it. Supply a restricted loader.
- **Trust model.** `applyCrdtUpdate` does not validate, by design. Say this prominently in the CRDT
  guide, next to `createCrdtUpdateValidator`.

## Limits to document

Measured in Node on a list of small objects. Indicative only, from one short run.

| Items in list | CRDT field edit | CRDT push | Metadata size compared with state |
| ---: | ---: | ---: | ---: |
| 100 | 0.3 ms | 0.2 ms | 13x |
| 1,000 | 1.2 ms | 1.4 ms | 11x |
| 10,000 | 14 ms | 18 ms | 10x |

- CRDT edits slow down in proportion to list size. Plain history does not: 0.04 ms at 10,000 items.
- Deletes are never reclaimed. Adding and removing 2,000 items leaves an empty list with 268 KB of
  metadata.

Neither blocks a beta, but people should know before choosing it for large or long-lived documents.

## Suggested order

1. **Decide scope.** Mark packages private and trim `umkehr`'s dependencies.
2. **Fix the two React bugs**, with tests, and check `react-crdt` for the same problem.
3. **Fix packaging** for the launch set: licence, `files`, `publishConfig`, `default` condition,
   `typia`, `proofTestHelpers`.
4. **Add the tarball install test to CI**, with `publint`, before changing anything else.
5. **Fix the README**: move it to the root, repair links, and compile its snippets in CI.
6. **Set up Changesets** and publish `0.2.0-beta.0` under the `next` tag. Try it in a project outside
   this repo.
7. **Write the CRDT guide**, then publish 0.2.0 and announce it.
8. **Block editor** as its own later release, starting with `highlight.js` and the `block-richtext`
   split.

## What I checked

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile`, build | Pass |
| Typecheck: packages, type tests, examples | Pass |
| All package and example test suites | 2,122 passed, 3 skipped |
| Playwright smoke folder | 20 passed, 7 failed (see CI section) |
| Recent CI on `main` | Last 2 runs pass; the 6 before them failed |
| Types with `bundler` and `nodenext`, `skipLibCheck` off | All main entry points resolve |
| Tarballs installed in empty npm and pnpm projects | Work, apart from blocker 2 |
| Server rendering of `useValue` | Works |

Not checked: the rest of the Playwright suite (server, PeerJS, local-first), Remix 3 at runtime, React 18 beyond
the link test, browsers other than Chromium, accessibility of the editor, and the CRDT algorithms
beyond running and reading their tests.
