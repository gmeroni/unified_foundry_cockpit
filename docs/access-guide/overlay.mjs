// One annotation style for every screenshot in the guide.
// Indigo = "click this" (app --c-accent #533afd); red = "do NOT click this" (app --c-deficit #a8113f).
const INDIGO = '#533afd';
const RED = '#a8113f';

/** marks: [{ loc: Locator, n: number|string, bad?: boolean }] */
export async function annotate(page, marks) {
  const boxes = [];
  for (const m of marks) {
    const b = await m.loc.boundingBox();
    if (!b) throw new Error(`annotation target ${m.n} is not visible`);
    boxes.push({
      ...b,
      n: String(m.n),
      color: m.bad ? RED : INDIGO,
      bad: !!m.bad,
      side: m.side ?? 'left',
      pad: m.pad ?? 5,
    });
  }
  await page.evaluate((boxes) => {
    for (const b of boxes) {
      const pad = b.pad;
      const box = document.createElement('div');
      box.dataset.guideMark = '';
      Object.assign(box.style, {
        position: 'fixed',
        left: `${b.x - pad}px`,
        top: `${b.y - pad}px`,
        width: `${b.width + pad * 2}px`,
        height: `${b.height + pad * 2}px`,
        border: `3px ${b.bad ? 'dashed' : 'solid'} ${b.color}`,
        borderRadius: '8px',
        boxSizing: 'border-box',
        pointerEvents: 'none',
        zIndex: '2147483647',
      });
      const badge = document.createElement('div');
      badge.dataset.guideMark = '';
      badge.textContent = b.n;
      Object.assign(badge.style, {
        position: 'fixed',
        // Left edge, vertically centred: sits in the margin instead of on the
        // label above the control.
        // ...or the right edge, for inline links with text to their left.
        left: b.side === 'right' ? `${b.x + b.width + pad + 6}px` : `${b.x - 36}px`,
        top: `${b.y + b.height / 2 - 14}px`,
        width: '28px',
        height: '28px',
        borderRadius: '50%',
        background: b.color,
        color: '#fff',
        font: '700 15px/28px "Segoe UI", system-ui, sans-serif',
        textAlign: 'center',
        boxShadow: '0 0 0 2px #fff',
        pointerEvents: 'none',
        zIndex: '2147483647',
      });
      document.body.append(box, badge);
    }
  }, boxes);
}

export async function clearAnnotations(page) {
  await page.evaluate(() =>
    document.querySelectorAll('[data-guide-mark]').forEach((e) => e.remove()),
  );
}

/** Clip rectangle around the Auth0 card ('auth0-card') or a CSS selector, padded, inside the viewport. */
export async function clipAround(page, sel, pad = 32) {
  if (!sel) return undefined;
  const r = await page.evaluate((sel) => {
    let el;
    if (sel === 'auth0-card') {
      // The white card: the first ancestor of the heading that also holds the
      // form's buttons (the header alone is card-wide but only a third as tall).
      const buttons = [...document.querySelectorAll('button')].filter(
        (b) => b.getBoundingClientRect().height > 0,
      );
      el = document.querySelector('h1');
      while (el && el.parentElement && !buttons.every((b) => el.contains(b))) el = el.parentElement;
    } else {
      el = document.querySelector(sel);
    }
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { x: b.x, y: b.y, width: b.width, height: b.height, vw: innerWidth, vh: innerHeight };
  }, sel);
  if (!r) throw new Error(`clip target ${sel} not found`);
  const x = Math.max(0, r.x - pad);
  const y = Math.max(0, r.y - pad);
  return {
    x,
    y,
    width: Math.min(r.vw, r.x + r.width + pad) - x,
    height: Math.min(r.vh, r.y + r.height + pad) - y,
  };
}
