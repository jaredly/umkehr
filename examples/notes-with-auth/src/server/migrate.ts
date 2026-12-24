import {serverConfigFromEnv} from './exampleConfig';
import {closeDatabase, openDatabase} from './database';
import {applyMigrations, loadMigrations} from '@umkehr/crdt-server-with-auth';

const config = serverConfigFromEnv();
const database = openDatabase(config.databasePath);
try {
    const migrations = await loadMigrations();
    applyMigrations(database, migrations);
    console.log(`Applied ${migrations.length} migrations to ${config.databasePath}.`);
} finally {
    closeDatabase(database);
}
