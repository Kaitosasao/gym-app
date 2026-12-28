import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { installable } from './tools/installable.ts';

/**
 * Builds into /dist, which Cloudflare publishes (wrangler.jsonc). Never build
 * into /docs: that is the old app, kept as it was as a safety copy.
 */
export default defineConfig({
  base: './',
  plugins: [react(), installable()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString().slice(0, 16)),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'safari16.4',
    // The security policy only allows files, not data: addresses.
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200,
  },
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
});
