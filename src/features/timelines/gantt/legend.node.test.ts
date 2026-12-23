// The legend may not draw a swatch with a class the Gantt does not style
// (design.md rule 10): every class each LEGEND_ITEMS row names must open, or
// take part in, a selector in gantt.css. Read as text, no CSS parser: a class
// token is `.name` followed by a non-name character.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_HUE_CLASSES, ALL_HUE_KEYS, LEGEND_ITEMS, colourItems } from './legend';

const CSS = readFileSync(join(process.cwd(), 'src/features/timelines/gantt/gantt.css'), 'utf8')
  // Comments mention class names in prose; only rules count.
  .replace(/\/\*[\s\S]*?\*\//g, '');

/** Every selector list in the sheet (the text before each `{`). */
const SELECTORS = [...CSS.matchAll(/([^{}]+)\{/g)].map((m) => m[1]);

function styled(cls: string): boolean {
  const token = new RegExp(`\\.${cls.replace(/[-_]/g, (c) => `\\${c}`)}(?![\\w-])`);
  return SELECTORS.some((s) => token.test(s));
}

describe('legend swatches wear real Gantt classes', () => {
  it('has the eleven rows of design.md §11.11, each with a label', () => {
    expect(LEGEND_ITEMS).toHaveLength(11);
    for (const item of LEGEND_ITEMS) expect(item.label.length).toBeGreaterThan(0);
  });

  it.each(LEGEND_ITEMS.map((i) => [i.swatch, i.classes] as const))(
    '%s: every class is styled',
    (_swatch, classes) => {
      const missing = classes.filter((c) => !styled(c));
      expect(missing).toEqual([]);
    },
  );

  it.each(ALL_HUE_KEYS.map((k, i) => [k, ALL_HUE_CLASSES[i]] as const))(
    'colour row %s: every class is styled (RQ-0006)',
    (_key, classes) => {
      const missing = classes.filter((c) => !styled(c));
      expect(missing).toEqual([]);
    },
  );

  it('every colour row any mode draws is one of the checked keys', () => {
    const groups = [1, 2, 3, 4, 5, 6, 7, 8, 0].map((n) => ({
      name: `G${n}`,
      color: n ? `tl-group-${n}` : null,
    }));
    for (const mode of ['status', 'group', 'none'] as const) {
      for (const item of colourItems(mode, groups)) expect(ALL_HUE_KEYS).toContain(item.hue);
    }
  });

  it('styles every status hue on the Gantt row too', () => {
    for (const k of ALL_HUE_KEYS.filter((h) => h.startsWith('status-'))) {
      expect(SELECTORS.some((s) => s.includes(`.tl-gantt__row[data-hue='${k}']`))).toBe(true);
    }
  });

  it('can fail: an unstyled class is reported', () => {
    expect(styled('tl-bar')).toBe(true);
    expect(styled('tl-bar--nope')).toBe(false);
  });

  it('scopes every rule under .tl-root', () => {
    const bare = SELECTORS.flatMap((s) => s.split(','))
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !s.startsWith('@') && !/^(from|to|\d+%)$/.test(s))
      .filter((s) => !s.startsWith('.tl-root'));
    expect(bare).toEqual([]);
  });
});
