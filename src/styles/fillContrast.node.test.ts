// The FILL tier: bars, spark lines and status rules owe 3:1 (WCAG 1.4.11), not
// the 4.5:1 a text ink owes. DESIGN.md, "Text and fill are different thresholds".
//
// WHAT THIS HOLDS. Each --fill-* token against the surfaces it is drawn on, in
// both themes; the on-brand twin against the inverse surface; and that no fill
// token is DEAD — a token nobody wears is a value nobody keeps honest, which is
// the reason the tier was not added until it could be wired in the same change.
//
// THE FLOOR INCLUDES --c-border BECAUSE THE METER TRACK IS ONE. A tuned-for-white
// surplus green measured 2.83 against it and was darkened.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, resolveColor, type Rgb, type Theme } from '@/test/cssColor.node';

const NON_TEXT = 3;
const THEMES: Theme[] = ['light', 'dark'];
const token = (theme: Theme, name: string): Rgb => resolveColor(`var(${name})`, theme, [0, 0, 0]);

const FILLS = ['--fill-deficit', '--fill-surplus', '--fill-warn'];

describe('--fill-* tier', () => {
  for (const theme of THEMES) {
    for (const name of FILLS) {
      for (const ground of ['--c-surface', '--c-bg', '--c-border']) {
        it(`${name} is ≥3:1 on ${ground} (${theme})`, () => {
          expect(contrast(token(theme, name), token(theme, ground))).toBeGreaterThanOrEqual(
            NON_TEXT,
          );
        });
      }
    }
    it(`--fill-surplus-on-brand is ≥3:1 on the inverse surface (${theme})`, () => {
      expect(
        contrast(token(theme, '--fill-surplus-on-brand'), token(theme, '--c-brand-dark')),
      ).toBeGreaterThanOrEqual(NON_TEXT);
    });
  }

  it('leaves no fill token dead', () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) walk(path);
        else if (path.endsWith('.css') && !path.endsWith('tokens.css')) files.push(path);
      }
    };
    walk(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
    const all = files.map((f) => readFileSync(f, 'utf8')).join('\n');
    for (const name of [...FILLS, '--fill-surplus-on-brand']) {
      expect(all, `${name} is declared and worn by nothing`).toContain(`var(${name})`);
    }
  });
});
