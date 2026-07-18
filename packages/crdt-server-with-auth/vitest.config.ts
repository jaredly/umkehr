import UnpluginTypia from '@typia/unplugin/vite';
import {defineConfig} from 'vitest/config';

export default defineConfig({
    plugins: [UnpluginTypia()],
    test: {
        environment: 'node',
    },
});
