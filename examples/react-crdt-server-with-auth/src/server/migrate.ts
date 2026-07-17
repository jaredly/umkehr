import {serverConfigFromEnv} from './config';
import {closeDatabase, openDatabase} from './database';
import {applyMigrations, loadMigrations} from './migrations';

const config = serverConfigFromEnv();
const database = openDatabase(config.databasePath);
try {
    const migrations = await loadMigrations();
    applyMigrations(database, migrations);
    console.log(`Applied ${migrations.length} migrations to ${config.databasePath}.`);
} finally {
    closeDatabase(database);
}
