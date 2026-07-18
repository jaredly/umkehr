import {runOperatorCommand} from '@umkehr/crdt-server-with-auth';
import {serverConfigFromEnv} from './exampleConfig';
import {assertDatabaseMigrated, closeDatabase, openDatabase} from './database';
import {createEmailSender} from './email.node';
import {nodeServerCrypto} from './serverCrypto.node';

const config = serverConfigFromEnv();
const database = openDatabase(config.databasePath);

try {
    assertDatabaseMigrated(database);
    const [command, ...rawArgs] = process.argv.slice(2);
    const result = await runOperatorCommand(
        {
            sqlite: database,
            config,
            crypto: nodeServerCrypto,
            email: createEmailSender(config),
            invitationUrl(input) {
                const url = new URL('/', config.baseUrl);
                url.searchParams.set('invite', input.token);
                url.searchParams.set('email', input.email);
                return url.toString();
            },
        },
        command,
        parseArgs(rawArgs),
    );
    console.log(JSON.stringify(result, null, 2));
} catch (error) {
    console.error(JSON.stringify({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
    }, null, 2));
    process.exitCode = 1;
} finally {
    closeDatabase(database);
}

function parseArgs(values: string[]) {
    const result = new Map<string, string | true>();
    for (let index = 0; index < values.length; index++) {
        const value = values[index]!;
        if (!value.startsWith('--')) throw new Error(`Unexpected argument: ${value}`);
        const key = value.slice(2);
        const next = values[index + 1];
        if (!next || next.startsWith('--')) result.set(key, true);
        else {
            result.set(key, next);
            index++;
        }
    }
    return result;
}
