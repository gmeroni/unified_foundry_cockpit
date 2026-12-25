// The history graph model: lanes, dropped branches, restore events, baseline tags. Invented data.

import { describe, expect, it } from 'vitest';
import type { TlBaselineMeta, TlBoardVersionMeta } from '@/domain/timelines';
import { buildHistory, itemCentres, type HistoryItem } from './historyGraph';

const at = (minutes: number): string =>
  new Date(Date.parse('2026-12-14T09:00:00.000Z') + minutes * 60_000).toISOString();

/** `n` is the minute the version was taken; `rev` follows it so order is unambiguous. */
const ver = (
  id: string,
  n: number,
  over: Partial<TlBoardVersionMeta> = {},
): TlBoardVersionMeta => ({
  id,
  boardId: 'b1',
  rev: n,
  takenAt: at(n),
  actor: 'u1',
  actorName: 'Person A',
  reason: 'session',
  rowCount: 10,
  restoredToId: null,
  restoredToAt: null,
  ...over,
});

const restoreOf = (
  id: string,
  n: number,
  target: TlBoardVersionMeta | null,
  over: Partial<TlBoardVersionMeta> = {},
): TlBoardVersionMeta =>
  ver(id, n, {
    reason: 'restore',
    restoredToId: target?.id ?? null,
    restoredToAt: target?.takenAt ?? null,
    ...over,
  });

const newestFirst = (...vs: TlBoardVersionMeta[]) => [...vs].sort((a, b) => b.rev - a.rev);
const build = (
  vs: TlBoardVersionMeta[],
  baselines: TlBaselineMeta[] = [],
  rows: number | null = 12,
) => buildHistory(newestFirst(...vs), baselines, rows, 'UTC');

const versionItem = (g: ReturnType<typeof build>, id: string) =>
  g.items.find(
    (i): i is Extract<HistoryItem, { kind: 'version' }> => i.kind === 'version' && i.key === id,
  )!;
const edge = (g: ReturnType<typeof build>, from: string) => g.edges.find((e) => e.from === from)!;

