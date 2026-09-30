/* scratch probe — run contrast.mjs's EXACT probe, then again with the new
   sections removed, and diff. Answers: did this pass introduce any of them? */
import { chromium } from 'playwright';

const probe = () => {
  const px = (v) => parseFloat(v) || 0;
  const parse = (c) => {
    const m = c.match(/-?[\d.]+/g);
    if (!m) return null;
    const [r, g, b, a] = m.map(Number);
    return { r, g, b, a: m.length === 4 ? a : 1 };
  };
  const over = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  });
  const lum = ({ r, g, b }) =>
    [r, g, b]
      .map((v) => v / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  };
  const bgAt = (n) => {
    for (const pseudo of [null, '::before', '::after']) {
      const cs = getComputedStyle(n, pseudo);
      if (pseudo && cs.content === 'none') continue;
      const c = parse(cs.backgroundColor);
      if (c && c.a > 0) return c;
    }
    return null;
  };
  const groundOf = (el) => {
    let acc = null;
    for (let n = el; n; n = n.parentElement) {
      const c = bgAt(n);
      if (!c) continue;
      acc = acc ? over(acc, c) : c;
      if (acc.a >= 0.999) return acc;
    }
    return acc ?? { r: 255, g: 255, b: 255, a: 1 };
  };
  const out = [];
  const seen = new Set();
  for (const el of document.querySelectorAll('body *')) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || px(cs.opacity) === 0) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const fg0 = parse(cs.color);
    if (!fg0) continue;
    const bg = groundOf(el);
    const fg = fg0.a < 1 ? over(fg0, bg) : fg0;
    const size = px(cs.fontSize);
    const weight = Number(cs.fontWeight) || 400;
    const need = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
    const got = ratio(fg, bg);
    if (got >= need) continue;
    const key = `${cs.color}|${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)}|${need}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(`${got.toFixed(2)}/${need} "${el.textContent.trim().slice(0, 24)}" [${((el.className.baseVal ?? el.className) || el.tagName).toString().slice(0, 34)}]`);
  }
  return out;
};

const b = await chromium.launch();
for (const theme of ['light', 'dark']) {
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  await p.goto('http://127.0.0.1:4321/08-system', { waitUntil: 'networkidle' });
  await p.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(1500);
  const withNew = await p.evaluate(probe);
  const withoutNew = await p.evaluate(() => {
    for (const sel of ['#s02', '#s04', '.drench', '#chromebody', '.railbar']) {
      document.querySelectorAll(sel).forEach((n) => n.remove());
    }
    return true;
  }).then(() => p.evaluate(probe));
  console.log('== ' + theme);
  console.log('  with new sections:    ' + withNew.length);
  withNew.forEach((s) => console.log('    ' + s));
  console.log('  without new sections: ' + withoutNew.length);
  const added = withNew.filter((s) => !withoutNew.includes(s));
  console.log('  ATTRIBUTABLE TO THIS PASS: ' + (added.length ? added.join(' | ') : 'none'));
  await p.close();
}
await b.close();
