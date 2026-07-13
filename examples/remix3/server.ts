import * as http from 'node:http';
import {createRequestListener} from 'remix/node-fetch-server';
import {router} from './app/router.ts';

const port = process.env.PORT ? Number.parseInt(process.env.PORT, 10) : 44100;

const server = http.createServer(
    createRequestListener(async (request) => {
        try {
            return await router.fetch(request);
        } catch (error) {
            console.error(error);
            return new Response('Internal Server Error', {status: 500});
        }
    }),
);

await new Promise<void>((resolve) => {
    server.listen(port, resolve);
});

const address = server.address();
const actualPort = typeof address === 'object' && address ? address.port : port;
console.log(`Server listening on http://localhost:${actualPort}`);

let shuttingDown = false;

function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
