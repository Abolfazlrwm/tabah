/**
 * TABAH! — accessibility audit (axe-core in real Chromium).
 *
 * Reuses the smoke harness: loads the built extension into headless Chromium,
 * injects axe-core into each real surface and runs WCAG 2.x A/AA rules:
 *   1. the popup (dark theme),
 *   2. the dashboard overview (dark theme),
 *   3. the dashboard overview flipped to the light theme (the same
 *      `theme-light` class the store's real toggle applies),
 *   4. the Settings tab in both themes (forms, dialogs, live status text),
 *      and the Insights tab with a seeded hour-by-hour heatmap,
 *   5. the popup, overview and Settings again in Persian — right-to-left,
 *      Persian font — after switching the language through the real control.
 *
 * Exits 1 on any critical/serious violation. Moderate/minor findings are
 * reported for triage but do not fail the run.
 *
 * Run: npm run a11y   (requires `npx playwright install chromium --no-shell`)
 *      PW_CHANNEL=msedge npm run a11y   — use an installed Chromium-based
 *      browser instead (e.g. where the Playwright download is unavailable).
 */
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const AXE = require.resolve('axe-core/axe.min.js');
const AXE_SRC = readFileSync(AXE, 'utf8');
const DIST = resolve('dist');
const FAILING_IMPACTS = new Set(['critical', 'serious']);
/** Runs the injected axe-core and returns violations as plain data. A constant: nothing is interpolated. */
const RUN_AXE = `window.axe.run(document, {
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
  resultTypes: ['violations'],
}).then(function (r) {
  return r.violations.map(function (v) {
    return {
      id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length,
      targets: v.nodes.slice(0, 6).map(function (n) { return n.target.join(' '); }),
      detail: v.nodes.slice(0, 6).map(function (n) {
        var summary = n.failureSummary || '';
        return summary.split('\\n').slice(1).join(' ') || summary;
      }),
    };
  });
})`;
const surfaces = [];

