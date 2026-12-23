import {Database} from 'bun:sqlite';
import type {SqliteDatabase} from '@umkehr/crdt-server-with-auth';

export {assertDatabaseMigrated} from '@umkehr/crdt-server-with-auth';

export function openDatabase(path: string) {
    const database = new Database(path, {create: true, strict: true});
    database.exec('pragma foreign_keys = on;');
    database.exec('pragma journal_mode = wal;');
    database.exec('pragma busy_timeout = 5000;');
    return database as Database & SqliteDatabase;
}

export function closeDatabase(database: Database) {
    database.close(false);
}
