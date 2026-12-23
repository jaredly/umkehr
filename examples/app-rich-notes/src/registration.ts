import type {RegisteredApp} from '@umkehr/react-crdt-app';
import type {RichNotesBuilderExtensions, RichNotesState} from './model.js';
import {richNotesApp, richNotesCrdtRuntime, richNotesHistoryRuntime} from './RichNotesApp.js';

export const registeredRichNotesApp = {
    app: richNotesApp,
    crdt: richNotesCrdtRuntime,
    history: richNotesHistoryRuntime,
} satisfies RegisteredApp<RichNotesState, never, never, RichNotesBuilderExtensions>;
