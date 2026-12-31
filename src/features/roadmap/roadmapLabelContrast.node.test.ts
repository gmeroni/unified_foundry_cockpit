// What the roadmap says in words has to be readable, in both themes, on every
// ground it can meet — and nothing on the sheet may quietly drop below the type
// floor or into decorative ink.
//
// WHAT THIS FILE CAUGHT, AND IT IS STILL THE REASON IT EXISTS. Both label halos
// were frozen light-palette literals — `rgba(15,16,22,.65)` and
// `rgba(253,253,254,.9)` — plus a `#fff` that tokens.css forbids in as many
// words. `labelTone` picks the `--light` tone for descoped, archived and
// unpriced bars; in the dark theme those grounds are not pale, so the label
// drew --c-text — near-white — inside a near-white halo. The halo ate the
// text, and nothing else in the suite could see it.
//
// ---------------------------------------------------------------------------
// WHAT CHANGED, AND WHY THE HALO CHECKS WENT WITH THE HALO
// ---------------------------------------------------------------------------
//
// The names left the field. They were a line above an 8px rule, in the same
// grid as the today rule, which ran behind them and which a glyph stem landed on
// at 1.21:1 — that is what the halo and its "moat" assertion were for. They now
// sit in a sticky gutter on an opaque ground that nothing is drawn across, so the
// collision the halo defended against cannot happen, and an assertion of a moat
// against a rule that never passes would be a model of a value standing in for a
// reading (DESIGN.md rule 12). What is asserted instead is the thing that can
// still go wrong in the gutter: ink against the ground, in both registers and
// both themes, and that the halo has not crept back in as dead weight.
//
// THE TWO REGISTERS ARE BOTH FULL-CONTRAST INK. `--dark` is the body ink and
// `--light` is the muted step, which measures well over 7:1 on the field — a
// register for quieter news, never a fade. The sheet's rule is that anything a
// person must read is `--c-text` or `--c-text-muted` and nothing is under 12px;
// `--c-text-faint` is for decoration only. That is asserted below by reading the
// sheet, because the thing that regresses is not one colour but a new rule that
// forgets the convention.
//
// 4.5:1 FLOOR FOR ANYTHING AND 7:1 FOR THE GUTTER. `.rm-name__text` is --fs-md
// and the readout beneath it --fs-sm (12px), both under the 18.66px-bold
// large-text exemption. Same reasoning as src/components/saveStatusContrast.node.test.ts,
// whose machinery this shares.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  contrast,
  declaration,
  resolveColor,
  tokensFor,
  type Rgb,
  type Theme,
} from '@/test/cssColor.node';

const CSS = readFileSync(new URL('./roadmap.css', import.meta.url), 'utf8');

