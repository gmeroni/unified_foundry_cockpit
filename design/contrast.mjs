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
import sharp from 'sharp';

const BASE = process.env.MOCKUP_BASE ?? 'http://127.0.0.1:4321';

// Driver-side copies of the two functions the probe uses in page context. They
// are duplicated rather than shared because the probe is serialised into the
// browser and cannot close over anything here. Keep them identical.
const over = (fg, bg) => ({
  r: fg.r * fg.a + bg.r * (1 - fg.a),
  g: fg.g * fg.a + bg.g * (1 - fg.a),
  b: fg.b * fg.a + bg.b * (1 - fg.a),
  a: 1,
});
const lumOf = ({ r, g, b }) =>
  [r, g, b]
    .map((v) => v / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const ratioOf = (a, b) => {
  const [x, y] = [lumOf(a), lumOf(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
// TWO DECKS LIVE HERE AT ONCE, on purpose. The first eight are the drenched
// Carbon direction; the *-stripi screens are the direction that replaced it.
// Both are checked until one is deleted, because an unchecked deck in the repo
// is a deck somebody will copy from. Each entry 404s harmlessly until built.
const ALL = [
  '01-overview', '02-capacity', '03-estimates', '04-roadmap',
  '05-contract', '06-data', '07-states', '08-system',
  'index', // was missing, so the index had never been checked at all
  '01-overview-stripi', '02-capacity-stripi', '03-estimates-stripi',
  '04-roadmap-stripi', '05-contract-stripi', '06-data-stripi',
  '07-states-stripi', '08-system-stripi', 'index-stripi',
];
// 03-estimates-cohere is NOT in the sweep, and that is a decision rather than
// an oversight. It is the losing candidate from the bake-off, kept as dated
// evidence of why the other one won, and it fails six pairs drawn straight
// from Cohere's own published tokens — coral at 2.21, muted at 2.57, slate at
// 3.81. Those failures are the evidence. Leaving it in ALL would mean a bare
// run of this gate is permanently red, and a gate that is always red is a gate
// nobody reads. Check it deliberately: `node design/contrast.mjs 03-estimates-cohere`.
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
  // A GRADIENT HAS NO background-color, SO THE CLIMB WALKED STRAIGHT PAST IT.
  //
  // This is the seventh bug in this file and the second of the kind that
  // matters — it UNDER-reported. The Stripi hero paints its field entirely in
  // background-image; getComputedStyle reports backgroundColor: rgba(0,0,0,0),
  // so the climb continued to <body>, found white, and scored the quiet status
  // in the nav at 15.9:1. Measured against the indigo stop actually under it,
  // that pair is 1.37:1. Every screen in this direction has a gradient hero, so
  // the gate was blind on the most important region of every page.
  //
  // It also invented failures in the other direction: .q--pipe paints a dark
  // hatch as a gradient, so white-on-hatch was reported as white on white.
  //
  // Bounding it rather than modelling it: for sRGB interpolation the rendered
  // colour at any point is a convex combination of adjacent stops, so the
  // extremes of luminance are AT the declared stops. Collecting every stop and
  // taking the worst one is therefore a sound upper bound on the failure, not a
  // guess about position. It can over-report — a stop may sit where no text
  // does — and that is the correct direction for a gate to be wrong in.
  const STOP = /rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}/g;
  const paintsAt = (n) => {
    const out = [];
    for (const pseudo of [null, '::before', '::after']) {
      const cs = getComputedStyle(n, pseudo);
      if (pseudo && cs.content === 'none') continue;
      if (pseudo && parseFloat(cs.opacity) === 0) continue;
      const bi = cs.backgroundImage;
      if (!bi || bi === 'none') continue;
      for (const m of bi.match(STOP) ?? []) {
        const c = parse(m);
        if (c && c.a > 0) out.push(c);
      }
    }
    return out;
  };

  // Returns every ground the ink might sit on. Length 1 in the ordinary case.
  //
  // AN OPAQUE GRADIENT IS A CEILING, and the first version of this fix forgot
  // it: it kept the page background in the candidate list, so white text on the
  // dark .q--pipe hatch still scored 1.00 against the white body underneath —
  // a ground no pixel of that text can possibly sit on. The self-test caught
  // it, which is the entire reason that file exists.
  //
  // So: a gradient carrying at least one fully opaque stop is treated as
  // covering, the climb stops, and the page beneath is no longer a candidate.
  // A gradient of only translucent stops cannot be assumed to cover, so the
  // climb continues and the ground below stays in the running.
  const groundsOf = (el) => {
    let acc = null;
    const stops = [];
    let covered = false;
    for (let n = el; n; n = n.parentElement) {
      const painted = paintsAt(n);
      stops.push(...painted);
      if (painted.some((s) => s.a >= 0.999)) { covered = true; break; }
      const c = bgAt(n);
      if (!c) continue;
      acc = acc ? over(acc, c) : c;
      if (acc.a >= 0.999) break;
    }
    const base = acc && acc.a >= 0.999 ? acc : { r: 255, g: 255, b: 255, a: 1 };
    const fromStops = stops.map((s) => (s.a < 1 ? over(s, base) : s));
    return covered && fromStops.length ? fromStops : [base, ...fromStops];
  };

  const out = [];
  const pending = [];
  const seen = new Set();
  for (const el of document.querySelectorAll('body *')) {
    // AN INPUT'S VALUE IS NOT A TEXT NODE, so every figure a user actually
    // types was invisible to this checker — it skipped the element entirely
    // and reported the screen clean. A mockup can paint those values with a
    // <span> and pass while the real control, which takes its colour from the
    // UA stylesheet rather than inheriting, renders a whole grid blank on a
    // dark ground. That is what happened: 144 near-black figures on navy, all
    // pairs green. Third time a failure has been structurally unreachable by
    // this gate; the lesson keeps being that "no finding" and "nothing to
    // find" are different claims.
    const isField = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
    const fieldText = isField ? (el.value ?? '') : '';
    const own =
      [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) ||
      (isField && fieldText.trim());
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
    const grounds = groundsOf(el);
    // The ink has to clear every ground its box can sit on, so measure the
    // worst. With no gradient in the climb this is the single opaque ground and
    // the behaviour is unchanged.
    let bg = grounds[0];
    let worst = Infinity;
    for (const g of grounds) {
      const a0 = fg0.a < 1 ? over(fg0, g) : fg0;
      const r0 = ratio(a0, g);
      if (r0 < worst) { worst = r0; bg = g; }
    }
    const onGradient = grounds.length > 1;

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

    // THE BOUND IS ONLY A SCREEN. Everything above treats a gradient as its
    // worst stop, which is conservative and therefore safe — if the worst stop
    // clears, every pixel clears, and we never get here. But a stop that exists
    // is not a stop the text SITS on: the Stripi hero peaks indigo at 76%
    // across while the headline sits in the cream at 4%, and bounding alone
    // reported six failures on that screen where two were real. Six phantoms is
    // not a conservative gate, it is a gate people learn to ignore.
    //
    // So the cases the bound rejects get READ instead: hand the element to the
    // driver, which hides its ink, screenshots the box and samples the actual
    // pixels behind it. That is the same principle as parse() painting on a
    // canvas rather than parsing CSS — the bound narrows the work, the pixels
    // settle it.
    if (onGradient) {
      // SAMPLE THE GLYPHS, NOT THE BOX. A <p> is block-level, so its box spans
      // the whole content width — 1440px — while its text occupies the first
      // 240. Sampling the box therefore measured the hero eyebrow against pink
      // that is a thousand pixels to the right of any letter, and reported 2.72
      // for a pair that is comfortable. Range.getClientRects() gives the actual
      // line boxes, which is what the reader's eye is actually on.
      const rects = [];
      for (const n of el.childNodes) {
        if (n.nodeType !== 3 || !n.textContent.trim()) continue;
        const rg = document.createRange();
        rg.selectNodeContents(n);
        for (const b of rg.getClientRects()) {
          if (b.width >= 1 && b.height >= 1) {
            rects.push({ x: b.x + scrollX, y: b.y + scrollY, w: b.width, h: b.height });
          }
        }
      }
      // A form control has no text node to range over, so its own box is the
      // best available approximation of where its glyphs are. It over-samples
      // the padding, which is the conservative direction.
      if (!rects.length && isField) {
        rects.push({ x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height });
      }
      if (!rects.length) continue;
      const id = String(pending.length);
      el.setAttribute('data-cg', id);
      pending.push({
        id, need, bound: Math.round(got * 100) / 100,
        ink: { r: fg0.r, g: fg0.g, b: fg0.b, a: alpha },
        rects,
        size: Math.round(size), weight, fg: cs.color,
        cls: (el.className?.baseVal ?? el.className ?? '').toString().slice(0, 44),
        text: (isField ? fieldText : el.textContent).trim().slice(0, 30),
      });
      continue;
    }

    out.push({
      got: Math.round(got * 100) / 100,
      need,
      size: Math.round(size),
      weight,
      fg: cs.color,
      bg: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})`,
      cls: (el.className?.baseVal ?? el.className ?? '').toString().slice(0, 44),
      text: (isField ? fieldText : el.textContent).trim().slice(0, 30),
      onGradient,
    });
  }
  return { fails: out.sort((a, b) => a.got - b.got), pending };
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

    const { fails, pending } = await page.evaluate(probe);
    // Read the pixels the bound could not settle. The ink is made transparent
    // so the screenshot shows only what is BEHIND the text, then every pixel in
    // the box is scored against the ink and the worst one decides. Sampling the
    // whole box rather than its centre is deliberate: a headline spanning a
    // gradient is only legible if its worst letter is.
    if (pending.length) {
      await page.addStyleTag({
        content: '[data-cg], [data-cg] * { color: transparent !important; ' +
          'text-shadow: none !important; -webkit-text-fill-color: transparent !important; }',
      });
      for (const p of pending) {
        let worst = Infinity, at = null;
        for (const rect of p.rects) {
          const clip = {
            x: Math.max(0, Math.floor(rect.x)), y: Math.max(0, Math.floor(rect.y)),
            width: Math.max(1, Math.ceil(rect.w)), height: Math.max(1, Math.ceil(rect.h)),
          };
          let px;
          try {
            // fullPage, because the clip is in DOCUMENT coordinates and most of
            // these elements are below a 1080px fold.
            const buf = await page.screenshot({ clip, fullPage: true, animations: 'disabled' });
            const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
            px = { data, ch: info.channels };
          } catch { continue; } // off-screen or zero-area: nothing to read
          for (let i = 0; i < px.data.length; i += px.ch * 4 /* every 4th pixel is plenty */) {
            const g = { r: px.data[i], g: px.data[i + 1], b: px.data[i + 2] };
            const ink = p.ink.a < 1 ? over({ ...p.ink }, g) : p.ink;
            const got = ratioOf(ink, g);
            if (got < worst) { worst = got; at = g; }
          }
        }
        if (at === null || worst >= p.need) continue;
        fails.push({
          got: Math.round(worst * 100) / 100, need: p.need, size: p.size, weight: p.weight,
          fg: p.fg, bg: `rgb(${at.r}, ${at.g}, ${at.b})`, cls: p.cls, text: p.text,
          onGradient: true,
        });
      }
      fails.sort((a, b) => a.got - b.got);
    }
    await page.close();
    total += fails.length;
    if (fails.length) {
      console.log(`\n${screen} · ${theme} — ${fails.length} failing pair(s)`);
      for (const f of fails.slice(0, 10)) {
        console.log(
          `  ${f.got.toFixed(2)} / ${f.need}  ${f.size}px w${f.weight}  ` +
          `${f.fg} on ${f.bg}${f.onGradient ? ' (worst stop of a gradient)' : ''}  "${f.text}"`,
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
