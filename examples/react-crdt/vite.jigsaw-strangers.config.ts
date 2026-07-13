import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';
import UnpluginTypia from '@typia/unplugin/vite';

export default defineConfig({
    plugins: [UnpluginTypia()],
    resolve: {
        dedupe: ['react', 'react-dom'],
    },
    server: {
        proxy: {
            '/api': 'http://127.0.0.1:8788',
        },
    },
    build: {
        outDir: 'dist-jigsaw-strangers',
        rollupOptions: {
            input: fileURLToPath(new URL('./jigsaw-strangers.html', import.meta.url)),
        },
    },
});
