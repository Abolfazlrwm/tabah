const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const slides = ['slide_09.html', 'slide_10.html', 'slide_11.html'];
  const outDir = '/tmp/render';
  require('fs').mkdirSync(outDir, { recursive: true });
  for (const s of slides) {
    const url = 'file://' + path.join('/home/z/my-project/download/slides', s);
    await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 }).catch(e => console.log(s, 'goto warn:', e.message));
    await page.waitForTimeout(1200);
    // overflow check: any element extending beyond the 1280x720 canvas
    const overflow = await page.evaluate(() => {
      const bad = [];
      const els = document.querySelectorAll('.slide *');
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.right > 1281 || r.bottom > 721 || r.left < -1 || r.top < -1) {
          bad.push(`${el.tagName}.${(el.className && el.className.toString().slice(0, 30)) || ''} -> ${JSON.stringify({ l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) })}`);
        }
      }
      return bad;
    });
    console.log(s, 'overflow:', overflow.length ? overflow : 'none');
    await page.screenshot({ path: path.join(outDir, s.replace('.html', '.png')) });
    console.log(s, 'screenshot saved');
  }
  await browser.close();
})();
