// Build dell'app iPhone: stessa interfaccia Vue, archivio sul dispositivo al posto di Laravel.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
const path = relative => fileURLToPath(new URL(relative, import.meta.url));
// Genera sw.js con l'elenco dei file della build: l'app installata da Safari funziona offline.
function serviceWorker() {
    return {
        name: 'custodia-service-worker',
        apply: 'build',
        generateBundle(_, bundle) {
            const publicDir = path('./resources/mobile/public'), hash = createHash('sha256');
            const publicFiles = readdirSync(publicDir, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
                .map(entry => (entry.parentPath + '/' + entry.name).replace(/\\/g, '/').slice(publicDir.replace(/\\/g, '/').length + 1)).sort();
            publicFiles.forEach(file => hash.update(file).update(readFileSync(publicDir + '/' + file)));
            const built = Object.keys(bundle).filter(file => file !== 'index.html' && file !== 'sw.js').sort();
            built.forEach(file => hash.update(file));
            const files = ['./', ...[...built, ...publicFiles].map(file => './' + file)];
            this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const CACHE = 'custodia-${hash.digest('hex').slice(0, 16)}', FILES = ${JSON.stringify(files)};
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('custodia-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== location.origin) return;
  event.respondWith(caches.match(event.request, { ignoreSearch: true, ignoreVary: true }).then(hit => hit || fetch(event.request).catch(() => event.request.mode === 'navigate' ? caches.match('./') : Response.error())));
});
` });
        },
    };
}
export default defineConfig({
    root: path('./resources/mobile'),
    base: './',
    plugins: [vue(), serviceWorker()],
    resolve: { alias: { '#api': path('./resources/js/api/device.js') } },
    build: { outDir: path('./resources/mobile/dist'), emptyOutDir: true, target: 'safari15' },
    server: { fs: { allow: [path('.')] } },
    preview: { host: '127.0.0.1', port: 8002, strictPort: true },
});
