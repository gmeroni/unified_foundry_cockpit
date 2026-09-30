import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
await p.goto('http://127.0.0.1:4321/08-system', { waitUntil: 'networkidle' });
await p.waitForTimeout(400);
console.log(
  await p.evaluate(() => {
    const g = document.getElementById('g16');
    const c = g.firstElementChild;
    const cs = getComputedStyle(c);
    return {
      gridW: g.getBoundingClientRect().width,
      tracks: getComputedStyle(g).gridTemplateColumns,
      kids: g.childElementCount,
      colW: c.getBoundingClientRect().width,
      colCls: c.className,
      pad: cs.paddingLeft + ' / ' + cs.paddingRight,
      gridColumn: cs.gridColumn,
      bW: c.firstElementChild.getBoundingClientRect().width,
      gutterVar: getComputedStyle(g).getPropertyValue('--cds-grid-gutter'),
      marginVar: getComputedStyle(document.querySelector('.app-pagehead .cds--css-grid')).paddingLeft,
    };
  })
);
await b.close();
