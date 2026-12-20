import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import laravel from 'laravel-vite-plugin';
import vue from '@vitejs/plugin-vue';
export default defineConfig({
    plugins: [laravel({ input: ['resources/js/app.js'], refresh: true }), vue()],
    resolve: { alias: { '#api': fileURLToPath(new URL('./resources/js/api/http.js', import.meta.url)) } },
});
