import type {RegisteredApp} from '@umkehr/react-crdt-app';
import type {TodoFixtureStateV1, TodoFixtureStateV3} from '@umkehr/example-migration-fixtures/todos';
import type {TodoState} from './model.js';
import {todoApp, todoCrdtRuntime, todoHistoryRuntime} from './TodoApp.js';
import {
    todoV1App,
    todoV1CrdtRuntime,
    todoV1HistoryRuntime,
    todoV3App,
    todoV3CrdtRuntime,
    todoV3HistoryRuntime,
} from './TodoVersionApps.js';

export const registeredTodoApp = {
    app: todoApp,
    crdt: todoCrdtRuntime,
    history: todoHistoryRuntime,
} satisfies RegisteredApp<TodoState>;

export const registeredTodoV1App = {
    routeId: 'todos@1',
    app: todoV1App,
    crdt: todoV1CrdtRuntime,
    history: todoV1HistoryRuntime,
} satisfies RegisteredApp<TodoFixtureStateV1>;

export const registeredTodoV3App = {
    routeId: 'todos@3',
    app: todoV3App,
    crdt: todoV3CrdtRuntime,
    history: todoV3HistoryRuntime,
} satisfies RegisteredApp<TodoFixtureStateV3>;
