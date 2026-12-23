# Research: Annotation Subscriptions

Last updated: 2026-07-16.

## Scope

This document investigates Workstream 5 from `.tasks/05ebj-zustand/further-work.md`: finish
targeted rendering for annotation sidebars, footnotes, floating popovers, and annotation body
editors.

Workstream 4 completed the connected main-document path. The Zustand-backed example now has:

- cached, identity-preserved root and per-block render snapshots;
- a stable, store-agnostic `BlockEditorConnectedStore` adapter;
- `useSyncExternalStore` hooks for root and block snapshots;
- memoized id-recursive document rows;
- stable command services that late-bind the current compatibility context;
- exact render-fanout assertions for large flat and nested documents.

This workstream should apply the same subscription model to built-in annotation destinations and
body blocks. It should not convert table or column/card topology (Workstream 6), expand the full
performance matrix (Workstream 7), or remove the controlled compatibility path (Workstream 8).

## Current Annotation Data

### The document view already computes most required source data

`packages/block-editor/src/editorView.ts` materializes document and annotation-body blocks once in
`blocksWithAnnotationBodies`. It then derives:

- `annotationBodyIds`;
- main-document-only `blocks` and `blocksById`;
- `annotations` and identity-reused `annotationsById` entries;
- presentation-filtered sidebar annotations;
- popover annotation and popover text maps;
- footnote numbers;
- character-id arrays for both main and body blocks.

The existing identity test proves that editing one annotation body changes only that annotation's
`annotationsById` entry and leaves unrelated annotations and main document blocks unchanged.

There are two important limitations for connected rendering:

1. `BlockEditorConnectedView.blocksById` is built by iterating `documentView.blocks`, which excludes
   annotation body blocks.
2. A `RenderedAnnotation` includes all `bodyBlocks`, so editing one body changes the complete
   annotation object even when the card header, presentation, reference text, and body-id topology
   did not change.

The source derivation is therefore sufficient, but the connected snapshot boundary is not.

### Annotation destinations still use the broad render context

`packages/block-editor/src/plugins/annotationRenderer.tsx` is entered through the generic
destination renderer API. On every `BlockRichTextEditor` render:

- `renderDestination` creates a new destination context containing the full current CRDT state;
- `renderAnnotationSidebar` reads all sidebar ids and passes the state and broad context onward;
- each sidebar card calls `context.annotations.byId(annotationId)` during its parent render;
- footnotes look up every annotation while mapping the full footnote-id list;
- floating popovers receive the complete annotation object and CRDT state;
- every visible body receives its formatted runs through the parent annotation object.

Starting destination rendering from ids avoided some object threading, but it did not create a
subscription boundary. None of the card, footnote-item, floating-popover, or body components is
memoized or subscribed to the connected store.

### `AnnotationBodyBlock` repeats broad derivation during React render

Each visible `AnnotationBodyBlock` currently:

- receives the full `CachedState`;
- recomputes `materializeFormattedBlocks` to build `visibleBlockIdSet`;
- recomputes `orderedCharIdsForBlock`;
- reads the complete popover-text and footnote-number maps;
- receives a `RenderedAnnotation.bodyBlocks` entry from a changing parent annotation;
- closes copy/cut serialization callbacks over the render-time CRDT state.

This is the clearest remaining violation of the store-derived rendering architecture. It also
means any editor state update revisits every visible annotation body, even if that body's runs and
inline dependencies are unchanged.

The body editor intentionally has specialized behavior: local selection state, body-specific
commands, focus requests, retained code marks, link/code popovers, and split/delete semantics. It
should not be replaced by ordinary `EditableBlock`. The reusable part is the connected snapshot
and subscription path, not the complete document-row UI.

## Existing Connected Boundary

The package contract currently exposes:

```ts
type BlockEditorConnectedStore = {
    subscribe(listener: () => void): () => void;
    getRootSnapshot(): BlockEditorRootSnapshot;
    getBlockSnapshot(blockId: string): BlockEditorBlockSnapshot | null;
};
```

