/**
 * TABAH! — product screenshots, regenerated from the real build.
 *
 * Serves dist/ locally and opens it outside the extension, where the app
 * runs in preview mode on its deterministic sample data (never anyone's
 * real browsing). Captures every surface in English and Persian, then
 * composes the Web Store frames and the social preview from those captures,
 * so marketing images can never drift from the product again.
 *
 *   docs/screenshots/*.png         README (English)
 *   docs/screenshots/fa/*.png      README (Persian)
 *   landing/assets/*.png           landing page + social preview
 *   landing/assets/store/*.png     Chrome Web Store, 1280×800 (fa/ for the Persian listing)
 *
 * Run: npm run build && npm run screenshots
 *      PW_CHANNEL=msedge npm run screenshots   — use an installed browser
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';

const DIST = resolve('dist');
const FONT = resolve('node_modules/@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2');
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

if (!existsSync(join(DIST, 'src/dashboard/index.html'))) {
  console.error('dist/ is missing — run `npm run build` first.');
  process.exit(1);
}

const server = createServer((req, res) => {
  const path = join(DIST, decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname));
  if (!path.startsWith(DIST) || !existsSync(path)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
  res.end(readFileSync(path));
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({
  channel: process.env.PW_CHANNEL || 'chromium',
  headless: true,
  args: ['--no-proxy-server'],
});

function save(path, buffer) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, buffer);
  console.log(`wrote ${path}`);
}

/** A browser context in preview mode whose "auto" language resolves to `locale`. */
async function previewContext(locale) {
  return browser.newContext({
    locale,
    deviceScaleFactor: 1,
    reducedMotion: 'reduce', // entrance animations off: capture the settled UI
    colorScheme: 'dark',
  });
}

