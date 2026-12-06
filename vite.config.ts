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
      // Trip-wires, not vanity numbers: every engine file is pinned at (or just
      // under) its measured floor (re-measured v1.8.0), so ANY drop in core
      // coverage fails CI. Every roast template is rendered by
      // tests/roast-templates.test.ts, hence functions: 100 there.
      // Ungated BY DESIGN, because they are covered by other gates:
      //   - src/popup/**, src/dashboard/**, src/store/**  → real-browser smoke
      //     test + axe-core a11y audit run the actual UI in Chromium
      //   - src/background/index.ts (SW shell, chrome.* I/O) → smoke test again
      thresholds: {
        'src/core/time.ts': { lines: 100, branches: 93 },
        'src/core/aggregations.ts': { lines: 100, branches: 86 }, // v8 branch remapping drifts ~3pts between local/CI; 86 = observed floor across both
        'src/core/types.ts': { lines: 100, branches: 100 },
        'src/core/storage.ts': { lines: 91, branches: 88, functions: 87 },
        'src/core/transfer.ts': { lines: 91, branches: 69 },
        'src/core/urls.ts': { lines: 100, branches: 95, functions: 100 },
        'src/core/roast/engine.ts': { lines: 100, branches: 97, functions: 100 },
        'src/core/gamification/xp.ts': { lines: 100, branches: 88 },
        'src/core/gamification/achievements.ts': { lines: 93, branches: 94, functions: 93 },
        'src/core/gamification/challenges.ts': { lines: 94, branches: 100, functions: 92 },
        'src/core/gamification/engine.ts': { lines: 97, branches: 78 },
        'src/core/mascot/state.ts': { lines: 89, branches: 80 },
        'src/background/tracker.ts': { lines: 100, branches: 100 },
        'src/background/messages.ts': { lines: 100, branches: 100 },
        'src/core/privacy.ts': { lines: 100, branches: 100, functions: 100 },
        'src/core/limits.ts': { lines: 100, branches: 95, functions: 100 },
        'src/core/badge.ts': { lines: 100, branches: 100, functions: 100 },
        'src/core/siteNames.ts': { lines: 98, branches: 89, functions: 100 },
      },
    },
  },
});
