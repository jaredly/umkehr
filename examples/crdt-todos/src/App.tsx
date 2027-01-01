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
