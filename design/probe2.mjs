/* scratch probe — delete before handing back */
import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
p.on('pageerror', (e) => console.log('PAGEERROR ' + e.message));
await p.goto('http://127.0.0.1:4321/08-system', { waitUntil: 'networkidle' });
await p.waitForTimeout(2500);
console.log(
  JSON.stringify(
    await p.evaluate(() => {
      const out = {};
      for (const id of ['cc-simple', 'cc-stacked']) {
        const h = document.getElementById(id);
        out[id] = {
          legend: [...h.querySelectorAll('.legend-item')].map((n) => ({
            text: n.textContent.trim(),
            html: n.innerHTML.slice(0, 160),
            sw: [...n.querySelectorAll('*')].map(
              (c) => c.tagName + '.' + (c.getAttribute('class') || '') + ' bg=' + getComputedStyle(c).backgroundColor + ' fill=' + getComputedStyle(c).fill,
            ),
          })),
          backdrop: (() => {
            const r = h.querySelector('rect.chart-grid-backdrop');
            return r ? getComputedStyle(r).fill : 'none';
          })(),
        };
      }
      return out;
    }),
    null,
    1,
  ),
);
await b.close();
