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

/** The custom properties declared inside the block a marker opens. */
function blockProps(marker: string): Map<string, string> {
  const bare = TOKENS.replace(/\/\*[\s\S]*?\*\//g, '');
  const from = bare.indexOf(marker);
  if (from < 0) throw new Error(`no block for ${marker} in tokens.css`);
  const open = bare.indexOf('{', from);
  let depth = 0;
  let close = -1;
  for (let i = open; i < bare.length; i++) {
    if (bare[i] === '{') depth++;
    else if (bare[i] === '}' && --depth === 0) {
      close = i;
      break;
    }
  }
  if (close < 0) throw new Error(`unbalanced braces after ${marker}`);
  const map = new Map<string, string>();
  for (const [, name, value] of bare.slice(open + 1, close).matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    map.set(name, value.trim());
  }
  return map;
}

/**
 * The custom properties in force under one theme, as a map.
 *
 * DARK INHERITS LIGHT, AND MODELLING THAT IS THE POINT. `[data-theme='dark']`
 * sets an attribute on the same `<html>` that `:root` matches, so a token the
 * dark block does not mention keeps its `:root` value — and after the Stripi
 * port several deliberately do not mention one. Every `-weak` companion that
 * is not pinned by a canvas exporter is a `color-mix()` over its own solid and
 * its own surface, so it re-derives itself when those flip; redeclaring it in
 * dark would be the second set of numbers the whole arrangement exists to
 * avoid. This function used to slice from the dark marker to the end of the
 * file and take the first match of each name, which silently reported those
 * tokens as UNDEFINED in dark — it only ever worked because the pre-port
 * palette redeclared literally everything.
 *
 * Colours are `light-dark(light, dark)` in :root and are collapsed to one arm per
 * theme. Only the three shadows still live in a dark block, which appears twice
 * (explicit and `prefers-color-scheme`); scripts/tokens.test.mjs proves the two
 * are identical, so reading only the explicit one is enough.
 */
export function tokensFor(theme: Theme): Map<string, string> {
  const root = new Map<string, string>();
  for (const [name, value] of blockProps(':root {')) root.set(name, pickArm(value, theme));
  if (theme === 'light') return root;
  const dark = new Map(root);
  for (const [name, value] of blockProps("[data-theme='dark'] {")) dark.set(name, value);
  return dark;
}

/**
 * Collapse every `light-dark(a, b)` in a value to the arm a theme uses. tokens.css
 * declares each colour once as `light-dark(light, dark)`; shadows, which carry
 * theme-specific geometry, stay in the [data-theme='dark'] block.
 */
function pickArm(value: string, theme: Theme): string {
  let out = '';
  let i = 0;
  while (i < value.length) {
    if (value.startsWith('light-dark(', i)) {
      let j = i + 'light-dark('.length;
      const start = j;
      let depth = 1;
      let comma = -1;
      while (depth > 0 && j < value.length) {
        const c = value[j]!;
        if (c === '(') depth++;
        else if (c === ')') depth--;
        else if (c === ',' && depth === 1 && comma < 0) comma = j;
        j++;
      }
      const light = value.slice(start, comma).trim();
      const dark = value.slice(comma + 1, j - 1).trim();
      out += pickArm(theme === 'light' ? light : dark, theme);
      i = j;
    } else out += value[i++];
  }
  return out;
}

/**
 * The declarations inside one CSS rule of a given sheet, by selector.
 *
 * COMMENTS ARE STRIPPED FIRST, and that is a bug fix rather than tidying —
 * twice over. `declaration` below anchors its match to a `{` or a `;` so that
 * asking for `color` cannot return `border-color`, and a comment sitting
 * between the brace and the declaration breaks that anchor: AppShell.css's
 * `.savestate--saved` explains itself in three lines before setting
 * `--savestate-ink`, and the property read as absent. The anchor is worth
 * keeping, so the comment goes. Stripping also removes the hazard
 * scripts/tokens.test.mjs shipped for one commit — a selector NAMED IN PROSE
 * being found before the rule that declares it — which several sheets here
 * are one edit away from (roadmap.css discusses `.rm-bar__label` above the
 * rule that defines it).
 */
export function ruleBody(css: string, selector: string): string {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const at = bare.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no rule for ${selector}`);
  return bare.slice(at, bare.indexOf('}', at));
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
