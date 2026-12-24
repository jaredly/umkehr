import type {CrdtRuntime, HistoryRuntime} from '@umkehr/react-crdt-app';
import type {AppDefinition} from '@umkehr/react-crdt-app';
import {richTextBuilderExtension, richTextLeafPlugin} from '@umkehr/richtext';
import {
    initialRichNotesState,
    initialRichNotesTimestamp,
    ProvideRichNotes,
    ProvideRichNotesHistory,
    RICH_NOTES_DOC_ID,
    richNotesSchema,
    useRichNotes,
    useRichNotesHistory,
    validateRichNotesState,
    type RichNotesBuilderExtensions,
    type RichNotesState,
} from './model';
import {RichNotesPanel} from './RichNotesPanel';

export const richNotesApp: AppDefinition<RichNotesState, never, RichNotesBuilderExtensions> = {
    id: 'rich-notes',
    title: 'Rich Notes',
    schemaVersion: 1,
    tagKey: 'type',
    schema: richNotesSchema,
    leafPlugins: [richTextLeafPlugin],
    builderExtensions: [richTextBuilderExtension],
    validateState: validateRichNotesState,
    initialState: initialRichNotesState,
    initialTimestamp: initialRichNotesTimestamp,
    renderPanel({editor, actor, title, gridSlot, readOnly}) {
        return (
            <RichNotesPanel
                editor={editor}
                actor={actor}
                title={title}
                gridSlot={gridSlot}
                readOnly={readOnly}
            />
        );
    },
};

export const richNotesCrdtRuntime: CrdtRuntime<RichNotesState, never, RichNotesBuilderExtensions> =
    {
        docId: RICH_NOTES_DOC_ID,
        Provider: ProvideRichNotes,
        useEditorContext: useRichNotes,
    };

export const richNotesHistoryRuntime: HistoryRuntime<RichNotesState> = {
    Provider: ProvideRichNotesHistory,
    useEditorContext: useRichNotesHistory,
};
