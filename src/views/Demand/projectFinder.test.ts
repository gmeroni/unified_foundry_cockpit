// Search and sort for the Project Estimates list.
//
// The behaviours worth pinning are the ones a reasonable implementation gets
// wrong: that an empty query matches everything (so the caller can apply the
// predicate unconditionally rather than branching), that the Work Order code is
// searchable (it is often the only string a user remembers about a contracted
// project), and that an unpriced project sorts LAST by estimate rather than as
// zero.

import { describe, expect, it } from 'vitest';
import { fxProject } from '@/test/fixtures';
import { comparatorFor, matchesQuery, normalizeQuery, SORT_OPTIONS } from './projectFinder';

describe('normalizeQuery', () => {
  it('trims and lowercases', () => {
    expect(normalizeQuery('  Atlas  ')).toBe('atlas');
  });

  it('reduces a whitespace-only query to empty, i.e. to "no search"', () => {
    expect(normalizeQuery('   ')).toBe('');
  });
});

describe('matchesQuery', () => {
  const project = fxProject('p', {
    name: 'Atlas Consolidation',
    description: 'Asked for by the platform team ahead of renewal',
    woByQuarter: { 'Q3.26': 'SOW-B2' },
  });

  it('matches everything when the query is empty', () => {
    expect(matchesQuery(project, '')).toBe(true);
  });

  it('matches on name, case-insensitively', () => {
    expect(matchesQuery(project, 'atlas')).toBe(true);
  });

  it('matches on a substring, not just a prefix', () => {
    expect(matchesQuery(project, 'consolid')).toBe(true);
  });

  it('matches on the description', () => {
    // The only field that records WHY an estimate exists — there is no
    // `requestedBy` — so it is where that context lives when it lives anywhere.
    expect(matchesQuery(project, 'renewal')).toBe(true);
  });

  it('matches on a Work Order code', () => {
    expect(matchesQuery(project, 'sow-b2')).toBe(true);
  });

  it('does not match an unrelated query', () => {
    expect(matchesQuery(project, 'beacon')).toBe(false);
  });

  it('does not fall over on a project with no WO and an empty description', () => {
    expect(matchesQuery(fxProject('bare'), 'anything')).toBe(false);
  });
});

describe('comparatorFor', () => {
  const older = fxProject('older', { name: 'Zulu', createdAt: '2026-01-01T00:00:00.000Z' });
  const newer = fxProject('newer', { name: 'Alpha', createdAt: '2026-06-01T00:00:00.000Z' });

  it('newest puts the most recently created first', () => {
    expect([older, newer].sort(comparatorFor('newest')).map((p) => p.id)).toEqual([
      'newer',
      'older',
    ]);
  });

  it('newest breaks a createdAt tie on order, descending', () => {
    const a = fxProject('a', { order: 1 });
    const b = fxProject('b', { order: 5 });
    expect([a, b].sort(comparatorFor('newest')).map((p) => p.id)).toEqual(['b', 'a']);
  });

  it('name sorts alphabetically regardless of age', () => {
    expect([older, newer].sort(comparatorFor('name')).map((p) => p.name)).toEqual([
      'Alpha',
      'Zulu',
    ]);
  });

  it('estimate sorts largest first', () => {
    const small = fxProject('small', { clientEstimate: 10_000 });
    const big = fxProject('big', { clientEstimate: 90_000 });
    expect([small, big].sort(comparatorFor('estimate')).map((p) => p.id)).toEqual(['big', 'small']);
  });

  it('estimate sorts an UNPRICED project last, not as zero', () => {
    // "Not priced yet" is a different statement from "worth nothing", which is
    // why the card renders it as an em dash rather than €0. Sorting it as zero
    // would bury new work under everything that happens to be worth more than
    // nothing, which is the opposite of useful when you are hunting for it.
    const unpriced = fxProject('unpriced', { clientEstimate: null });
    const cheap = fxProject('cheap', { clientEstimate: 1 });
    expect([unpriced, cheap].sort(comparatorFor('estimate')).map((p) => p.id)).toEqual([
      'cheap',
      'unpriced',
    ]);
  });

  it('estimate falls back to newest when both are unpriced', () => {
    expect([older, newer].sort(comparatorFor('estimate')).map((p) => p.id)).toEqual([
      'newer',
      'older',
    ]);
  });

  it('offers a comparator for every option the Select shows', () => {
    for (const option of SORT_OPTIONS) {
      expect(typeof comparatorFor(option.value)).toBe('function');
    }
  });
});
