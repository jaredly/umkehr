import type {RegisteredApp} from '@umkehr/react-crdt-app';
import type {
    BlockNotesBuilderExtensions,
    BlockNotesEphemeralData,
    BlockNotesState,
} from './model.js';
import {blockNotesApp, blockNotesCrdtRuntime, blockNotesHistoryRuntime} from './BlockNotesApp.js';

export const registeredBlockNotesApp = {
    app: blockNotesApp,
    crdt: blockNotesCrdtRuntime,
    history: blockNotesHistoryRuntime,
} satisfies RegisteredApp<
    BlockNotesState,
    never,
    BlockNotesEphemeralData,
    BlockNotesBuilderExtensions
>;
