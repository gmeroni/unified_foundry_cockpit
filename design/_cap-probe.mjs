import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 1000 } });
await p.goto('http://127.0.0.1:4321/02-capacity', { waitUntil: 'networkidle' });
await p.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
await p.waitForTimeout(400);
const r = await p.evaluate(() => {
  const td = document.querySelector('.capgrid tbody tr.is-hover td');
  const inp = document.querySelector('.capgrid input');
  const probe = document.createElement('div');
  td.appendChild(probe);
  probe.style.backgroundColor = 'var(--cds-layer-hover)';
  const viaVar = getComputedStyle(probe).backgroundColor;
  probe.remove();
  // which sheets/rules set background-color on the td?
  const hits = [];
  for (const sheet of document.styleSheets) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    const scan = (list, media) => {
      for (const rule of list) {
        if (rule.cssRules) {
          scan(rule.cssRules, rule.conditionText || media);
          continue;
        }
        if (!rule.selectorText || !rule.style) continue;
        const bg = rule.style.getPropertyValue('background-color') || rule.style.getPropertyValue('background');
        if (!bg) continue;
        try {
          if (td.matches(rule.selectorText)) hits.push({ sel: rule.selectorText.slice(0, 110), bg, media });
        } catch {}
      }
    };
    scan(sheet.cssRules, null);
  }
  return { tdBg: getComputedStyle(td).backgroundColor, viaVar, inputBg: getComputedStyle(inp).backgroundColor, hits };
});
console.log(JSON.stringify(r, null, 1));
await b.close();
