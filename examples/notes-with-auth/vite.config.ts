import {defineConfig} from 'vite';

const apiOrigin = `http://127.0.0.1:${process.env.AUTH_SERVER_PORT ?? '8790'}`;

export default defineConfig({
    server: {
        port: 5173,
        strictPort: true,
        proxy: {
            '/api': apiOrigin,
            '/health': apiOrigin,
            '/sync': {
                target: apiOrigin,
                ws: true,
            },
        },
    },
});
