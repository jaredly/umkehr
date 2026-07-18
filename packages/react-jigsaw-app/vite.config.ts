import UnpluginTypia from '@typia/unplugin/vite';
import {defineConfig} from 'vite';

export default defineConfig({
    plugins: [UnpluginTypia()],
    build: {
        emptyOutDir: false,
        lib: {
            entry: {
                index: 'src/index.ts',
                syncDefinition: 'src/syncDefinition.ts',
            },
            formats: ['es'],
            fileName: (_format, entryName) => `${entryName}.js`,
        },
        rollupOptions: {
            external: (id) => !id.startsWith('.') && !id.startsWith('/'),
        },
    },
});
