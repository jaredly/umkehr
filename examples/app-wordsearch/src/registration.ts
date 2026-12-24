import type {RegisteredApp} from '@umkehr/react-crdt-app';
import type {WordsearchEphemeralData, WordsearchState} from './model.js';
import {wordsearchApp, wordsearchCrdtRuntime, wordsearchHistoryRuntime} from './WordsearchApp.js';

export const registeredWordsearchApp = {
    app: wordsearchApp,
    crdt: wordsearchCrdtRuntime,
    history: wordsearchHistoryRuntime,
} satisfies RegisteredApp<WordsearchState, never, WordsearchEphemeralData>;
