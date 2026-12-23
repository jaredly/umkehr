export type SqlValue = string | number | bigint | boolean | null | Uint8Array | ArrayBuffer;

export type SqliteRunResult = {
    changes: number;
};

export type SqliteStatement<Row = unknown, Params extends readonly unknown[] = readonly unknown[]> = {
    get(...params: Params): Row | null;
    all(...params: Params): Row[];
    run(...params: Params): SqliteRunResult;
};

export type SqliteTransaction<Args extends readonly unknown[], Result> = {
    (...args: Args): Result;
    immediate(...args: Args): Result;
};

export type SqliteDatabase = {
    exec(sql: string): void;
    query<Row = unknown, Params extends readonly unknown[] = readonly unknown[]>(
        sql: string,
    ): SqliteStatement<Row, Params>;
    transaction<Args extends readonly unknown[], Result>(
        operation: (...args: Args) => Result,
    ): SqliteTransaction<Args, Result>;
};

export type SyncSqliteInteractor = {
    exec(sql: string): void;
    transaction<Result>(operation: () => Result, mode?: 'deferred' | 'immediate'): Result;
    get<Row>(sql: string, params?: readonly SqlValue[]): Row | null;
    all<Row>(sql: string, params?: readonly SqlValue[]): Row[];
    run(sql: string, params?: readonly SqlValue[]): SqliteRunResult;
};

export function sqliteDatabaseFromInteractor(interactor: SyncSqliteInteractor): SqliteDatabase {
    return {
        exec(sql) {
            interactor.exec(sql);
        },
        query<Row, Params extends readonly unknown[]>(sql: string): SqliteStatement<Row, Params> {
            return {
                get(...params) {
                    return interactor.get<Row>(sql, params as readonly SqlValue[]);
                },
                all(...params) {
                    return interactor.all<Row>(sql, params as readonly SqlValue[]);
                },
                run(...params) {
                    return interactor.run(sql, params as readonly SqlValue[]);
                },
            };
        },
        transaction<Args extends readonly unknown[], Result>(operation: (...args: Args) => Result) {
            const run = (...args: Args) => interactor.transaction(() => operation(...args), 'deferred');
            run.immediate = (...args: Args) =>
                interactor.transaction(() => operation(...args), 'immediate');
            return run;
        },
    };
}