const userDataDir = mkdtempSync(join(tmpdir(), 'tabah-a11y-'));
let context;
try {
  context = await chromium.launchPersistentContext(userDataDir, {
    channel: process.env.PW_CHANNEL || 'chromium',
    headless: true,
    // The UI staggers fade/rise entrance animations (up to ~740ms). Auditing
    // mid-animation measures half-transparent text and reports bogus contrast
    // failures depending on machine speed. The app's CSS collapses every
    // animation under prefers-reduced-motion, so emulating it makes the audit
    // deterministic and measures the final, settled colors.
    reducedMotion: 'reduce',
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });

  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 20000 });
  if (!sw) throw new Error('no MV3 service worker — cannot audit');
  const extensionId = new URL(sw.url()).host;

  /**
   * Give the Insights heatmap something to draw: one finished day with hourly
   * data, written through the extension's own storage. The worker may write
   * concurrently (tab events flush the tracker), so callers verify the
   * heatmap actually rendered and seed again if a write raced this one.
   */
  async function seedHourlyRhythm(page) {
    await page.evaluate(async () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const pad = (n) => String(n).padStart(2, '0');
      const key = `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`;
      const hour = 3_600_000;
      const stored = (await chrome.storage.local.get('tabah:data'))['tabah:data'];
      const data = stored && typeof stored === 'object' ? stored : { version: 1, days: {} };
      data.days = data.days || {};
      data.days[key] = {
        date: key,
        totalMs: 3 * hour,
        visitCount: 3,
        byDomain: {
          'docs.example.com': {
            domain: 'docs.example.com',
            ms: 3 * hour,
            visits: 3,
            firstVisit: yesterday.getTime(),
            lastVisit: yesterday.getTime(),
            hours: { 9: hour, 10: hour / 2, 21: hour * 1.5 },
          },
        },
      };
      await chrome.storage.local.set({ 'tabah:data': data });
    });
  }

  async function audit(label, url, { light = false, tab = null, dir = 'ltr', heatmap = false } = {}) {
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'networkidle' });
    // Audit the layout the label claims: wait for the stored language to apply.
    await page.waitForFunction((want) => document.documentElement.dir === want, dir, { timeout: 5000 });
    if (tab) {
      // Navigate like a user: the dashboard nav exposes each section by name.
      await page.getByRole('button', { name: tab, exact: true }).first().click();
      await page.waitForTimeout(150);
    }
    if (heatmap) {
      // Audit the drawn heatmap, not its empty state.
      const map = page.locator('[role="img"][aria-label]').filter({ has: page.locator('span[title]') });
      for (let attempt = 0; (await map.count()) === 0; attempt++) {
        if (attempt === 3) throw new Error(`${label}: the hour-by-hour heatmap never rendered`);
        await seedHourlyRhythm(page);
        await page.waitForTimeout(400); // the live store refresh coalesces writes for 250ms
      }
    }
    if (light) {
      // flip the theme the same way the app's real toggle does (store → classList)
      await page.evaluate(() => document.documentElement.classList.add('theme-light'));
      await page.waitForTimeout(150);
    }
    // MV3's strict CSP (`script-src 'self'`) blocks any injected <script>, so axe
    // runs through CDP Runtime.evaluate — the DevTools channel, main world, CSP-immune.
    // Two evaluations, no code built from data: axe-core's own source as-is, then
    // the fixed RUN_AXE expression.
    const cdp = await context.newCDPSession(page);
    await cdp.send('Runtime.enable');
    const injected = await cdp.send('Runtime.evaluate', { expression: AXE_SRC });
    if (injected.exceptionDetails) {
      throw new Error(`axe failed to load on ${label}: ${injected.exceptionDetails.text}`);
    }
    const { result } = await cdp.send('Runtime.evaluate', {
      expression: RUN_AXE,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(`axe failed on ${label}: ${result.exceptionDetails.exception?.description || result.exceptionDetails.text}`);
    }
    if (!result.value) {
      throw new Error(`axe eval returned nothing on ${label}: ${JSON.stringify(result).slice(0, 600)}`);
    }
    const violations = result.value;
    const blocking = violations.filter((v) => FAILING_IMPACTS.has(v.impact));
    surfaces.push({ label, violations, blocking: blocking.length });
    console.log(`\n=== ${label} — ${violations.length} violation type(s), ${blocking.length} blocking ===`);
    for (const v of violations) {
      const mark = FAILING_IMPACTS.has(v.impact) ? 'BLOCK' : 'note ';
      console.log(`${mark}  [${v.impact}] ${v.id}: ${v.help} — ${v.nodes} node(s)`);
      v.targets.forEach((t, i) => console.log(`        ${t}${v.detail?.[i] ? `  →  ${v.detail[i]}` : ''}`));
    }
    await page.close();
  }

  await audit('popup (dark)', `chrome-extension://${extensionId}/src/popup/index.html`);
  await audit('dashboard overview (dark)', `chrome-extension://${extensionId}/src/dashboard/index.html`);
  await audit('dashboard overview (light)', `chrome-extension://${extensionId}/src/dashboard/index.html`, { light: true });
  await audit('dashboard settings (dark)', `chrome-extension://${extensionId}/src/dashboard/index.html`, { tab: 'Settings' });
  await audit('dashboard insights (dark)', `chrome-extension://${extensionId}/src/dashboard/index.html`, {
    tab: 'Insights',
    heatmap: true,
  });
  await audit('dashboard settings (light)', `chrome-extension://${extensionId}/src/dashboard/index.html`, {
    light: true,
    tab: 'Settings',
  });

  // Persian: switch the stored language through the real Settings control.
  const switcher = await context.newPage();
  await switcher.goto(`chrome-extension://${extensionId}/src/dashboard/index.html`, { waitUntil: 'networkidle' });
  await switcher.getByRole('button', { name: 'Settings', exact: true }).first().click();
  await switcher.getByRole('button', { name: /فارسی/ }).click();
  await switcher.waitForFunction(() => document.documentElement.dir === 'rtl', null, { timeout: 5000 });
  await switcher.close();

  await audit('popup (Persian, dark)', `chrome-extension://${extensionId}/src/popup/index.html`, { dir: 'rtl' });
  await audit('dashboard overview (Persian, dark)', `chrome-extension://${extensionId}/src/dashboard/index.html`, {
    dir: 'rtl',
  });
  await audit('dashboard settings (Persian, light)', `chrome-extension://${extensionId}/src/dashboard/index.html`, {
    dir: 'rtl',
    light: true,
    tab: 'تنظیمات',
  });
  await audit('dashboard insights (Persian, light)', `chrome-extension://${extensionId}/src/dashboard/index.html`, {
    dir: 'rtl',
    light: true,
    tab: 'تحلیل‌ها',
    heatmap: true,
  });
} catch (err) {
  console.error('HARNESS ERROR:', err.message);
  process.exit(1);
} finally {
  if (context) await context.close().catch(() => {});
  rmSync(userDataDir, { recursive: true, force: true });
}

const totalBlocking = surfaces.reduce((n, s) => n + s.blocking, 0);
console.log(`\n${'='.repeat(56)}`);
console.log(totalBlocking === 0
  ? 'a11y PASSED — no critical/serious WCAG 2.x A/AA violations on any surface'
  : `a11y FAILED — ${totalBlocking} blocking finding(s) across ${surfaces.length} surfaces`);
process.exit(totalBlocking === 0 ? 0 : 1);
