/* scratch probe — delete before handing back */
import { chromium } from 'playwright';
const screen = process.argv[2] ?? '08-system';
const theme = process.argv[3] ?? 'light';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
const errs = [];
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
await p.goto(`http://127.0.0.1:4321/${screen}`, { waitUntil: 'networkidle' });
await p.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
await p.waitForTimeout(2000);
const d = await p.evaluate(() => window.__board ?? null);
console.log(errs.join('\n') || 'no js errors');
console.log(JSON.stringify(d, null, 1));
const h = await p.evaluate(() => ({
  scrollW: document.documentElement.scrollWidth,
  clientW: document.documentElement.clientWidth,
  scrollH: document.documentElement.scrollHeight,
}));
console.log(JSON.stringify(h));
await b.close();
