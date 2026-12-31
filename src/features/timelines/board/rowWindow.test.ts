import { describe, expect, it } from 'vitest';
import type { Entry } from './rowModel';
import { covers, renderPlan, union, windowFor, WINDOW_MIN, type PlanItem } from './rowWindow';

/** `n` add-group-shaped entries of 32 px, every tenth a 36 px group: only key/top/height matter here. */
function entries(n: number): Entry[] {
  const out: Entry[] = [];
  let top = 0;
  for (let i = 0; i < n; i += 1) {
    const height = i % 10 === 0 ? 36 : 32;
    out.push({ kind: 'add-group', key: `e${i}`, top, height });
    top += height;
  }
  return out;
}

/** Lay a plan out in normal flow and return each rendered entry's y. */
function layout(es: Entry[], plan: PlanItem[]): Map<number, number> {
  const at = new Map<number, number>();
  let y = 0;
  for (const item of plan) {
    if (item.kind === 'gap') y += item.height;
    else {
      at.set(item.index, y);
      y += es[item.index]!.height;
    }
  }
  return at;
}

describe('windowFor', () => {
  it('leaves a small board unwindowed', () => {
    expect(windowFor(entries(WINDOW_MIN - 1), 0, 900)).toBeNull();
  });

  it('leaves an unmeasured viewport unwindowed', () => {
    expect(windowFor(entries(600), 0, 0)).toBeNull();
  });

  it('covers the viewport plus the overscan', () => {
    const es = entries(600);
    const win = windowFor(es, 6000, 6900, 800)!;
    expect(es[win.start]!.top).toBeLessThanOrEqual(5200);
    expect(es[win.start]!.top + es[win.start]!.height).toBeGreaterThan(5200);
    expect(es[win.end]!.top + es[win.end]!.height).toBeGreaterThan(7700);
    expect(es[win.end]!.top).toBeLessThanOrEqual(7700);
  });

  it('clamps at both ends', () => {
    const es = entries(600);
    expect(windowFor(es, 0, 900)!.start).toBe(0);
    const total = es.at(-1)!.top + es.at(-1)!.height;
    expect(windowFor(es, total - 900, total)!.end).toBe(599);
  });
});

describe('covers', () => {
  const es = entries(600);
  const win = windowFor(es, 6000, 6900, 800)!;

  it('holds while the viewport stays inside the margin', () => {
    expect(covers(es, win, 6100, 7000, 240)).toBe(true);
  });

  it('lets go near the edge', () => {
    expect(covers(es, win, 6700, 7600, 240)).toBe(false);
    expect(covers(es, win, 5300, 6200, 240)).toBe(false);
  });

  it('treats the first and last entries as open-ended', () => {
    const top = windowFor(es, 0, 900, 800)!;
    expect(covers(es, top, 0, 900, 240)).toBe(true);
  });
});

describe('renderPlan', () => {
  it('renders every entry with no window', () => {
    const es = entries(5);
    expect(renderPlan(es, null)).toEqual(
      [0, 1, 2, 3, 4].map((index) => ({ kind: 'entry', index })),
    );
  });

  it('puts every rendered entry at its own top', () => {
    const es = entries(600);
    const plan = renderPlan(es, { start: 200, end: 240 }, [3, 590, 220, -1, 9999]);
    const at = layout(es, plan);
    expect([...at.keys()]).toEqual([3, ...Array.from({ length: 41 }, (_, i) => 200 + i), 590]);
    for (const [i, y] of at) expect(y).toBe(es[i]!.top);
  });

  it('emits no gap between adjacent entries and none at the end', () => {
    const es = entries(600);
    const plan = renderPlan(es, { start: 0, end: 30 });
    expect(plan.filter((p) => p.kind === 'gap')).toEqual([]);
    expect(plan).toHaveLength(31);
  });

  it('keys gaps by the entry after them', () => {
    const es = entries(600);
    const plan = renderPlan(es, { start: 100, end: 110 });
    expect(plan[0]).toEqual({ kind: 'gap', key: 'gap:e100', height: es[100]!.top });
  });
});

describe('union', () => {
  it('spans both', () => {
    expect(union({ start: 10, end: 20 }, { start: 15, end: 40 })).toEqual({ start: 10, end: 40 });
  });
});
