import {Database} from 'bun:sqlite';

export function openDatabase(path: string) {
    const database = new Database(path, {create: true, strict: true});
    database.exec('pragma foreign_keys = on;');
    database.exec('pragma journal_mode = wal;');
    database.exec('pragma busy_timeout = 5000;');
    return database;
}

export function closeDatabase(database: Database) {
    database.close(false);
}

export function assertDatabaseMigrated(database: Database) {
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
