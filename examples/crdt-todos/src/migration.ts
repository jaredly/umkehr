// src/migration.ts
import typia from 'typia';
import type {CrdtLocalHistory, CrdtUpdate, JsonValue} from 'umkehr/crdt';
import {
    migrateCrdtHistory,
    schemaFingerprint,
    schemaFingerprintHash,
    type SchemaMigration,
    type SchemaMigrationConfig,
    type VersionedSchema,
} from 'umkehr/migration';
import {schema as schemaV1, type State as StateV1, type Todo as TodoV1} from './schema';

// The new state type: every todo gets a priority.
export type TodoV2 = TodoV1 & {priority: number};
export type StateV2 = {todos: TodoV2[]};
export const schemaV2 = typia.json.schemas<[StateV2], '3.1'>();

const v1: VersionedSchema<StateV1> = {
    version: 1,
    schema: schemaV1,
    fingerprint: schemaFingerprint(schemaV1),
    fingerprintHash: schemaFingerprintHash(schemaV1),
    tagKey: 'type',
    validateState: typia.createValidate<StateV1>(),
};

const v2: VersionedSchema<StateV2> = {
    version: 2,
    schema: schemaV2,
    fingerprint: schemaFingerprint(schemaV2),
    fingerprintHash: schemaFingerprintHash(schemaV2),
    tagKey: 'type',
    validateState: typia.createValidate<StateV2>(),
};

const addPriority = (todo: JsonValue) => ({...(todo as TodoV1), priority: 0});

// Updates can carry whole todos, and those need the new field too.
function migrateUpdate(update: CrdtUpdate): CrdtUpdate {
    if (update.op === 'insert') return {...update, value: addPriority(update.value)};
    if (update.op !== 'set') return update;
    const last = update.path.at(-1);
    if (last?.type === 'arrayItem') return {...update, value: addPriority(update.value)};
    if (last?.type === 'objectField' && last.key === 'todos') {
        return {...update, value: (update.value as JsonValue[]).map(addPriority)};
    }
    return update;
}

export const addPriorityMigration: SchemaMigration<StateV1, StateV2> = {
    id: 'add-priority',
    fromVersion: 1,
    toVersion: 2,
    fromFingerprintHash: v1.fingerprintHash,
    toFingerprintHash: v2.fingerprintHash,
    migrateState: (state) => ({todos: state.todos.map((todo) => ({...todo, priority: 0}))}),
    migrateCrdtUpdate: migrateUpdate,
};

const config: SchemaMigrationConfig<StateV2> = {
    current: v2,
    previous: [v1],
    migrations: [addPriorityMigration],
};

export function upgradeHistory(history: CrdtLocalHistory<StateV1>): CrdtLocalHistory<StateV2> {
    const from = {schemaVersion: 1, schemaFingerprintHash: v1.fingerprintHash};
    return migrateCrdtHistory(config, history, from).value;
}
