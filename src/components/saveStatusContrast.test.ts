// The save indicator's text has to be legible, and this is the only way to hold
// it.
//
// WHY A TEST AND NOT A REVIEW NOTE. jsdom loads no stylesheet, so no component
// test in this repo can see a colour — Announcer.test.tsx says the same thing
// about `.sr-live` and stops there. A contrast regression is therefore invisible
// to the whole suite, invisible in a screenshot to anyone with normal vision,
// and obvious only to the user it excludes. So the CSS is parsed and the numbers
// are computed, which is the same bargain scripts/css-parity.mjs already makes
// for this project: a checker nobody has watched fail is indistinguishable from
// `exit 0`.
//
// WHAT IT CAUGHT. The first version of .savestate drove every state from one
// tone plus a tint percentage: `color-mix(in srgb, tone 15%, surface)` as the
// background with the solid tone as the text. That lands LIGHTER than the
// `-weak` companion the palette was built against, and five of the six states
// came out under 4.5:1 in the light theme — `saved`, the one on screen for
// hours, at 3.15:1. Each state now uses the pairing tokens.css documents in as
// many words ("SOLID, WCAG-AA on their own -weak chip bg").
//
// WCAG 1.4.3 AA IS 4.5:1 HERE, not 3:1: .savestate is --fs-xs at weight 600,
// which is 11px bold, and the large-text exemption starts at 18.66px bold. The
// leading dot is exempt as decoration -- it is aria-hidden and carries nothing
// the label does not -- so only the text is asserted.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const TOKENS = read('../styles/tokens.css');
const SHELL = read('./AppShell.css');

/** The `:root` (light) and `[data-theme='dark']` token blocks, as maps. */
function tokensFor(theme: 'light' | 'dark'): Map<string, string> {
  // The dark values appear twice -- an explicit [data-theme='dark'] block and a
  // prefers-color-scheme fallback -- and they are identical by construction, so
  // taking the FIRST match of each name after the marker is enough.
  const marker = theme === 'light' ? ':root {' : "[data-theme='dark'] {";
  const from = TOKENS.indexOf(marker);
  if (from < 0) throw new Error(`no ${theme} token block in tokens.css`);
  const body = TOKENS.slice(from);
  const map = new Map<string, string>();
  for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    if (!map.has(name)) map.set(name, value.trim());
  }
  return map;
}

/** The declarations inside one CSS rule, by selector. */
function ruleBody(selector: string): string {
  const at = SHELL.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no rule for ${selector} in AppShell.css`);
  return SHELL.slice(at, SHELL.indexOf('}', at));
}

function declaration(selector: string, prop: string): string | null {
  const m = new RegExp(`${prop}:\\s*([^;]+);`).exec(ruleBody(selector));
  return m ? m[1]!.trim() : null;
}

// --- colour maths (sRGB, WCAG 2.x relative luminance) -------------------------

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb {
  const h = hex.trim().replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
}

function parseRgba(value: string): { rgb: Rgb; alpha: number } {
  const m = /rgba?\(([^)]+)\)/.exec(value);
  if (!m) throw new Error(`not an rgb(a) colour: ${value}`);
  const parts = m[1]!.split(',').map((p) => Number(p.trim()));
  return { rgb: parts.slice(0, 3) as Rgb, alpha: parts[3] ?? 1 };
}

/** Composite a translucent colour over an opaque one. */
function over({ rgb, alpha }: { rgb: Rgb; alpha: number }, base: Rgb): Rgb {
  return rgb.map((c, i) => alpha * c + (1 - alpha) * base[i]!) as Rgb;
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(fg: Rgb, bg: Rgb): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi! + 0.05) / (lo! + 0.05);
}

// --- the surface these pills actually sit on ---------------------------------

/**
 * The backdrop: a `.glass` pill (styles/glass.css) over `--c-bg`.
 *
 * NOT `--c-surface`, which is what the first version of this CSS mixed against
 * and is the wrong answer by a small margin in both themes. The nav is
 * `.topnav.glass`, whose background is the translucent `--glass-bg` composited
 * over the page. Getting the backdrop wrong is how a contrast check passes and
 * the screen still fails.
 */
function pillBackdrop(theme: 'light' | 'dark'): Rgb {
  const t = tokensFor(theme);
  return over(parseRgba(t.get('--glass-bg')!), parseHex(t.get('--c-bg')!));
}

/** Resolve a `var(--x)` (or `transparent`) against a theme and a backdrop. */
function resolve(value: string, theme: 'light' | 'dark', backdrop: Rgb): Rgb {
  if (value === 'transparent') return backdrop;
  const m = /var\((--[\w-]+)\)/.exec(value);
  if (!m) return parseHex(value);
  const raw = tokensFor(theme).get(m[1]!);
  if (!raw) throw new Error(`${m[1]} is not defined in the ${theme} tokens`);
  return raw === 'transparent' ? backdrop : parseHex(raw);
}

/** Every state selector in AppShell.css that sets an ink, and its own rule. */
const STATE_SELECTORS: Array<[state: string, selector: string]> = [
  ['saving', '.savestate--saving'],
  ['saved', '.savestate--saved'],
  ['conflict', '.savestate--conflict'],
  ['offline', '.savestate--offline'],
  // The three that share one rule; the selector list is how it is written.
  ['signed-out / error / conflict-stale', '.savestate--conflict-stale'],
];

describe('save indicator contrast', () => {
  it.each(['light', 'dark'] as const)('clears WCAG AA in the %s theme', (theme) => {
    const backdrop = pillBackdrop(theme);
    const failures: string[] = [];

    for (const [state, selector] of STATE_SELECTORS) {
      const ink = declaration(selector, '--savestate-ink');
      const fill = declaration(selector, '--savestate-fill');
      expect(ink, `${selector} sets no --savestate-ink`).not.toBeNull();
      expect(fill, `${selector} sets no --savestate-fill`).not.toBeNull();

      const ratio = contrast(resolve(ink!, theme, backdrop), resolve(fill!, theme, backdrop));
      if (ratio < 4.5) failures.push(`${state}: ${ratio.toFixed(2)}:1 (needs 4.5)`);
    }

    expect(failures).toEqual([]);
  });

  it('reads the theme blocks it thinks it is reading', () => {
    // The guard against a green run for the wrong reason. If tokens.css is
    // restructured and `tokensFor` starts returning an empty map, `resolve`
    // throws -- but if it silently returned the LIGHT block for both themes the
    // test above would still pass while checking half of what it claims.
    expect(tokensFor('light').get('--c-surface')).not.toBe(tokensFor('dark').get('--c-surface'));
    expect(pillBackdrop('light')).not.toEqual(pillBackdrop('dark'));
  });

  it('is asserting against 11px bold, which is what the pill renders', () => {
    // If .savestate ever grows past 18.66px bold, the bar drops to 3:1 and the
    // numbers above become stricter than WCAG requires -- which is fine, but the
    // comment at the top of this file would be wrong, and this is the assertion
    // that notices.
    expect(declaration('.savestate', 'font-size')).toBe('var(--fs-xs)');
    expect(declaration('.savestate', 'font-weight')).toBe('600');
    expect(tokensFor('light').get('--fs-xs')).toBe('11px');
  });
});
