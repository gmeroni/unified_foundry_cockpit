// View-preference validation and the URL form of a filter.

import { describe, expect, it } from 'vitest';
import type { TlFilter } from '@/features/timelines/engine';
import {
  COLUMNS_VERSION,
  DEFAULT_HIDDEN_COLUMNS,
  DEFAULT_PORTFOLIO_HIDDEN,
  PORTFOLIO_COLUMN_KEYS,
  defaultUserPrefs,
  defaultViewPrefs,
  filterFromSearchParams,
  filterToSearchParams,
  hasFilterParams,
  loadUserPrefs,
  loadViewPrefs,
  pruneFilter,
  resolveInitialFilter,
  sanitizeUserPrefs,
  sanitizeViewPrefs,
  saveUserPrefs,
  saveViewPrefs,
  upgradeHiddenColumns,
  userPrefsKey,
  viewPrefsKey,
} from './viewPrefs';
import type { PrefsStorage } from './viewPrefs';

function storage(
  initial: Record<string, string> = {},
): PrefsStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => data[k] ?? null,
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}

describe('defaults', () => {
  it('match the spec', () => {
    expect(defaultViewPrefs()).toEqual({
      view: 'split',
      scale: 'week',
      zoom: 1,
      splitWidth: null,
      hiddenColumns: ['ado', 'devops', 'successors'],
      columnsVersion: 2,
      columnOrder: [],
      columnWidths: {},
      collapsed: [],
      filter: {},
      sort: null,
      showDependencies: true,
      showCritical: false,
      colourBy: 'status',
      baselineId: null,
      scroll: {},
    });
    expect(defaultUserPrefs()).toEqual({
      dateFormat: 'dmy2',
      portfolioCollapsed: [],
      portfolioMode: 'hierarchy',
      portfolioHiddenColumns: [...PORTFOLIO_COLUMN_KEYS],
      portfolioColumnOrder: [],
      lastColumns: null,
      timeMachineExpanded: false,
      portfolioScale: null,
    });
  });

  it('keys are per user and per board', () => {
    expect(viewPrefsKey('u1', 'b1')).toBe('tl:u1:b1');
    expect(userPrefsKey('u1')).toBe('tl:u1:prefs');
  });
});

describe('validation on read', () => {
  it('falls back to defaults for junk', () => {
    expect(sanitizeViewPrefs(null)).toEqual(defaultViewPrefs());
    expect(sanitizeViewPrefs('x')).toEqual(defaultViewPrefs());
    expect(sanitizeViewPrefs([])).toEqual(defaultViewPrefs());
  });

  it('clamps zoom and split width', () => {
    expect(sanitizeViewPrefs({ zoom: 40, splitWidth: 9000 })).toMatchObject({
      zoom: 8,
      splitWidth: 960,
    });
    expect(sanitizeViewPrefs({ zoom: 0.01, splitWidth: 3 })).toMatchObject({
      zoom: 0.4,
      splitWidth: 160,
    });
    expect(sanitizeViewPrefs({ zoom: 'big', splitWidth: NaN })).toMatchObject({
      zoom: 1,
      splitWidth: null,
    });
  });

  it('drops unknown columns everywhere', () => {
    const p = sanitizeViewPrefs({
      hiddenColumns: ['sprint', 'nope', 'sprint', 'tags'],
      columnsVersion: 2,
      columnWidths: { name: 300, nope: 10, owner: 'wide', start: 5 },
      sort: { column: 'nope', direction: 'asc' },
    });
    expect(p.hiddenColumns).toEqual(['sprint', 'tags']);
    expect(p.columnWidths).toEqual({ name: 300, start: 40 });
    expect(p.sort).toBeNull();
    expect(sanitizeViewPrefs({ sort: { column: 'end', direction: 'desc' } }).sort).toEqual({
      column: 'end',
      direction: 'desc',
    });
  });

  it('hides Successors for a stored list from before it existed (no columnsVersion)', () => {
    // A person who had chosen ADO on and Tags off before RQ-0007.
    const p = sanitizeViewPrefs({ hiddenColumns: ['sprint', 'devops', 'tags'] });
    expect(p.hiddenColumns).toEqual(['sprint', 'devops', 'tags', 'successors']);
    expect(p.columnsVersion).toBe(COLUMNS_VERSION);
    // Junk versions count as 1 too.
    expect(sanitizeViewPrefs({ hiddenColumns: [], columnsVersion: 'x' }).hiddenColumns).toEqual([
      'successors',
    ]);
    expect(sanitizeViewPrefs({ hiddenColumns: [], columnsVersion: 0 }).hiddenColumns).toEqual([
      'successors',
    ]);
  });

  it('keeps a version-2 list as the person chose it, Successors shown included', () => {
    const p = sanitizeViewPrefs({ hiddenColumns: ['ado'], columnsVersion: 2 });
    expect(p.hiddenColumns).toEqual(['ado']);
    // Upgrading an already-hidden key does not duplicate it.
    expect(upgradeHiddenColumns(['successors', 'ado'], 1)).toEqual(['successors', 'ado']);
  });

  it('still drops unknown keys while upgrading', () => {
    expect(upgradeHiddenColumns(['nope', 'tags', 7], undefined)).toEqual(['tags', 'successors']);
  });

  it('a stored record without hiddenColumns gets the factory set', () => {
    expect(sanitizeViewPrefs({ zoom: 2 }).hiddenColumns).toEqual([...DEFAULT_HIDDEN_COLUMNS]);
  });

  it('checks each field on its own', () => {
    const p = sanitizeViewPrefs({
      view: 'nonsense',
      scale: 'month',
      showCritical: 'yes',
      collapsed: ['g', 4],
      baselineId: 7,
    });
    expect(p).toMatchObject({
      view: 'split',
      scale: 'month',
      showCritical: false,
      collapsed: ['g'],
      baselineId: null,
    });
  });

  it('cleans the stored filter', () => {
    const p = sanitizeViewPrefs({
      filter: {
        text: '  ',
        owners: ['a', 3],
        statuses: ['late', 'done', 'bogus'],
        columns: { status: ['done'], pct: [] },
      },
    });
    expect(p.filter).toEqual({
      owners: ['a'],
      statuses: ['late', 'done'],
      columns: { status: ['done'] },
    });
  });
});

