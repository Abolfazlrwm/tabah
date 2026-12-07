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
    rolldownOptions: {
      input: {
        popup: resolve(import.meta.dirname, 'src/popup/index.html'),
        dashboard: resolve(import.meta.dirname, 'src/dashboard/index.html'),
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
      // Code only: the HTML entry points under src/ are not JavaScript.
      include: ['src/**/*.{ts,tsx}'],
      // DOM entry points only mount the app — every branch below is exercised
      // through the real modules, so counting the mount boilerplate is noise.
      exclude: ['src/popup/main.tsx', 'src/dashboard/main.tsx'],
      reportsDirectory: 'coverage',
      // Trip-wires, not vanity numbers: every engine file is pinned at (or just
      // under) its measured floor, so ANY drop in core coverage fails CI.
      // Measured with Vitest 5, whose v8 coverage is remapped through the AST
      // and counts more branches (`??`, default parameters, optional chains)
      // than Vitest 2 did, so floors are not comparable with ≤1.9.0.
      // tests/roast-templates.test.ts renders EVERY roast template in both
      // languages, hence functions: 100 on the pools.
      // Ungated BY DESIGN, because they are covered by other gates:
      //   - src/popup/**, src/dashboard/**, src/store/**  → real-browser smoke
      //     test + axe-core a11y audit run the actual UI in Chromium, in
      //     English and in Persian
      //   - src/background/index.ts (SW shell, chrome.* I/O) → smoke test again
      thresholds: {
        'src/core/time.ts': { lines: 100, branches: 90 },
        'src/core/aggregations.ts': { lines: 100, branches: 77 },
        'src/core/types.ts': { lines: 100, branches: 100 },
        'src/core/storage.ts': { lines: 95, branches: 93, functions: 84 },
        'src/core/transfer.ts': { lines: 98, branches: 90 },
        'src/core/urls.ts': { lines: 100, branches: 96, functions: 100 },
        'src/core/roast/engine.ts': { lines: 100, branches: 100, functions: 100 },
        'src/core/roast/pools.en.ts': { lines: 100, branches: 100, functions: 100 },
        'src/core/roast/pools.fa.ts': { lines: 100, functions: 100 },
        'src/core/roast/achievementLines.ts': { lines: 100, branches: 100, functions: 100 },
        'src/core/gamification/xp.ts': { lines: 100, branches: 83 },
        'src/core/gamification/achievements.ts': { lines: 98, branches: 97, functions: 100 },
        'src/core/gamification/challenges.ts': { lines: 100, branches: 100, functions: 100 },
        'src/core/gamification/engine.ts': { lines: 100, branches: 97 },
        'src/core/gamification/achievementText.ts': { lines: 100, branches: 100, functions: 100 },
        'src/core/gamification/challengeText.ts': { lines: 100, branches: 100, functions: 100 },
        'src/core/mascot/state.ts': { lines: 100, branches: 90 },
        'src/background/tracker.ts': { lines: 100, branches: 100, functions: 100 },
        'src/background/messages.ts': { lines: 100, branches: 100 },
        'src/core/privacy.ts': { lines: 100, branches: 100, functions: 100 },
        'src/core/limits.ts': { lines: 100, branches: 95, functions: 100 },
        'src/core/badge.ts': { lines: 100, branches: 100, functions: 100 },
        'src/core/siteNames.ts': { lines: 100, branches: 100, functions: 100 },
        'src/background/workerText.ts': { lines: 100, branches: 100, functions: 100 },
        'src/background/tabs.ts': { lines: 100, branches: 100, functions: 100 },
        'src/i18n/index.ts': { lines: 100, branches: 94, functions: 100 },
        'src/i18n/units.ts': { lines: 100, branches: 100, functions: 100 },
        'src/i18n/format.ts': { lines: 100, branches: 97, functions: 100 },
        'src/i18n/load.ts': { lines: 100, functions: 100 },
        'src/i18n/react.tsx': { lines: 100, branches: 100, functions: 100 },
      },
    },
  },
});
