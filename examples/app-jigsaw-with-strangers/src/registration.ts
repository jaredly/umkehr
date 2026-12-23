import type {RegisteredApp} from '@umkehr/react-crdt-app';
import {
    jigsawApp,
    jigsawCrdtRuntime,
    jigsawHistoryRuntime,
    type JigsawEphemeralData,
    type JigsawState,
} from '@umkehr/react-jigsaw-app';

export const registeredJigsawApp = {
    app: jigsawApp,
    crdt: jigsawCrdtRuntime,
    history: jigsawHistoryRuntime,
    unsupportedModes: ['solo'],
} satisfies RegisteredApp<JigsawState, never, JigsawEphemeralData>;
