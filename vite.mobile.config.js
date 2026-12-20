// Build dell'app iPhone: stessa interfaccia Vue, archivio sul dispositivo al posto di Laravel.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
const path = relative => fileURLToPath(new URL(relative, import.meta.url));
export default defineConfig({
    root: path('./resources/mobile'),
    plugins: [vue()],
    resolve: { alias: { '#api': path('./resources/js/api/device.js') } },
    build: { outDir: path('./resources/mobile/dist'), emptyOutDir: true, target: 'safari15' },
    server: { fs: { allow: [path('.')] } },
    preview: { host: '127.0.0.1', port: 8002, strictPort: true },
});
