// Temporary crop shooter for the 02/03 port. Deleted after use.
//   node design/_cap-shot.mjs <screen> <width> <theme> [clipY clipH]
import { chromium } from 'playwright';
const [screen, w, theme, cy, ch] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: +w, height: 1000 }, deviceScaleFactor: 1 });
const errs = [];
p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
p.on('pageerror', (e) => errs.push(String(e)));
await p.goto(`http://127.0.0.1:4321/${screen}`, { waitUntil: 'networkidle' });
await p.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(300);
const doc = await p.evaluate(() => ({
  sw: document.documentElement.scrollWidth,
  cw: document.documentElement.clientWidth,
  h: document.documentElement.scrollHeight,
}));
console.log('scrollW', doc.sw, 'clientW', doc.cw, 'hOverflow:', doc.sw > doc.cw, 'height', doc.h, 'errors', errs);
const out = `design/shots/_c-${screen}-${w}-${theme}.png`;
await p.screenshot({
  path: out,
  fullPage: true,
  ...(cy ? { clip: { x: 0, y: +cy, width: +w, height: +ch } } : {}),
});
console.log(out);
await b.close();
