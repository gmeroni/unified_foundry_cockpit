// The roadmap bar's label has to be readable, in both themes, on every fill.
//
// WHAT THIS CAUGHT, and it is the reason the file exists. Both halos were frozen
// light-palette literals — `rgba(15,16,22,.65)` and `rgba(253,253,254,.9)` —
// plus a `#fff` that tokens.css forbids in as many words. `labelTone` picks the
// `--light` halo for descoped, archived and unpriced bars because those fills
// are PALE; in the dark theme they are not (--c-neutral-weak is #262838,
// --c-surface-2 is #20212c), so the label drew --c-text — near-white — inside a
// near-white halo. The halo ate the text, and nothing in the suite could see it.
//
// THE BACKDROP IS THE FILL, NOT THE PAGE, and getting that wrong is how a
// contrast check passes while the screen still fails. A bar is several fills at
// once, and the label sits on top of them: `labelTone` chooses its ink from the
// segment the label STARTS on, and the halo carries it across any boundary it
// runs past. So each tone is measured against the fills it is actually chosen
// for, and the halo is measured as what it is — a translucent colour composited
// over that same fill.
//
// 4.5:1 AND NOT 3:1. `.rm-bar__label` is --fs-xs at weight 600, which is 11px
// bold; the large-text exemption starts at 18.66px bold. Same reasoning as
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

const AA = 4.5;

/** The ink and halo a tone declares, resolved against the fill behind them. */
function labelColors(tone: 'dark' | 'light', theme: Theme, fill: Rgb) {
  const selector = `.rm-bar__label--${tone}`;
  const ink = declaration(CSS, selector, 'color');
  const halo = declaration(CSS, selector, '--rm-halo');
  expect(ink, `${selector} sets no color`).not.toBeNull();
  expect(halo, `${selector} sets no --rm-halo`).not.toBeNull();
  return {
    ink: resolveColor(ink!, theme, fill),
    halo: resolveColor(halo!, theme, fill),
  };
}

const token = (theme: Theme, name: string): Rgb => resolveColor(`var(${name})`, theme, [0, 0, 0]);

/**
 * The fills each tone is chosen for.
 *
 * `labelTone` returns `dark` (a dark halo, light ink) on a live bar whose first
 * segment is saturated, and `light` on the pale ones — descoped, archived, and
 * the unpriced hatch.
 */
const FILLS: Record<'dark' | 'light', { name: string; token: string }[]> = {
  dark: [
    { name: 'a contracted segment', token: '--c-accent' },
    { name: 'a pipeline segment', token: '--c-pipeline' },
  ],
  light: [
    { name: 'the unpriced hatch', token: '--c-surface-2' },
    { name: 'a descoped or archived bar', token: '--c-neutral-weak' },
  ],
};

describe('the roadmap bar label', () => {
  it.each(['light', 'dark'] as const)('is legible in the %s theme', (theme) => {
    const failures: string[] = [];

    for (const tone of ['dark', 'light'] as const) {
      for (const fill of FILLS[tone]) {
        const bg = token(theme, fill.token);
        const { ink, halo } = labelColors(tone, theme, bg);

        // The ink against the fill it sits on.
        const direct = contrast(ink, bg);
        if (direct < AA) {
          failures.push(`${tone} ink on ${fill.name}: ${direct.toFixed(2)}:1`);
        }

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

  it('takes both tones from tokens, so neither is frozen to one theme', () => {
    // The regression guard. A literal here reads correctly in whichever theme it
    // was written for and wrongly in the other, which is exactly how the two
    // rgba() halos and the `#fff` survived for as long as they did.
    for (const tone of ['dark', 'light'] as const) {
      const selector = `.rm-bar__label--${tone}`;
      for (const prop of ['color', '--rm-halo']) {
        const value = declaration(CSS, selector, prop)!;
        expect(value, `${selector} { ${prop} } is a literal, not a token`).toMatch(/var\(--/);
      }
    }
  });

  it('flips both tones with the theme rather than staying put', () => {
    // Weaker than a ratio but states the intent: the ink chosen for a saturated
    // fill must not be the same colour in both themes, because the dark theme's
    // accent is lighter than the light theme's.
    const onAccent = (theme: Theme) =>
      labelColors('dark', theme, token(theme, '--c-accent')).ink.join(',');
    expect(onAccent('light')).not.toBe(onAccent('dark'));

    const onPale = (theme: Theme) =>
      labelColors('light', theme, token(theme, '--c-surface-2')).ink.join(',');
    expect(onPale('light')).not.toBe(onPale('dark'));
  });

  it('has a light and a dark token block to compare at all', () => {
    // Guards the test: a renamed selector would make every assertion vacuous.
    expect(tokensFor('light').size).toBeGreaterThan(20);
    expect(tokensFor('dark').size).toBeGreaterThan(20);
  });
});
