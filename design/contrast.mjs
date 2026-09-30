/*
 * contrast.mjs — read the colours the browser painted. Do not model them.
 *
 * THIS SCRIPT WAS WRONG THREE TIMES, THE SAME WAY, AND THAT IS THE POINT.
 *
 * Round 1 measured every hue against the SURFACE and reported zero failures. But a
 * gap cell paints hue on TINT, a pair nothing had measured.
 * Round 2 measured hue-on-tint — by re-implementing the color-mix() in JavaScript.
 * Round 3 (the system board, which reads the DOM) found that hand-written model was
 * mixing over the wrong ground: app.css mixes over var(--cds-layer) = #f4f4f4, this
 * script mixed over #ffffff. Deficit-on-tint really measures 4.15, not the 4.56 it
 * was reporting. Three rounds, three claims of zero failures, three times wrong.
 *
 * The common cause was never arithmetic. It was writing a MODEL of a derived value
 * instead of taking a READING of the rendered one. A token file can be read wrong,
 * a color-mix can be mixed over the wrong ground, an rgba can be measured as if it
 * were opaque. A painted pixel cannot lie about what it is.
 *
 * So this walks the real screens, finds every element that actually renders text,
 * resolves its effective background by climbing until something is opaque, and
 * measures that — compositing alpha rather than ignoring it.
 *
 *   node design/contrast.mjs [screen ...]
 */
import { chromium } from 'playwright';

const BASE = process.env.MOCKUP_BASE ?? 'http://127.0.0.1:4321';
const ALL = [
  '01-overview', '02-capacity', '03-estimates', '04-roadmap',
  '05-contract', '06-data', '07-states', '08-system',
  'index', // was missing, so the index had never been checked at all
];
const targets = process.argv.slice(2).length ? process.argv.slice(2) : ALL;

