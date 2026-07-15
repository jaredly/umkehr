import type {RegisteredApp} from '@umkehr/react-crdt-app';
import type {WhiteboardEphemeralData, WhiteboardState} from './model.js';
import {whiteboardApp, whiteboardCrdtRuntime, whiteboardHistoryRuntime} from './WhiteboardApp.js';

export const registeredWhiteboardApp = {
    app: whiteboardApp,
    crdt: whiteboardCrdtRuntime,
    history: whiteboardHistoryRuntime,
} satisfies RegisteredApp<WhiteboardState, never, WhiteboardEphemeralData>;
