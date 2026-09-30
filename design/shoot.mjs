/*
 * shoot.mjs — render every mockup at every target width, in both themes.
 *
 * Not a toy: this is the harness Phase 5 needs. The incumbent could not do it at
 * all, because scripts/css-parity.mjs records that headless screenshotting HANGS on
 * backdrop-filter glass panels. SHEET has no translucency anywhere, so this works —
 * which is the practical argument for the direction, not just the aesthetic one.
 *
 *   node design/shoot.mjs [screen ...]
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

const screens = process.argv.slice(2);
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
      await page.close();
      shot++;
      console.log(file);
    }
  }
}
await browser.close();
console.log(`\n${shot} shot(s).`);
