// Arrow routing per link type (design.md §4.5), the mark geometry the anchors
// come from, and the collapse / filter resolution contract of layoutArrows.

import { describe, expect, it } from 'vitest';
import { toDay } from '@/features/timelines/engine';
import { HEAD_LEN, layoutArrows, route, toPath, toPolygon } from './arrows';
import type { Anchor } from './arrows';
import { baselineGeometry, markGeometry } from './geometry';

// Predecessor row 0 (top 0–32), successor row 1 (32–64); centres at 16 and 48.
const pred: Anchor = { left: 100, right: 200, y: 16, rowTop: 0, rowBottom: 32 };
const succAfter: Anchor = { left: 260, right: 320, y: 48, rowTop: 32, rowBottom: 64 };
const succBefore: Anchor = { left: 150, right: 180, y: 48, rowTop: 32, rowBottom: 64 };

describe('route', () => {
  it('FS forward: right 8, down at x1 + 8, right into the left edge', () => {
    const r = route('FS', pred, succAfter);
    expect(r.points).toEqual([
      { x: 100 + 100, y: 16 },
      { x: 208, y: 16 },
      { x: 208, y: 48 },
      { x: 260 - HEAD_LEN, y: 48 },
    ]);
    expect(r.dir).toBe(1);
    expect(r.head).toEqual([
      { x: 260, y: 48 },
      { x: 254, y: 45 },
      { x: 254, y: 51 },
    ]);
  });

  it('FS backwards: down to the row boundary, left to x2 − 8, then in', () => {
    const r = route('FS', pred, succBefore);
    expect(r.points).toEqual([
      { x: 200, y: 16 },
      { x: 208, y: 16 },
      { x: 208, y: 32 },
      { x: 142, y: 32 },
      { x: 142, y: 48 },
      { x: 144, y: 48 },
    ]);
  });

  it('FS upwards crosses at the source row top', () => {
    const above: Anchor = { left: 50, right: 80, y: 16, rowTop: 0, rowBottom: 32 };
    const src: Anchor = { left: 100, right: 200, y: 48, rowTop: 32, rowBottom: 64 };
    const r = route('FS', src, above);
    expect(r.points[2]).toEqual({ x: 208, y: 32 });
  });

  it('FS exactly at the stub limit stays on the short route', () => {
    const tight: Anchor = { ...succAfter, left: 216 };
    expect(route('FS', pred, tight).points).toHaveLength(4);
    const tooTight: Anchor = { ...succAfter, left: 215 };
    expect(route('FS', pred, tooTight).points).toHaveLength(6);
  });

  it('SS: left to min(x1, x2) − 8, to y2, right in', () => {
    const r = route('SS', pred, succBefore);
    expect(r.points).toEqual([
      { x: 100, y: 16 },
      { x: 92, y: 16 },
      { x: 92, y: 48 },
      { x: 144, y: 48 },
    ]);
    expect(r.dir).toBe(1);
  });

  it('FF: right to max(x1, x2) + 8, to y2, left into the right edge', () => {
    const r = route('FF', pred, succAfter);
    expect(r.points).toEqual([
      { x: 200, y: 16 },
      { x: 328, y: 16 },
      { x: 328, y: 48 },
      { x: 326, y: 48 },
    ]);
    expect(r.dir).toBe(-1);
    expect(r.head[0]).toEqual({ x: 320, y: 48 });
    expect(r.head[1].x).toBe(326);
  });

  it('SF: left 8, to the boundary, right to x2 + 8, to y2, left in', () => {
    const r = route('SF', pred, succBefore);
    expect(r.points).toEqual([
      { x: 100, y: 16 },
      { x: 92, y: 16 },
      { x: 92, y: 32 },
      { x: 188, y: 32 },
      { x: 188, y: 48 },
      { x: 186, y: 48 },
    ]);
    expect(r.dir).toBe(-1);
  });

  it('writes square-cornered paths and the head polygon', () => {
    const r = route('FS', pred, succAfter);
    expect(toPath(r.points)).toBe('M200 16H208V48H254');
    expect(toPolygon(r.head)).toBe('260,48 254,45 254,51');
    expect(toPath([])).toBe('');
    expect(
      toPath([
        { x: 0, y: 0 },
        { x: 3, y: 4 },
      ]),
    ).toBe('M0 0L3 4');
  });
});