describe('storage', () => {
  it('round-trips through localStorage and survives corrupt JSON', () => {
    const s = storage();
    const prefs = { ...defaultViewPrefs(), zoom: 2, collapsed: ['g'], view: 'gantt' as const };
    saveViewPrefs(s, 'u1', 'b1', prefs);
    expect(loadViewPrefs(s, 'u1', 'b1')).toEqual(prefs);
    expect(loadViewPrefs(s, 'u2', 'b1')).toEqual(defaultViewPrefs());
    s.data['tl:u1:b2'] = '{not json';
    expect(loadViewPrefs(s, 'u1', 'b2')).toEqual(defaultViewPrefs());
  });

  it('the time machine starts collapsed and reads a stored object that predates it', () => {
    expect(defaultUserPrefs().timeMachineExpanded).toBe(false);
    const s = storage({ [userPrefsKey('u1')]: JSON.stringify({ dateFormat: 'iso' }) });
    expect(loadUserPrefs(s, 'u1').timeMachineExpanded).toBe(false);
    const on = storage({ [userPrefsKey('u1')]: JSON.stringify({ timeMachineExpanded: true }) });
    expect(loadUserPrefs(on, 'u1').timeMachineExpanded).toBe(true);
    const bad = storage({ [userPrefsKey('u1')]: JSON.stringify({ timeMachineExpanded: 'yes' }) });
    expect(loadUserPrefs(bad, 'u1').timeMachineExpanded).toBe(false);
  });

  it('user prefs validate the date format', () => {
    const s = storage({
      [userPrefsKey('u1')]: JSON.stringify({ dateFormat: 'klingon', portfolioCollapsed: ['b1'] }),
    });
    expect(loadUserPrefs(s, 'u1')).toEqual({
      dateFormat: 'dmy2',
      portfolioCollapsed: ['b1'],
      portfolioMode: 'hierarchy',
      portfolioHiddenColumns: [...DEFAULT_PORTFOLIO_HIDDEN],
      portfolioColumnOrder: [],
      lastColumns: null,
      timeMachineExpanded: false,
      portfolioScale: null,
    });
    saveUserPrefs(s, 'u1', {
      dateFormat: 'iso',
      portfolioCollapsed: [],
      portfolioMode: 'tabular',
      portfolioHiddenColumns: [],
      portfolioColumnOrder: [],
      lastColumns: null,
      timeMachineExpanded: false,
      portfolioScale: null,
    });
    expect(loadUserPrefs(s, 'u1').dateFormat).toBe('iso');
  });

  it('keeps a known Portfolio scale and clamps its zoom; anything else is Fit (null)', () => {
    const read = (v: unknown) =>
      loadUserPrefs(storage({ [userPrefsKey('u1')]: JSON.stringify({ portfolioScale: v }) }), 'u1')
        .portfolioScale;
    expect(defaultUserPrefs().portfolioScale).toBeNull();
    expect(read({ scale: 'month', zoom: 1.4 })).toEqual({ scale: 'month', zoom: 1.4 });
    expect(read({ scale: 'week', zoom: 40 })).toEqual({ scale: 'week', zoom: 8 });
    expect(read({ scale: 'fortnight', zoom: 1 })).toBeNull();
    expect(read({ scale: 'week' })).toBeNull();
    expect(read('week')).toBeNull();
  });

  describe('portfolioMode (RQ-0019)', () => {
    it('keeps tabular, and falls back to hierarchy when absent or invalid', () => {
      expect(sanitizeUserPrefs({ portfolioMode: 'tabular' }).portfolioMode).toBe('tabular');
      expect(sanitizeUserPrefs({ portfolioMode: 'grid' }).portfolioMode).toBe('hierarchy');
      expect(sanitizeUserPrefs({}).portfolioMode).toBe('hierarchy');
    });
  });

  describe('portfolioHiddenColumns (RQ-0020)', () => {
    it('drops unknown keys and keys outside the Portfolio list', () => {
      expect(
        sanitizeUserPrefs({ portfolioHiddenColumns: ['owner', 'nope', 'devops', 'effort', 'pct'] })
          .portfolioHiddenColumns,
      ).toEqual(['owner', 'pct']);
    });

    it('a record without the field, or with a non-list, gets the factory set', () => {
      expect(sanitizeUserPrefs({ dateFormat: 'iso' }).portfolioHiddenColumns).toEqual([
        ...DEFAULT_PORTFOLIO_HIDDEN,
      ]);
      expect(sanitizeUserPrefs({ portfolioHiddenColumns: 'owner' }).portfolioHiddenColumns).toEqual(
        [...DEFAULT_PORTFOLIO_HIDDEN],
      );
    });

    it('an empty list (everything shown) is kept, and the choice round-trips', () => {
      const s = storage();
      saveUserPrefs(s, 'u1', { ...defaultUserPrefs(), portfolioHiddenColumns: ['status', 'end'] });
      expect(loadUserPrefs(s, 'u1').portfolioHiddenColumns).toEqual(['status', 'end']);
      expect(sanitizeUserPrefs({ portfolioHiddenColumns: [] }).portfolioHiddenColumns).toEqual([]);
    });
  });

  describe('column order', () => {
    it('keeps known keys once, in the stored order; junk reads as catalogue order', () => {
      expect(
        sanitizeViewPrefs({ columnOrder: ['tags', 'nope', 'owner', 'tags', 7] }).columnOrder,
      ).toEqual(['tags', 'owner']);
      expect(sanitizeViewPrefs({ columnOrder: 'tags' }).columnOrder).toEqual([]);
      // A record from before ordering existed.
      expect(sanitizeViewPrefs({ hiddenColumns: ['ado'] }).columnOrder).toEqual([]);
    });

    it('the Portfolio order keeps only Portfolio columns, and round-trips', () => {
      expect(
        sanitizeUserPrefs({ portfolioColumnOrder: ['end', 'effort', 'owner'] })
          .portfolioColumnOrder,
      ).toEqual(['end', 'owner']);
      const s = storage();
      saveUserPrefs(s, 'u1', { ...defaultUserPrefs(), portfolioColumnOrder: ['pct', 'owner'] });
      expect(loadUserPrefs(s, 'u1').portfolioColumnOrder).toEqual(['pct', 'owner']);
    });

    it('a board with nothing stored starts from the last order too', () => {
      const p = loadViewPrefs(storage(), 'u1', 'b2', { hidden: ['ado'], order: ['tags', 'owner'] });
      expect(p.hiddenColumns).toEqual(['ado']);
      expect(p.columnOrder).toEqual(['tags', 'owner']);
    });
  });

  it('a board with nothing stored starts from the last column set; a stored board keeps its own', () => {
    const s = storage();
    saveViewPrefs(s, 'u1', 'b1', { ...defaultViewPrefs(), hiddenColumns: ['owner'] });
    const last = { hidden: ['tags', 'ado'] as const };
    expect(loadViewPrefs(s, 'u1', 'b2', last).hiddenColumns).toEqual(['tags', 'ado']);
    expect(loadViewPrefs(s, 'u1', 'b1', last).hiddenColumns).toEqual(['owner']);
    expect(loadViewPrefs(s, 'u1', 'b2', null)).toEqual(defaultViewPrefs());
  });

  it('user prefs validate and upgrade the last column set', () => {
    expect(sanitizeUserPrefs({ lastColumns: { hidden: ['ado', 'nope'] } }).lastColumns).toEqual({
      hidden: ['ado', 'successors'],
      order: [],
      version: COLUMNS_VERSION,
    });
    expect(
      sanitizeUserPrefs({ lastColumns: { hidden: ['ado'], order: ['tags', 'x'], version: 2 } })
        .lastColumns,
    ).toEqual({ hidden: ['ado'], order: ['tags'], version: 2 });
    expect(sanitizeUserPrefs({ lastColumns: 'all' }).lastColumns).toBeNull();
    expect(sanitizeUserPrefs({ lastColumns: { hidden: 'ado' } }).lastColumns).toBeNull();
  });

  it('colourBy: Status by default, junk falls back, a choice round-trips (RQ-0006)', () => {
    const s = storage({
      // Stored before RQ-0006: no colourBy at all.
      [viewPrefsKey('u1', 'old')]: JSON.stringify({ view: 'gantt', zoom: 2 }),
      [viewPrefsKey('u1', 'bad')]: JSON.stringify({ colourBy: 'owner', zoom: 3 }),
      [viewPrefsKey('u1', 'num')]: JSON.stringify({ colourBy: 2 }),
    });
    expect(loadViewPrefs(s, 'u1', 'old').colourBy).toBe('status');
    const bad = loadViewPrefs(s, 'u1', 'bad');
    expect(bad.colourBy).toBe('status');
    expect(bad.zoom).toBe(3);
    expect(loadViewPrefs(s, 'u1', 'num').colourBy).toBe('status');
    for (const mode of ['status', 'group', 'none'] as const) {
      saveViewPrefs(s, 'u1', 'b1', { ...defaultViewPrefs(), colourBy: mode });
      expect(loadViewPrefs(s, 'u1', 'b1').colourBy).toBe(mode);
      // Per board: another board keeps its own default.
      expect(loadViewPrefs(s, 'u1', 'b9').colourBy).toBe('status');
    }
  });

  it('works with no storage at all', () => {
    expect(loadViewPrefs(null, 'u1', 'b1')).toEqual(defaultViewPrefs());
    expect(() => saveViewPrefs(null, 'u1', 'b1', defaultViewPrefs())).not.toThrow();
  });
});

