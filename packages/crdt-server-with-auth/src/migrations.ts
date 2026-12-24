import type {SqliteDatabase} from './sqlite';
import {authenticatedCrdtMigrations} from './migrationData';

export type Migration = {
    id: string;
    sql: string;
};

export async function loadMigrations() {
    return [...authenticatedCrdtMigrations];
}

export function applyMigrations(
    database: SqliteDatabase,
    migrations: readonly Migration[] = authenticatedCrdtMigrations,
) {
    database.exec(`
        create table if not exists app_migration (
            id text primary key,
            appliedAt text not null
        );
    `);
    const applied = database
        .query<{id: string}, []>('select id from app_migration')
        .all()
        .map(row => row.id);
    const appliedIds = new Set(applied);
    const run = database.transaction((migration: Migration) => {
        database.exec(migration.sql);
        database
            .query('insert into app_migration (id, appliedAt) values (?, ?)')
            .run(migration.id, new Date().toISOString());
    });
    for (const migration of migrations) {
        if (!appliedIds.has(migration.id)) run(migration);
    }
}

export function assertDatabaseMigrated(database: SqliteDatabase) {
    const row = database
        .query<{count: number}, []>(
            `select count(*) as count
             from sqlite_master
             where type = 'table' and name = 'app_migration'`,
        )
        .get();
    if (!row?.count) {
        throw new Error('Database is not migrated. Run the migrate script before starting.');
    }
}