The example adapter in `StoreBlockRichTextEditor.tsx` captures only the stable Zustand store and
editor id, then reads the current cached connected view from `store.getState()`.

This boundary should be extended rather than adding Zustand to `@umkehr/block-editor`. The
controlled package consumer should continue to render annotations through the existing broad
context when no connected store is supplied.

`StoreBlockRichTextEditor` will continue to select broad shell state, so the editor shell itself
will rerender after commands. Workstream 5 succeeds when memoized annotation children retain
their snapshots and skip work despite that shell render; eliminating all shell renders is not the
goal.

## Recommended Snapshot Model

### Add a presentation/list snapshot

The connected store needs one stable snapshot for annotation destination topology:

```ts
type BlockEditorAnnotationRootSnapshot = {
    sidebarIds: readonly string[];
    footnoteIds: readonly string[];
};
```

The arrays must retain identity when their ordered ids are unchanged. A body-text edit should not
change either array. Adding, resolving, or reordering a referenced annotation should change only
the affected presentation list.

Active floating popovers do not belong in this document snapshot. Their visibility and geometry
are package-local UI state managed by `useAnnotationPopoverController`.

### Add an annotation-by-id snapshot that excludes body contents

Cards, list items, and floating shells need annotation metadata and body topology, not every
body's formatted runs:

```ts
type BlockEditorAnnotationSnapshot = {
    id: string;
    presentation: AnnotationPresentation;
    referenceText: string;
    bodyBlockIds: readonly string[];
};
```

Keep this snapshot stable when only a body's text, marks, or character ids change. This prevents a
body edit from rerendering the card header or recreating all sibling body elements. If an action
needs the representative mark, resolve it from the latest document view by id inside a late-bound
service rather than adding the broad mark/state object to the render snapshot.

Footnote numbering should remain presentation-list derived. Adding or resolving a footnote may
legitimately change later footnote numbers and the document/body rows that render those references.
Changing footnote body text should not.

### Include annotation bodies in the connected block map

Build block snapshots for `documentView.blocksWithAnnotationBodies`, while continuing to build
main root topology and main editable neighbors from `documentView.blocks` only.

An annotation body snapshot can reuse the existing `BlockEditorBlockSnapshot` fields that
`RichTextEditableSurface` needs:

- formatted block/runs;
- character ids;
- block length;
- projected popover text and footnote numbers referenced by that body's runs;
- projected visible block-link targets;
- rainbow-id mode.

Document-only fields such as drag status, positioned layout, list navigation neighbors, poll/slide
UI, and compatibility structural renderers should have stable neutral values for body snapshots,
or the common type can be split into a shared editable-surface snapshot plus document-row and body
variants. Prefer a discriminated variant if neutral placeholders make equality or ownership hard
to understand.

Body ownership is also useful:

```ts
type BlockEditorAnnotationBodySnapshot = {
    kind: 'annotation-body';
    annotationId: string;
    block: RichFormattedBlock;
    charIdsByOffset: readonly string[];
    visibleBlockIdSet: ReadonlySet<string>;
    popoverTextById: ReadonlyMap<string, string>;
    footnoteNumberById: ReadonlyMap<string, number>;
    rainbowLamportIds: boolean;
};
```

The exact type shape is secondary to two invariants: `getBlockSnapshot(bodyBlockId)` (or a narrowly
named equivalent) returns the same object after unrelated updates, and a body editor obtains all
render-time derived data from that snapshot.

Reusing `getBlockSnapshot` and `useConnectedBlockSnapshot` is recommended. It fulfills the
workstream's "same block-row subscription path" requirement without forcing annotation bodies
through document-row chrome and commands.

### Project inline dependencies per body

Do not put the complete `visibleBlockIdSet`, `popoverTextById`, or `footnoteNumberById` into every
body snapshot. Reuse the projection helpers already used for connected document rows:

- include only popover ids referenced by the body's annotation marks;
- include only footnote ids referenced by the body;
- include only block-link targets referenced by the body.

This matters because annotations may be nested inside annotation bodies. Editing a nested popover
body should rerender its own body row and rows that display its popover text, but not every visible
comment or footnote body.