describe('filter in the URL', () => {
  const full: TlFilter = {
    text: 'quay & dock',
    owners: ['p1', ''],
    coOwners: ['p2'],
    statuses: ['late', 'in-progress'],
    columns: { status: ['done'], tags: ['a;b', ''], pct: ['50'] },
  };

  it('round-trips', () => {
    const params = filterToSearchParams(full);
    expect(filterFromSearchParams(new URLSearchParams(params.toString()))).toEqual(full);
  });

  it('round-trips an empty filter to nothing', () => {
    expect(filterToSearchParams({}).toString()).toBe('');
    expect(filterFromSearchParams(new URLSearchParams(''))).toEqual({});
  });

  it('keeps unrelated parameters and replaces the old filter ones', () => {
    const base = new URLSearchParams('view=gantt&q=old&status=done');
    const out = filterToSearchParams({ text: 'new' }, base);
    expect(out.get('view')).toBe('gantt');
    expect(out.getAll('q')).toEqual(['new']);
    expect(out.getAll('status')).toEqual([]);
  });

  it('ignores junk in the URL', () => {
    const f = filterFromSearchParams(new URLSearchParams('status=bogus&status=done&q=&owner=x'));
    expect(f).toEqual({ owners: ['x'], statuses: ['done'] });
  });

  it('URL filter wins over the stored one, but only when it has filter parameters', () => {
    const stored: TlFilter = { owners: ['p1'] };
    expect(resolveInitialFilter(new URLSearchParams('q=pier'), stored)).toEqual({ text: 'pier' });
    expect(resolveInitialFilter(new URLSearchParams('view=gantt'), stored)).toEqual(stored);
    expect(resolveInitialFilter(null, stored)).toEqual(stored);
    expect(hasFilterParams(new URLSearchParams('col.owner=x'))).toBe(true);
    expect(hasFilterParams(new URLSearchParams('view=gantt'))).toBe(false);
  });

  it('prunes people who no longer exist, keeping "unassigned"', () => {
    const f = pruneFilter(
      { owners: ['p1', 'gone', ''], coOwners: ['gone'], text: 'x' },
      new Set(['p1']),
    );
    expect(f).toEqual({ owners: ['p1', ''], text: 'x' });
  });
});
