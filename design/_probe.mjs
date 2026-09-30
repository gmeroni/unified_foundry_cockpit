// temporary probe — delete after use
//   node design/_probe.mjs 06-data light
import { chromium } from 'playwright';
const [screen = '06-data', theme = 'light'] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await page.goto(`http://127.0.0.1:4321/${screen}`, { waitUntil: 'networkidle' });
await page.evaluate((t) => {
  document.documentElement.dataset.theme = t;
}, theme);
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(400);
const sels = process.argv.slice(4);
const out = await page.evaluate((sels) => {
  const res = {};
  for (const s of sels) {
    const el = document.querySelector(s);
    if (!el) {
      res[s] = 'MISSING';
      continue;
    }
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    res[s] = `${Math.round(r.width)}x${Math.round(r.height)} bg=${cs.backgroundColor} color=${cs.color}`;
  }
  res.__hscroll = document.documentElement.scrollWidth > document.documentElement.clientWidth;
  return res;
}, sels);
console.log(out);
if (errs.length) console.log('ERRORS', errs);
await browser.close();
