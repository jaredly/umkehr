import type {CrdtRuntime, HistoryRuntime} from '@umkehr/react-crdt-app';
import type {AppDefinition} from '@umkehr/react-crdt-app';
import {blockRichTextBuilderExtension, blockRichTextLeafPlugin} from '@umkehr/block-richtext';
import {
    BLOCK_NOTES_DOC_ID,
    blockNotesSchema,
    initialBlockNotesState,
    initialBlockNotesTimestamp,
    ProvideBlockNotes,
    ProvideBlockNotesHistory,
    useBlockNotes,
    useBlockNotesHistory,
    validateBlockNotesState,
    blockNotesArtifactStore,
    type BlockNotesBuilderExtensions,
    type BlockNotesEphemeralData,
    type BlockNotesState,
} from './model';
import {BlockNotesPanel} from './BlockNotesPanel';

export const blockNotesApp: AppDefinition<
    BlockNotesState,
    BlockNotesEphemeralData,
    BlockNotesBuilderExtensions
> = {
    id: 'block-notes',
    title: 'Block Notes',
    schemaVersion: 1,
    tagKey: 'type',
    schema: blockNotesSchema,
    leafPlugins: [blockRichTextLeafPlugin],
    builderExtensions: [blockRichTextBuilderExtension],
    validateState: validateBlockNotesState,
    initialState: initialBlockNotesState,
    initialTimestamp: initialBlockNotesTimestamp,
    artifacts: blockNotesArtifactStore,
    renderPanel({editor, actor, title, gridSlot, readOnly}) {
        return (
            <BlockNotesPanel
                editor={editor}
                actor={actor}
                title={title}
                gridSlot={gridSlot}
                readOnly={readOnly}
            />
        );
    },
};

export const blockNotesCrdtRuntime: CrdtRuntime<
    BlockNotesState,
    BlockNotesEphemeralData,
    BlockNotesBuilderExtensions
> = {
    docId: BLOCK_NOTES_DOC_ID,
    Provider: ProvideBlockNotes,
    useEditorContext: useBlockNotes,
};

export const blockNotesHistoryRuntime: HistoryRuntime<BlockNotesState> = {
    Provider: ProvideBlockNotesHistory,
    useEditorContext: useBlockNotesHistory,
};
