/**
 * TABAH! — accessibility audit (axe-core in real Chromium).
 *
 * Reuses the smoke harness: loads the built extension into headless Chromium,
 * injects axe-core into each real surface and runs WCAG 2.x A/AA rules:
 *   1. the popup (dark theme),
 *   2. the dashboard overview (dark theme),
 *   3. the dashboard overview flipped to the light theme (the same
 *      `theme-light` class the store's real toggle applies).
 *
 * Exits 1 on any critical/serious violation. Moderate/minor findings are
 * reported for triage but do not fail the run.
 *
 * Run: npm run a11y   (requires `npx playwright install chromium --no-shell`)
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
const surfaces = [];

const userDataDir = mkdtempSync(join(tmpdir(), 'tabah-a11y-'));
let context;
try {
  context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });

  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 20000 });
  if (!sw) throw new Error('no MV3 service worker — cannot audit');
  const extensionId = new URL(sw.url()).host;

  async function audit(label, url, { light = false } = {}) {
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'networkidle' });
    if (light) {
      // flip the theme the same way the app's real toggle does (store → classList)
      await page.evaluate(() => document.documentElement.classList.add('theme-light'));
      await page.waitForTimeout(150);
    }
    // MV3's strict CSP (`script-src 'self'`) blocks any injected <script>, so axe
    // runs through CDP Runtime.evaluate — the DevTools channel, main world, CSP-immune.
    // axe source is JSON-stringified so its own backticks/quotes can't break the template.
    const runAxe = `(function(){ var axeSource = ${JSON.stringify(AXE_SRC)}; (0, eval)(axeSource);
      return window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        resultTypes: ['violations'],
      }).then(function(r){
        return r.violations.map(function(v){
          return { id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length,
                   targets: v.nodes.slice(0, 6).map(function(n){ return n.target.join(' '); }),
                   detail: v.nodes.slice(0, 6).map(function(n){ return (n.failureSummary || '').split('\\n').slice(1).join(' ') || (n.failureSummary || ''); }) };
        });
      });
    })()`;
    const cdp = await context.newCDPSession(page);
    await cdp.send('Runtime.enable');
    const { result } = await cdp.send('Runtime.evaluate', {
      expression: runAxe,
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
