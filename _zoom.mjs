import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
const [screen, theme, ...sels] = process.argv.slice(2);
const OUT = path.join('design', 'shots', 'zoom');
await mkdir(OUT, { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
await p.goto(`http://127.0.0.1:4321/${screen}`, { waitUntil: 'networkidle' });
await p.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(400);
let i = 0;
for (const sel of sels) {
  const f = path.join(OUT, `${screen}-${theme}-z${++i}.png`);
  await p.locator(sel).first().screenshot({ path: f });
  console.log(f, sel);
}
await b.close();
