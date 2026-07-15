import type {RegisteredApp} from '@umkehr/react-crdt-app';
import type {LeafBuilderExtensionAny} from '@umkehr/core';
import {
    registeredTodoApp,
    registeredTodoV1App,
    registeredTodoV3App,
} from '@umkehr/app-todos';
import type {TodoState} from '@umkehr/app-todos';
import {registeredWhiteboardApp} from '@umkehr/app-whiteboard';
import type {WhiteboardEphemeralData, WhiteboardState} from '@umkehr/app-whiteboard';
import {registeredRichNotesApp} from '@umkehr/app-rich-notes';
import type {RichNotesBuilderExtensions, RichNotesState} from '@umkehr/app-rich-notes';
import {registeredBlockNotesApp} from '@umkehr/app-block-notes';
import type {
    BlockNotesBuilderExtensions,
    BlockNotesEphemeralData,
    BlockNotesState,
} from '@umkehr/app-block-notes';
import {registeredWordsearchApp} from '@umkehr/app-wordsearch';
import type {WordsearchEphemeralData, WordsearchState} from '@umkehr/app-wordsearch';
import type {JigsawEphemeralData, JigsawState} from '@umkehr/react-jigsaw-app';
import {registeredJigsawApp} from '@umkehr/app-jigsaw-with-strangers';
import {
    todoFixtureMigration,
    todoFixtureMigrationConfig,
    todoFixtureV3MigrationConfig,
    type TodoFixtureStateV1,
    type TodoFixtureStateV3,
} from '@umkehr/example-migration-fixtures/todos';
import type {ServerSchemaConfig} from '@umkehr/react-crdt-architecture-server';
import type {ServerOldPendingChangesPolicy} from '@umkehr/react-crdt-architecture-server';
import type {LocalFirstSchemaConfig} from '@umkehr/react-crdt-architecture-local-first';
import {schemaFingerprint, schemaFingerprintHash} from '@umkehr/crdt-app';
import {resolveRegisteredApp, routeIdForRegisteredApp} from '@umkehr/react-crdt-app';

type ComposedRegisteredApp<
    TState = unknown,
    EphemeralData = never,
    Extensions extends readonly LeafBuilderExtensionAny[] = [],
> = RegisteredApp<TState, never, EphemeralData, Extensions> & {
    serverSchemaConfig?: ServerSchemaConfig<TState>;
    localFirstSchemaConfig?: LocalFirstSchemaConfig<TState>;
    serverOldPendingChangesPolicy?: ServerOldPendingChangesPolicy;
};

const todoMigrationServerSchemaConfig: ServerSchemaConfig<TodoState> = {
    version: todoFixtureMigrationConfig.current.version,
    previous: todoFixtureMigrationConfig.previous,
    migrations: [todoFixtureMigration],
};

const todoMigrationLocalFirstSchemaConfig: LocalFirstSchemaConfig<TodoState> = {
    version: todoFixtureMigrationConfig.current.version,
    previous: todoFixtureMigrationConfig.previous,
    migrations: [
        {
            ...todoFixtureMigration,
            fromFingerprint: schemaFingerprint(registeredTodoV1App.app),
            fromFingerprintHash: schemaFingerprintHash(registeredTodoV1App.app),
            toFingerprint: schemaFingerprint(registeredTodoApp.app),
            toFingerprintHash: schemaFingerprintHash(registeredTodoApp.app),
            toDocId: (sourceDocId) => `${sourceDocId}-local-first-v2`,
        },
    ],
};

const todoV1ServerSchemaConfig: ServerSchemaConfig<TodoFixtureStateV1> = {
    version: 1,
    migrations: [],
};

const todoV3ServerSchemaConfig: ServerSchemaConfig<TodoFixtureStateV3> = {
    version: todoFixtureV3MigrationConfig.current.version,
    previous: todoFixtureV3MigrationConfig.previous,
    migrations: todoFixtureV3MigrationConfig.migrations,
};

export const registeredApps = [
    {
        ...registeredTodoApp,
        serverSchemaConfig: todoMigrationServerSchemaConfig,
        localFirstSchemaConfig: todoMigrationLocalFirstSchemaConfig,
        serverOldPendingChangesPolicy: {kind: 'manual-review', thresholdMs: 300_000},
    },
    {
        ...registeredTodoV1App,
        serverSchemaConfig: todoV1ServerSchemaConfig,
    },
    {
        ...registeredTodoV3App,
        serverSchemaConfig: todoV3ServerSchemaConfig,
    },
    {
        ...registeredWhiteboardApp,
        serverSchemaConfig: undefined,
    },
    {
        ...registeredRichNotesApp,
        serverSchemaConfig: undefined,
    },
    {
        ...registeredBlockNotesApp,
        serverSchemaConfig: undefined,
    },
    {
        ...registeredWordsearchApp,
        serverSchemaConfig: undefined,
    },
    {
        ...registeredJigsawApp,
        serverSchemaConfig: undefined,
    },
] satisfies [
    ComposedRegisteredApp<TodoState>,
    ComposedRegisteredApp<TodoFixtureStateV1>,
    ComposedRegisteredApp<TodoFixtureStateV3>,
    ComposedRegisteredApp<WhiteboardState, WhiteboardEphemeralData>,
    ComposedRegisteredApp<RichNotesState, never, RichNotesBuilderExtensions>,
    ComposedRegisteredApp<BlockNotesState, BlockNotesEphemeralData, BlockNotesBuilderExtensions>,
    ComposedRegisteredApp<WordsearchState, WordsearchEphemeralData>,
    ComposedRegisteredApp<JigsawState, JigsawEphemeralData>,
];
export type AppOption = {
    id: string;
    title: string;
};
export const apps: AppOption[] = registeredApps.map((entry) => ({
    id: routeIdForRegisteredApp(entry),
    title: entry.app.title,
}));
export const defaultApp = registeredTodoApp.app;
export const defaultCrdtRuntime = registeredTodoApp.crdt;
export const defaultHistoryRuntime = registeredTodoApp.history;
export const defaultAppRouteId = routeIdForRegisteredApp(registeredApps[0]);

export function registeredAppForId(id: string) {
    return resolveRegisteredApp(registeredApps, id);
}
