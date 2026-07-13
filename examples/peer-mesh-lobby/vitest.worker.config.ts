import {cloudflareTest} from '@cloudflare/vitest-pool-workers';
import {defineConfig} from 'vitest/config';

export default defineConfig({
    plugins: [
        cloudflareTest({
            main: './src/index.worker.ts',
            wrangler: {configPath: './wrangler.jsonc'},
        }),
    ],
    test: {
        include: ['src/**/*.worker.vitest.ts'],
    },
});
