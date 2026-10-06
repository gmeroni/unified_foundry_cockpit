/*
 * contrast-probe.mjs — the reading machinery, with no opinion about what it reads.
 *
 * THIS IS design/contrast.mjs's BODY, EXTRACTED, AND NOTHING ELSE CHANGED IN KIND.
 *
 * That file was wrong eight times and each fix is recorded where the code that
 * carries it lives; the comments moved with their code and are the reason this
 * module is long. Read them before changing anything here — every one of them
 * is a bug that shipped.
 *
 * It was extracted because a SECOND gate now needs the same reading: the
 * mockups are checked by `node design/contrast.mjs`, and the real application
 * is checked by e2e/contrast.spec.ts, which drives the app's own dev server
 * with the app's own session jar. Two gates, one probe. The alternative was a
 * second implementation of a thing that has been wrong eight times, which is
 * the worst idea available.
 *
 * WHY THIS STAYS .mjs AND IS NOT PORTED TO TYPESCRIPT. tsconfig.node.json's
 * header is explicit: e2e/ is compiled with no DOM lib, deliberately, because a
 * spec is a Node program that DRIVES a browser rather than running in one, and
 * `document` in a spec is a mistake that should not compile. The probe below is
 * browser code. Keeping it in JavaScript keeps that rule intact — the spec
 * imports a Node-shaped module (see contrast-probe.d.mts) and never spells a
 * DOM symbol. eslint.config.js already gives design/**\/*.mjs both global sets
 * for exactly this reason.
 *
 * WHAT CALLERS OWN, because it is not the same for a mockup and an app:
 *   - the browser and the page (this module launches nothing),
 *   - navigation and readiness (a mockup is ready at `networkidle`; the app is
 *     ready when its landmark renders),
 *   - theming (a mockup takes `data-theme` on <html>; the app derives it from
 *     localStorage before first paint and React would overwrite a flip),
 *   - which subtrees WCAG exempts (Carbon's class names are not this app's).
 */
import sharp from 'sharp';

