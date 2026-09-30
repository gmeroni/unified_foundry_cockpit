// temporary probe — delete after use.  node design/_probe.mjs <screen> <theme> <width>
import { chromium } from 'playwright';
const [screen = '06-data', theme = 'light', w = '1440'] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: Number(w), height: 1000 } });
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await page.goto(`http://127.0.0.1:4321/${screen}`, { waitUntil: 'networkidle' });
await page.evaluate((t) => {
  document.documentElement.dataset.theme = t;
}, theme);
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(400);

const out = await page.evaluate(() => {
  const groups = {
    'text-input': '.cds--text-input',
    'number input': '.cds--number input[type=number]',
    select: '.cds--select-input',
    'btn (any)': '.cds--btn',
    'btn sm': '.cds--btn--sm',
    checkbox: '.cds--checkbox-label',
    'toggle switch': '.cds--toggle__switch',
    label: '.cds--label',
    'helper text': '.cds--form__helper-text',
    'form requirement': '.cds--form-requirement',
    'inline notification': '.cds--inline-notification',
    'toast notification': '.cds--toast-notification',
    'inline loading': '.cds--inline-loading',
    'modal container': '.cds--modal-container',
    'modal close': '.cds--modal-close',
    'skeleton text': '.cds--skeleton__text',
    'data table xs td': '.cds--data-table--xs td',
    tile: '.cds--tile',
  };
  const res = {};
  for (const [name, sel] of Object.entries(groups)) {
    const els = [...document.querySelectorAll(sel)];
    if (!els.length) {
      res[name] = 'none';
      continue;
    }
    const hs = els.map((e) => Math.round(e.getBoundingClientRect().height));
    const ws = els.map((e) => Math.round(e.getBoundingClientRect().width));
    res[name] = `n=${els.length} h=${Math.min(...hs)}..${Math.max(...hs)} w=${Math.min(...ws)}..${Math.max(...ws)}`;
  }
  // overflow / clipping checks
  const de = document.documentElement;
  res.__hscroll = `${de.scrollWidth} > ${de.clientWidth} ? ${de.scrollWidth > de.clientWidth}`;
  const clipped = [];
  for (const el of document.querySelectorAll('main *')) {
    if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible') {
      clipped.push(
        `${el.tagName}.${(el.className || '').toString().split(' ')[0]} ${el.scrollWidth}>${el.clientWidth}`,
      );
    }
  }
  res.__clipped = clipped.slice(0, 10);
  return res;
});
console.log(`\n=== ${screen} ${theme} ${w} ===`);
console.log(out);
if (errs.length) console.log('ERRORS', errs);
await browser.close();
