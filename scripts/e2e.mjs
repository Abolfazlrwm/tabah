/**
 * TABAH! — end-to-end tracking test in a real browser.
 *
 * The smoke test proves the pages load; this proves the PRODUCT works: the
 * built extension, loaded into real Chromium, must turn real browsing into
 * stored stats, and the Settings UI must be able to exclude + erase a site.
 *
 *   1. a local HTTP server serves a page under a real-looking hostname
 *      (`tabah-e2e.test`, DNS-mapped to 127.0.0.1 — localhost/IPs are
 *      deliberately untracked by the product),
 *   2. the page is browsed, then another tab is activated: the tab switch
 *      must credit the visited host in chrome.storage.local — and, when the
 *      machine reports the user idle, must NOT (idle is sticky until real
 *      activity). User presence is simulated by answering chrome.idle
 *      queries with 'active', since OS input cannot be synthesized,
 *   3. the service worker has Web Locks (the cross-context write lock),
 *   4. Settings: paste the page URL into the exclusion box, tick "erase past
 *      data", confirm — the host must be excluded AND gone from history,
 *      with day totals reduced to match.
 *
 * Run: npm run build && npm run e2e
 *      PW_CHANNEL=msedge npm run e2e   — use an installed Chromium-based browser.
 * Set E2E_SCREENSHOT=path.png to save a screenshot of the Settings result.
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const DIST = resolve('dist');
const HOST = 'tabah-e2e.test';
const problems = [];

function check(ok, label, detail = '') {
  const line = `${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`;
  console.log(line);
  if (!ok) problems.push(line);
}

const server = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end('<!doctype html><title>TABAH e2e</title><h1>Somewhere worth tracking</h1>');
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const port = server.address().port;
const siteUrl = `http://${HOST}:${port}/some/private/path?q=secret`;

const userDataDir = mkdtempSync(join(tmpdir(), 'tabah-e2e-'));
let context;
try {
  context = await chromium.launchPersistentContext(userDataDir, {
    channel: process.env.PW_CHANNEL || 'chromium',
    headless: true,
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 900 },
    args: [
      `--disable-extensions-except=${DIST}`,
      `--load-extension=${DIST}`,
      `--host-resolver-rules=MAP ${HOST} 127.0.0.1`,
      // Test traffic is local by definition: a system proxy/VPN would receive the
      // request by hostname, bypass the DNS mapping above and answer with an error.
      '--no-proxy-server',
    ],
  });

  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 20000 });
  const extensionId = new URL(sw.url()).host;
  const dashboardUrl = `chrome-extension://${extensionId}/src/dashboard/index.html`;

  // 3 — the cross-context write lock exists where the tracker runs.
  const locks = await sw.evaluate(() => typeof navigator.locks?.request);
  check(locks === 'function', 'service worker has Web Locks', `navigator.locks.request: ${locks}`);

  const dash = await context.newPage();
  await dash.goto(dashboardUrl, { waitUntil: 'networkidle' });
  const readData = () =>
    dash.evaluate(async () => (await chrome.storage.local.get('tabah:data'))['tabah:data']);
  const hostMs = async () =>
    Object.values((await readData())?.days ?? {}).reduce((sum, d) => sum + (d.byDomain?.[HOST]?.ms ?? 0), 0);

  /** Browse the site for `ms`, then activate the dashboard tab (the switch flushes). */
  async function browse(ms) {
    const site = await context.newPage();
    await site.goto(siteUrl, { waitUntil: 'load' });
    await site.bringToFront();
    await site.waitForTimeout(ms);
    await dash.bringToFront();
    await dash.waitForTimeout(800);
    await site.close();
  }

  // 2a — nobody at the keyboard: browsing must NOT accrue. The OS idle state
  // is real here (an unattended runner is genuinely idle), so this checks the
  // idle-is-sticky rule end to end when the machine reports idle.
  const osIdle = () => sw.evaluate(() => chrome.idle.queryState(60));
  const realIdle = await osIdle();
  if (realIdle !== 'active') {
    await dash.waitForTimeout(3000); // let the startup idle transition land
    await browse(3000);
    const accrued = await hostMs();
    // Only conclusive if nobody touched the machine during the window: real
    // input flips the OS state to active, and then accrual is CORRECT.
    if ((await osIdle()) !== 'active') {
      check(accrued === 0, 'no time accrues while the system is idle', `OS reports "${realIdle}", ${accrued}ms accrued`);
    } else {
      console.log('skip  idle-sticky check — real input arrived during the check (state flipped to active)');
    }
  } else {
    console.log('skip  idle-sticky check — this machine reports the user as active');
  }

  // 2b — a present user. OS input cannot be synthesized, so presence is
  // simulated at the API boundary: chrome.idle.queryState answers 'active'
  // (a test double for the keyboard, not a change to the code under test).
  const simulated = await sw.evaluate(() => {
    const active = async () => 'active';
    try {
      chrome.idle.queryState = active;
    } catch {
      return false;
    }
    return chrome.idle.queryState === active;
  });
  check(simulated, 'user presence simulated', 'chrome.idle.queryState → "active"');
  await browse(4000);
  let tracked = 0;
  for (let i = 0; i < 20 && tracked === 0; i++) {
    tracked = await hostMs();
    if (tracked === 0) await dash.waitForTimeout(500);
  }
  check(tracked > 0, 'real browsing is tracked', `${tracked}ms credited to ${HOST}`);
  check(tracked >= 2000 && tracked <= 60000, 'credited time is plausible', `${tracked}ms for ~4s on the page`);
  const stored = JSON.stringify(await readData());
  check(!stored.includes('secret') && !stored.includes('private/path'), 'only the hostname is stored', 'no path/query in storage');

  // 4 — Settings: paste URL, erase past data, confirm.
  await dash.reload({ waitUntil: 'networkidle' });
  await dash.getByRole('button', { name: 'Settings', exact: true }).first().click();
  await dash.getByLabel('Domain to exclude').fill(siteUrl);
  await dash.getByLabel(/erase this site/i).check();
  await dash.getByRole('button', { name: 'Exclude', exact: true }).click();
  await dash.getByRole('button', { name: 'Exclude & erase' }).click();
  const status = dash.getByRole('status').filter({ hasText: 'erased' });
  await status.waitFor({ timeout: 5000 }).catch(() => undefined);
  check(await status.isVisible(), 'erase confirmation is announced', (await status.textContent().catch(() => '')) ?? '');

  const after = await readData();
  const leftovers = Object.values(after?.days ?? {}).filter((d) => d.byDomain?.[HOST]);
  check(after?.settings?.excludedSites?.includes(HOST), 'pasted URL is excluded as a bare host', JSON.stringify(after?.settings?.excludedSites));
  check(leftovers.length === 0, 'site history is erased', `${leftovers.length} day(s) still mention the host`);
  const consistent = Object.values(after?.days ?? {}).every(
    (d) => d.totalMs >= Object.values(d.byDomain).reduce((sum, s) => sum + s.ms, 0),
  );
  check(consistent, 'day totals stay consistent after erasing');

  if (process.env.E2E_SCREENSHOT) {
    await dash.screenshot({ path: process.env.E2E_SCREENSHOT, fullPage: false });
    console.log(`screenshot → ${process.env.E2E_SCREENSHOT}`);
  }
} catch (err) {
  check(false, 'harness', err?.message ?? String(err));
} finally {
  if (context) await context.close().catch(() => {});
  server.close();
  rmSync(userDataDir, { recursive: true, force: true });
}

if (problems.length > 0) {
  console.error(`\ne2e FAILED — ${problems.length} problem(s)`);
  process.exit(1);
}
console.log('\ne2e PASSED — real browsing became real stats, and the privacy controls work');
