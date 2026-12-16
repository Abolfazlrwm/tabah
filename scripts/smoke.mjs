/**
 * TABAH! — real-browser smoke test.
 *
 * The vitest suite runs in jsdom; this is the only check that loads the
 * actual built artifact into actual Chromium:
 *   1. the MV3 service worker registers (the extension is alive),
 *   2. the popup opens and renders without throwing,
 *   3. the dashboard opens, renders its navigation and can read chrome.storage,
 *   4. neither page logs an uncaught error,
 *   5. both pages load inside their time budget — a slow page is a broken
 *      page (generous ceilings: they catch catastrophic regressions, not
 *      runner jitter),
 *   6. switching to Persian through the real Settings control turns both
 *      pages right-to-left, loads the bundled Persian font, and leaves no
 *      raw message keys or broken values on screen,
 *   7. no page reports a Content-Security-Policy violation (the manifest's
 *      policy is strict; a violation is a feature silently not working).
 *
 * Run: npm run smoke   (requires `npx playwright install chromium --no-shell`)
 *      PW_CHANNEL=msedge npm run smoke   — use an installed Chromium-based
 *      browser instead (e.g. where the Playwright download is unavailable).
 */
import { chromium } from 'playwright';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const DIST = resolve('dist');
const problems = [];

function check(ok, label, detail = '') {
  const line = `${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`;
  console.log(line);
  if (!ok) problems.push(line);
}

/** Console messages a Content-Security-Policy violation produces. */
const CSP_VIOLATION = /Content Security Policy|Refused to (load|execute|apply|connect|frame)/i;
const cspViolations = [];
function watchCsp(page, label) {
  page.on('console', (message) => {
    if (message.type() === 'error' && CSP_VIOLATION.test(message.text())) {
      cspViolations.push(`${label}: ${message.text()}`);
    }
  });
}

/** Visible text that should never reach a user: raw i18n keys, broken values. */
const RAW_KEY =
  /\b(?:common|nav|banner|overview|websites|insights|achievements|settings|popup|chart|mood|importError|transfer|mascot)\.[a-z]\w*/g;
async function textLeaks(page) {
  const text = await page.locator('body').innerText();
  const leaks = [...new Set(text.match(RAW_KEY) ?? [])];
  for (const bad of ['undefined', 'NaN', '[object']) if (text.includes(bad)) leaks.push(bad);
  return leaks;
}

const userDataDir = mkdtempSync(join(tmpdir(), 'tabah-smoke-'));