/** The sheet with its comments stripped, so prose cannot be mistaken for CSS. */
const bare = (): string => CSS.replace(/\/\*[\s\S]*?\*\//g, '');

const AA = 4.5;
/** What the gutter's own text is held to: a register of full-contrast ink. */
const FULL = 7;
/** WCAG 1.4.11 for a non-text graphic that has to be told from its neighbour. */
const NON_TEXT = 3;

/** The ink a tone declares, resolved against the ground behind it. */
function toneInk(tone: 'dark' | 'light', theme: Theme, ground: Rgb): Rgb {
  const selector = `.rm-name--${tone}`;
  const ink = declaration(CSS, selector, 'color');
  expect(ink, `${selector} sets no color`).not.toBeNull();
  return resolveColor(ink!, theme, ground);
}

const token = (theme: Theme, name: string): Rgb => resolveColor(`var(${name})`, theme, [0, 0, 0]);

/**
 * The grounds the name can sit on.
 *
 * BOTH TONES MEET BOTH GROUNDS: the tone selects a register, not a backdrop.
 * `--c-bg` is the field; the card ground is included because `.rm-grid` is a
 * bordered surface and a view that ever puts it inside a `.card` must not
 * discover this there.
 */
const GROUNDS: { name: string; token: string }[] = [
  { name: 'the field', token: '--c-bg' },
  { name: 'a card', token: '--c-surface' },
];

describe('the roadmap name gutter', () => {
  it.each(['light', 'dark'] as const)('is legible in the %s theme', (theme) => {
    const failures: string[] = [];

    for (const tone of ['dark', 'light'] as const) {
      for (const ground of GROUNDS) {
        const bg = token(theme, ground.token);
        const ratio = contrast(toneInk(tone, theme, bg), bg);
        if (ratio < FULL) failures.push(`${tone} name on ${ground.name}: ${ratio.toFixed(2)}:1`);
      }
    }
    // The readout under the name, which says in words what the pattern draws.
    const meta = declaration(CSS, '.rm-name__meta', 'color');
    expect(meta, '.rm-name__meta sets no color').not.toBeNull();
    for (const ground of GROUNDS) {
      const bg = token(theme, ground.token);
      const ratio = contrast(resolveColor(meta!, theme, bg), bg);
      if (ratio < FULL) failures.push(`the readout on ${ground.name}: ${ratio.toFixed(2)}:1`);
    }

    expect(failures, `gutter text below ${FULL}:1 in the ${theme} theme`).toEqual([]);
  });

  it('takes both tones from tokens, so neither is frozen to one theme', () => {
    // The regression guard. A literal here reads correctly in whichever theme
    // it was written for and wrongly in the other, which is exactly how the
    // two rgba() halos and the `#fff` survived for as long as they did.
    for (const tone of ['dark', 'light'] as const) {
      const selector = `.rm-name--${tone}`;
      const value = declaration(CSS, selector, 'color')!;
      expect(value, `${selector} { color } is a literal, not a token`).toMatch(/var\(--/);
    }
  });

  it('has not kept a halo that nothing needs', () => {
    // The today rule no longer passes behind a name, so a 4-direction
    // text-shadow is dead weight that paints a 1px outline on every glyph and
    // a custom property nothing resolves. If a rule ever DOES cross the gutter
    // again, bring the moat back WITH its assertion — not one without the other.
    expect(bare()).not.toMatch(/--rm-halo/);
    expect(bare()).not.toMatch(/text-shadow/);
  });

  it('flips both tones with the theme rather than staying put', () => {
    // Weaker than a ratio but states the intent: an ink that does not invert
    // is an ink that was chosen for one page colour.
    const inkOf = (tone: 'dark' | 'light', theme: Theme) =>
      toneInk(tone, theme, token(theme, '--c-bg')).join(',');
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

  it('sets nothing a person reads below 12px or in decorative ink', () => {
    // THE CONVENTION, ENFORCED BY READING THE SHEET. The page used to be mostly
    // 11px in `--c-text-faint`, and the failure mode is not one colour but the
    // NEXT rule that reaches for `--fs-xs` out of habit. `--fs-xs` is 11px and
    // pinned by saveStatusContrast.test.ts, so it cannot be raised — this sheet
    // simply must not use it. A literal px under 12 is the same bug spelled
    // differently, and faint ink on a rule that sets `color` is the other half.
    const failures: string[] = [];
    for (const [, selectors, body] of bare().matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const where = selectors.trim().replace(/\s+/g, ' ');
      if (/font-size:\s*var\(--fs-xs\)/.test(body)) failures.push(`${where}: --fs-xs`);
      for (const [, px] of body.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) {
        if (Number(px) < 12) failures.push(`${where}: ${px}px`);
      }
      if (/(^|[;\s])color:\s*var\(--c-text-faint\)/.test(body)) {
        failures.push(`${where}: --c-text-faint`);
      }
    }
    expect(failures, 'text below the floor, or in decorative ink').toEqual([]);
  });

  it('sizes a name at 14px and its readout at 12px', () => {
    // The two sizes the brief names — names 13–14px, nothing below 12 — read
    // out of the token scale rather than restated here.
    const px = (name: string) => {
      const v = tokensFor('light').get(name) ?? '';
      const rem = /([\d.]+)rem/.exec(v);
      return rem ? Number(rem[1]) * 16 : Number(/(\d+)px/.exec(v)?.[1]);
    };
    expect(declaration(CSS, '.rm-name__text', 'font-size')).toBe('var(--fs-md)');
    expect(px('--fs-md')).toBeGreaterThanOrEqual(13);
    expect(declaration(CSS, '.rm-name__meta', 'font-size')).toBe('var(--fs-sm)');
    expect(px('--fs-sm')).toBeGreaterThanOrEqual(12);
  });

  it.each(['light', 'dark'] as const)(
    'keeps a month hairline fainter than a quarter keyline, in the %s theme',
    (theme) => {
      // THE HIERARCHY THAT KEEPS FIFTEEN RULES A RULER AND NOT A HATCH: a
      // quarter starts here, over a month starts here. If the month rule ever
      // matched or beat the quarter keyline the field would read as a grid, and
      // if it vanished the 23-row field would have nothing to carry a bar's end
      // down to its label. The quarter keyline is `--c-border`, so both are
      // measured against the field they are drawn on.
      const field = token(theme, '--c-bg');
      const month = declaration(CSS, '.rm-grid', '--rm-month-rule');
      expect(month, '.rm-grid sets no --rm-month-rule').not.toBeNull();
      const monthRatio = contrast(resolveColor(month!, theme, field), field);
      const quarterRatio = contrast(token(theme, '--c-border'), field);
      expect(monthRatio, 'the month rule is invisible').toBeGreaterThan(1);
      expect(monthRatio).toBeLessThan(quarterRatio);
    },
  );

  it('still tells the cut from the field, which is the one tonal event', () => {
    for (const theme of ['light', 'dark'] as const) {
      const field = token(theme, '--c-bg');
      expect(contrast(token(theme, '--fill-deficit'), field)).toBeGreaterThanOrEqual(NON_TEXT);
    }
  });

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
