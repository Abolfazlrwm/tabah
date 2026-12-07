import { defineConfig } from 'vite';
import { resolve } from 'node:path';

/**
 * TABAH! — background service worker build.
 *
 * Built SEPARATELY from the pages so the MV3 service worker is a fully
 * self-contained ES module (no imports into hashed shared chunks — a
 * suspended-and-resumed worker must never depend on another entry's chunk
 * graph). Run after the main build: `vite build --config vite.background.config.ts`.
 */
export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: false,
    rolldownOptions: {
      input: { background: resolve(import.meta.dirname, 'src/background/index.ts') },
      output: {
        entryFileNames: 'background.js',
        format: 'es',
        // One self-contained file: no shared chunks, no dynamic-import splits.
        codeSplitting: false,
      },
    },
  },
});