let context;
try {
  // MV3 extensions need the full Chromium build in new-headless mode — hence
  // channel 'chromium' (the headless *shell* cannot load extensions).
  context = await chromium.launchPersistentContext(userDataDir, {
    channel: process.env.PW_CHANNEL || 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });

  // 1 — service worker
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 20000 });
  const extensionId = sw ? new URL(sw.url()).host : '';
  check(Boolean(sw), 'MV3 service worker registered', sw ? sw.url() : 'no SW target within 20s');
  check(/^[a-p]{32}$/.test(extensionId), 'extension id looks sane', extensionId);

  // 2 — popup (with load-time budget)
  const popupErrors = [];
  const popup = await context.newPage();
  popup.on('pageerror', (e) => popupErrors.push(e.message));
  watchCsp(popup, 'popup');
  const popupT0 = Date.now();
  await popup.goto(`chrome-extension://${extensionId}/src/popup/index.html`, { waitUntil: 'networkidle' });
  const popupLoadMs = Date.now() - popupT0;
  const popupTitle = await popup.title();
  const popupContent = (await popup.locator('body').innerText()).length;
  check(popupTitle.includes('TABAH!'), 'popup opens', `title "${popupTitle}"`);
  check(popupContent > 200, 'popup renders content', `${popupContent} chars of body text`);
  check(popupLoadMs < 8000, 'popup loads within budget', `${popupLoadMs}ms (budget 8s)`);
  check(popupErrors.length === 0, 'popup throws nothing', popupErrors.join(' | ') || 'clean');

  // 3 — dashboard (with load-time budget)
  const dashErrors = [];
  const dash = await context.newPage();
  dash.on('pageerror', (e) => dashErrors.push(e.message));
  watchCsp(dash, 'dashboard');
  const dashT0 = Date.now();
  await dash.goto(`chrome-extension://${extensionId}/src/dashboard/index.html`, { waitUntil: 'networkidle' });
  const dashLoadMs = Date.now() - dashT0;
  const dashTitle = await dash.title();
  const navCount = await dash.getByRole('button', { name: 'Achievements' }).count();
  const storageReachable = await dash.evaluate(
    () => new Promise((res) => chrome.storage.local.get(null, () => res(true)))
  );
  check(dashTitle.includes('TABAH!'), 'dashboard opens', `title "${dashTitle}"`);
  check(navCount === 1, 'dashboard navigation renders', 'Achievements button found');
  const current = await dash.locator('nav [aria-current="page"]').allInnerTexts();
  check(current.length === 1 && current[0].includes('Overview'), 'navigation marks the current section', current.join(' | ') || 'none');
  check(storageReachable, 'chrome.storage.local reachable', 'get(null) callback fired');
  check(dashLoadMs < 12000, 'dashboard loads within budget', `${dashLoadMs}ms (budget 12s)`);
  check(dashErrors.length === 0, 'dashboard throws nothing', dashErrors.join(' | ') || 'clean');
  const enLeaks = await textLeaks(dash);
  check(enLeaks.length === 0, 'dashboard shows no raw keys or broken values', enLeaks.join(' | ') || 'clean');

  // 6 — Persian, switched the way a user does it: Settings → فارسی
  await dash.getByRole('button', { name: 'Settings', exact: true }).first().click();
  await dash.getByRole('button', { name: /فارسی/ }).click();
  await dash.waitForFunction(() => document.documentElement.dir === 'rtl', null, { timeout: 5000 });
  const dashDoc = await dash.evaluate(() => ({
    lang: document.documentElement.lang,
    dir: document.documentElement.dir,
  }));
  check(dashDoc.lang === 'fa', 'Persian switches the dashboard language', `lang="${dashDoc.lang}"`);
  const faNav = await dash.getByRole('button', { name: 'دستاوردها' }).count();
  check(faNav === 1, 'Persian navigation renders', `${faNav} "دستاوردها" button(s)`);
  await dash.getByRole('button', { name: 'نمای کلی' }).first().click();
  await dash.waitForTimeout(300);
  const faLeaks = await textLeaks(dash);
  check(faLeaks.length === 0, 'Persian dashboard shows no raw keys or broken values', faLeaks.join(' | ') || 'clean');
  // These must be checked on the compiled stylesheet: the v4 cascade can
  // override the RTL reset, and a missing config leaves token utilities inert.
  const style = await dash.evaluate(() => {
    const sample = document.createElement('button');
    sample.className = 'text-2xs italic border border-line/20';
    document.body.append(sample);
    const css = getComputedStyle(sample);
    const values = {
      spacing: css.letterSpacing,
      italic: css.fontStyle,
      size: css.fontSize,
      pointer: css.cursor,
      border: css.borderTopColor,
    };
    sample.style.borderTopColor = 'rgb(var(--c-line) / 20%)';
    values.expectedBorder = getComputedStyle(sample).borderTopColor;
    sample.remove();
    return values;
  });
  check(style.spacing === 'normal' && style.italic === 'normal', 'Persian text stays joined and upright');
  check(style.size === '11px' && style.pointer === 'pointer', 'theme type scale and button affordance survive the build');
  check(style.border === style.expectedBorder, 'theme border preserves 20% opacity', style.border);
  // fonts.check() is also true for a face that FAILED to load, so ask the
  // face itself: it must have actually loaded.
  const fontStatus = await dash.evaluate(async () => {
    await document.fonts.load('16px Vazirmatn', 'سلام').catch(() => []);
    const face = [...document.fonts].find((f) => f.family.replace(/["']/g, '') === 'Vazirmatn');
    return face ? face.status : 'missing';
  });
  check(fontStatus === 'loaded', 'bundled Persian font loads offline', `Vazirmatn: ${fontStatus}`);

  const faPopupErrors = [];
  const faPopup = await context.newPage();
  faPopup.on('pageerror', (e) => faPopupErrors.push(e.message));
  watchCsp(faPopup, 'popup (fa)');
  await faPopup.goto(`chrome-extension://${extensionId}/src/popup/index.html`, { waitUntil: 'networkidle' });
  await faPopup.waitForFunction(() => document.documentElement.dir === 'rtl', null, { timeout: 5000 });
  const popupLeaks = await textLeaks(faPopup);
  check(popupLeaks.length === 0, 'Persian popup shows no raw keys or broken values', popupLeaks.join(' | ') || 'clean');
  check(dashErrors.length === 0, 'dashboard throws nothing in Persian', dashErrors.join(' | ') || 'clean');
  check(faPopupErrors.length === 0, 'popup throws nothing in Persian', faPopupErrors.join(' | ') || 'clean');
  check(cspViolations.length === 0, 'no Content-Security-Policy violations on any page', cspViolations.join(' | ') || 'clean');
} catch (err) {
  console.error('HARNESS ERROR:', err.message);
  problems.push(`HARNESS ${err.message}`);
} finally {
  if (context) await context.close().catch(() => {});
  rmSync(userDataDir, { recursive: true, force: true });
}

if (problems.length > 0) {
  console.error(`\nsmoke FAILED (${problems.length} problem${problems.length > 1 ? 's' : ''}):`);
  for (const p of problems) console.error('  -', p);
  process.exit(1);
}
console.log('\nsmoke PASSED — the built extension is alive in real Chromium');