const probe = () => {
  const px = (v) => parseFloat(v) || 0;
  // STOP PARSING CSS. Paint the colour on a 1x1 canvas and read the pixel back.
  //
  // Six bugs in this file were one bug: a model of a value standing in for a
  // reading of it — mixing over the assumed ground, parsing the assumed colour
  // syntax, matching the assumed transform syntax. The trap is that
  // getComputedStyle LOOKS like a reading while still handing back a
  // serialisation you then have to interpret, and every regex over that string
  // is modelling again. A positional /[\d.]+/ match cannot tell rgba(0..255)
  // from color(srgb 0..1) from a future lab(), and each of those was, or would
  // have been, its own bug.
  //
  // The canvas does not care about syntax. It accepts anything CSS can express
  // and hands back four bytes, which is the actual thing being measured.
  const _cv = document.createElement('canvas');
  _cv.width = _cv.height = 1;
  const _cx = _cv.getContext('2d', { willReadFrequently: true });
  const _memo = new Map();
  const parse = (c) => {
    if (!c) return null;
    if (_memo.has(c)) return _memo.get(c);
    let out = null;
    _cx.clearRect(0, 0, 1, 1);
    _cx.fillStyle = '#000';
    _cx.fillStyle = c; // an unparseable value leaves fillStyle at the previous one
    if (_cx.fillStyle !== '#000' || /^(#000000|black|rgba?\(0, ?0, ?0)/i.test(c.trim())) {
      _cx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = _cx.getImageData(0, 0, 1, 1).data;
      out = { r, g, b, a: a / 255 };
    }
    _memo.set(c, out);
    return out;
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

  // Climb until something is actually opaque. A transparent background is not
  // white; it is whatever is behind it, composited.
  // Carbon paints several selected/active states with a ::before that covers the
  // element — the content switcher's selected fill is one. getComputedStyle(el)
  // .backgroundColor cannot see it, so an unaided climb reports white-on-white and
  // invents a failure. Check the pseudo-elements at each level too.
  const bgAt = (n) => {
    for (const pseudo of [null, '::before', '::after']) {
      const cs = getComputedStyle(n, pseudo);
      if (pseudo) {
        // A pseudo only counts as a ground if it actually covers the element.
        // Carbon's content switcher uses ::before both as the selected FILL and,
        // on the unselected buttons, as a 1px divider that is scaled away — and
        // reading the divider as a ground reported white text on near-black.
        if (cs.content === 'none') continue;
        if (parseFloat(cs.opacity) === 0) continue;
        // Read the MATRIX, do not pattern-match the source. getComputedStyle
        // always resolves transform to matrix()/matrix3d(), never to the authored
        // scale(0) — so a regex against `scale(` can never fire. That was the
        // sixth bug in this file with one shape: written against the syntax an
        // author types instead of the value the browser computes. Carbon parks
        // the content switcher's selected fill at scaleY(0).
        const t = cs.transform;
        if (t && t !== 'none') {
          const v = (t.match(/-?[\d.eE+-]+/g) || []).map(Number);
          const [sx, sy] = t.startsWith('matrix3d') ? [v[0], v[5]] : [v[0], v[3]];
          if (sx === 0 || sy === 0) continue;
        }
      }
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

    // SCREEN-READER TEXT IS NOT ON SCREEN. Carbon hides it with the clip-rect
    // technique — clip: rect(0,0,0,0) on a 10x1 box — which is neither display:
    // none nor visibility:hidden nor opacity:0, so it walked straight past all
    // three checks above and reported a failing pair for words no sighted user
    // can ever see. Every .cds--checkbox-label-text on 06-data is this shape.
    if (el.closest('.cds--visually-hidden, .cds--assistive-text')) continue;

    // WCAG 1.4.3 exempts "inactive user interface components". A disabled
    // button is REQUIRED to read as unavailable, and Carbon's disabled pair
    // (#8d8d8d on #c6c6c6) is the token pair that says so. Holding it to 4.5
    // would mean a disabled control could not look disabled. The state is on
    // the attribute, so read the attribute rather than guess from the colour.
    if (el.closest('[disabled], [aria-disabled="true"], fieldset[disabled]')) continue;

    const fg0 = parse(cs.color);
    if (!fg0) continue;
    const bg = groundOf(el);

    // ELEMENT OPACITY IS PART OF THE INK, and ignoring it made this checker
    // UNDER-report — the failure mode that actually matters, because it reports
    // clean. The drench labels compute rgb(255,255,255) and pass as pure white,
    // while carrying opacity 0.75-0.92: four real failures on every drenched
    // screen, waved through. Opacity multiplies down the ancestor chain, so
    // accumulate it and composite before measuring.
    let alpha = fg0.a;
    for (let n = el; n && n !== document.body.parentElement; n = n.parentElement) {
      const o = parseFloat(getComputedStyle(n).opacity);
      if (!Number.isNaN(o) && o < 1) alpha *= o;
    }
    const fg = alpha < 1 ? over({ ...fg0, a: alpha }, bg) : fg0;

    const size = px(cs.fontSize);
    const weight = Number(cs.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const need = large ? 3 : 4.5;
    const got = ratio(fg, bg);
    if (got >= need) continue;

    // Key on the EFFECTIVE ink, not the declared one: four drench labels all
    // declare rgb(255,255,255) and differ only in opacity, so keying on the
    // declaration collapsed four distinct failures into one report.
    const key = `${Math.round(fg.r)},${Math.round(fg.g)},${Math.round(fg.b)}|${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)}|${need}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      got: Math.round(got * 100) / 100,
      need,
      size: Math.round(size),
      weight,
      fg: cs.color,
      bg: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})`,
      cls: (el.className?.baseVal ?? el.className ?? '').toString().slice(0, 44),
      text: el.textContent.trim().slice(0, 30),
    });
  }
  return out.sort((a, b) => a.got - b.got);
};

const browser = await chromium.launch();
let total = 0;

for (const screen of targets) {
  const res = await fetch(`${BASE}/${screen}`).catch(() => null);
  if (!res || !res.ok) { console.log(`skip ${screen}`); continue; }
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(`${BASE}/${screen}`, { waitUntil: 'networkidle' });
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.evaluate(() => document.fonts.ready);
    // A FOURTH WAY TO READ THE WRONG COLOUR, and the same lesson again: this
    // does take a reading, but it took it too early. .cds--link transitions
    // colour over 70ms, so reading in the same tick as the theme flip returns
    // the INTERPOLATED value — every link on a dark page measured as the White
    // theme's #0f62fe and reported 3.03 against #262626. It settles to #78a9ff,
    // which is 7.09. shoot.mjs already waits 300ms for exactly this reason and
    // says so in a comment; the checker did not.
    await page.waitForTimeout(300);
    // ONE SOURCE OF TRUTH, NOT TWO. The system board measures its own pairs at
    // paint time and publishes them. It is also a CATALOGUE: it renders disabled
    // controls, forced states and deliberately-failing Carbon tokens as exhibits,
    // so a generic DOM sweep reads its documentation as defects. Where a page
    // publishes its own measurements, believe them instead of forming a second
    // opinion — the measuring belongs next to the pixels.
    const board = await page.evaluate(() => window.__board ?? null);
    if (board) {
      await page.close();
      console.log(
        `note ${screen} · ${theme} — ${board.pairs} pairs measured on the page, ` +
          `${board.fails} documented below threshold`,
      );
      for (const f of (board.failed ?? []).slice(0, 4)) console.log(`       ${f}`);
      // Not counted: these are Carbon's own token pairs, catalogued on purpose.
      continue;
    }

    const fails = await page.evaluate(probe);
    await page.close();
    total += fails.length;
    if (fails.length) {
      console.log(`\n${screen} · ${theme} — ${fails.length} failing pair(s)`);
      for (const f of fails.slice(0, 10)) {
        console.log(
          `  ${f.got.toFixed(2)} / ${f.need}  ${f.size}px w${f.weight}  ` +
          `${f.fg} on ${f.bg}  "${f.text}"`,
        );
      }
      if (fails.length > 10) console.log(`  … and ${fails.length - 10} more`);
    } else {
      console.log(`ok   ${screen} · ${theme}`);
    }
  }
}
await browser.close();
console.log(`\n${total} failing pair(s).`);
process.exit(total ? 1 : 0);
