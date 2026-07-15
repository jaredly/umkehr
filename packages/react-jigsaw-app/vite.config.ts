import UnpluginTypia from '@typia/unplugin/vite';
import {defineConfig} from 'vite';

export default defineConfig({
    plugins: [UnpluginTypia()],
    build: {
        emptyOutDir: false,
        lib: {
            entry: 'src/index.ts',
            formats: ['es'],
            fileName: 'index',
        },
        rollupOptions: {
            external: (id) => !id.startsWith('.') && !id.startsWith('/'),
        },
    },
});
