// The ?view= value comes from an address bar: removed and unknown views must
// land on the burn view, never crash.

import { describe, expect, it } from 'vitest';
import { PLANS_VIEWS, parsePlansView, plansHref } from './plansView';

describe('parsePlansView', () => {
  it('offers Burn and Mapping only', () => {
    expect(PLANS_VIEWS.map((v) => v.value)).toEqual(['burn', 'mapping']);
  });

  it('names mapping, and falls back to burn for everything else', () => {
    expect(parsePlansView('mapping')).toBe('mapping');
    expect(parsePlansView('burn')).toBe('burn');
    for (const raw of ['timeline', 'links', 'nope', '', null, undefined]) {
      expect(parsePlansView(raw)).toBe('burn');
    }
  });

  it('writes the burn view as the bare path', () => {
    expect(plansHref('burn')).toBe('/plans');
    expect(plansHref('mapping')).toBe('/plans?view=mapping');
  });
});
