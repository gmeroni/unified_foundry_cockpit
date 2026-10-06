// The roadmap bar's label has to be readable, in both themes, on every ground
// it can meet.
//
// WHAT THIS FILE CAUGHT, AND IT IS STILL THE REASON IT EXISTS. Both halos were
// frozen light-palette literals — `rgba(15,16,22,.65)` and
// `rgba(253,253,254,.9)` — plus a `#fff` that tokens.css forbids in as many
// words. `labelTone` picks the `--light` tone for descoped, archived and
// unpriced bars; in the dark theme those grounds are not pale, so the label
// drew --c-text — near-white — inside a near-white halo. The halo ate the
// text, and nothing else in the suite could see it. That guard is unchanged
// below and it is the one that matters.
//
// ---------------------------------------------------------------------------
// WHAT CHANGED, AND WHY THE OLD FILLS TABLE COULD NOT SURVIVE
// ---------------------------------------------------------------------------
//
// The Stripi rebuild lifts the label OUT of the bar: it sits above an 8px rule
// instead of inside a 22px one. So the backdrop is no longer the segment the
// label starts on — it is the field, in every case — and the old pair is
// arithmetically impossible to keep:
//
//     --c-text        on --c-accent   2.51 light / 2.06 dark
//     --c-accent-text on --c-bg       1.06 light / 1.05 dark
//
// No single ink serves both grounds at any page darkness, so an unchanged
// `--dark` tone would be a declaration nothing renders, pinned by a live test:
// green, and lying. Measuring a backdrop that is not there is the failure
// DESIGN.md's rule 11 is about, one layer up from the pixel.
//
// SO THE TONES ARE RE-POINTED AND THE MACHINERY IS NOT. `labelTone` still asks
// the right question — what is at the HEAD of this bar — and the two answers
// are now two registers of ink on the field ground:
//
//     --dark   head is contracted or pipeline: a live, priced claim. Body ink.
//     --light  head is bare, descoped or archived. Muted ink, quieter news.
//
// THE HALO STILL HAS A JOB, and it is a different one. Two full-height rules
// cross the label row — the red contract cut and the dashed today line — and
// `--c-text` on `--c-deficit` measures 2.09 light / 1.65 dark. The halo is the
// field ground, so a glyph keeps a 1px moat wherever a rule passes behind it.
// That is asserted here as a THIRD check the previous version could not make:
// the halo must separate the ink from each rule it carries it across.
//
// 4.5:1 AND NOT 3:1. `.rm-bar__label` is --fs-sm at weight 500 (12px), well
// under the 18.66px-bold large-text exemption. Same reasoning as
// src/components/saveStatusContrast.test.ts, whose machinery this shares.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  contrast,
  declaration,
  resolveColor,
  tokensFor,
  type Rgb,
  type Theme,
} from '@/test/cssColor';

const CSS = readFileSync(new URL('./roadmap.css', import.meta.url), 'utf8');