describe('buildHistory', () => {
  it('draws a linear history as one lane', () => {
    const [v1, v2, v3] = [ver('v1', 10), ver('v2', 20), ver('v3', 30)];
    const g = build([v1!, v2!, v3!]);
    const versions = g.items.filter((i) => i.kind === 'version');
    expect(versions.map((i) => i.key)).toEqual(['v3', 'v2', 'v1']);
    expect(versions.every((i) => i.lane === 0 && !i.dropped)).toBe(true);
    expect(g.edges.map((e) => [e.from, e.to])).toEqual([
      ['now', 'v3'],
      ['v3', 'v2'],
      ['v2', 'v1'],
      ['v1', 'below'],
    ]);
    expect(g.laneCount).toBe(1);
    expect(g.items[0]).toEqual({ kind: 'now', key: 'now', rowCount: 12 });
  });

  it('puts a day heading above the first version of each day', () => {
    const g = build([ver('v1', 10), ver('v2', 24 * 60 + 10)]);
    expect(g.items.map((i) => i.kind)).toEqual(['now', 'day', 'version', 'day', 'version']);
  });

  // v2..v9, v8 a restore to v5 by Person A.
  const mockup = () => {
    const v = (n: number, o: Partial<TlBoardVersionMeta> = {}) => ver(`v${n}`, n * 10, o);
    const v2 = v(2);
    const v3 = v(3);
    const v4 = v(4);
    const v5 = v(5);
    const v6 = v(6, { actorName: 'Person B' });
    const v7 = v(7, { actorName: 'Person B' });
    const v8 = restoreOf('v8', 80, v5, { actorName: 'Person A' });
    const v9 = v(9);
    return { all: [v2, v3, v4, v5, v6, v7, v8, v9], v5, v8 };
  };

  it('makes the sessions a restore threw away a branch', () => {
    const g = build(mockup().all);
    for (const id of ['v6', 'v7', 'v8']) {
      const it = versionItem(g, id);
      expect(it.dropped).toBe(true);
      expect(it.lane).toBe(1);
      expect(it.droppedBy).toBe('Person A');
    }
    expect(versionItem(g, 'v8').branchEnd).toBe(true);
    expect(versionItem(g, 'v7').branchEnd).toBe(false);
    for (const id of ['v9', 'v5', 'v4', 'v3', 'v2']) expect(versionItem(g, id).dropped).toBe(false);
    expect(edge(g, 'v9').to).toBe('v5');
    expect(edge(g, 'now').to).toBe('v9');
    const fork = edge(g, 'v6');
    expect(fork).toMatchObject({ to: 'v5', fromLane: 1, toLane: 0, dropped: true });
    const keys = g.items.map((i) => i.key);
    const ev = g.items[keys.indexOf('v8') - 1]!;
    expect(ev).toMatchObject({ kind: 'restore', actorName: 'Person A', target: 'listed' });
    expect(g.laneCount).toBe(2);
  });

  it('treats undo restore as the same rule', () => {
    const { all, v8 } = mockup();
    const v10 = restoreOf('v10', 100, v8, { actorName: 'Person C' });
    const g = build([...all, v10]);
    for (const id of ['v8', 'v7', 'v6', 'v5']) expect(versionItem(g, id).dropped).toBe(false);
    for (const id of ['v9', 'v10']) {
      expect(versionItem(g, id).dropped).toBe(true);
      expect(versionItem(g, id).lane).toBe(1);
    }
    expect(versionItem(g, 'v10').droppedBy).toBe('Person C');
    expect(edge(g, 'now').to).toBe('v8');
    expect(edge(g, 'v9')).toMatchObject({ to: 'v5', fromLane: 1, toLane: 0 });
  });

  it('forks below the window when the target expired', () => {
    const gone = ver('gone', -500);
    const r = restoreOf('r3', 30, gone);
    const g = build([ver('v1', 10), ver('v2', 20), r]);
    for (const id of ['v1', 'v2', 'r3']) expect(versionItem(g, id).dropped).toBe(true);
    expect(edge(g, 'v1')).toMatchObject({ to: 'below', fromLane: 1, toLane: 0, dropped: true });
    expect(edge(g, 'now').to).toBe('below');
    const ev = g.items.find((i) => i.kind === 'restore')!;
    expect(ev).toMatchObject({ target: 'expired', targetAt: gone.takenAt });
  });

  it('stays linear when the target is unknown', () => {
    const g = build([ver('v1', 10), restoreOf('r2', 20, null), ver('v3', 30)]);
    expect(g.items.filter((i) => i.kind === 'version').some((i) => i.dropped)).toBe(false);
    expect(g.items.find((i) => i.kind === 'restore')).toMatchObject({
      target: 'unknown',
      targetAt: null,
    });
    expect(edge(g, 'v3').to).toBe('r2');
  });

  it("places a restore followed by the same person's edits on the target", () => {
    const v1 = ver('v1', 10);
    const v2 = ver('v2', 20);
    const r3 = restoreOf('r3', 30, v1);
    const v4 = ver('v4', 40);
    const g = build([v1, v2, r3, v4]);
    expect(edge(g, 'v4').to).toBe('v1');
    expect(versionItem(g, 'v2').dropped).toBe(true);
  });

  it('tags a baseline on the session it was saved during', () => {
    const base = (id: string, n: number): TlBaselineMeta => ({
      id,
      boardId: 'b1',
      name: id,
      createdAt: at(n),
    });
    const vs = [ver('v1', 10), ver('v2', 20), ver('v3', 30), ver('v4', 40), ver('v5', 50)];
    const g = build(vs, [base('Kickoff', 45), base('Old', 1)]);
    expect(versionItem(g, 'v4').baselines.map((b) => b.name)).toEqual(['Kickoff']);
    for (const i of g.items)
      if (i.kind === 'version' && i.key !== 'v4') expect(i.baselines).toEqual([]);
  });

  it('caps lanes at three', () => {
    const a = ver('a', 10);
    const b = ver('b', 20);
    const r1 = restoreOf('r1', 30, a);
    const c = ver('c', 40);
    const r2 = restoreOf('r2', 50, a);
    const d = ver('d', 60);
    const r3 = restoreOf('r3', 70, a);
    const e = ver('e', 80);
    const r4 = restoreOf('r4', 90, a);
    const f = ver('f', 100);
    const g = build([a, b, r1, c, r2, d, r3, e, r4, f]);
    const lanes = g.items.filter((i) => i.kind === 'version').map((i) => i.lane);
    expect(Math.max(...lanes)).toBe(2);
    expect(g.laneCount).toBe(3);
  });
});

describe('itemCentres', () => {
  it('returns the y centre of each item', () => {
    const items: HistoryItem[] = [
      { kind: 'now', key: 'now', rowCount: null },
      { kind: 'day', key: 'd', heading: 'Monday' },
      {
        kind: 'version',
        key: 'v',
        version: ver('v', 1),
        lane: 0,
        dropped: false,
        droppedBy: null,
        branchEnd: false,
        baselines: [],
      },
    ];
    expect(itemCentres(items)).toEqual([20, 56, 92]);
  });
});