describe('layoutArrows', () => {
  const anchors = new Map<string, Anchor>([
    ['a', pred],
    ['b', succAfter],
    ['g', { left: 90, right: 330, y: 17, rowTop: 0, rowBottom: 36 }],
  ]);
  // c is collapsed under g; f is filtered out.
  const parent = new Map([['c', 'g']]);
  const anchorOf = (id: string) => {
    const at = anchors.has(id) ? id : parent.get(id);
    return at && anchors.has(at) ? { rowId: at, anchor: anchors.get(at) as Anchor } : null;
  };
  const link = (id: string, predId: string, succId: string) => ({
    id,
    predId,
    succId,
    type: 'FS' as const,
    violated: id === 'x2',
  });

  it('draws visible pairs, attaches a collapsed end to its ancestor, drops filtered ends', () => {
    const out = layoutArrows(
      [link('x1', 'a', 'b'), link('x2', 'c', 'b'), link('x3', 'a', 'f'), link('x4', 'c', 'g')],
      anchorOf,
    );
    expect(out.map((o) => o.id)).toEqual(['x1', 'x2']);
    expect(out[1]).toMatchObject({ from: 'g', to: 'b', violated: true });
    expect(out[0].d.startsWith('M200 16')).toBe(true);
  });
});

describe('layoutArrows strictness', () => {
  const anchors = new Map<string, Anchor>([
    ['a', pred],
    ['b', succAfter],
  ]);
  const anchorOf = (id: string) => ({ rowId: id, anchor: anchors.get(id) as Anchor });

  it('carries the pane effective strictness through to the geometry', () => {
    const base = { predId: 'a', succId: 'b', type: 'FS' as const, violated: false };
    const out = layoutArrows(
      [
        { ...base, id: 'strict', strict: true },
        { ...base, id: 'flexible', strict: false },
        { ...base, id: 'unset' },
        { ...base, id: 'both', strict: true, violated: true },
      ],
      anchorOf,
    );
    expect(out.map((o) => [o.id, o.strict ?? false, o.violated])).toEqual([
      ['strict', true, false],
      ['flexible', false, false],
      ['unset', false, false],
      ['both', true, true],
    ]);
  });
});

describe('mark geometry', () => {
  const axis = { start: toDay('2026-03-02'), ppd: 10 };

  it('centres a 20px bar in a 32px row, 2px higher with a baseline', () => {
    const g = markGeometry(
      { start: '2026-03-02', end: '2026-03-06', leaf: true, level: 2, milestone: false },
      axis,
      32,
      false,
    );
    expect(g).toMatchObject({
      kind: 'bar',
      x: 0,
      w: 50,
      top: 6,
      h: 20,
      cy: 16,
      left: 0,
      right: 50,
    });
    const b = markGeometry(
      { start: '2026-03-02', end: '2026-03-06', leaf: true, level: 2, milestone: false },
      axis,
      32,
      true,
    );
    expect(b?.top).toBe(4);
    const ghost = baselineGeometry({ start: '2026-03-03', end: '2026-03-09' }, b as never, axis);
    expect(ghost).toEqual({ x: 10, w: 70, top: 26, tickX: 80 });
  });

  it('draws a milestone diamond on its end day with vertex anchors', () => {
    const g = markGeometry(
      { start: '2026-03-02', end: '2026-03-04', leaf: true, level: 2, milestone: true },
      axis,
      32,
      false,
    );
    expect(g).toMatchObject({
      kind: 'milestone',
      x: 18,
      w: 14,
      top: 9,
      left: 18,
      right: 32,
      cy: 16,
    });
  });

  it('draws container brackets for groups and items', () => {
    const grp = markGeometry(
      { start: '2026-03-02', end: '2026-03-13', leaf: false, level: 1, milestone: false },
      axis,
      36,
      false,
    );
    expect(grp).toMatchObject({ kind: 'group', top: 14, h: 6, cy: 17, w: 120 });
    const item = markGeometry(
      { start: '2026-03-02', end: '2026-03-13', leaf: false, level: 2, milestone: false },
      axis,
      32,
      false,
    );
    expect(item).toMatchObject({ kind: 'item', top: 12, h: 4, cy: 14 });
    expect(
      baselineGeometry({ start: '2026-03-02', end: '2026-03-03' }, grp as never, axis)?.top,
    ).toBe(30);
  });

  it('draws one-date rows one day wide and nothing for undated rows', () => {
    const one = markGeometry(
      { start: null, end: '2026-03-04', leaf: true, level: 2, milestone: false },
      axis,
      32,
      false,
    );
    expect(one).toMatchObject({ x: 20, w: 10 });
    expect(
      markGeometry(
        { start: null, end: null, leaf: true, level: 2, milestone: false },
        axis,
        32,
        false,
      ),
    ).toBeNull();
  });
});
