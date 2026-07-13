import {configDefaults, defineConfig} from 'vitest/config';
import UnpluginTypia from '@typia/unplugin/vite';

export default defineConfig({
    plugins: [UnpluginTypia()],
    resolve: {
        dedupe: ['react', 'react-dom'],
    },
    test: {
        exclude: [...configDefaults.exclude, 'tests/**'],
    },
});
