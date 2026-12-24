import {createPasswordVerifier, randomToken} from '../src/persistedAuth.js';

const username = process.argv[2]?.trim();
if (!username) throw new Error('Usage: bun run account:generate <username> [stable-id]');

const password = randomToken(24);
const user = {
    id: process.argv[3]?.trim() || crypto.randomUUID(),
    username,
    passwordVerifier: await createPasswordVerifier(password),
};

console.log(JSON.stringify({version: 1, users: [user]}, null, 2));
console.error(`Generated password for ${username}: ${password}`);
