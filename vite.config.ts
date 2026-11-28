import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

/**
 * TABAH! — pages build (popup + dashboard).
 *
 * Outputs:
 *   dist/src/popup/index.html     popup entry
 *   dist/src/dashboard/index.html dashboard (options) entry
 *   dist/assets/*.js|css          hashed chunks/styles for the HTML pages
 *   public/*                      manifest.json + icons, copied verbatim
 *
 * The service worker is built separately (vite.background.config.ts) so it
 * stays a single self-contained file — see its header for why.
 */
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
      },
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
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
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      // DOM entry points only mount the app — every branch below is exercised
      // through the real modules, so counting the mount boilerplate is noise.
      exclude: ['src/popup/main.tsx', 'src/dashboard/main.tsx'],
      reportsDirectory: 'coverage',
    },
  },
});
