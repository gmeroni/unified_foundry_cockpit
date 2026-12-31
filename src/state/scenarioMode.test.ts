// @vitest-environment jsdom
// THE MOST IMPORTANT PROPERTY OF SCENARIOS: in a scenario document the live
// save path is unreachable. docs/design/2026-12-scenarios.md, "Scenario mode".
//
// Every entry point into persistence that can send to /api/state or replace
// the store from it is called with the latch up, against a fetch that records
// every request, and the assertion is that /api/state saw nothing at all.
//
// Fresh modules per test (`vi.resetModules`): the latch, the revision and the
// autosave are module state, and a shared copy would leak between tests.

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 30_000 });

async function load() {
  vi.resetModules();
  const [mode, p, store, seed] = await Promise.all([
    import('./scenarioMode'),
    import('./persistence'),
    import('./store'),
    import('./seed'),
  ]);
  return { mode, p, store, seed };
}

/** A fetch that answers everything and remembers every call. */
function recordingFetch(seedData: unknown) {
  const calls: Array<{ url: string; method: string }> = [];
  const fn = vi.fn((url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: (init?.method ?? 'GET').toUpperCase() });
    return Promise.resolve(
      new Response(JSON.stringify(seedData), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'X-State-Revision': '99' },
      }),
    );
  });
  return { fn, calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the scenario-document latch', () => {
  it('goes up once and never comes down', async () => {
    const { mode } = await load();
    expect(mode.inScenarioDocument()).toBe(false);
    expect(mode.enterScenarioDocument('sc-1')).toBe(true);
    expect(mode.inScenarioDocument()).toBe(true);
    expect(mode.scenarioDocumentId()).toBe('sc-1');
    mode.markLiveArmed();
    expect(mode.inScenarioDocument()).toBe(true);
  });

  it('refuses a document that has already booted the live plan', async () => {
    const { mode, p, seed } = await load();
    p.adoptBootSnapshot({ status: 'data', data: seed.seedState(), revision: 3 });
    expect(mode.isLiveArmed()).toBe(true);
    expect(mode.enterScenarioDocument('sc-1')).toBe(false);
    expect(mode.inScenarioDocument()).toBe(false);
  });

  it('refuses a document whose live autosave is armed', async () => {
    const { mode, p, seed } = await load();
    vi.stubGlobal('fetch', recordingFetch(seed.seedState()).fn);
    const stop = p.initAutosave(10);
    try {
      expect(mode.enterScenarioDocument('sc-1')).toBe(false);
    } finally {
      stop();
    }
  });
});

describe('in a scenario document the live save path is unreachable', () => {
  it('saveToServer sends nothing and says why', async () => {
    const { mode, p, store, seed } = await load();
    const rec = recordingFetch(seed.seedState());
    vi.stubGlobal('fetch', rec.fn);
    mode.enterScenarioDocument('sc-1');
    const events: string[] = [];
    const off = p.onPersistenceEvent((e) => events.push(e.kind));
    expect(await p.saveToServer(store.useStore.getState().data)).toBe('failed');
    off();
    expect(rec.calls).toEqual([]);
    expect(events).toContain('save-failed');
  });

  it('saveNow and createInitialSnapshot send nothing', async () => {
    const { mode, p, seed } = await load();
    const rec = recordingFetch(seed.seedState());
    vi.stubGlobal('fetch', rec.fn);
    mode.enterScenarioDocument('sc-1');
    p.saveNow();
    await p.createInitialSnapshot();
    await new Promise((r) => setTimeout(r, 20));
    expect(rec.calls).toEqual([]);
  });

  it('initAutosave does not subscribe: edits to the scenario never reach /api/state', async () => {
    vi.useFakeTimers();
    const { mode, p, store, seed } = await load();
    const rec = recordingFetch(seed.seedState());
    vi.stubGlobal('fetch', rec.fn);
    mode.enterScenarioDocument('sc-1');
    const stop = p.initAutosave(10);
    const s = store.useStore.getState();
    s.replaceAll({
      ...s.data,
      projects: s.data.projects.map((x, i) => (i === 0 ? { ...x, name: 'SCENARIO' } : x)),
    });
    await vi.advanceTimersByTimeAsync(5_000);
    stop();
    expect(rec.calls).toEqual([]);
  });

  it('the boot adoption does not put the live plan over the scenario', async () => {
    const { mode, p, store, seed } = await load();
    mode.enterScenarioDocument('sc-1');
    const scenario = seed.seedState();
    scenario.projects[0]!.name = 'SCENARIO';
    store.useStore.getState().replaceAll(scenario);
    const live = seed.seedState();
    live.projects[0]!.name = 'LIVE';
    p.adoptBootSnapshot({ status: 'data', data: live, revision: 5 });
    expect(store.useStore.getState().data.projects[0]!.name).toBe('SCENARIO');
    expect(p.storeRevision()).toBe(0);
  });

  it('a cross-tab notice or a focus does not fetch or adopt the live plan', async () => {
    const { mode, p, store, seed } = await load();
    const rec = recordingFetch(seed.seedState());
    vi.stubGlobal('fetch', rec.fn);
    mode.enterScenarioDocument('sc-1');
    const stop = p.initAutosave(10);
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 20));
    stop();
    expect(rec.calls).toEqual([]);
    expect(store.useStore.getState().data).toBeDefined();
  });
});

describe('in a live document nothing changes', () => {
  it('saveToServer still sends the PUT', async () => {
    const { p, store, seed } = await load();
    const rec = recordingFetch({ revision: 4 });
    vi.stubGlobal('fetch', rec.fn);
    p.adoptBootSnapshot({ status: 'data', data: seed.seedState(), revision: 3 });
    expect(await p.saveToServer(store.useStore.getState().data)).toBe('saved');
    expect(rec.calls).toEqual([{ url: '/api/state', method: 'PUT' }]);
    expect(p.storeRevision()).toBe(4);
  });
});
