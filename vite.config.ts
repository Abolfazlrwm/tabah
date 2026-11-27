import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// TABAH! — Manifest V3 build.
//
// Outputs:
//   dist/background.js          the MV3 service worker (single file, ES module)
//   dist/src/popup/index.html   popup entry
//   dist/src/dashboard/index.html  dashboard (options) entry
//   dist/assets/*.js|css        hashed chunks/styles for the HTML pages
//   public/*                    manifest.json + icons, copied verbatim
//
// The service worker entry is emitted under a FIXED name because
// manifest.json references it. All other entries are hashed.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, 'src/popup/index.html'),
        dashboard: resolve(__dirname, 'src/dashboard/index.html'),
        background: resolve(__dirname, 'src/background/index.ts'),
      },
      output: {
        entryFileNames: (chunk) => {
          if (chunk.name === 'background') return 'background.js';
          return 'assets/[name]-[hash].js';
        },
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]',
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
  },
});
