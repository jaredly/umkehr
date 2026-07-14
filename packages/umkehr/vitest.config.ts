import {fileURLToPath} from 'node:url';
import {configDefaults, defineConfig} from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
    test: {
        root,
        exclude: [...configDefaults.exclude, '**.spec.ts', '**/*.bun.test.ts'],
    },
});
