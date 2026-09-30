/*
 * shoot.mjs — render every mockup at every target width, in both themes.
 *
 * Not a toy: this is the harness the redesign needs to be verifiable at all. The
 * incumbent could not do it, because scripts/css-parity.mjs records that headless
 * screenshotting HANGS on backdrop-filter glass panels. Nothing here is translucent,
 * so this works — a practical argument for the direction, not just an aesthetic one.
 *
 * VIEWPORT AND FULL PAGE, BOTH, BECAUSE THEY ANSWER DIFFERENT QUESTIONS. The
 * viewport shot is what the user actually sees on open and is the one to judge
 * hierarchy from. The full-page shot is the only way to review a long screen at all:
 * 06-data is ~3090px tall and 07-states ~2570px, so a viewport capture verified
 * roughly the first third of each and three separate agents had to hand-roll their
 * own full-page script to see their own work. That is a harness defect, not their
 * problem.
 *
 *   node design/shoot.mjs [screen ...]        both captures
 *   node design/shoot.mjs --viewport [screen] viewport only, for a quick loop
 */
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const BASE = process.env.MOCKUP_BASE ?? 'http://127.0.0.1:4321';
const OUT = path.join('design', 'shots');

// ~60% of use is the first one. It is the target, not an afterthought.
const WIDTHS = [
  { name: '3440', width: 3440, height: 1440 },
  { name: '1920', width: 1920, height: 1080 },
  { name: '1280', width: 1280, height: 900 },
];

const argv = process.argv.slice(2);
const viewportOnly = argv.includes('--viewport');
const screens = argv.filter((a) => !a.startsWith('--'));
const ALL = [
  '01-overview',
  '02-capacity',
  '03-estimates',
  '04-roadmap',
  '05-contract',
  '06-data',
  '07-states',
  '08-system',
];
const targets = screens.length ? screens : ALL;

const browser = await chromium.launch();
await mkdir(OUT, { recursive: true });

let shot = 0;
for (const screen of targets) {
  const res = await fetch(`${BASE}/${screen}`).catch(() => null);
  if (!res || !res.ok) {
    console.log(`skip ${screen} (not built yet)`);
    continue;
  }
  for (const vp of WIDTHS) {
    for (const theme of ['light', 'dark']) {
      // 3440 at deviceScaleFactor 1 keeps the file sane; the point is layout.
      const page = await browser.newPage({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: 1,
      });
      await page.goto(`${BASE}/${screen}`, { waitUntil: 'networkidle' });
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);
      // let the webfont settle so the mono columns measure correctly
      await page.evaluate(() => document.fonts.ready);
      // .btn transitions background-color and color, so flipping the theme and
      // shooting in the same tick catches every button mid-interpolation — the
      // primary button photographed as a washed-out grey slab. Let it land.
      await page.waitForTimeout(300);
      const file = path.join(OUT, `${screen}-${vp.name}-${theme}.png`);
      await page.screenshot({ path: file, fullPage: false });
      shot++;
      console.log(file);

      if (!viewportOnly) {
        // Chromium's full-page capture RESIZES the viewport rather than scrolling,
        // so every position:fixed element paints once, at its viewport position —
        // the side nav stops a third of the way down a tall page and the theme
        // toggle floats in the middle of the content. That reads as a layout bug
        // in the PNG and is not one. Pinning them to the document photographs the
        // page instead of the artifact. The harness toggle is not product, so it
        // just goes.
        await page.evaluate(() => {
          document.querySelectorAll('.mockbar').forEach((el) => (el.style.display = 'none'));
          const docH = document.documentElement.scrollHeight;
          document.querySelectorAll('*').forEach((el) => {
            const cs = getComputedStyle(el);
            if (cs.position !== 'fixed') return;
            const wasFullHeight = el.getBoundingClientRect().height >= window.innerHeight - 1;
            el.style.position = 'absolute';
            // A fixed full-height rail measured 100% of the VIEWPORT. Absolute, that
            // same 100% is now a fraction of a tall page, so it paints short and
            // reads as a half-drawn sidebar. Give it the document instead.
            if (wasFullHeight) el.style.height = `${docH}px`;
          });
          // The side nav is content-height, not viewport-height, so the rule above
          // does not catch it — un-fixed it paints as a short grey stub beside a
          // 5000px page and reads as broken. It is a rail; give it the page.
          document.querySelectorAll('.cds--side-nav').forEach((el) => {
            el.style.height = `${docH}px`;
          });
        });
        const full = path.join(OUT, `${screen}-${vp.name}-${theme}-full.png`);
        await page.screenshot({ path: full, fullPage: true });
        shot++;
        const h = await page.evaluate(() => document.documentElement.scrollHeight);
        // A page much taller than its viewport is not a bug, but it IS the thing a
        // viewport capture silently hides, so say how much went unseen.
        if (h > vp.height * 1.2) {
          console.log(`${full}   (${h}px tall — ${Math.round((1 - vp.height / h) * 100)}% below the fold)`);
        } else {
          console.log(full);
        }
      }
      await page.close();
    }
  }
}
await browser.close();
console.log(`\n${shot} shot(s).`);
