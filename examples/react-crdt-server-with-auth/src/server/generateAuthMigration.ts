import {getMigrations} from 'better-auth/db/migration';
import {createAuth} from './auth';
import {serverConfigFromEnv} from './config';
import {closeDatabase, openDatabase} from './database';
import {CapturedEmailSender} from './email';

const config = serverConfigFromEnv({
    AUTH_DATABASE_PATH: ':memory:',
});
const database = openDatabase(':memory:');
try {
    const auth = createAuth(config, database, new CapturedEmailSender());
    const migrations = await getMigrations(auth.options);
    process.stdout.write(await migrations.compileMigrations());
} finally {
    closeDatabase(database);
}
