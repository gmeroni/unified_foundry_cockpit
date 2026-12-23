// The clipboard payload: round trip, strict parsing, and the memory fallback.

import { describe, expect, it } from 'vitest';
import { createClipboard, parsePayload, serializePayload } from './clipboard';
import type { ClipboardLike, ClipRow } from './clipboard';
import { buildPaste, collectClip } from './ops';
import type { Built } from './ops';
import { ctxFor, dep, leaf, row } from './testkit';

const clipRow = (over: Partial<ClipRow> = {}): ClipRow => ({
  key: 'r1',
  parentKey: null,
  level: 1,
  name: 'Harbour Intake',
  color: null,
  ownerId: 'p1',
  coOwnerId: null,
  status: 'in-progress',
  statusOverride: null,
  start: '2026-03-02',
  end: '2026-03-04',
  pct: 50,
  effortTenths: null,
  milestone: false,
  tags: ['quay'],
  adoId: 12,
  ...over,
});

function memoryClipboard(): ClipboardLike & { text: string } {
  const c = {
    text: '',
    writeText: async (t: string) => {
      c.text = t;
    },
    readText: async () => c.text,
  };
  return c;
}

describe('payload', () => {
  it('round-trips rows and links', () => {
    const rows = [clipRow(), clipRow({ key: 'r2', parentKey: 'r1', level: 2, name: 'Pier' })];
    const deps = [
      {
        predId: 'r1',
        succId: 'r2',
        type: 'SS' as const,
        lagDays: -1,
        strictness: 'strict' as const,
      },
    ];
    const parsed = parsePayload(serializePayload(rows, deps));
    expect(parsed).toEqual({ kind: 'timelines-rows', v: 1, rows, deps });
  });

  it('writes the versioned envelope', () => {
    const o = JSON.parse(serializePayload([clipRow()], [])) as Record<string, unknown>;
    expect(o).toMatchObject({ kind: 'timelines-rows', v: 1 });
  });

  it.each([
    ['plain text', 'hello there'],
    ['other json', '{"a":1}'],
    [
      'a future version',
      JSON.stringify({ kind: 'timelines-rows', v: 2, rows: [clipRow()], deps: [] }),
    ],
    ['no rows', JSON.stringify({ kind: 'timelines-rows', v: 1, rows: [], deps: [] })],
    [
      'a bad level',
      JSON.stringify({
        kind: 'timelines-rows',
        v: 1,
        rows: [clipRow({ level: 7 as never })],
        deps: [],
      }),
    ],
    [
      'a bad status',
      JSON.stringify({
        kind: 'timelines-rows',
        v: 1,
        rows: [clipRow({ status: 'x' as never })],
        deps: [],
      }),
    ],
    [
      'a child before its parent',
      JSON.stringify({
        kind: 'timelines-rows',
        v: 1,
        rows: [clipRow({ key: 'c', parentKey: 'p' }), clipRow({ key: 'p' })],
        deps: [],
      }),
    ],
    [
      'a duplicate key',
      JSON.stringify({ kind: 'timelines-rows', v: 1, rows: [clipRow(), clipRow()], deps: [] }),
    ],
    [
      'a bad link type',
      JSON.stringify({
        kind: 'timelines-rows',
        v: 1,
        rows: [clipRow()],
        deps: [{ predId: 'a', succId: 'b', type: 'XX', lagDays: 0 }],
      }),
    ],
  ])('pastes nothing from %s', (_name, text) => {
    expect(parsePayload(text)).toBeNull();
  });
});

describe('clipboard', () => {
  it('writes through to the system clipboard and reads it back', async () => {
    const sys = memoryClipboard();
    const c = createClipboard(sys);
    await c.write([clipRow()], []);
    expect(JSON.parse(sys.text)).toMatchObject({ kind: 'timelines-rows' });
    expect((await c.read())?.rows).toHaveLength(1);
  });

  it('falls back to memory when the system clipboard refuses', async () => {
    const denied: ClipboardLike = {
      writeText: async () => {
        throw new Error('denied');
      },
      readText: async () => {
        throw new Error('denied');
      },
    };
    const c = createClipboard(denied);
    await c.write([clipRow()], []);
    expect((await c.read())?.rows[0].name).toBe('Harbour Intake');
  });

  it('works with no system clipboard at all', async () => {
    const c = createClipboard(null);
    expect(await c.read()).toBeNull();
    await c.write([clipRow()], []);
    expect(await c.read()).not.toBeNull();
  });

  it('foreign text on the system clipboard wins over memory: nothing pastes', async () => {
    const sys = memoryClipboard();
    const c = createClipboard(sys);
    await c.write([clipRow()], []);
    sys.text = 'something copied elsewhere';
    expect(await c.read()).toBeNull();
  });
});

describe('round trip through the builders', () => {
  it('copy then paste recreates the subtree with remapped links', async () => {
    const rows = [
      row({ id: 'g', level: 1, num: 1, position: 1000 }),
      leaf('c1', 'g', 0, 1, { num: 2, position: 1000 }),
      leaf('c2', 'g', 2, 3, { num: 3, position: 2000 }),
      row({ id: 'h', level: 1, num: 4, position: 2000 }),
    ];
    const c = ctxFor(rows, [dep('c1', 'c2'), dep('c2', 'h')]);
    const clip = collectClip(c, ['g']);
    expect(clip).not.toBeNull();
    const board = createClipboard(null);
    await board.write(clip!.rows, clip!.deps);
    const payload = await board.read();
    const built = buildPaste(c, payload!, 'h') as Built;
    expect(built.ok).toBe(true);
    const created = built.ops.filter((o) => o.kind === 'row.create');
    expect(created).toHaveLength(3);
    const newDeps = built.ops.filter((o) => o.kind === 'dep.create');
    expect(newDeps).toHaveLength(1); // c1->c2 internal; c2->h external is dropped
    const ids = new Set(created.map((o) => (o as { row: { id: string } }).row.id));
    const d = newDeps[0] as { dep: { predId: string; succId: string } };
    expect(ids.has(d.dep.predId) && ids.has(d.dep.succId)).toBe(true);
  });
});
