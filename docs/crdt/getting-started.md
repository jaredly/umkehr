# Getting started with the CRDT layer

This guide builds a todo list that two browser tabs edit at the same time, with no server. It assumes
you have used `umkehr` and `umkehr/react`. The finished code is in
[`examples/crdt-todos`](../../examples/crdt-todos).

You need `umkehr` 0.2.0 or later. The CRDT layer is in beta.

## When to use it

Plain history (`blankHistory`, or `createHistoryContext`) is enough for one user on one device. Use
the CRDT layer when several copies of a document change independently and have to be merged later:
two tabs, two people, or one person with a laptop that was offline. Each copy is called a replica.

[Yjs](https://yjs.dev) and [Automerge](https://automerge.org) solve the same problem, and both have
been used in production far more than this has.

|                     | Umkehr                                    | Yjs                                        | Automerge                              |
| ------------------- | ----------------------------------------- | ------------------------------------------ | -------------------------------------- |
| You edit            | Plain typed state, through patch builders | Shared types such as `Y.Map` and `Y.Array` | A document, inside a `change` callback |
| Undo                | Your own changes, built in                | Built in, through `Y.UndoManager`          | You build it on the document history   |
| Network and storage | You write them                            | Many ready-made providers                  | Provided by `automerge-repo`           |

Choose Umkehr when you want your state to stay an ordinary TypeScript type and you already use its
patch builders. Choose one of the others for large documents, mostly collaborative text, or when you
do not want to write the sync code.

## Setup

The CRDT layer needs a JSON schema of your state type, to know which values are arrays, objects or
records. [typia](https://typia.io) writes it from the type, using a compiler plugin.

```sh
npm install umkehr react react-dom typia
npm install -D vite typescript@5 @typia/unplugin @types/react @types/react-dom
```

```ts
// vite.config.ts
import UnpluginTypia from '@typia/unplugin/vite';
import {defineConfig} from 'vite';

export default defineConfig({
    plugins: [UnpluginTypia()],
});
```

In `tsconfig.json`, set `"moduleResolution": "bundler"` so that `umkehr/crdt` can be found, and
`"jsx": "react-jsx"`.

### Without typia

A schema is a plain object, so you can also write it yourself:

```ts
// src/schema-by-hand.ts
import type {createCrdtDocument} from 'umkehr/crdt';

type Todo = {id: string; title: string; done: boolean};
type State = {todos: Todo[]};

export const schema: Parameters<typeof createCrdtDocument<State>>[1] = {
    version: '3.1',
    components: {schemas: {}},
    schemas: [
        {
            type: 'object',
            properties: {
                todos: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            id: {type: 'string'},
                            title: {type: 'string'},
                            done: {type: 'boolean'},
                        },
                        required: ['id', 'title', 'done'],
                    },
                },
            },
            required: ['todos'],
        },
    ],
};
```

List every property: the validator refuses ones the schema does not name. Keeping this in step with
your type is then your job, and TypeScript will not tell you when they differ. This guide uses typia
from here on.

## Create a document

```ts
// src/schema.ts
import typia from 'typia';
import {createCrdtDocument, createCrdtLocalHistory, hlc} from 'umkehr/crdt';

export type Todo = {id: string; title: string; done: boolean};
export type State = {todos: Todo[]};

export const schema = typia.json.schemas<[State], '3.1'>();

export const initialState: State = {
    todos: [{id: 'welcome', title: 'Open this page in a second tab', done: false}],
};

// Every replica must build exactly this document, so the timestamp is a constant, not the time now.
export const seedTimestamp = hlc.pack(hlc.init('seed', 0));

export const createInitialHistory = () =>
    createCrdtLocalHistory(createCrdtDocument(initialState, schema, {timestamp: seedTimestamp}));
```

- `createCrdtDocument` takes the initial state, the schema and a timestamp. The document holds your
  state in `doc.state`, and the bookkeeping for merging in `doc.meta`.
- `createCrdtLocalHistory` wraps a document with the list of updates made to it, which is what undo
  works from.
- An **actor** is a name for one replica. Every replica that is running needs its own.
- `hlc` is a hybrid logical clock. A timestamp is the wall time, a counter and the actor, so that any
  two can be ordered, and the later write wins.

**Every replica must start from the same initial document: the same state and the same timestamp.**
Updates refer to parts of the document by when they were created. If two replicas start differently,
for example each with `Date.now()`, they silently ignore each other's changes. Nothing throws, and
nothing is left pending.

There are two ways to arrange this. Build it from constants in your code, as above. Or have one place,
usually a server, create the document once and send it to everyone else.

## Make and exchange updates

Without React, a replica is a history and a clock. `applyLocalCommand` makes a change and returns the
updates that describe it. `receiveRemoteUpdate` applies one of them somewhere else.

```ts
// src/replicas.ts
import {createPatchBuilder, type DraftPatch} from 'umkehr';
import {
    applyLocalCommand,
    hlc,
    receiveRemoteUpdate,
    undoLocalCommand,
    type CrdtUpdate,
} from 'umkehr/crdt';
import {createInitialHistory, type State} from './schema';

export const $ = createPatchBuilder<State>();

export function createReplica(actor: string) {
    let history = createInitialHistory();
    let clock = hlc.init(actor, Date.now());

    return {
        state: () => history.doc.state,

        /** Makes a local change, and returns the updates to send to the others. */
        change(draft: DraftPatch<State> | DraftPatch<State>[]): CrdtUpdate[] {
            const result = applyLocalCommand(history, draft, clock);
            history = result.history;
            clock = result.clock;
            return result.updates;
        },

        /** Applies updates made elsewhere. */
        receive(updates: CrdtUpdate[]) {
            for (const update of updates) {
                const result = receiveRemoteUpdate(history, update, clock);
                history = result.history;
                clock = result.clock;
            }
        },

        /** Undoes this replica's latest change. */
        undo() {
            const result = undoLocalCommand(history, actor, clock);
            history = result.history;
            clock = result.clock;
            return result;
        },
    };
}

export function runTwoReplicas() {
    const alice = createReplica('alice');
    const bob = createReplica('bob');

    // Both change the list before either has heard from the other.
    const fromAlice = alice.change($.todos.$push({id: 'milk', title: 'Buy milk', done: false}));
    const fromBob = bob.change([
        $.todos[0].done(true),
        $.todos.$push({id: 'bins', title: 'Take out the bins', done: false}),
    ]);

    alice.receive(fromBob);
    bob.receive(fromAlice);

    return {alice: alice.state(), bob: bob.state()};
}
```

Both functions return a new history and a new clock. Keep both: a lost clock can produce the same
timestamp twice.

```ts
// src/run.ts
import {runTwoReplicas} from './replicas';

const {alice, bob} = runTwoReplicas();

// Both hold the same three todos, in the same order, with the first one done.
console.log(alice, bob);
```

Updates are plain JSON. They can arrive late, twice or out of order. One that arrives before the thing
it changes waits in `doc.pending` until that shows up.

## React

`createSyncedContext` from `umkehr/react-crdt` works like `createHistoryContext`, except that it needs
a **transport**: an object that gives this replica its clock and carries updates to the others.

This one uses `BroadcastChannel`, which passes messages between tabs of the same site. It also keeps
every update it has seen, so that a tab that opens later can ask for them. `parseUpdate` checks what
comes in, and is shown under [Untrusted updates](#untrusted-updates).

```ts
// src/transport.ts
import {hlc, latestCrdtUpdateBatchTimestamp, type CrdtUpdate} from 'umkehr/crdt';
import type {SyncedTransport} from 'umkehr/react-crdt';
import {parseUpdate} from './validate';

type Message = {kind: 'hello'} | {kind: 'updates'; updates: unknown[]};

export function createBroadcastTransport(
    channelName: string,
    actor: string,
    stored: CrdtUpdate[] = [],
): SyncedTransport & {close(): void} {
    const channel = new BroadcastChannel(channelName);
    const listeners = new Set<(update: CrdtUpdate) => void>();
    // Every update this tab has seen, to send to tabs that open later.
    const log = new Map<string, CrdtUpdate>();
    let clock = hlc.init(actor, Date.now());

    // Records updates, and moves the clock past them so that later changes win over them.
    const remember = (updates: CrdtUpdate[]) => {
        for (const update of updates) log.set(JSON.stringify(update), update);
        const latest = latestCrdtUpdateBatchTimestamp(updates);
        if (latest) clock = hlc.recv(clock, hlc.unpack(latest), Date.now());
    };
    const send = (message: Message) => channel.postMessage(message);
    remember(stored);

    channel.onmessage = ({data}: MessageEvent<Message>) => {
        // Nothing is listening yet. `subscribe` will ask for whatever this was.
        if (!listeners.size) return;
        if (data.kind === 'hello') {
            send({kind: 'updates', updates: [...log.values()]});
            return;
        }
        for (const input of data.updates) {
            const update = parseUpdate(input);
            if (!update || log.has(JSON.stringify(update))) continue;
            remember([update]);
            for (const receive of listeners) receive(update);
        }
    };

    return {
        actor,
        tick() {
            clock = hlc.inc(clock, Date.now());
            return clock;
        },
        publish(updates) {
            remember(updates);
            send({kind: 'updates', updates});
        },
        subscribe(receive) {
            listeners.add(receive);
            send({kind: 'hello'});
            return () => {
                listeners.delete(receive);
            };
        },
        // For cursors and presence, which this example does not have.
        publishEphemeral() {},
        subscribeEphemeral: () => () => {},
        close: () => channel.close(),
    };
}
```

The component edits the document the same way it would edit history state:

```tsx
// src/App.tsx
import {useState, type FormEvent} from 'react';
import type {CrdtLocalHistory} from 'umkehr/crdt';
import {createSyncedContext, useValue, type SyncedTransport} from 'umkehr/react-crdt';
import type {State} from './schema';

const [ProvideTodos, useTodos] = createSyncedContext<State>('type');

export function App({
    initial,
    transport,
    save,
}: {
    initial: CrdtLocalHistory<State>;
    transport: SyncedTransport;
    save?(history: CrdtLocalHistory<State>): void;
}) {
    return (
        <ProvideTodos initial={initial} transport={transport} save={save}>
            <Todos />
        </ProvideTodos>
    );
}

function Todos() {
    const doc = useTodos();
    const todos = useValue(doc.$.todos);
    const [title, setTitle] = useState('');

    const add = (event: FormEvent) => {
        event.preventDefault();
        if (!title.trim()) return;
        doc.$.todos.$push({id: crypto.randomUUID(), title: title.trim(), done: false});
        setTitle('');
    };

    return (
        <main>
            <h1>Todos</h1>
            <UndoRedo />
            <form onSubmit={add}>
                <input
                    aria-label="New todo"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                />
                <button type="submit">Add</button>
            </form>
            <ul>
                {todos.map((todo, index) => (
                    <li key={todo.id}>
                        <label>
                            <input
                                type="checkbox"
                                checked={todo.done}
                                onChange={(event) => doc.$.todos[index].done(event.target.checked)}
                            />
                            {todo.title}
                        </label>
                        <button
                            disabled={index === 0}
                            onClick={() =>
                                doc.$.todos.$move({
                                    fromIdx: index,
                                    targetIdx: index - 1,
                                    after: false,
                                })
                            }
                        >
                            Up
                        </button>
                        <button onClick={() => doc.$.todos[index].$remove()}>Remove</button>
                    </li>
                ))}
            </ul>
        </main>
    );
}

function UndoRedo() {
    const doc = useTodos();
    // Re-renders on every change, ours or theirs, so the buttons stay correct.
    doc.useLocalHistory();

    return (
        <nav>
            <button onClick={() => doc.undo()} disabled={!doc.canUndo()}>
                Undo
            </button>
            <button onClick={() => doc.redo()} disabled={!doc.canRedo()}>
                Redo
            </button>
        </nav>
    );
}
```

An array index in `doc.$.todos[index]` is turned into a stable item id when the change is made, so the
change follows that item even if others are inserted or moved around it.

```tsx
// src/main.tsx
import {createRoot} from 'react-dom/client';
import {App} from './App';
import {createInitialHistory} from './schema';
import {createBroadcastTransport} from './transport';

// One actor per tab. Two replicas that are open at the same time must never share one.
const transport = createBroadcastTransport('todos-v1', crypto.randomUUID());

createRoot(document.getElementById('root')!).render(
    <App initial={createInitialHistory()} transport={transport} />,
);
```

```html
<!-- index.html -->
<!doctype html>
<div id="root"></div>
<script type="module" src="/src/main.tsx"></script>
```

Run `npx vite` and open the address in two tabs. Changes in one appear in the other. Closing every tab
loses them, until you [save them](#save-and-load).

## Undo and redo

`undo` and `redo` affect **only your own changes**. Undoing does not rewind the document: it makes a
new change that reverses yours, and sends it to everyone like any other.

Undo is **blocked** when reversing your change would overwrite someone else's:

- they changed the same value after you did;
- they edited or removed an item you added;
- they moved an item you moved, or deleted it.

Changes to something else, such as the title of a todo you checked off, do not block.

```ts
// src/blocked.ts
import {$, createReplica} from './replicas';

const alice = createReplica('alice');
const bob = createReplica('bob');

bob.receive(alice.change($.todos[0].done(true)));
alice.receive(bob.change($.todos[0].done(false)));

const result = alice.undo();
if (!result.ok) {
    console.log(result.reason); // "blocked"
}
```

Only your newest change is considered. While it is blocked, `canUndo()` is false and your older
changes cannot be undone either. Making another change gives you something to undo again.

Without React, use `undoLocalCommand` and `redoLocalCommand`, and send the `updates` they return.

A replica recognises its own changes by its actor. A tab that reloads with a new actor keeps the
document but cannot undo what it did before.

## Save and load

Save three things: `history.base` (where the history starts), `history.doc` (where it is now) and
`history.updates` (what happened in between).

Each document also carries its schema, and the leaf plugins in it are code, so leave `schema` out of
the JSON and attach it again with `createCrdtSchemaContext` when you load.

```ts
// src/storage.ts
import {
    createCrdtSchemaContext,
    type CrdtDocument,
    type CrdtLocalHistory,
    type CrdtUpdate,
} from 'umkehr/crdt';
import {createInitialHistory, schema, type State} from './schema';
import {parseUpdate} from './validate';

const KEY = 'umkehr-crdt-todos';

type StoredDocument = Omit<CrdtDocument<State>, 'schema'>;

type Stored = {
    // Says which state type wrote this, so that a later version knows what to migrate from.
    schemaVersion: 1;
    base: StoredDocument;
    doc: StoredDocument;
    updates: CrdtUpdate[];
};

const withoutSchema = ({schema: _, ...rest}: CrdtDocument<State>): StoredDocument => rest;

export function serializeHistory(history: CrdtLocalHistory<State>): string {
    const stored: Stored = {
        schemaVersion: 1,
        base: withoutSchema(history.base),
        doc: withoutSchema(history.doc),
        updates: history.updates,
    };
    return JSON.stringify(stored);
}

export function parseHistory(json: string): CrdtLocalHistory<State> {
    const stored = JSON.parse(json) as Stored;
    if (stored.schemaVersion !== 1) throw new Error('This data needs a migration.');
    for (const update of stored.updates) {
        if (!parseUpdate(update)) throw new Error('The stored updates are damaged.');
    }
    // The schema, and any leaf plugins, come from the code.
    const context = createCrdtSchemaContext(schema);
    return {
        base: {...stored.base, schema: context},
        doc: {...stored.doc, schema: context},
        updates: stored.updates,
    };
}

export function loadHistory(): CrdtLocalHistory<State> {
    const saved = localStorage.getItem(KEY);
    // A damaged save throws here, rather than being replaced by an empty document.
    return saved ? parseHistory(saved) : createInitialHistory();
}

export function saveHistory(history: CrdtLocalHistory<State>) {
    localStorage.setItem(KEY, serializeHistory(history));
}
```

The `save` prop is called after every change, local or remote:

```tsx
// src/main.tsx
import {createRoot} from 'react-dom/client';
import {App} from './App';
import {loadHistory, saveHistory} from './storage';
import {createBroadcastTransport} from './transport';

const initial = loadHistory();
// One actor per tab. Two replicas that are open at the same time must never share one.
const transport = createBroadcastTransport('todos-v1', crypto.randomUUID(), initial.updates);

createRoot(document.getElementById('root')!).render(
    <App initial={initial} transport={transport} save={saveHistory} />,
);
```

The tabs now share one saved copy. Each writes all that it has, and since they receive each other's
updates, the last write has everything.

`history.updates` only grows, and `localStorage` holds a few megabytes. A real app needs somewhere
bigger, and a way to start again from a recent document. `createCrdtLocalHistory(history.doc)` does
that, but gives up undo history, drops updates that are still pending, and changes where new replicas
must start from.

## Untrusted updates

Applying an update does not validate it. This is on purpose, to keep applying fast. Check anything
that comes over the network or out of storage first, with `createCrdtUpdateValidator`:

```ts
// src/validate.ts
import {createCrdtUpdateValidator, type CrdtUpdate} from 'umkehr/crdt';
import {schema, type State} from './schema';

const validator = createCrdtUpdateValidator<State>(schema);

/** For anything that did not come from this page's own memory. */
export function parseUpdate(input: unknown): CrdtUpdate | null {
    const result = validator.validate(input);
    if (result.success) return result.data;
    console.warn('Ignoring an invalid update', result.errors);
    return null;
}
```

The transport calls it on every incoming update, and `parseHistory` on every stored one.

It checks that an update has the right shape, that its path exists in the schema and that its value
has the right type. It does not check who sent it, whether the timestamps are honest, or the saved
`base` and `doc`. See [Limits](#limits).

## Changing your state type

Stored documents and updates were written for the old type. `umkehr/migration` rewrites them. Say
every todo gets a `priority`:

```ts
// src/migration.ts
import typia from 'typia';
import type {CrdtLocalHistory, CrdtUpdate, JsonValue} from 'umkehr/crdt';
import {
    migrateCrdtHistory,
    schemaFingerprint,
    schemaFingerprintHash,
    type SchemaMigration,
    type SchemaMigrationConfig,
    type VersionedSchema,
} from 'umkehr/migration';
import {schema as schemaV1, type State as StateV1, type Todo as TodoV1} from './schema';

// The new state type: every todo gets a priority.
export type TodoV2 = TodoV1 & {priority: number};
export type StateV2 = {todos: TodoV2[]};
export const schemaV2 = typia.json.schemas<[StateV2], '3.1'>();

const v1: VersionedSchema<StateV1> = {
    version: 1,
    schema: schemaV1,
    fingerprint: schemaFingerprint(schemaV1),
    fingerprintHash: schemaFingerprintHash(schemaV1),
    tagKey: 'type',
    validateState: typia.createValidate<StateV1>(),
};

const v2: VersionedSchema<StateV2> = {
    version: 2,
    schema: schemaV2,
    fingerprint: schemaFingerprint(schemaV2),
    fingerprintHash: schemaFingerprintHash(schemaV2),
    tagKey: 'type',
    validateState: typia.createValidate<StateV2>(),
};

const addPriority = (todo: JsonValue) => ({...(todo as TodoV1), priority: 0});

// Updates can carry whole todos, and those need the new field too.
function migrateUpdate(update: CrdtUpdate): CrdtUpdate {
    if (update.op === 'insert') return {...update, value: addPriority(update.value)};
    if (update.op !== 'set') return update;
    const last = update.path.at(-1);
    if (last?.type === 'arrayItem') return {...update, value: addPriority(update.value)};
    if (last?.type === 'objectField' && last.key === 'todos') {
        return {...update, value: (update.value as JsonValue[]).map(addPriority)};
    }
    return update;
}

export const addPriorityMigration: SchemaMigration<StateV1, StateV2> = {
    id: 'add-priority',
    fromVersion: 1,
    toVersion: 2,
    fromFingerprintHash: v1.fingerprintHash,
    toFingerprintHash: v2.fingerprintHash,
    migrateState: (state) => ({todos: state.todos.map((todo) => ({...todo, priority: 0}))}),
    migrateCrdtUpdate: migrateUpdate,
};

const config: SchemaMigrationConfig<StateV2> = {
    current: v2,
    previous: [v1],
    migrations: [addPriorityMigration],
};

export function upgradeHistory(history: CrdtLocalHistory<StateV1>): CrdtLocalHistory<StateV2> {
    const from = {schemaVersion: 1, schemaFingerprintHash: v1.fingerprintHash};
    return migrateCrdtHistory(config, history, from).value;
}
```

Keep the old type and its schema in your code, since the migration needs them.

Replicas on the new version must still agree on where they start. Change `initialState` to exactly
what `migrateState` makes of the old one, and keep the same timestamp. Then call `upgradeHistory` on
old saved data, and save under a new schema version.

Do not let old and new versions sync with each other: a new channel name for each version does it. To
accept updates from old replicas, pass them through `migrateCrdtUpdates` first.

`migrateCrdtHistory` throws if pending updates can never be applied.

## Rich text and custom fields

A string is replaced as a whole, so when two people type in the same one, the later write wins. For
text that merges character by character, or a field with its own merge rules, see
[leaf plugins](plugins.md).

## Limits

- The stored and synced formats are in beta and may change.
- **Deletes leave tombstones that are never reclaimed.** Adding 2,000 todos and removing them all left
  about 300 KB of metadata in an empty list.
- **Metadata is large.** For these todos it was a little over 5 times the size of the state, and the
  smaller your values, the higher that ratio.
- **Edits slow down as lists grow.** Checking off one todo took about 0.3 ms with 100 in the list,
  3 ms with 1,000 and 45 ms with 10,000.
- **Replicas are assumed to be honest.** There is no protection against malicious updates. A valid
  looking update with a timestamp far in the future, for example, would win over every later change.
- **Replacing a whole array is not safe while others are editing it.** Changes to it that reach a
  replica before the replacement they were based on are lost. An item that someone else adds at about
  the same time, without having seen the replacement, can also end up on some replicas and not on
  others, and nothing reports it. Remove and add items one by one instead of assigning a new array.
  The same care applies to replacing a whole leaf field, such as rich text. See the end of
  [`proof.md`](../../packages/crdt/src/proof.md).

The figures come from short runs in Node 22 on a cloud virtual machine, with todos of about 85 bytes.
Measure your own data before relying on them.
