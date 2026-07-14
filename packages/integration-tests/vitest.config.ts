import {fileURLToPath} from 'node:url';
import UnpluginTypia from '@typia/unplugin/vite';
import {defineConfig} from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  plugins: [UnpluginTypia()],
  test: {
    root,
  },
});