// Driver-side copies of the two functions the probe uses in page context. They
// are duplicated rather than shared because the probe is serialised into the
// browser and cannot close over anything here. Keep them identical.
export const over = (fg, bg) => ({
  r: fg.r * fg.a + bg.r * (1 - fg.a),
  g: fg.g * fg.a + bg.g * (1 - fg.a),
  b: fg.b * fg.a + bg.b * (1 - fg.a),
  a: 1,
});
export const lumOf = ({ r, g, b }) =>
  [r, g, b]
    .map((v) => v / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
export const ratioOf = (a, b) => {
  const [x, y] = [lumOf(a), lumOf(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

/**
 * The subtrees WCAG 1.4.3 exempts, in Carbon's spelling — the mockups' default.
 *
 * The app's own hidden-text selectors are different (src/components/AppShell.css
 * lists `.sr-live, .savestate__detail, .hm__sr`), which is precisely why this is
 * an argument rather than a constant in the probe. The probe ALSO reads the
 * computed clip, which catches both idioms without knowing either name; this
 * list stays because the two Carbon classes are named evidence in
 * design/contrast.mjs's history and deleting them would delete the record.
 */
export const CARBON_EXEMPT = '.cds--visually-hidden, .cds--assistive-text';

const probe = ({ exempt }) => {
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
  // A pseudo-element can only be BEHIND the text if it is out of the flow.
  //
  // THE NINTH BUG, and the first one this gate found in itself by being pointed
  // at a second codebase. `.contract-hero__part-label::before` is a 10px dot
  // drawn beside the words — `content: ''`, no `position`, `background:
  // var(--c-accent)`. The check below used to accept any pseudo that was not
  // `content: none`, not `opacity: 0` and not scaled away, so the dot became
  // the label's ground: indigo under "Contracted" (1.89:1) and, on the pipeline
  // part, a dot in the very colour of the ink (1.00:1). Two confident,
  // completely false failures on the first real screen this ran against.
  //
  // The rule is categorical rather than a tuned threshold, which is why it is
  // preferred to measuring the pseudo's box: an IN-FLOW pseudo participates in
  // layout and occupies space of its own, so the element's text is laid out
  // NEXT to it and cannot be on top of it. Only `absolute` and `fixed` take a
  // box out of the flow and let it sit underneath. Carbon's content-switcher
  // fill — the case the pseudo branch was written for — is `position: absolute;
  // inset: 0`, so it is unaffected.
  const behind = (cs) => cs.position === 'absolute' || cs.position === 'fixed';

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
        if (!behind(cs)) continue;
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
      // Same rule as bgAt, for the same reason: an in-flow pseudo is beside the
      // text, not behind it, whether it paints a flat colour or a gradient.
      if (pseudo && cs.content === 'none') continue;
      if (pseudo && parseFloat(cs.opacity) === 0) continue;
      if (pseudo && !behind(cs)) continue;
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
  // THE ANCESTOR CHAIN IS NOT THE PAINT ORDER, and that is the TENTH bug — the
  // second one found by pointing this at a real application.
  //
  // Everything above climbs PARENTS. An absolutely positioned box is painted
  // over whatever happens to be beneath it, and what is beneath it is very
  // often a SIBLING. The Roadmap's bar label is exactly this: `.rm-bar__label`
  // is `position: absolute; inset: 0 6px 0 10px`, riding over a row of coloured
  // segments that are its siblings, and its own background is transparent. The
  // climb therefore walked past every segment to the pale track underneath and
  // reported white-on-white at 1.06:1 in light and 1.05:1 in dark, for a label
  // that is actually sitting on saturated indigo.
  //
  // There is no reading of the cascade that can fix this, because the cascade
  // does not know about paint order — which is the same wall the gradient bug
  // hit, and it takes the same answer: STOP INFERRING THE GROUND AND PHOTOGRAPH
  // IT. So the flag below routes out-of-flow text into the pixel pass whether
  // or not a gradient is involved, exactly as a gradient does.
  //
  // `sticky` IS DELIBERATELY NOT IN THIS LIST, and the first version of this
  // fix had it. Two independent reasons, and the second was measured:
  //
  //   1. A sticky box is IN FLOW. It reserves its own space and its ancestors
  //      really are what is behind it, so the climb is already a correct
  //      reading — unlike an absolute box, which reserves nothing.
  //   2. Photographing one samples the wrong pixels anyway. `page.screenshot`
  //      with `fullPage` resizes the viewport to the whole document, which
  //      re-runs layout, which UNSTICKS everything stuck — so a clip computed
  //      from the stuck geometry lands somewhere else in the capture. Capacity's
  //      `.dg__foot.dg__cell--sticky` came back as 1.33:1 against rgb(91,91,97),
  //      which is not a colour in this palette at all: it is Chromium's default
  //      scrollbar thumb. The cascade reads that same cell at 4.19, which is a
  //      real near-miss and the number worth having.
  //
  // IT IS NOT FREE, AND IT IS NOT EXPENSIVE EITHER. The flag only changes what
  // happens to a pair that has ALREADY failed the cascade reading — anything
  // the climb scored as a pass is still a pass, with no screenshot taken.
  const outOfFlowAt = (cs) => cs.position === 'absolute' || cs.position === 'fixed';

  const groundsOf = (el) => {
    let acc = null;
    const stops = [];
    let covered = false;
    let outOfFlow = false;
    for (let n = el; n; n = n.parentElement) {
      if (outOfFlowAt(getComputedStyle(n))) outOfFlow = true;
      const painted = paintsAt(n);
      stops.push(...painted);
      if (painted.some((s) => s.a >= 0.999)) {
        covered = true;
        break;
      }
      const c = bgAt(n);
      if (!c) continue;
      acc = acc ? over(acc, c) : c;
      if (acc.a >= 0.999) break;
    }
    const base = acc && acc.a >= 0.999 ? acc : { r: 255, g: 255, b: 255, a: 1 };
    const fromStops = stops.map((s) => (s.a < 1 ? over(s, base) : s));
    return {
      grounds: covered && fromStops.length ? fromStops : [base, ...fromStops],
      outOfFlow,
    };
  };

  // CLIPPED TO NOTHING IS NOT ON SCREEN, AND THERE ARE TWO SPELLINGS OF IT.
  //
  // Carbon hides screen-reader text with `clip: rect(0,0,0,0)` on a 10x1 box;
  // this application hides it with `clip-path: inset(50%)` on a 1x1 box
  // (src/components/AppShell.css, which argues for the technique: anything that
  // removes the node from the accessibility tree would make the text silent,
  // which is the one failure its consumers cannot survive). Neither is
  // `display: none`, `visibility: hidden` or `opacity: 0`, so both walk past
  // every check above and report failing pairs for words no sighted user can
  // ever see.
  //
  // READ THE COMPUTED VALUE, DO NOT MATCH THE CLASS. A class list is a model of
  // where the technique is used and goes stale the first time somebody adds a
  // fourth selector to that rule; the computed clip is the technique itself.
  // `inset(50%)` is an inset of half the box from every edge, which is an empty
  // region by construction — it is not "has a clip-path", and `clip-path:
  // polygon(...)`, which carbon.css uses for a dozen visible arrow shapes, is
  // untouched.
  const clippedAway = (cs) =>
    cs.clipPath === 'inset(50%)' || /^rect\(0px,? ?0px,? ?0px,? ?0px\)$/.test(cs.clip ?? '');

  const out = [];
  const pending = [];
  const seen = new Set();
  // HOW MANY PAIRS THIS RUN ACTUALLY SCORED, reported whatever the verdict.
  //
  // "No finding" and "nothing to find" are different claims, and this file has
  // made the first while meaning the second three times. A caller that sweeps
  // an application cannot see the screens, so a sweep that silently landed on
  // six copies of a login redirect would report a clean bill of health; a floor
  // under this number turns that into a failure with a reason. It is free — the
  // loop already visits every candidate.
  let checked = 0;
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

    // SCREEN-READER TEXT IS NOT ON SCREEN. Both spellings, read rather than
    // named — see `clippedAway`. The named selectors stay as well, because
    // every .cds--checkbox-label-text on 06-data is this shape and the class
    // list is the dated evidence of that finding.
    if (clippedAway(cs)) continue;
    if (exempt && el.closest(exempt)) continue;

    // WCAG 1.4.3 exempts "inactive user interface components". A disabled
    // button is REQUIRED to read as unavailable, and Carbon's disabled pair
    // (#8d8d8d on #c6c6c6) is the token pair that says so. Holding it to 4.5
    // would mean a disabled control could not look disabled. The state is on
    // the attribute, so read the attribute rather than guess from the colour.
    if (el.closest('[disabled], [aria-disabled="true"], fieldset[disabled]')) continue;

    const fg0 = parse(cs.color);
    if (!fg0) continue;
    const { grounds, outOfFlow } = groundsOf(el);
    // The ink has to clear every ground its box can sit on, so measure the
    // worst. With no gradient in the climb this is the single opaque ground and
    // the behaviour is unchanged.
    let bg = grounds[0];
    let worst = Infinity;
    for (const g of grounds) {
      const a0 = fg0.a < 1 ? over(fg0, g) : fg0;
      const r0 = ratio(a0, g);
      if (r0 < worst) {
        worst = r0;
        bg = g;
      }
    }
    // Two reasons the cascade may not be the last word, and they take the same
    // remedy: more than one candidate ground (a gradient), or a box the climb
    // cannot reason about at all (out of flow, therefore possibly over a
    // sibling). Both get photographed below.
    const onGradient = grounds.length > 1 || outOfFlow;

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
    checked += 1;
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
    // `settleByPixel`, not `if (onGradient)`, because the branch can decline:
    // an element with nothing to photograph falls through to the cascade's
    // verdict below rather than disappearing. That direction matters now that
    // out-of-flow text takes this path too — dropping an unverifiable failure
    // would be under-reporting, and under-reporting is the mode that has got
    // this file into trouble every time.
    let settleByPixel = onGradient;
    const rects = [];
    if (settleByPixel) {
      // SAMPLE THE GLYPHS, NOT THE BOX. A <p> is block-level, so its box spans
      // the whole content width — 1440px — while its text occupies the first
      // 240. Sampling the box therefore measured the hero eyebrow against pink
      // that is a thousand pixels to the right of any letter, and reported 2.72
      // for a pair that is comfortable. Range.getClientRects() gives the actual
      // line boxes, which is what the reader's eye is actually on.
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
      // A form control has no text node to range over, so its CONTENT box is
      // the best available approximation of where its glyphs are.
      //
      // IT USED TO BE THE BORDER BOX, "conservative" — and the eleventh bug is
      // that over-sampling is only conservative until it is wrong. `.ui-select`
      // draws its caret as two 5px linear-gradients parked in the right-hand
      // padding, which `--sp-6` exists to reserve. Sampling the border box
      // photographed the caret, scored the ink against it, and reported 1.33:1
      // on every select on three different views in both themes — six
      // confident phantoms from a decoration that no glyph is anywhere near.
      //
      // Border and padding are read off the computed style rather than assumed,
      // and the inset is clamped so a control narrower than its own padding
      // still yields a rectangle to look at instead of silently vanishing from
      // the gate.
      if (!rects.length && isField) {
        const edge = (side) => px(cs[`border${side}Width`]) + px(cs[`padding${side}`]);
        const [l, t, w, h] = [
          edge('Left'),
          edge('Top'),
          r.width - edge('Left') - edge('Right'),
          r.height - edge('Top') - edge('Bottom'),
        ];
        rects.push({
          x: r.x + scrollX + l,
          y: r.y + scrollY + t,
          w: Math.max(1, w),
          h: Math.max(1, h),
        });
      }
      // Nothing to photograph. Keep the cascade's verdict rather than losing
      // the finding — see `settleByPixel` above.
      if (!rects.length) settleByPixel = false;
    }
    if (settleByPixel) {
      const id = String(pending.length);
      el.setAttribute('data-cg', id);
      pending.push({
        id,
        need,
        bound: Math.round(got * 100) / 100,
        ink: { r: fg0.r, g: fg0.g, b: fg0.b, a: alpha },
        alpha,
        rects,
        size: Math.round(size),
        weight,
        fg: cs.color,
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
      // THE DECLARED INK IS NOT ALWAYS THE MEASURED INK, and a report that
      // prints only the declaration is a report whose number does not
      // reconcile. `.contract-hero__cue` declares a solid colour and carries
      // `opacity: 0.65`; the line read "rgb(39, 57, 81) on rgb(255, 255, 255)
      // — 4.11", a pair that is actually 11.7, and the only way to find out why
      // was to go and read the sheet. Null when nothing was composited, so the
      // ordinary line stays short.
      ink: alpha < 1 ? `rgb(${Math.round(fg.r)}, ${Math.round(fg.g)}, ${Math.round(fg.b)})` : null,
      bg: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})`,
      cls: (el.className?.baseVal ?? el.className ?? '').toString().slice(0, 44),
      text: (isField ? fieldText : el.textContent).trim().slice(0, 30),
      // ALWAYS false here, and not `onGradient`. Everything reaching this push
      // was decided by the cascade — including the rare out-of-flow element
      // that had nothing to photograph — and labelling it as a painted-pixel
      // reading would put a claim in the report that the number cannot support.
      onGradient: false,
    });
  }
  return { fails: out.sort((a, b) => a.got - b.got), pending, checked };
};

/**
 * Let the page stop moving before reading a colour off it.
 *
 * A FOURTH WAY TO READ THE WRONG COLOUR, and the same lesson again: this does
 * take a reading, but it took it too early. .cds--link transitions colour over
 * 70ms, so reading in the same tick as the theme flip returns the INTERPOLATED
 * value — every link on a dark page measured as the White theme's #0f62fe and
 * reported 3.03 against #262626. It settles to #78a9ff, which is 7.09.
 * design/shoot.mjs already waits 300ms for exactly this reason and says so in a
 * comment; the checker did not.
 *
 * The caller has already applied the theme by whatever route that page supports.
 */
export async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  // 300ms SETTLES A THEME TRANSITION AND NOT A TIMED DISMISSAL, and the gap
  // is a real hazard rather than a theoretical one: measured on a failed save,
  // `.ui-toast__msg` scores 2.14 light / 2.91 dark while it is fading and 0
  // fails once it is gone. A sweep that lands on a live toast therefore
  // reports a defect in a component that does not have one, and reports it
  // only sometimes, which is the worst shape a red can take.
  //
  // I TRIED AWAITING `document.getAnimations()` HERE AND IT WAS THE WRONG
  // PLACE. Every CSS transition in the app is an animation by that API, so the
  // wait stopped being "settle the page" and became "wait for the slowest
  // thing anything might be doing" — three consecutive mockup sweeps that had
  // been finishing comfortably blew a ten-minute timeout. Filtering to
  // finite-duration running animations was not enough, and tightening the
  // filter further would have meant guessing which transitions count.
  //
  // This belongs to the APP spec, not to the shared probe. The mockups have no
  // toasts; only `e2e/contrast.spec.ts` can land on one, it is the only caller
  // that knows the toast's selector and its dismissal time, and it is the only
  // one that can choose between waiting the toast out and excluding it. A
  // shared helper paying a whole-app cost for one caller's transient is the
  // same mistake as a view putting its own margin on a shared slot.
}

/**
 * Every failing pair on the page as it currently stands, and how many pairs it
 * had to score to say so.
 *
 * Two passes, and the split is the whole design: the DOM pass BOUNDS the
 * problem cheaply and the screenshot pass SETTLES only what the bound could not.
 * On a page with no gradient the second pass does nothing at all, which is why
 * this is affordable to run over a whole application.
 *
 * `exempt` is a selector for subtrees WCAG does not ask about, and it is an
 * argument because Carbon's spelling of screen-reader text is not this app's.
 * Pass `null` for none.
 */
export async function measure(page, { exempt = CARBON_EXEMPT } = {}) {
  const { fails, pending, checked } = await page.evaluate(probe, { exempt });
  // Read the pixels the bound could not settle. The ink is made transparent
  // so the screenshot shows only what is BEHIND the text, then every pixel in
  // the box is scored against the ink and the worst one decides. Sampling the
  // whole box rather than its centre is deliberate: a headline spanning a
  // gradient is only legible if its worst letter is.
  if (pending.length) {
    await page.addStyleTag({
      content:
        '[data-cg], [data-cg] * { color: transparent !important; ' +
        'text-shadow: none !important; -webkit-text-fill-color: transparent !important; }',
    });
    for (const p of pending) {
      let worst = Infinity,
        at = null;
      for (const rect of p.rects) {
        const clip = {
          x: Math.max(0, Math.floor(rect.x)),
          y: Math.max(0, Math.floor(rect.y)),
          width: Math.max(1, Math.ceil(rect.w)),
          height: Math.max(1, Math.ceil(rect.h)),
        };
        let px;
        try {
          // fullPage, because the clip is in DOCUMENT coordinates and most of
          // these elements are below a 1080px fold.
          const buf = await page.screenshot({ clip, fullPage: true, animations: 'disabled' });
          const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
          px = { data, ch: info.channels };
        } catch {
          continue;
        } // off-screen or zero-area: nothing to read
        for (let i = 0; i < px.data.length; i += px.ch * 4 /* every 4th pixel is plenty */) {
          const g = { r: px.data[i], g: px.data[i + 1], b: px.data[i + 2] };
          const ink = p.ink.a < 1 ? over({ ...p.ink }, g) : p.ink;
          const got = ratioOf(ink, g);
          if (got < worst) {
            worst = got;
            at = g;
          }
        }
      }
      if (at === null || worst >= p.need) continue;
      const lit = p.alpha < 1 ? over({ ...p.ink }, at) : p.ink;
      fails.push({
        got: Math.round(worst * 100) / 100,
        need: p.need,
        size: p.size,
        weight: p.weight,
        fg: p.fg,
        ink:
          p.alpha < 1
            ? `rgb(${Math.round(lit.r)}, ${Math.round(lit.g)}, ${Math.round(lit.b)})`
            : null,
        bg: `rgb(${at.r}, ${at.g}, ${at.b})`,
        cls: p.cls,
        text: p.text,
        onGradient: true,
      });
    }
    fails.sort((a, b) => a.got - b.got);
  }
  return { fails, checked };
}

/**
 * One failing pair as one line: ratio, requirement, size, weight, both inks,
 * and enough text to find the element.
 *
 * It was `console.log` in the middle of a loop until a second gate needed the
 * same line in a Playwright assertion message. Same words, same order — a
 * finding should read identically whichever gate found it.
 */
export function formatFail(f) {
  return (
    `${f.got.toFixed(2)} / ${f.need}  ${f.size}px w${f.weight}  ` +
    `${f.fg}${f.ink ? ` → ${f.ink} once composited` : ''} on ${f.bg}` +
    `${f.onGradient ? ' (painted pixel under the glyphs)' : ''}  "${f.text}"` +
    (f.cls ? `  .${f.cls.trim().split(/\s+/).join('.')}` : '')
  );
}
