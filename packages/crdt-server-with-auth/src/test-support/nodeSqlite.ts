import {DatabaseSync} from 'node:sqlite';
import {
    sqliteDatabaseFromInteractor,
    type SqlValue,
    type SqliteDatabase,
    type SyncSqliteInteractor,
} from '../sqlite';

export type TestDatabase = DatabaseSync & SqliteDatabase;

export function openDatabase(path = ':memory:'): TestDatabase {
    const raw = new DatabaseSync(path);
    raw.exec('pragma foreign_keys = on;');
    raw.exec('pragma journal_mode = wal;');
    raw.exec('pragma busy_timeout = 5000;');
    const sqlite = sqliteDatabaseFromInteractor(createNodeSqliteInteractor(raw));
    Object.assign(raw, {
        query: sqlite.query,
        transaction: sqlite.transaction,
    });
    return raw as TestDatabase;
}

export function closeDatabase(database: TestDatabase) {
    database.close();
}

export function createNodeSqliteInteractor(database: DatabaseSync): SyncSqliteInteractor {
    let transactionDepth = 0;
    let savepoint = 0;
    return {
        exec(sql) {
            database.exec(sql);
        },
        transaction(operation, mode = 'deferred') {
            const name = `nested_${savepoint++}`;
            const outer = transactionDepth === 0;
            database.exec(outer ? `begin ${mode}` : `savepoint ${name}`);
            transactionDepth++;
            try {
                const result = operation();
                transactionDepth--;
                database.exec(outer ? 'commit' : `release savepoint ${name}`);
                return result;
            } catch (error) {
                transactionDepth--;
                if (outer) database.exec('rollback');
                else {
                    database.exec(`rollback to savepoint ${name}`);
                    database.exec(`release savepoint ${name}`);
                }
                throw error;
            }
        },
        get<Row>(sql: string, params: readonly SqlValue[] = []) {
            return (database.prepare(sql).get(...params as never[]) as Row | undefined) ?? null;
        },
        all<Row>(sql: string, params: readonly SqlValue[] = []) {
            return database.prepare(sql).all(...params as never[]) as Row[];
        },
        run(sql: string, params: readonly SqlValue[] = []) {
            const result = database.prepare(sql).run(...params as never[]);
            return {changes: Number(result.changes)};
        },
    };
}
