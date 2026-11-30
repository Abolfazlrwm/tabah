"""Render slides[0:4] at 1280x720 and report overflow/clipping issues."""
import json
from playwright.sync_api import sync_playwright

SLIDES_DIR = "/home/z/my-project/download/slides"
OUT_DIR = "/tmp/render"
FILES = ["slide_01.html", "slide_02.html", "slide_03.html", "slide_04.html"]

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    for f in FILES:
        page.goto(f"file://{SLIDES_DIR}/{f}")
        page.wait_for_timeout(2500)  # let Tailwind CDN + fonts settle
        report = page.evaluate(
            """() => {
              const s = document.querySelector('.slide');
              const r = s.getBoundingClientRect();
              const out = {slide: [r.width, r.height], docScroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight], offenders: []};
              const sr = s.getBoundingClientRect();
              for (const el of s.querySelectorAll('*')) {
                const b = el.getBoundingClientRect();
                if (b.width === 0 && b.height === 0) continue;
                if (b.bottom > sr.bottom + 1 || b.top < sr.top - 1 || b.right > sr.right + 1 || b.left < sr.left - 1) {
                  out.offenders.push({tag: el.tagName, cls: (el.className + '').slice(0, 40), rect: [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)]});
                }
              }
              return out;
            }"""
        )
        print(f, json.dumps(report, ensure_ascii=False))
        page.screenshot(path=f"{OUT_DIR}/{f.replace('.html', '')}.png", clip={"x": 0, "y": 0, "width": 1280, "height": 720})
    browser.close()
print("done")
