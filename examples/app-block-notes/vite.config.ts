import UnpluginTypia from '@typia/unplugin/vite';
import {defineConfig} from 'vite';

export default defineConfig({
    plugins: [UnpluginTypia()],
    resolve: {dedupe: ['react', 'react-dom']},
    server: {proxy: {'/api': 'http://127.0.0.1:8787'}},
});