## Recommended React Boundary

### Connected and compatibility destination branches

Keep the public `BlockEditorDestinationRenderer` API intact. The built-in annotation renderer can
choose an internal connected branch when a connected store is available, while custom destination
renderers and controlled consumers retain the current context-based branch.

The connected branch should contain components shaped approximately as follows:

```tsx
<ConnectedAnnotationSidebar store={store} />
<ConnectedFootnotes store={store} />
<ConnectedFloatingAnnotations store={store} activePopovers={activePopovers} />

<ConnectedAnnotationCard store={store} annotationId={id} />
<ConnectedFootnoteItem store={store} annotationId={id} />
<ConnectedFloatingAnnotation store={store} annotationId={id} position={position} />
<ConnectedAnnotationBodyBlock store={store} blockId={id} fallbackText={text} />
```

Each list/root component subscribes only to its id list. Each item subscribes only to its
annotation snapshot. Each body subscribes only to its block snapshot. Components should be
memoized so a broad parent destination render with the same stable adapter and primitive ids does
not revisit them.

Do not pass the changing `BlockEditorAnnotationRenderServices` object through these component
props. Follow the main connected-row pattern: provide a stable service object whose methods
late-bind the current annotation services through a ref. Event actions can then see current state
without becoming render dependencies.

### Package-local annotation UI state needs a narrow update source

Sidebar open state, gutter positions, body focus requests, and active popover positions are local
to `BlockRichTextEditor`, not the example's Zustand store. They should remain local unless moving
them solves a concrete correctness problem.

There are two reasonable ways to expose them:

1. Pass identity-stable primitives/snapshots to memoized connected destination roots. This is the
   smaller change and is sufficient if `activePopovers`, `commentGutterTops`, and focus requests
   retain identity when unchanged.
2. Add a package-local external store, analogous to the drag store, with sidebar, focus-request,
   gutter-by-id, and active-popover-by-id snapshots.

Start with the first option. Introduce a local external store only if measurement shows shell
props still fan out across cards or popovers. Do not copy ephemeral popover geometry into the
example's document Zustand state solely to call the result a Zustand subscription.

### Late-bind state-sensitive body operations

Once a body stops rerendering after unrelated document changes, callbacks must not rely on the
`CachedState` captured during its last render. In particular, copy/cut serialization and any DOM
event path that reads state directly need a current-state getter or a service operation that
performs serialization against the latest replica.

`runBodyCommand` already supplies the latest state for mutations. Extend the stable annotation
services with a late-bound current-state/read operation for copy-only behavior, or move clipboard
payload creation behind a service method. Do not include `CachedState` in the body snapshot; doing
so would invalidate every body on every document command and defeat the workstream.

The editable surface may still receive the current state when its subscribed row renders because
inline renderer APIs use it. That state is a render input only for the subscribed block update,
not a store equality dependency. Event handlers that must observe later unrelated changes should
read through stable services.

## Derivation Changes

### Preserve body-block identity separately from `RenderedAnnotation`

`RenderedAnnotation` currently owns freshly assembled body entries and its equality includes all
body contents. Keep that type for compatibility consumers, but derive connected data separately:

- presentation id arrays from ordered annotations;
- metadata/body-id snapshots from each annotation;
- body formatted blocks from `blocksWithAnnotationBodies`;
- annotation owner id by body block id.

Use previous-entry reuse for all maps and arrays. Avoid deriving connected body snapshots from
`annotation.bodyBlocks` when the richer identity-preserved formatted block and char-id entries are
already present in `BlockDocumentView`.

### Avoid repeated whole-document scans where practical

The current connected builder scans each formatted block's runs to project inline annotation and
link dependencies. Extending that loop to annotation bodies is acceptable for this workstream
because derivation happens once per store transaction, not once per visible React component.

If profiling later shows this scan is material, cache referenced annotation/link ids in the
document view. Do not add that abstraction preemptively.

### Keep main-document semantics unchanged

Adding body blocks to the connected snapshot map must not:

