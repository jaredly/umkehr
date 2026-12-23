import {getMigrations} from 'better-auth/db/migration';
import {
    CapturedEmailSender,
    createAuthenticatedCrdtAuth,
} from '@umkehr/crdt-server-with-auth';
import {serverConfigFromEnv} from './exampleConfig';
import {closeDatabase, openDatabase} from './database';
import {nodeServerCrypto} from './serverCrypto.node';

const config = serverConfigFromEnv({
    AUTH_DATABASE_PATH: ':memory:',
});
const database = openDatabase(':memory:');
try {
    const auth = createAuthenticatedCrdtAuth({
        config,
        sqlite: database,
        database,
        email: new CapturedEmailSender(),
        crypto: nodeServerCrypto,
    });
    const migrations = await getMigrations(auth.options);
    process.stdout.write(await migrations.compileMigrations());
} finally {
    closeDatabase(database);
}
