import {describe, expect, it} from 'vitest';
import typia from 'typia';
import {createPatchBuilder} from '@umkehr/core';
import {
    applyLocalCommand,
    createCrdtDocument,
    createCrdtLocalHistory,
    hlc,
    type CrdtLocalHistory,
} from '@umkehr/crdt';
import {
    materializeRichText,
    richText,
    richTextBuilderExtension,
    richTextLeafPlugin,
    type RichCollaborativeText,
} from '@umkehr/richtext';

type State = {notes: Array<{id: string; body: RichCollaborativeText}>};

const schema = typia.json.schemas<[State], '3.1'>();
const $ = createPatchBuilder<State, [typeof richTextBuilderExtension]>({
    builderExtensions: [richTextBuilderExtension],
});

let now = 2_000_000;
const apply = (history: CrdtLocalHistory<State>, draft: unknown) =>
    applyLocalCommand(
        history,
        draft as Parameters<typeof applyLocalCommand<State>>[1],
        hlc.init('local', now++),
    ).history;

const notes = (history: CrdtLocalHistory<State>) =>
    history.doc.state.notes.map((note, index) => {
        const view = materializeRichText(history.doc, [
            {type: 'key', key: 'notes'},
            {type: 'key', key: index},
            {type: 'key', key: 'body'},
        ]);
        return `${note.id}:${view.plainText}`;
    });

const twoNotes = () => {
    let history = createCrdtLocalHistory(
        createCrdtDocument<State>(
            {
                notes: [
                    {id: 'A', body: richText()},
                    {id: 'B', body: richText()},
                ],
            },
            schema,
            {timestamp: hlc.pack(hlc.init('seed', 1_000_000)), leafPlugins: [richTextLeafPlugin]},
        ),
    );
    history = apply(history, $.notes[0].body.$text.insert({at: {index: 0}, text: 'alpha'}));
    return apply(history, $.notes[1].body.$text.insert({at: {index: 0}, text: 'beta'}));
};

describe('rich text inside array items', () => {
    it('edits each item independently', () => {
        expect(notes(twoNotes())).toEqual(['A:alpha', 'B:beta']);
    });

    // Known bugs: each `.fails` test passes only while its bug exists. Remove `.fails` when fixed.
    it.fails('keeps text with its item after a move', () => {
        const history = apply(
            twoNotes(),
            $.notes.$move({fromIdx: 0, targetIdx: 1, after: true}),
        );
        expect(notes(history)).toEqual(['B:beta', 'A:alpha']);
    });

    it.fails('keeps text with its item after an earlier item is deleted', () => {
        expect(notes(apply(twoNotes(), $.notes[0].$remove()))).toEqual(['B:beta']);
    });

    it.fails('keeps the text an item was inserted with', () => {
        const before = twoNotes();
        const copy = {id: 'C', body: before.doc.state.notes[0].body};
        const history = apply(before, $.notes.$push(copy));
        expect(notes(history)).toEqual(['A:alpha', 'B:beta', 'C:alpha']);
    });
});