- add them to `linearRootIds` or positioned roots;
- add them to main `childIds` topology;
- change previous/next editable navigation for main rows;
- make drag/drop treat body blocks as document rows;
- route body blocks through structural plugin compatibility renderers.

Body ordering comes from each annotation's identity-reused `bodyBlockIds` array.

## Suggested Implementation Phases

### Phase 1: Connected annotation snapshot derivation

- Add annotation root and annotation-by-id snapshot types.
- Add identity-reused presentation id arrays and metadata/body-id entries.
- Add annotation body blocks to the connected block snapshot data, with annotation ownership.
- Project body-local popover, footnote, and link-visibility dependencies.
- Extend `BlockEditorConnectedStore` and its example adapter with cached annotation getters.
- Add pure builder and store identity tests before changing React rendering.

### Phase 2: Connected sidebar and footnotes

- Add connected destination roots subscribed to sidebar/footnote id arrays.
- Add memoized card and footnote item components subscribed by annotation id.
- Render body children from subscribed `bodyBlockIds`.
- Change resolve/focus actions to accept ids or late-bind the latest annotation object.
- Preserve the collapsed gutter behavior and per-id gutter positioning.

### Phase 3: Connected annotation body rows

- Add `ConnectedAnnotationBodyBlock` using the existing block snapshot hook.
- Keep body-local selection, focus restore, code/link popovers, and command behavior local.
- Replace `materializeFormattedBlocks`, `orderedCharIdsForBlock`, and complete annotation-map reads
  with snapshot fields.
- Late-bind copy/cut and other state-sensitive event work.
- Preserve split-body focus, nested annotation creation, rich clipboard, and inline footnote/
  popover rendering.

### Phase 4: Connected floating popovers

- Subscribe floating items by active popover id and annotation id.
- Keep active position/hover/focus-pin data package-local and narrowly propagated.
- Verify overlapping and nested popovers preserve ordering, parent/child visibility, focus pinning,
  pointer transitions, and Escape behavior.

### Phase 5: Fanout tests and cleanup

- Add the required comment-body-to-main-document fanout assertion.
- Add focused unrelated-card/body identity assertions.
- Remove connected-path calls to annotation-body materialization helpers.
- Keep the broad annotation renderer as an explicit controlled/custom-renderer fallback.
- Run the annotation behavior suite plus the Workstream 4 fanout tests to detect regressions.

## Test Strategy

### Pure builder tests

Add tests near `connectedEditorView.test.ts` proving:

- a sidebar body text edit preserves annotation root list identity;
- the edited body's block snapshot changes;
- sibling body snapshots and unrelated annotation snapshots retain identity;
- the owning annotation metadata snapshot remains stable when body ids/reference text are stable;
- splitting a body changes only that annotation's body-id topology and the affected body snapshots;
- resolving an annotation removes its id and body snapshots without changing unrelated entries;
- nested popover/footnote body edits invalidate only body rows that reference their displayed data;
- main document snapshots remain stable for a sidebar body edit;
- popover body edits still invalidate main/body rows that render that popover's displayed text;
- footnote body text edits do not change numbering, while footnote insertion/removal changes only
  number-dependent rows.

### Store adapter tests

Extend `editorStore.test.ts` to prove annotation snapshot getters return exact previous references
after unrelated Zustand notifications and selection-only changes. Test both local and mirrored
annotation body edits because remote sidebar state may remain collapsed while its derived data
still updates.

### React fanout test

Use `setBlockEditorRenderInstrumentationForTests` in `App.test.tsx`:

1. Load or create a document with many main rows and a sidebar annotation.
2. Open the local comment body and record all main block ids.
3. Reset instrumentation events.
4. Type in the annotation body.
5. Assert no `editable-block` or `editable-surface` event has a main document block id.
6. Assert the edited body surface rendered, with a small explicit upper bound.

Filtering by known main block ids is important because annotation bodies intentionally use the
same editable-surface instrumentation. A sidebar comment is the correct zero-main-row case;
popover body edits may legitimately update rows that display the popover text.

Also add a smaller test with two visible sidebar annotations and assert editing one body does not
rerender the other body's surface. Card-level instrumentation is optional if snapshot identity and
surface fanout together provide sufficient evidence.

