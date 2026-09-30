// Reading colours out of the stylesheet, and doing WCAG arithmetic on them.
//
// WHY ANY OF THIS EXISTS. jsdom loads no stylesheet, so no component test in
// this repo can see a colour — Announcer.test.tsx says the same about `.sr-live`
// and stops there. A contrast regression is therefore invisible to the whole
// suite, invisible in a screenshot to anyone with normal vision, and obvious
// only to the person it excludes. So the CSS is parsed and the numbers are
// computed, which is the bargain scripts/css-parity.mjs already makes for this
// project.
//
// LIFTED OUT OF saveStatusContrast.test.ts when the roadmap's bar label needed
// the same machinery. That file had every piece already — the token-block
// parser, the sRGB luminance, and the alpha compositing a translucent halo
// needs. Copying it would have been the drift src/derive/ and styles/recipes.css
// exist to prevent, and the second time is when you extract rather than the
// third (src/lib/canvasImage.ts makes the same argument about `roundRect`).
//
// A PLAIN .ts AND NOT A .test.ts, for the reason server/auth/fixture.ts is:
// vitest collects `src/**/*.test.ts`, and a helper named as a test is a test
// file with no tests in it, which vitest reports as a failure.

import { readFileSync } from 'node:fs';

export type Theme = 'light' | 'dark';
export type Rgb = [number, number, number];

const TOKENS = readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8');

/**
 * The custom properties of one theme's block, as a map.
 *
 * The dark values appear twice — an explicit `[data-theme='dark']` block and a
 * `prefers-color-scheme` fallback — and scripts/tokens.test.mjs is what proves
 * they are identical, so taking the FIRST match of each name after the marker is
 * enough here.
 */
export function tokensFor(theme: Theme): Map<string, string> {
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

/** The declarations inside one CSS rule of a given sheet, by selector. */
export function ruleBody(css: string, selector: string): string {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no rule for ${selector}`);
  return css.slice(at, css.indexOf('}', at));
}

export function declaration(css: string, selector: string, prop: string): string | null {
  const m = new RegExp(`(?:^|[;{])\\s*${prop}:\\s*([^;]+);`).exec(ruleBody(css, selector));
  return m ? m[1]!.trim() : null;
}

// --- colour maths (sRGB, WCAG 2.x relative luminance) ------------------------

export function parseHex(hex: string): Rgb {
  const h = hex.trim().replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
}

export function parseRgba(value: string): { rgb: Rgb; alpha: number } {
  const m = /rgba?\(([^)]+)\)/.exec(value);
  if (!m) throw new Error(`not an rgb(a) colour: ${value}`);
  const parts = m[1]!.split(',').map((p) => Number(p.trim()));
  return { rgb: parts.slice(0, 3) as Rgb, alpha: parts[3] ?? 1 };
}

/** Composite a translucent colour over an opaque one. */
export function over({ rgb, alpha }: { rgb: Rgb; alpha: number }, base: Rgb): Rgb {
  return rgb.map((c, i) => alpha * c + (1 - alpha) * base[i]!) as Rgb;
}

export function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(fg: Rgb, bg: Rgb): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi! + 0.05) / (lo! + 0.05);
}

/**
 * Resolve a CSS colour expression against a theme and the surface behind it.
 *
 * Handles what this project's stylesheets actually write: a hex literal, a
 * `var(--token)`, `transparent`, and the one `color-mix` shape the tokens use —
 * `color-mix(in srgb, <colour> N%, <colour-or-transparent>)`. Anything else
 * throws rather than guessing, because a contrast check that silently resolved
 * an expression wrongly is worse than one that is not there.
 */
export function resolveColor(value: string, theme: Theme, backdrop: Rgb): Rgb {
  const raw = value.trim();
  if (raw === 'transparent') return backdrop;

  const mix = /^color-mix\(\s*in\s+srgb\s*,\s*(.+?)\s+([\d.]+)%\s*,\s*(.+?)\s*\)$/.exec(raw);
  if (mix) {
    const a = resolveColor(mix[1]!, theme, backdrop);
    const pct = Number(mix[2]) / 100;
    const b = mix[3]!.trim() === 'transparent' ? backdrop : resolveColor(mix[3]!, theme, backdrop);
    return a.map((c, i) => c * pct + b[i]! * (1 - pct)) as Rgb;
  }

  const v = /^var\((--[\w-]+)\)$/.exec(raw);
  if (v) {
    const token = tokensFor(theme).get(v[1]!);
    if (!token) throw new Error(`${v[1]} is not defined in the ${theme} tokens`);
    return resolveColor(token, theme, backdrop);
  }

  if (raw.startsWith('#')) return parseHex(raw);
  if (raw.startsWith('rgb')) return over(parseRgba(raw), backdrop);
  throw new Error(`cannot resolve colour expression: ${raw}`);
}
