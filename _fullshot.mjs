/* full-page capture + console/measurement dump for one mockup, both themes */
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const BASE = 'http://127.0.0.1:4321';
const screen = process.argv[2] ?? '08-system';
const width = Number(process.argv[3] ?? 1280);
const OUT = path.join('design', 'shots', 'full');
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch();
for (const theme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await page.goto(`${BASE}/${screen}`, { waitUntil: 'networkidle' });
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);

  const facts = await page.evaluate(() => {
    const q = (s) => (document.querySelector(s)?.textContent ?? '').trim();
    const fails = [...document.querySelectorAll('td.rat.is-fail')].map((td) => {
      const tr = td.closest('tr');
      return tr.children[1].textContent.trim() + ' = ' + td.textContent.trim() + ' (needs ' + tr.querySelector('td.need').textContent.trim() + ')';
    });
    return {
      tokens: q('[data-count="tokens"]'),
      pairs: q('[data-count="pairs"]'),
      failCount: q('[data-count="fails"]'),
      verdict: q('#palverdict'),
      note: q('#palnote'),
      grey: q('#greynote'),
      grid: ['g-cols', 'g-gutter', 'g-margin', 'g-col', 'g-width'].map((i) => i + '=' + q('#' + i)).join(' '),
      type: [...document.querySelectorAll('#typebody tr')].map((tr) => [...tr.children].slice(0, 6).map((td) => td.textContent.trim()).join(' | ')),
      space: [...document.querySelectorAll('.sp__r')].map((r) => r.children[0].textContent + '=' + r.children[1].textContent).join('  '),
      failRows: fails,
      hscroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      innerOverflow: [...document.querySelectorAll('.cds--data-table-content, .st, .chan')]
        .map((n, i) => (n.scrollWidth > n.clientWidth + 1 ? `${n.className.split(' ')[0]}#${i}:+${n.scrollWidth - n.clientWidth}` : null))
        .filter(Boolean),
      geo: (document.querySelector('#geonote')?.textContent ?? '').slice(0, 120),
      pageH: document.documentElement.scrollHeight,
    };
  });
  console.log(`\n===== ${screen} · ${theme} · ${width}px =====`);
  console.log(JSON.stringify(facts, null, 1));
  if (errs.length) console.log('CONSOLE:', errs.join('\n  '));

  const file = path.join(OUT, `${screen}-${width}-${theme}-full.png`);
  await page.screenshot({ path: file, fullPage: true });
  console.log('->', file);
  await page.close();
}
await browser.close();
