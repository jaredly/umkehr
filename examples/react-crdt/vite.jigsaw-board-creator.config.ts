import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';
import UnpluginTypia from '@typia/unplugin/vite';

export default defineConfig({
    plugins: [UnpluginTypia()],
    resolve: {
        dedupe: ['react', 'react-dom'],
    },
    build: {
        outDir: 'dist-jigsaw-board-creator',
        rollupOptions: {
            input: fileURLToPath(new URL('./jigsaw-board-creator.html', import.meta.url)),
        },
    },
});
