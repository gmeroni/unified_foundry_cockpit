// The dark SHADOWS are written twice in tokens.css (colours are one light-dark()
// each now, and cannot drift). This is the test that keeps the two copies
// honest, and the one that pins the canvas exporters' literals.
//
// WHY THERE ARE TWO. `[data-theme='dark']` covers the explicit opt-in;
// `@media (prefers-color-scheme: dark) { :root:not([data-theme='light']):not([data-theme='dark']) }`
// covers system dark when nothing set an explicit theme. They are mutually
// exclusive by construction, and they cannot be merged into one selector list --
// hoisting the second selector out of its media query would make it match every
// un-themed page, and dark would become the default. app/theme-script.tsx sets an
// explicit theme pre-paint, which makes the media block LOOK dead; it is the
// fallback for JS-off and for an inline script refused by a CSP with no nonce.
//
// WHY IT NEEDS A TEST. The duplication had already drifted. `--c-pipeline` and
// `--c-pipeline-weak` were added to the explicit block in edcde1c and missed in
// the media block, so an un-themed page under system dark inherited the LIGHT
// pipeline colours -- a #d6f3f9 chip background, near white, on a #0f1016
// surface. Verified in a browser: removing `data-theme` under emulated system
// dark resolved --c-pipeline to #0e7490 instead of #38bdf8.
//
// This is deliberately a source test, not a built-stylesheet test.
// scripts/css-parity.mjs is the built-stylesheet tool and it says outright that
// it never compares rules across two different at-rule contexts that can both be
// true at once -- which is exactly what these two blocks are. So the harness
// reports this file as clean whether or not it is, and the check has to happen
// here, on the text.
//
// It lives in scripts/ rather than beside tokens.css because `src/**` is
// typechecked with no Node types, and this reads a file. Same reason
// css-parity.test.mjs is here.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

