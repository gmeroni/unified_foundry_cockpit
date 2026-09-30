/* clip each board section so a 12,000px page can actually be reviewed */
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const BASE = 'http://127.0.0.1:4321';
const screen = process.argv[2] ?? '08-system';
const width = Number(process.argv[3] ?? 1280);
const theme = process.argv[4] ?? 'light';
const only = process.argv[5];
const OUT = path.join('design', 'shots', 'sec');
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
const errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await page.goto(`${BASE}/${screen}`, { waitUntil: 'networkidle' });
await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(400);

const targets = [
  ['head', '.app-pagehead'],
  ['note', '#topnote'],
  ['s1', '.board > section:nth-of-type(1)'],
  ['s2', '.board > section:nth-of-type(2)'],
  ['s3', '.board > section:nth-of-type(3)'],
  ['s4', '.board > section:nth-of-type(4)'],
  ['s5', '.board > section:nth-of-type(5)'],
];
for (const [name, sel] of targets) {
  if (only && only !== name) continue;
  // document-absolute, because locator.screenshot() scrolls and would skew
  // any later viewport-relative boundingBox()
  const box = await page.locator(sel).evaluate((n) => {
    const r = n.getBoundingClientRect();
    return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
  });
  const h = box.height;
  if (h > 2600) {
    const slices = Math.ceil(h / 2200);
    for (let i = 0; i < slices; i++) {
      const y = box.y + i * 2200;
      const hh = Math.min(2200, box.y + box.height - y);
      const f = path.join(OUT, `${screen}-${theme}-${name}-${i + 1}.png`);
      await page.screenshot({ path: f, fullPage: true, clip: { x: box.x, y, width: box.width, height: hh } });
      console.log(f, Math.round(hh));
    }
  } else {
    const f = path.join(OUT, `${screen}-${theme}-${name}.png`);
    await page.locator(sel).screenshot({ path: f });
    console.log(f, Math.round(h));
  }
}
if (errs.length) console.log('CONSOLE ERRORS:', errs.join(' | '));
await browser.close();
