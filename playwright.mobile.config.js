import { defineConfig } from '@playwright/test';
// Prova la build dell'app iPhone nel browser: l'archivio usa IndexedDB al posto dei file del telefono.
export default defineConfig({
  testDir: './tests/mobile',
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:8002', channel: 'chrome', viewport: { width: 390, height: 844 }, screenshot: 'only-on-failure' },
  webServer: { command: 'npm run build:mobile && npm run preview:mobile', url: 'http://127.0.0.1:8002', reuseExistingServer: false, timeout: 60000 },
});
