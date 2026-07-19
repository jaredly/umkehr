import {afterEach, describe, expect, it} from 'vitest';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {closeDatabase, openDatabase} from './test-support/nodeSqlite';
import {applyMigrations, assertDatabaseMigrated, loadMigrations} from './migrations';

const paths: string[] = [];

afterEach(() => {
    for (const path of paths.splice(0)) {
        for (const suffix of ['', '-wal', '-shm']) {
            try {
                unlinkSync(`${path}${suffix}`);
            } catch {
                // SQLite may not create every sidecar file.
            }
        }
    }
});

describe('migrations', () => {
    it('applies committed migrations idempotently with foreign keys enabled', async () => {
        const path = join(tmpdir(), `umkehr-auth-migration-${crypto.randomUUID()}.sqlite`);
        paths.push(path);
        const database = openDatabase(path);
        try {
            const migrations = await loadMigrations();
            applyMigrations(database, migrations);
            applyMigrations(database, migrations);

            expect(database.query<{count: number}, []>('select count(*) as count from app_migration').get()?.count).toBe(
                migrations.length,
            );
            expect(
                database.query<{foreign_keys: number}, []>('pragma foreign_keys').get()?.foreign_keys,
            ).toBe(1);
            expect(
                database
                    .query<{count: number}, []>(
                        `select count(*) as count from sqlite_master
                         where type = 'table' and name = 'document_provisioning'`,
                    )
                    .get()?.count,
            ).toBe(1);
            expect(
                database
                    .query<{count: number}, []>(
                        `select count(*) as count from sqlite_master
                         where type = 'table' and name in ('user', 'session', 'verification', 'passkey')`,
                    )
                    .get()?.count,
            ).toBe(4);
            expect(
                database
                    .query<{count: number}, []>(
                        `select count(*) as count from sqlite_master
                         where type = 'table' and name = 'crdt_session'`,
                    )
                    .get()?.count,
            ).toBe(1);
        } finally {
            closeDatabase(database);
        }
    });

    it('uses the embedded migrations by default and supports startup assertions', () => {
        const path = join(tmpdir(), `umkehr-auth-migration-${crypto.randomUUID()}.sqlite`);
        paths.push(path);
        const database = openDatabase(path);
        try {
            expect(() => assertDatabaseMigrated(database)).toThrow('Database is not migrated');

            applyMigrations(database);

            expect(() => assertDatabaseMigrated(database)).not.toThrow();
        } finally {
            closeDatabase(database);
        }
    });
});
