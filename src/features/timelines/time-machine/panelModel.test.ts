import { describe, expect, it } from 'vitest';
import { canExpand, isPanelOpen, panelQuery } from './panelModel';

describe('canExpand', () => {
  it('needs 960 px left for the board beside a 720 px panel and the gap', () => {
    expect(canExpand(1856)).toBe(true);
    expect(canExpand(1692)).toBe(true);
    expect(canExpand(1691)).toBe(false);
    expect(canExpand(1376)).toBe(false);
  });

  // The board now fills the nav's frame and no more (no bleed past it), so its body is
  // the frame width: 1396 at 1920 (no expand), 2433 at 2560 and 2552 at 3440 (expand).
  it('follows the nav frame: 1920 cannot expand, 2560 and 3440 can', () => {
    expect(canExpand(1396)).toBe(false);
    expect(canExpand(2433)).toBe(true);
    expect(canExpand(2552)).toBe(true);
  });
});

describe('panelQuery', () => {
  it('adds and removes the panel and keeps the rest', () => {
    const base = new URLSearchParams('view=gantt&from=portfolio');
    expect(panelQuery(base, true)).toBe('view=gantt&from=portfolio&panel=time-machine');
    const open = new URLSearchParams('view=gantt&panel=time-machine&from=portfolio');
    expect(panelQuery(open, false)).toBe('view=gantt&from=portfolio');
    expect(panelQuery(new URLSearchParams('panel=time-machine'), false)).toBe('');
  });
  it('does not change its input', () => {
    const base = new URLSearchParams('view=gantt');
    panelQuery(base, true);
    expect(base.toString()).toBe('view=gantt');
  });
});

describe('isPanelOpen', () => {
  it('reads panel=time-machine only', () => {
    expect(isPanelOpen(new URLSearchParams('panel=time-machine'))).toBe(true);
    expect(isPanelOpen(new URLSearchParams('panel=other'))).toBe(false);
    expect(isPanelOpen(new URLSearchParams(''))).toBe(false);
  });
});
