// @vitest-environment jsdom
// A scenario document: the editors write the store, and the store's edits go to
// the scenario, never to the live plan.
//
// Every test runs against a fetch that records each request, and every test
// ends by asserting that /api/state saw nothing. src/state/scenarioMode.test.ts
// covers the live side of the same boundary (persistence refuses to save in a
// scenario document); this file covers the scenario side (what the document
// does save, and where).
//
// Fresh modules per test: the latch, the open scenario and the store are
// module state.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppState } from '@/domain/types';

vi.setConfig({ testTimeout: 30_000 });

async function load() {
  vi.resetModules();
  const [doc, mode, store, history, seed] = await Promise.all([
    import('./scenarioDocument'),
    import('@/state/scenarioMode'),
    import('@/state/store'),
    import('@/state/history'),
    import('@/state/seed'),
  ]);
  return { doc, mode, store, history, seed };
}

interface Call {
  url: string;
  method: string;
  ifMatch: string | null;
  body: unknown;
}

/** Answers the scenario routes the way server/scenarios.ts does. */
function scenarioServer(opts: { conflictOnce?: AppState } = {}) {
  const calls: Call[] = [];
  let rev = 1;
  let conflict = opts.conflictOnce;
  let stored: unknown = null;
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url: String(url), method, ifMatch: headers.get('If-Match'), body });
    if (method === 'PUT' && String(url).endsWith('/plan')) {
      if (conflict !== undefined) {
        stored = conflict;
        conflict = undefined;
        rev += 1;
        return new Response(JSON.stringify({ error: 'stale', rev }), { status: 409 });
      }
      stored = body;
      rev += 1;
      return new Response('{}', { status: 200, headers: { 'x-scenario-rev': String(rev) } });
    }
    if (method === 'GET') {
      return new Response(JSON.stringify({ scenario: wire(stored as AppState, rev) }), {
        status: 200,
        headers: { 'x-scenario-rev': String(rev) },
      });
    }
    return new Response('{}', { status: 404 });
  });
  return { fn, calls };
}

function wire(plan: AppState, rev: number) {
  return {
    id: 'sc-1',
    name: 'Two more engineers',
    description: '',
    createdBy: 'Ann',
    createdAt: '2026-12-31T00:00:00.000Z',
    updatedBy: 'Ann',
    updatedAt: '2026-12-31T00:00:00.000Z',
    archived: false,
    baseFingerprint: 'x',
    rev,
    appliedAt: null,
    appliedBy: null,
    appliedRevision: null,
    base: plan,
    plan,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const liveCalls = (calls: Call[]) => calls.filter((c) => c.url.includes('/api/state'));

describe('a scenario document', () => {
  it('loads the plan with no undo history, and saves an edit to the scenario only', async () => {
    const { doc, mode, store, history, seed } = await load();
    const server = scenarioServer();
    vi.stubGlobal('fetch', server.fn);
    vi.useFakeTimers();
    const plan = seed.seedState();

    expect(doc.openScenarioDocument({ ...wire(plan, 1) } as never, true)).toBe('opened');
    expect(mode.inScenarioDocument()).toBe(true);
    expect(store.useStore.getState().data.estimates).toEqual(plan.estimates);
    expect(history.getHistorySnapshot().size).toBe(0);

    const cell = plan.estimates[0]!;
    store.useStore.getState().setEstimate(cell.rowId, cell.monthKey, cell.fte + 1);
    expect(doc.scenarioDirty()).toBe(true);
    expect(history.getHistorySnapshot().size).toBe(1);

    await vi.advanceTimersByTimeAsync(doc.SCENARIO_DEBOUNCE_MS + 10);
    await doc.flushScenario();

    const puts = server.calls.filter((c) => c.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(puts[0]!.url).toBe('/api/scenarios/sc-1/plan');
    expect(puts[0]!.ifMatch).toBe('1');
    expect((puts[0]!.body as AppState).estimates[0]!.fte).toBe(cell.fte + 1);
    expect(doc.scenarioRevision()).toBe(2);
    expect(doc.scenarioDirty()).toBe(false);
    expect(liveCalls(server.calls)).toEqual([]);
    doc.closeScenarioDocumentForTests();
  });

  it('flushes a pending edit on demand, before the debounce', async () => {
    const { doc, store, seed } = await load();
    const server = scenarioServer();
    vi.stubGlobal('fetch', server.fn);
    const plan = seed.seedState();
    doc.openScenarioDocument(wire(plan, 1) as never, true);
    const cell = plan.estimates[0]!;
    store.useStore.getState().setEstimate(cell.rowId, cell.monthKey, cell.fte + 2);

    await doc.flushScenario();
    expect(server.calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
    expect(liveCalls(server.calls)).toEqual([]);
    doc.closeScenarioDocumentForTests();
  });

  it('adopts the stored plan when someone else saved first, and says so', async () => {
    const { doc, store, seed } = await load();
    const theirs = seed.seedState();
    theirs.estimates[0] = { ...theirs.estimates[0]!, fte: 9 };
    const server = scenarioServer({ conflictOnce: theirs });
    vi.stubGlobal('fetch', server.fn);
    const events: string[] = [];
    doc.onScenarioSave((e) => events.push(e.kind));
    const plan = seed.seedState();
    doc.openScenarioDocument(wire(plan, 1) as never, true);
    const cell = plan.estimates[0]!;
    store.useStore.getState().setEstimate(cell.rowId, cell.monthKey, cell.fte + 1);

    await doc.flushScenario();
    expect(events).toContain('conflict');
    expect(store.useStore.getState().data.estimates[0]!.fte).toBe(9);
    expect(doc.scenarioRevision()).toBe(2);
    expect(liveCalls(server.calls)).toEqual([]);
    doc.closeScenarioDocumentForTests();
  });

  it('refuses every edit to a Quotations viewer, and sends nothing', async () => {
    const { doc, store, seed } = await load();
    const server = scenarioServer();
    vi.stubGlobal('fetch', server.fn);
    const plan = seed.seedState();
    doc.openScenarioDocument(wire(plan, 1) as never, false);
    const before = store.useStore.getState().data;
    const cell = plan.estimates[0]!;
    store.useStore.getState().setEstimate(cell.rowId, cell.monthKey, cell.fte + 1);

    expect(store.useStore.getState().data).toBe(before);
    await doc.flushScenario();
    expect(server.calls).toEqual([]);
    doc.closeScenarioDocumentForTests();
  });

  it('asks for a reload in a document that already booted the live plan', async () => {
    const { doc, mode, seed } = await load();
    mode.markLiveArmed();
    expect(doc.openScenarioDocument(wire(seed.seedState(), 1) as never, true)).toBe('reload');
    expect(mode.inScenarioDocument()).toBe(false);
  });
});
