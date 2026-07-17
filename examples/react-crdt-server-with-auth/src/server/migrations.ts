import type {Database} from 'bun:sqlite';

type Migration = {
    id: string;
    sql: string;
};

export async function loadMigrations(directory = new URL('./migrations/', import.meta.url)) {
    const glob = new Bun.Glob('*.sql');
    const migrations: Migration[] = [];
    for await (const file of glob.scan({cwd: directory.pathname, absolute: true})) {
        migrations.push({
            id: file.split('/').at(-1) ?? file,
            sql: await Bun.file(file).text(),
        });
    }
    return migrations.sort((a, b) => a.id.localeCompare(b.id));
}

export function applyMigrations(database: Database, migrations: Migration[]) {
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