async function settle(page) {
  await page.waitForLoadState('networkidle');
  // The UI's film-grain overlay (3.5% noise) is invisible at screenshot
  // scale but defeats PNG compression; images come out ~3× smaller without it.
  await page.addStyleTag({ content: 'body::after { display: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
}

const TABS = {
  en: ['Overview', 'Websites', 'Insights', 'Achievements', 'Settings'],
  fa: ['نمای کلی', 'سایت‌ها', 'تحلیل‌ها', 'دستاوردها', 'تنظیمات'],
};
const FILES = ['overview', 'websites', 'insights', 'achievements', 'settings'];

/** Capture the popup and every dashboard tab for one language. */
async function captureSurfaces(lang) {
  const context = await previewContext(lang === 'fa' ? 'fa-IR' : 'en-US');
  const out = {};

  const popup = await context.newPage();
  await popup.setViewportSize({ width: 380, height: 620 });
  await popup.goto(`${origin}/src/popup/index.html`);
  await settle(popup);
  out.popup = await popup.screenshot();

  const dash = await context.newPage();
  await dash.setViewportSize({ width: 1280, height: 800 });
  await dash.goto(`${origin}/src/dashboard/index.html`);
  await settle(dash);
  for (const [i, tab] of TABS[lang].entries()) {
    await dash.getByRole('button', { name: tab, exact: true }).first().click();
    await settle(dash);
    out[FILES[i]] = await dash.screenshot();
  }

  // The landing page pairs the popup with the achievements screen; a
  // shorter, wider crop keeps the two the same height side by side.
  await dash.setViewportSize({ width: 1100, height: 900 });
  await dash.getByRole('button', { name: TABS[lang][3], exact: true }).first().click();
  await settle(dash);
  out.achievementsWide = await dash.screenshot();

  await context.close();
  return out;
}

// ---------------------------------------------------------------------------
// Composed frames (store screenshots, social preview)
// ---------------------------------------------------------------------------

const dataUrl = (buffer, type = 'image/png') => `data:${type};base64,${buffer.toString('base64')}`;

const FRAME_CSS = `
  @font-face {
    font-family: 'Vazirmatn';
    src: url('${dataUrl(readFileSync(FONT), 'font/woff2')}') format('woff2-variations');
    font-weight: 100 900;
    unicode-range: U+0600-06FF, U+200C-200E, U+FB50-FDFF, U+FE70-FEFC;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: 'Vazirmatn', 'Cascadia Mono', 'JetBrains Mono', ui-monospace, monospace;
    color: #ede7dd; overflow: hidden;
    background:
      radial-gradient(ellipse 70% 60% at 20% 110%, rgba(217, 140, 66, .16), transparent 70%),
      repeating-linear-gradient(0deg, transparent 0 43px, rgba(158, 148, 134, .05) 43px 44px),
      repeating-linear-gradient(90deg, transparent 0 43px, rgba(158, 148, 134, .05) 43px 44px),
      #141210;
  }
  /* Persian captions need a proportional fallback: Vazirmatn's Arabic subset
     has no space glyph, and a monospace space pulls Persian words apart. */
  html[dir='rtl'] body { font-family: 'Vazirmatn', 'Segoe UI', system-ui, sans-serif; }
  .logo { font-family: 'Cascadia Mono', 'JetBrains Mono', ui-monospace, monospace;
          font-weight: 800; color: #d98c42; letter-spacing: .04em; direction: ltr; unicode-bidi: isolate; }
  .logo b { color: #df7a56; }
  .window { border: 1px solid #3a352c; border-radius: 14px; overflow: hidden; background: #1e1b17;
            box-shadow: 0 24px 60px rgba(8, 6, 3, .6), inset 0 1px 0 rgba(255, 255, 255, .05); }
  .bar { display: flex; gap: 7px; padding: 10px 14px; border-bottom: 1px solid #292520; direction: ltr; }
  .bar i { width: 10px; height: 10px; border-radius: 50%; background: #3a352c; }
  .window img { display: block; width: 100%; }
  .muted { color: #9e9486; }
`;

function frameHtml(body, { width, height, dir }) {
  return `<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><style>${FRAME_CSS}
    body { width: ${width}px; height: ${height}px; }</style></head><body>${body}</body></html>`;
}

async function render(html, width, height) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const png = await page.screenshot();
  await page.close();
  return png;
}

const CAPTIONS = {
  en: {
    dashboard: ['Your whole internet day at a glance', 'Daily history, rankings and a roast written from your own numbers.'],
    popup: ['Your report card, one click away', "Today's total, the mood, the roast and your top sites."],
    achievements: ['XP for balance, not for binging', 'Challenges, streaks and achievements that reward using the internet less.'],
    persian: ['Also in Persian, right to left', 'Persian digits, Solar Hijri dates and roasts written for Persian readers.'],
  },
  fa: {
    dashboard: ['کل روز اینترنتی‌ات در یک نگاه', 'سابقه‌ی روزانه، رتبه‌بندی سایت‌ها و تیکه‌ای از عددهای خودت.'],
    popup: ['کارنامه‌ات، یک کلیک فاصله', 'زمان امروز، حال‌وهوا، تیکه‌ی روز و سایت‌های پرکار.'],
    achievements: ['امتیاز برای تعادل، نه زیاده‌روی', 'چالش، روزهای پیاپی و دستاوردهایی که به مصرف کمتر جایزه می‌دهند.'],
  },
};

/** 1280×800: the screen in a window (its lower edge cropped), caption underneath. */
function wideFrame(shot, [title], dir) {
  return frameHtml(
    `<div style="position:absolute;left:96px;right:96px;top:40px;height:652px" class="window">
       <div class="bar"><i></i><i></i><i></i></div><img src="${dataUrl(shot)}">
     </div>
     <div style="position:absolute;left:96px;right:96px;top:718px;display:flex;align-items:baseline;gap:22px">
       <span class="logo" style="font-size:30px">TABAH<b>!</b></span>
       <span style="font-size:28px;font-weight:700">${title}</span>
     </div>`,
    { width: 1280, height: 800, dir },
  );
}

/** 1280×800: the popup beside its caption. */
function popupFrame(shot, [title, sub], dir) {
  return frameHtml(
    `<div style="position:absolute;top:70px;${dir === 'rtl' ? 'right' : 'left'}:150px;width:382px" class="window">
       <img src="${dataUrl(shot)}">
     </div>
     <div style="position:absolute;top:0;bottom:0;${dir === 'rtl' ? 'left' : 'right'}:110px;width:560px;
                 display:flex;flex-direction:column;justify-content:center;gap:22px">
       <span class="logo" style="font-size:64px;line-height:1;align-self:flex-start">TABAH<b>!</b></span>
       <span style="font-size:40px;font-weight:800;line-height:1.3">${title}</span>
       <span class="muted" style="font-size:21px;line-height:1.6">${sub}</span>
     </div>`,
    { width: 1280, height: 800, dir },
  );
}

/** 1280×640 social preview (GitHub, link unfurls). */
function socialFrame(shot) {
  return frameHtml(
    `<div style="position:absolute;left:72px;top:0;bottom:0;width:560px;display:flex;flex-direction:column;justify-content:center;gap:18px">
       <span class="muted" style="font-size:15px;letter-spacing:.24em;text-transform:uppercase">Chrome extension · local-first</span>
       <span class="logo" style="font-size:104px;line-height:1">TABAH<b>!</b></span>
       <span style="font-size:27px;font-weight:700;line-height:1.35">Your browser knows what you did today.</span>
       <span class="muted" style="font-size:17px;line-height:1.6">Time tracking, roasts, XP and streaks — computed entirely inside your browser. English &amp; فارسی.</span>
     </div>
     <div style="position:absolute;left:690px;top:96px;width:720px" class="window">
       <div class="bar"><i></i><i></i><i></i></div><img src="${dataUrl(shot)}">
     </div>`,
    { width: 1280, height: 640, dir: 'ltr' },
  );
}

try {
  const en = await captureSurfaces('en');
  const fa = await captureSurfaces('fa');

  for (const [lang, set] of [['en', en], ['fa', fa]]) {
    const dir = lang === 'fa' ? 'docs/screenshots/fa' : 'docs/screenshots';
    save(`${dir}/popup.png`, set.popup);
    for (const name of FILES) save(`${dir}/dashboard-${name}.png`, set[name]);
  }

  save('landing/assets/popup.png', en.popup);
  save('landing/assets/dashboard-overview.png', en.overview);
  save('landing/assets/dashboard-achievements.png', en.achievementsWide);

  const store = [
    ['en', 'landing/assets/store', en],
    ['fa', 'landing/assets/store/fa', fa],
  ];
  for (const [lang, dir, set] of store) {
    const textDir = lang === 'fa' ? 'rtl' : 'ltr';
    save(`${dir}/shot-dashboard.png`, await render(wideFrame(set.overview, CAPTIONS[lang].dashboard, textDir), 1280, 800));
    save(`${dir}/shot-popup.png`, await render(popupFrame(set.popup, CAPTIONS[lang].popup, textDir), 1280, 800));
    save(`${dir}/shot-achievements.png`, await render(wideFrame(set.achievements, CAPTIONS[lang].achievements, textDir), 1280, 800));
  }
  save('landing/assets/store/shot-persian.png', await render(wideFrame(fa.overview, CAPTIONS.en.persian, 'ltr'), 1280, 800));
  save('landing/assets/social-preview.png', await render(socialFrame(en.overview), 1280, 640));
} finally {
  await browser.close();
  server.close();
}