/** The sheet with its comments stripped, so prose cannot be mistaken for CSS. */
const bare = (): string => CSS.replace(/\/\*[\s\S]*?\*\//g, '');

const AA = 4.5;
/** WCAG 1.4.11 for a non-text graphic that has to be told from its neighbour. */
const NON_TEXT = 3;

/** The ink and halo a tone declares, resolved against the ground behind them. */
function labelColors(tone: 'dark' | 'light', theme: Theme, ground: Rgb) {
  const selector = `.rm-bar__label--${tone}`;
  const ink = declaration(CSS, selector, 'color');
  const halo = declaration(CSS, selector, '--rm-halo');
  expect(ink, `${selector} sets no color`).not.toBeNull();
  expect(halo, `${selector} sets no --rm-halo`).not.toBeNull();
  return {
    ink: resolveColor(ink!, theme, ground),
    halo: resolveColor(halo!, theme, ground),
  };
}

const token = (theme: Theme, name: string): Rgb => resolveColor(`var(${name})`, theme, [0, 0, 0]);

/**
 * The grounds the label can sit on.
 *
 * BOTH TONES MEET BOTH GROUNDS, which is the shape of the change: the tone no
 * longer selects a backdrop, it selects a register. `--c-bg` is the field; the
 * card ground is included because `.rm-grid` is a bordered surface and a view
 * that ever puts it inside a `.card` must not discover this there.
 */
const GROUNDS: { name: string; token: string }[] = [
  { name: 'the field', token: '--c-bg' },
  { name: 'a card', token: '--c-surface' },
];

/**
 * The marks that pass BEHIND the label row, which is what the halo is for.
 *
 * ONE ENTRY, AND THE SHORT LIST IS THE POINT. The today rule runs the height
 * of the field under the bars in `--c-text-muted`, and a glyph stem landing on
 * it measures 1.21:1 — so the halo is what separates them, and that is asked
 * for here. It is not a backdrop (the glyph sits on the field and only crosses
 * it), so the INK is not asked to clear it; the halo is.
 *
 * THE CONTRACT CUT IS DELIBERATELY NOT IN THIS LIST. It is painted OVER the
 * label, not behind it, because the continuity of that one red line is the
 * claim the whole screen makes — a line broken by every label it passes is not
 * one straight line. `container-type` on `.rm-bar` makes each bar a stacking
 * context, so nothing inside one can be raised above the cut even if we wanted
 * it. Asserting a halo against `--c-deficit` here would pass (7.06 / 9.66) and
 * would be testing a separation that does not happen, which is the failure
 * DESIGN.md's rule 11 names: a model of a value standing in for a reading.
 */
const CROSSINGS: { name: string; token: string }[] = [
  { name: 'the today rule', token: '--c-text-muted' },
];

describe('the roadmap bar label', () => {
  it.each(['light', 'dark'] as const)('is legible in the %s theme', (theme) => {
    const failures: string[] = [];

    for (const tone of ['dark', 'light'] as const) {
      for (const ground of GROUNDS) {
        const bg = token(theme, ground.token);
        const { ink, halo } = labelColors(tone, theme, bg);

        const direct = contrast(ink, bg);
        if (direct < AA) failures.push(`${tone} ink on ${ground.name}: ${direct.toFixed(2)}:1`);

        // AND against its own halo, which is what the ink is actually read
        // against wherever the outline is drawn. A halo the same tone as the
        // ink is the bug this file was written for, and it is invisible to the
        // check above.
        const againstHalo = contrast(ink, halo);
        if (againstHalo < AA) {
          failures.push(`${tone} ink on its own halo: ${againstHalo.toFixed(2)}:1`);
        }
      }
    }

    expect(failures, `label contrast below ${AA}:1 in the ${theme} theme`).toEqual([]);
  });

  it.each(['light', 'dark'] as const)(
    'keeps a moat where a rule crosses it, in the %s theme',
    (theme) => {
      const failures: string[] = [];
      const field = token(theme, '--c-bg');

      for (const tone of ['dark', 'light'] as const) {
        const { halo } = labelColors(tone, theme, field);
        for (const crossing of CROSSINGS) {
          const ratio = contrast(halo, token(theme, crossing.token));
          if (ratio < NON_TEXT) {
            failures.push(`${tone} halo against ${crossing.name}: ${ratio.toFixed(2)}:1`);
          }
        }
      }

      expect(failures, `the halo does not separate the glyph from a rule`).toEqual([]);
    },
  );

  it('takes both tones from tokens, so neither is frozen to one theme', () => {
    // The regression guard. A literal here reads correctly in whichever theme
    // it was written for and wrongly in the other, which is exactly how the
    // two rgba() halos and the `#fff` survived for as long as they did.
    for (const tone of ['dark', 'light'] as const) {
      const selector = `.rm-bar__label--${tone}`;
      for (const prop of ['color', '--rm-halo']) {
        const value = declaration(CSS, selector, prop)!;
        expect(value, `${selector} { ${prop} } is a literal, not a token`).toMatch(/var\(--/);
      }
    }
  });

  it('flips both tones with the theme rather than staying put', () => {
    // Weaker than a ratio but states the intent: an ink that does not invert
    // is an ink that was chosen for one page colour.
    const inkOf = (tone: 'dark' | 'light', theme: Theme) =>
      labelColors(tone, theme, token(theme, '--c-bg')).ink.join(',');
    expect(inkOf('dark', 'light')).not.toBe(inkOf('dark', 'dark'));
    expect(inkOf('light', 'light')).not.toBe(inkOf('light', 'dark'));

    // And they are two registers, not one declaration written twice: a tone
    // pair that has collapsed is `labelTone` computing something nothing uses.
    expect(inkOf('dark', 'light')).not.toBe(inkOf('light', 'light'));
    expect(inkOf('dark', 'dark')).not.toBe(inkOf('light', 'dark'));
  });

  it.each(['light', 'dark'] as const)(
    'gives the field its other inks on a fill, in the %s theme',
    (theme) => {
      // THE MARKS THIS SCREEN ADDED. Lifting the label off the bar did not
      // remove text-on-a-ground from the field; it moved it. The cut tag, the
      // today tag, the cover strip's zero and the four funding codes are all
      // text on the field ground, all of them computed rather than decorative,
      // and none of them was covered before.
      const field = token(theme, '--c-bg');
      const failures: string[] = [];
      const inks: [string, string][] = [
        ['the cut tag and the zero cover count', '--c-deficit'],
        ['the today tag', '--c-text-muted'],
        ['a quarter past the cut', '--c-text-muted'],
        ['the EOS Core code', '--c-fund-core'],
        ['the EOS Growth code', '--c-fund-growth'],
        ['the EOS Value code', '--c-fund-value'],
        ['the D&A code', '--c-fund-da'],
      ];
      for (const [name, tokenName] of inks) {
        const ratio = contrast(token(theme, tokenName), field);
        if (ratio < AA) failures.push(`${name}: ${ratio.toFixed(2)}:1`);
      }
      expect(failures, `field ink below ${AA}:1 in the ${theme} theme`).toEqual([]);
    },
  );

  it('gives every legend swatch a mark to draw', () => {
    // NOT A CONTRAST CHECK, AND IT IS HERE BECAUSE THIS IS THE FILE THAT
    // PARSES THE SHEET. jsdom applies no stylesheet, so the render test cannot
    // see a class with no rule behind it; this one can, and it caught a real
    // one — the legend wore `rm-seg--descoped` against a selector that did not
    // exist, because descoped is a BAR STATE and has no segment kind. A
    // `.rm-seg` with no background renders as nothing at all, so the key read
    // as a blank beside the word "Descoped", and every gate was green.
    const marks = [
      '.rm-seg--contracted',
      '.rm-seg--pipeline',
      '.rm-seg--unpriced',
      '.rm-seg--gap',
      '.rm-seg--descoped',
      '.rm-legend__s--link',
      '.rm-legend__s--today',
      '.rm-legend__s--cut',
    ];
    // `ruleBody` cannot answer this: it looks for `<selector> {` and three of
    // these are members of a selector LIST, which is the whole point — a
    // legend swatch reuses the field's own mark rather than restating it. So
    // this walks the rules itself and asks the question that matters, which
    // is not "is the name mentioned" but "does something PAINT under it".
    const painted = new Set<string>();
    for (const [, selectors, body] of bare().matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/\b(background|border|content)\b/.test(body)) continue;
      for (const selector of selectors.split(',')) {
        painted.add(selector.trim());
      }
    }
    const missing = marks.filter((m) => !painted.has(m));
    expect(missing, 'a legend swatch has no rule behind it').toEqual([]);
  });

  it('has a light and a dark token block to compare at all', () => {
    // Guards the test: a renamed selector would make every assertion vacuous.
    expect(tokensFor('light').size).toBeGreaterThan(20);
    expect(tokensFor('dark').size).toBeGreaterThan(20);
  });
});