### Behavior regressions

The existing `App.test.tsx` annotation coverage is extensive and should remain the primary
behavior safety net. At minimum retain coverage for:

- opening/collapsing the sidebar and gutter focus;
- resolving comments;
- splitting and deleting body blocks;
- local and remote annotation creation;
- body formatting, links, code marks, markdown shortcuts, copy/cut/paste;
- nested annotations and inline footnote references inside body editors;
- popover hover/focus transitions, nesting, overlap, outside clicks, and Escape;
- footnote ordering and fallback text.

## Verification

Use the corrected targeted Vitest invocation shape:

```sh
pnpm --filter @umkehr/block-editor exec vitest run src/connectedEditorView.test.ts src/editorView.test.ts
pnpm --filter @umkehr/block-editor build
pnpm --filter @umkehr/block-editor test
pnpm --filter @umkehr/block-editor typecheck
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/editorStore.test.ts
pnpm --filter @umkehr/example-block-rich-text exec vitest run src/App.test.tsx
pnpm --filter @umkehr/example-block-rich-text build
pnpm run typecheck:examples
```

Manual checks should include editing sidebar, footnote, parent popover, and nested popover bodies;
splitting bodies; switching editor focus; resolving annotations; and verifying caret restoration
after local and mirrored updates.

## Open Questions

1. Does "same block-row subscription path" require one literal `BlockEditorBlockSnapshot` union
   and `getBlockSnapshot`, or is a body-specific snapshot/getter acceptable if it uses the same
   adapter and `useSyncExternalStore` pattern? Recommendation: reuse `getBlockSnapshot` unless a
   discriminated snapshot materially clarifies document-only fields.
2. Should connected subscriptions be exposed to all custom destination renderers, or optimized
   only inside the built-in annotation renderer? Recommendation: keep the generic public plugin
   API unchanged in this workstream and optimize the built-in renderer; revisit a public connected
   destination API only with a concrete external use case.
3. Are stable memo props sufficient for sidebar/focus/popover UI state, or is a package-local
   annotation UI external store needed? Recommendation: implement memo props first and add a local
   store only if render instrumentation shows fanout.
4. Should annotation actions change from accepting `RenderedAnnotation` to accepting annotation
   ids? Recommendation: connected actions should accept ids and resolve current data internally;
   retain object-taking compatibility helpers if needed.
5. Should the connected annotation metadata snapshot include the representative `mark` for gutter
   fallback measurement? Recommendation: keep it out of the row snapshot and perform fallback
   measurement through the latest document view, because the mark is an action/layout concern and
   would broaden invalidation.
6. The current sidebar passes `annotationId` to body blocks, while footnote and floating bodies do
   not. Is that intentional for delete-backward/last-edited-body behavior, or should every body
   receive its owner id? Recommendation: derive and pass ownership consistently, then preserve any
   presentation-specific focus policy explicitly.
7. What is the intended fanout when editing a popover body? Its text is rendered as inline popover
   metadata, so referencing rows currently change by design. The zero-main-row acceptance test
   should use a sidebar annotation, while popover tests should assert only referencing rows.
    - text is rendered inline with the row, but I don't think it should trigger a rerender of the row, as its placement shouldn't change as long as the row content hasn't changed.
8. Should annotation-body selections eventually move from component-local state into the
   connected store? Recommendation: no for this workstream. Keep the detailed selection local and
   expose only the existing active body selection needed for overlay/popover derivation.

## Conclusion

Workstream 5 does not require a new state-management architecture. The document view already
provides identity-preserved annotation and body source data, and Workstream 4 established the
correct external-store boundary. The missing work is to expose annotation topology and body blocks
as cached connected snapshots, render built-in destinations through memoized id subscribers, and
remove render-time whole-document derivation from `AnnotationBodyBlock`.

The highest-risk area is not snapshot derivation; it is preserving body focus/selection and nested
popover behavior while callbacks no longer rerender with every CRDT state object. Late-bound
services and the existing annotation behavior suite should be treated as required parts of the
implementation, not cleanup.
