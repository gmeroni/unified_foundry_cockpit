// temporary full-page shooter — delete after use
//   node design/_full.mjs 06-data 1440 light [sliceHeight]
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const [screen, w = '1440', theme = 'light'] = process.argv.slice(2);
const width = Number(w);
const OUT = path.join('design', 'shots', '_full');
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width, height: 1000 }, deviceScaleFactor: 1 });
await page.goto(`http://127.0.0.1:4321/${screen}`, { waitUntil: 'networkidle' });
await page.evaluate((t) => {
  document.documentElement.dataset.theme = t;
}, theme);
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(300);

const h = await page.evaluate(() => document.documentElement.scrollHeight);
console.log('page height', h);
// slice it so each PNG stays legible
const SLICE = 1400;
let i = 0;
for (let y = 0; y < h; y += SLICE) {
  const clipH = Math.min(SLICE, h - y);
  const file = path.join(OUT, `${screen}-${width}-${theme}-${String(i).padStart(2, '0')}.png`);
  await page.screenshot({
    path: file,
    clip: { x: 0, y, width, height: clipH },
    fullPage: true,
  });
  console.log(file);
  i++;
}
// console errors
const msgs = [];
page.on('console', (m) => msgs.push(m.text()));
await browser.close();