// Comments are stripped BEFORE anything is searched for, and this is not
// housekeeping -- it is the bug this test shipped with for one commit. The header
// of tokens.css names both dark selectors in prose to explain why there are two
// of them, so a plain indexOf found `[data-theme='dark']` (four occurrences) and
// `:root:not(...)` inside that comment, walked to the next `{`, and read the
// WRONG block. Both selectors resolved to the same rule, every comparison passed
// trivially, and re-introducing the real --c-pipeline drift did not fail the
// suite. A guard that cannot fail is `exit 0` with extra steps.
const CSS = readFileSync(join(ROOT, 'src/styles/tokens.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

const EXPLICIT_DARK = "[data-theme='dark']";
const SYSTEM_DARK = ":root:not([data-theme='light']):not([data-theme='dark'])";

/**
 * The custom properties declared in the block opened by `selector`, in source
 * order. Brace-counted from the selector to its matching `}`, so a nested at-rule
 * or a comment containing a brace cannot end the block early.
 */
function customProps(selector) {
  // Anchored: the selector must START a line and be followed only by whitespace
  // and `{`. Without the anchor, `[data-theme='dark']` also matches inside
  // `:not([data-theme='dark'])` in the system-dark selector, and the two blocks
  // become each other.
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rule = new RegExp(`^[ \\t]*${escaped}[ \\t]*\\{`, 'm');
  const found = rule.exec(CSS);
  if (!found) throw new Error(`selector does not open a rule in tokens.css: ${selector}`);

  const open = CSS.indexOf('{', found.index);
  if (open === -1) throw new Error(`no block opens after: ${selector}`);

  let depth = 0;
  let close = -1;
  for (let i = open; i < CSS.length; i++) {
    if (CSS[i] === '{') depth++;
    else if (CSS[i] === '}' && --depth === 0) {
      close = i;
      break;
    }
  }
  if (close === -1) throw new Error(`unbalanced braces after: ${selector}`);

  const props = new Map();
  for (const line of CSS.slice(open + 1, close).split('\n')) {
    const m = line.match(/^\s*(--[\w-]+)\s*:\s*([^;]+);/);
    if (m) props.set(m[1], m[2].trim());
  }
  return props;
}

describe('tokens.css: the two dark blocks', () => {
  const explicit = customProps(EXPLICIT_DARK);
  const system = customProps(SYSTEM_DARK);
  const light = customProps(':root');

  it('both blocks were actually found and are not empty', () => {
    // Guards the test itself: a refactor that renames a selector would otherwise
    // make every assertion below vacuously true.
    expect(explicit.size).toBeGreaterThanOrEqual(3);
    expect(system.size).toBeGreaterThanOrEqual(3);
  });

  it('declares exactly the same properties in both', () => {
    const onlyExplicit = [...explicit.keys()].filter((k) => !system.has(k));
    const onlySystem = [...system.keys()].filter((k) => !explicit.has(k));

    // Named in the message because the failure is always "you edited one block":
    // the reader needs to know WHICH token and WHICH block, not just a count.
    expect(
      { missingFromSystemDark: onlyExplicit, missingFromExplicitDark: onlySystem },
      'a dark token was added to one block and not the other',
    ).toEqual({ missingFromSystemDark: [], missingFromExplicitDark: [] });
  });

  it('gives every shared property the same value in both', () => {
    const differing = [...explicit.keys()]
      .filter((k) => system.has(k) && system.get(k) !== explicit.get(k))
      .map((k) => `${k}: ${explicit.get(k)} (explicit) vs ${system.get(k)} (system)`);

    expect(differing, 'the two dark blocks disagree on a value').toEqual([]);
  });

  it('declares no dark token that light has no default for', () => {
    // A dark-only token falls back to nothing in light mode, which renders as an
    // invalid value rather than a wrong colour -- harder to spot, so pin it.
    const orphans = [...explicit.keys()].filter((k) => !light.has(k));
    expect(orphans, 'dark declares a token :root never defines').toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// THE CANVAS EXPORTERS' LITERALS
// ---------------------------------------------------------------------------
//
// A PNG export is a deck slide, so both exporters hardcode the LIGHT palette
// rather than reading the live stylesheet — src/lib/canvasImage.ts carries the
// argument, and the alternative was measured: a dark-theme user exported pastel
// funding bars onto a white card.
//
// Hardcoding buys correctness and costs drift, and the drift was real in both
// directions. `fundModColorLiteral` DID read the document, so it tracked a token
// edit and the theme with it. `projectsSummaryImage.ts` did not, and seven of
// its eight constants had quietly become Tailwind greys a shade or two off the
// tokens they claimed to mirror — #6B7280 for a --c-text-muted of #55586b.
// Close enough that nobody saw it, far enough that a slide did not match the app.
//
// So the literals stay, and this is what keeps them honest. Edit a token without
// editing its copy and the suite says which file and which value.

describe('tokens.css: the literals the canvas exporters hold', () => {
  const light = customProps(':root');

  /** `--c-x: #AABBCC;` -> '#aabbcc', so a case difference is not a failure. */
  const token = (name) => {
    const raw = light.get(name);
    if (!raw) throw new Error(`:root does not define ${name}`);
    // Colours are `light-dark(light, dark)`; the exporters pin the LIGHT arm.
    const ld = /^light-dark\(\s*([^,]+?)\s*,/.exec(raw);
    return (ld ? ld[1] : raw).trim().toLowerCase();
  };

  /** `const NAME = '#hex';` out of a source file. */
  const literals = (path) => {
    const src = readFileSync(join(ROOT, path), 'utf8');
    const found = new Map();
    for (const [, name, hex] of src.matchAll(
      /^\s*(?:const\s+)?([A-Za-z_][\w]*)\s*:?\s*=?\s*'(#[0-9a-fA-F]{3,8})'/gm,
    )) {
      found.set(name, hex.toLowerCase());
    }
    return found;
  };

  it('keeps the funding palette in step with --c-fund-*', () => {
    // src/domain/funding.ts's FUND_HEX. Its keys are the BEM modifiers, so the
    // map reads `core: '#3b5bdb'` rather than `const CORE = ...`.
    const src = readFileSync(join(ROOT, 'src/domain/funding.ts'), 'utf8');
    const found = new Map();
    for (const [, mod, hex] of src.matchAll(
      /^\s*(core|growth|value|da):\s*'(#[0-9a-fA-F]{6})'/gm,
    )) {
      found.set(mod, hex.toLowerCase());
    }

    expect(found.size, 'FUND_HEX in src/domain/funding.ts was not found').toBe(4);
    const drift = [...found.entries()]
      .filter(([mod, hex]) => hex !== token(`--c-fund-${mod}`))
      .map(([mod, hex]) => `--c-fund-${mod}: ${token(`--c-fund-${mod}`)} but FUND_HEX has ${hex}`);
    expect(drift, 'src/domain/funding.ts has drifted from tokens.css').toEqual([]);
  });

  it('keeps the projects-summary export in step with the light tokens', () => {
    const found = literals('src/features/demand/projectsSummaryImage.ts');
    const expected = {
      INK: '--c-text',
      MUTED: '--c-text-muted',
      FAINT: '--c-text-faint',
      CARD: '--c-surface',
      CANVAS_BG: '--c-bg',
      BORDER: '--c-border',
      ROW_LINE: '--c-surface-2',
      CREDIT: '--c-deficit',
    };
    const drift = Object.entries(expected)
      .filter(([name]) => found.has(name))
      .filter(([name, tokenName]) => found.get(name) !== token(tokenName))
      .map(
        ([name, tokenName]) =>
          `${name} is ${found.get(name)} but ${tokenName} is ${token(tokenName)}`,
      );

    // Guards the test: a rename would otherwise make the filter above empty.
    expect(
      Object.keys(expected).filter((n) => !found.has(n)),
      'a constant this test pins is no longer in projectsSummaryImage.ts',
    ).toEqual([]);
    expect(drift, 'projectsSummaryImage.ts has drifted from tokens.css').toEqual([]);
  });

  it('keeps the roadmap export in step with the light tokens', () => {
    const found = literals('src/features/roadmap/roadmapImage.ts');
    const expected = {
      INK: '--c-text',
      MUTED: '--c-text-muted',
      FAINT: '--c-text-faint',
      CARD: '--c-surface',
      CANVAS_BG: '--c-bg',
      BORDER: '--c-border',
      BORDER_STRONG: '--c-border-strong',
      ACCENT: '--c-accent',
      PIPELINE: '--c-pipeline',
      NEUTRAL: '--c-neutral',
      NEUTRAL_WEAK: '--c-neutral-weak',
      DEFICIT: '--c-deficit',
      // TWO PINS LEFT WITH THE MARKS THEY PINNED, and the reason is recorded
      // here as well as in the exporter, because a shrinking pin list has
      // exactly the shape of a weakened guard.
      //
      // ACCENT_WEAK filled the quarter header band. Deleting the per-quarter
      // tint was the biggest single improvement of the Stripi roadmap's last
      // round — a tinted band immediately right of the red contract rule
      // reads as "the highlighted region" rather than as the next step in an
      // alternation, on the one boundary that picture is about — so the slide
      // now draws a quarter as text and a keyline, the same as the screen.
      //
      // ON_FILL was --c-accent-text, under a bar label drawn INSIDE the bar.
      // The label sits above an 8px rule now, on the card, so there is no
      // saturated fill for an on-fill ink to sit on.
      //
      // A literal nothing draws cannot drift, and both would have failed lint
      // as unused constants — the same finding, one gate along.
    };
    const drift = Object.entries(expected)
      .filter(([name]) => found.has(name))
      .filter(([name, tokenName]) => found.get(name) !== token(tokenName))
      .map(
        ([name, tokenName]) =>
          `${name} is ${found.get(name)} but ${tokenName} is ${token(tokenName)}`,
      );

    expect(
      Object.keys(expected).filter((n) => !found.has(n)),
      'a constant this test pins is no longer in roadmapImage.ts',
    ).toEqual([]);
    expect(drift, 'roadmapImage.ts has drifted from tokens.css').toEqual([]);
  });
});
